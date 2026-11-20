"""Live vessel telemetry for the demo: a step simulation along the planned route, with an optional real feed.

How it works
  * The frontend starts a *session* with the route it already planned (POST /trips/plan) + the engine speed of the
    chosen option. The session lives in memory (no DB needed: the demo keeps working if Postgres is down).
  * Every GET advances the simulation by the real time elapsed since the previous poll, scaled by `time_scale`
    (default 3600: one real second = one voyage hour) and capped at `telemetry_max_tick_s`, so a paused UI that
    resumes does not teleport the ship.
  * Physics reuse what the rest of the backend already has: cube-law fuel burn (`optimizer`/`fuel_model`),
    wind -> speed-made-good (`weather_service.weather_speed_factor`), the route polyline helpers of `geo`.
  * Wind at the ship is interpolated from the weather samples of the plan, with a slow deterministic swell.
    The "storm" switch ramps the wind up (speed drops, burn per mile rises, ETA slips): a story for the demo.
  * REAL FEED: set TELEMETRY_FEED_URL (and optionally TELEMETRY_FEED_API_KEY) and give the session a `feed_id`.
    Each poll then asks the feed first; if it answers, its position/speed/course are reported (`source: "feed"`),
    if it fails the session falls back to the simulation and says why in `feed_error`.

Limits: sessions are per-process (run uvicorn with a single worker, as the compose file does) and are dropped
after `telemetry_session_ttl_s` of inactivity; the frontend recreates a session on 404.
All points are [lon, lat]; distances in nautical miles; speeds in knots.
"""
import logging
import math
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import httpx

from app.config import settings
from app.schemas import TelemetryControl, TelemetrySessionCreate
from app.services.fuel_model import vessel_k
from app.services.geo import bearing_deg, cumulative_nm, haversine_nm, nearest_on_route, point_at_distance
from app.services.weather_service import weather_speed_factor
from optimizer import tons_per_day

log = logging.getLogger(__name__)

DEFAULT_WIND_KMH = 12.0          # when the plan has no weather samples
WIND_RAMP_KMH_PER_S = 12.0       # how fast the wind follows its target (real seconds), so a storm builds visibly
HEADING_LOOKAHEAD_NM = 5.0
WEATHER_DELAY_BELOW_FACTOR = 0.9  # speed made good below 90% of engine speed => "WEATHER_DELAY"

ON_COURSE, WEATHER_DELAY, ARRIVED = "ON_COURSE", "WEATHER_DELAY", "ARRIVED"


@dataclass
class Session:
    id: str
    vessel_name: str
    coords: list[list[float]]
    cum: list[float]
    total_nm: float
    speed_knots: float
    max_speed_knots: float
    k: float
    fuel_price: float
    hourly_cost: float
    wind_samples: list[tuple[float, float, float]]  # (lon, lat, wind km/h)
    time_scale: float
    feed_id: str | None
    started_at: datetime
    planned_eta_hours: float
    last_tick: float
    last_access: float
    covered_nm: float = 0.0
    elapsed_h: float = 0.0
    fuel_used_tons: float = 0.0
    wind_kmh: float | None = None
    storm: bool = False
    finished: bool = False
    seq: int = 0
    feed_error: str | None = None


_sessions: dict[str, Session] = {}


# ---------- pure helpers ----------
def _validate_route(coords: list[list[float]]) -> None:
    for p in coords:
        if len(p) != 2 or not (-180 <= p[0] <= 180 and -90 <= p[1] <= 90):
            raise ValueError(f"route_coordinates must be [lon, lat] pairs, got {p}")


def wind_at(point: list[float], samples: list[tuple[float, float, float]]) -> float:
    """Inverse-distance-squared interpolation of the plan's wind samples (km/h)."""
    if not samples:
        return DEFAULT_WIND_KMH
    num = den = 0.0
    for lon, lat, wind in samples:
        d = haversine_nm(point, [lon, lat])
        if d < 1.0:
            return wind
        w = 1.0 / (d * d)
        num += w * wind
        den += w
    return num / den


def _target_wind(s: Session, point: list[float]) -> float:
    base = wind_at(point, s.wind_samples) + 3.0 * math.sin(s.elapsed_h / 5.0)  # slow, deterministic swell
    if s.storm:
        base = max(base, settings.telemetry_storm_wind_kmh)
    return max(0.0, base)


def _planned_eta_hours(total_nm: float, speed_knots: float, samples: list[tuple[float, float, float]]) -> float:
    """Same maths as the plan (equal-length segments => harmonic mean of the speed factors)."""
    if not samples:
        return total_nm / speed_knots
    inv = sum(1.0 / weather_speed_factor(w) for _, _, w in samples) / len(samples)
    return total_nm * inv / speed_knots


def normalize_feed_fix(payload) -> dict:
    """Map a provider's JSON to {lon, lat, sog_knots, cog_deg, timestamp}. Accepts the common field names
    (lat/latitude, lon/lng/longitude, sog/speed/speed_knots, cog/course/heading), optionally nested in `data`.
    Adapt here if the real provider uses something else. Raises ValueError when there is no usable position."""
    if isinstance(payload, list) and payload:
        payload = payload[0]
    if isinstance(payload, dict) and isinstance(payload.get("data"), dict):
        payload = payload["data"]
    if not isinstance(payload, dict):
        raise ValueError("feed returned an unexpected payload")

    def pick(*names):
        for n in names:
            v = payload.get(n)
            if v is not None:
                return v
        return None

    try:
        lat, lon = float(pick("lat", "latitude")), float(pick("lon", "lng", "longitude"))
    except (TypeError, ValueError):
        raise ValueError("feed payload has no numeric lat/lon") from None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError(f"feed position out of range: [{lon}, {lat}]")

    def num(v):
        try:
            return None if v is None else float(v)
        except (TypeError, ValueError):
            return None

    return {"lon": lon, "lat": lat, "sog_knots": num(pick("sog", "speed", "speed_knots")),
            "cog_deg": num(pick("cog", "course", "heading")), "timestamp": pick("timestamp", "time", "ts")}


# ---------- session lifecycle ----------
def _prune(now: float) -> None:
    for sid in [i for i, s in _sessions.items() if now - s.last_access > settings.telemetry_session_ttl_s]:
        del _sessions[sid]
    while len(_sessions) >= settings.telemetry_max_sessions:
        del _sessions[min(_sessions, key=lambda i: _sessions[i].last_access)]


def create_session(req: TelemetrySessionCreate, now: float | None = None) -> dict:
    now = time.monotonic() if now is None else now
    _validate_route(req.route_coordinates)
    cum = cumulative_nm(req.route_coordinates)
    if cum[-1] <= 0:
        raise ValueError("route has zero length")
    samples = [(w.lon, w.lat, w.wind_speed_kmh) for w in req.weather_samples]
    _prune(now)
    s = Session(
        id=uuid.uuid4().hex[:12], vessel_name=req.vessel_name, coords=req.route_coordinates, cum=cum, total_nm=cum[-1],
        speed_knots=req.speed_knots, max_speed_knots=req.max_speed_knots,
        k=vessel_k(req.max_speed_knots, req.fuel_efficiency_rating),  # raises ValueError if max speed <= 0
        fuel_price=req.fuel_price_usd_per_ton or settings.fuel_price_usd_per_ton,
        hourly_cost=settings.wait_cost_usd_per_hour if req.time_cost_usd_per_hour is None else req.time_cost_usd_per_hour,
        wind_samples=samples, time_scale=req.time_scale or settings.telemetry_time_scale, feed_id=req.feed_id,
        started_at=datetime.now(timezone.utc), planned_eta_hours=_planned_eta_hours(cum[-1], req.speed_knots, samples),
        last_tick=now, last_access=now)
    s.wind_kmh = _target_wind(s, s.coords[0])
    _sessions[s.id] = s
    return _snapshot(s)


def _get(session_id: str, now: float) -> Session:
    s = _sessions.get(session_id)
    if s is None:
        raise LookupError(f"Telemetry session {session_id} not found (expired or backend restarted)")
    s.last_access = now
    return s


def delete_session(session_id: str) -> bool:
    return _sessions.pop(session_id, None) is not None


def control_session(session_id: str, ctl: TelemetryControl, now: float | None = None) -> dict:
    """Apply demo controls. Any control call (even an empty one) re-bases the clock: the time the UI spent paused
    is not simulated, which is how the frontend resumes."""
    now = time.monotonic() if now is None else now
    s = _get(session_id, now)
    s.last_tick = now
    if ctl.restart:
        s.covered_nm = s.elapsed_h = s.fuel_used_tons = 0.0
        s.finished = s.storm = False
        s.started_at = datetime.now(timezone.utc)
        s.wind_kmh = _target_wind(s, s.coords[0])
    if ctl.time_scale is not None:
        s.time_scale = ctl.time_scale
    if ctl.speed_knots is not None:
        s.speed_knots = ctl.speed_knots
        if s.covered_nm == 0:  # before departure the plan itself changes; underway, delay is measured against the original plan
            s.planned_eta_hours = _planned_eta_hours(s.total_nm, s.speed_knots, s.wind_samples)
    if ctl.storm is not None:
        s.storm = ctl.storm
    return _snapshot(s)


# ---------- advancing ----------
def _advance_simulation(s: Session, now: float) -> None:
    dt_real = max(0.0, min(now - s.last_tick, settings.telemetry_max_tick_s))
    s.last_tick = now
    if s.finished or dt_real == 0:
        return
    pos = point_at_distance(s.coords, s.cum, s.covered_nm)
    target = _target_wind(s, pos)
    ramp = WIND_RAMP_KMH_PER_S * dt_real
    s.wind_kmh = target if s.wind_kmh is None else s.wind_kmh + max(-ramp, min(ramp, target - s.wind_kmh))

    dt_h = dt_real * s.time_scale / 3600.0
    sog = s.speed_knots * weather_speed_factor(s.wind_kmh)
    step = sog * dt_h
    remaining = s.total_nm - s.covered_nm
    if step >= remaining:  # arrives within this tick: only the time actually needed is spent
        dt_h = remaining / sog
        s.covered_nm, s.finished = s.total_nm, True
    else:
        s.covered_nm += step
    s.elapsed_h += dt_h
    s.fuel_used_tons += tons_per_day(s.k, s.speed_knots) / 24.0 * dt_h


async def _fetch_feed_fix(s: Session) -> dict:
    url = settings.telemetry_feed_url.replace("{id}", quote(s.feed_id or ""))
    headers = {"Authorization": f"Bearer {settings.telemetry_feed_api_key}"} if settings.telemetry_feed_api_key else {}
    async with httpx.AsyncClient(timeout=settings.telemetry_feed_timeout_s) as client:
        response = await client.get(url, headers=headers)
        response.raise_for_status()
        return normalize_feed_fix(response.json())


def _apply_feed_fix(s: Session, fix: dict, now: float) -> dict:
    """Report the feed's own numbers; progress/ETA/cost are derived from where the fix lies on the planned route."""
    dt_real = max(0.0, min(now - s.last_tick, settings.telemetry_max_tick_s))
    s.last_tick = now
    pos = [fix["lon"], fix["lat"]]
    off_route, along = nearest_on_route(pos, s.coords)
    s.covered_nm = along
    s.finished = s.total_nm - along <= settings.arrival_radius_nm
    sog = max(0.0, fix["sog_knots"] or 0.0)
    dt_h = dt_real / 3600.0  # a real feed runs at real time
    s.elapsed_h += dt_h
    burn = 0.0 if s.finished else tons_per_day(s.k, min(sog, s.max_speed_knots))
    s.fuel_used_tons += burn / 24.0 * dt_h
    s.wind_kmh = wind_at(pos, s.wind_samples)
    heading = fix["cog_deg"]
    if heading is None:
        heading = _route_heading(s)
    return {"pos": pos, "heading": heading % 360.0, "sog": sog, "burn": burn, "off_route": off_route}


def _route_heading(s: Session) -> float:
    here = point_at_distance(s.coords, s.cum, s.covered_nm)
    if s.covered_nm + HEADING_LOOKAHEAD_NM <= s.total_nm:
        return bearing_deg(here, point_at_distance(s.coords, s.cum, s.covered_nm + HEADING_LOOKAHEAD_NM))
    return bearing_deg(point_at_distance(s.coords, s.cum, max(0.0, s.covered_nm - HEADING_LOOKAHEAD_NM)), here)


async def read_session(session_id: str, now: float | None = None) -> dict:
    """Advance the session to `now` and return its snapshot. Raises LookupError for an unknown session."""
    now = time.monotonic() if now is None else now
    s = _get(session_id, now)
    if settings.telemetry_feed_url and s.feed_id:
        try:
            fix = await _fetch_feed_fix(s)
            s.feed_error = None
            return _snapshot(s, feed=_apply_feed_fix(s, fix, now))
        except (httpx.HTTPError, ValueError) as e:
            s.feed_error = f"{type(e).__name__}: {e}"[:200]
            log.warning("Telemetry feed failed for session %s, using simulation: %s", s.id, s.feed_error)
            s.last_tick = now  # do not let the simulation jump over the time spent on the feed
    else:
        s.feed_error = None
    _advance_simulation(s, now)
    return _snapshot(s)


# ---------- snapshot ----------
def _snapshot(s: Session, feed: dict | None = None) -> dict:
    s.seq += 1
    if feed:
        pos, heading, sog, burn, off_route = feed["pos"], feed["heading"], feed["sog"], feed["burn"], feed["off_route"]
    else:
        pos = point_at_distance(s.coords, s.cum, s.covered_nm)
        heading = _route_heading(s)
        sog = 0.0 if s.finished else s.speed_knots * weather_speed_factor(s.wind_kmh)
        burn = 0.0 if s.finished else tons_per_day(s.k, s.speed_knots)
        off_route = None

    remaining = max(0.0, s.total_nm - s.covered_nm)
    factor = weather_speed_factor(s.wind_kmh)
    remaining_h = 0.0 if s.finished else (remaining / sog if sog > 0.1 else None)
    now_utc = datetime.now(timezone.utc)
    sim_time = now_utc if feed else s.started_at + timedelta(hours=s.elapsed_h)

    eta_total_h = None if remaining_h is None else s.elapsed_h + remaining_h
    delay_h = 0.0 if eta_total_h is None else eta_total_h - s.planned_eta_hours
    fuel_cost_used = s.fuel_used_tons * s.fuel_price
    if remaining_h is None:
        projected = fuel_cost_used + s.elapsed_h * s.hourly_cost
    else:
        projected = (s.fuel_used_tons + burn / 24.0 * remaining_h) * s.fuel_price + eta_total_h * s.hourly_cost

    status = ARRIVED if s.finished else (WEATHER_DELAY if factor < WEATHER_DELAY_BELOW_FACTOR else ON_COURSE)
    return {
        "session_id": s.id, "seq": s.seq, "source": "feed" if feed else "simulation", "feed_error": s.feed_error,
        "vessel_name": s.vessel_name, "status": status, "reported_at": now_utc, "sim_time": sim_time,
        "position": [round(pos[0], 5), round(pos[1], 5)], "heading_deg": round(heading, 1),
        "speed_knots": round(s.speed_knots, 2), "sog_knots": round(sog, 2),
        "fuel_burn_tons_per_day": round(burn, 2), "fuel_used_tons": round(s.fuel_used_tons, 2),
        "fuel_cost_used_usd": round(fuel_cost_used, 2),
        "total_distance_nm": round(s.total_nm, 1), "distance_covered_nm": round(s.covered_nm, 1),
        "distance_remaining_nm": round(remaining, 1), "progress_pct": round(100.0 * s.covered_nm / s.total_nm, 2),
        "off_route_nm": None if off_route is None else round(off_route, 1),
        "eta_at": None if remaining_h is None else sim_time + timedelta(hours=remaining_h),
        "eta_hours_remaining": None if remaining_h is None else round(remaining_h, 1),
        "planned_eta_hours": round(s.planned_eta_hours, 1), "delay_hours": round(delay_h, 1),
        "projected_total_cost_usd": round(projected, 2),
        "wind_kmh": round(s.wind_kmh, 1), "speed_factor": round(factor, 3), "storm_active": s.storm,
        "time_scale": s.time_scale,
    }