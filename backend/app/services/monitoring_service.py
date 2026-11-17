"""Voyage safety monitoring: persistence, periodic evaluation and Pushover alerting.

Flow: register_voyage() plans the trip with trip_service (route + weather-adjusted ETA) and stores it ->
record_position() ingests AIS fixes -> run_monitor_cycle() (every `monitor_interval_s` in the background, or on
demand) evaluates every active voyage with the pure rules in safety_rules and sends the alerts.

Alert policy: critical (blackout, dark fleet, AIS anomaly, severe overdue) -> Pushover emergency (priority 2 +
siren, repeats until acknowledged); warning (overdue, behind schedule) -> priority 1. The same alert kind is not
re-sent inside `alert_cooldown_minutes`, unless it escalates or the previous delivery failed.
"""
import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import SessionLocal, engine
from app.services import pushover_service as pushover
from app.services.safety_rules import (ARRIVED, CRITICAL, WARNING, Evaluation, Finding, Thresholds, VoyageState,
                                       check_position_jump, evaluate)
from app.services.trip_service import plan_trip_async

log = logging.getLogger(__name__)

DDL = [
    """CREATE TABLE IF NOT EXISTS monitored_voyages (
        voyage_id SERIAL PRIMARY KEY,
        vessel_id INT NOT NULL REFERENCES vessels(vessel_id) ON DELETE CASCADE,
        origin JSONB NOT NULL,
        destination JSONB NOT NULL,
        option_name VARCHAR(30) NOT NULL,
        distance_nm NUMERIC(10,1) NOT NULL,
        route_coordinates JSONB NOT NULL,
        departed_at TIMESTAMPTZ NOT NULL,
        planned_eta TIMESTAMPTZ NOT NULL,
        last_lon DOUBLE PRECISION,
        last_lat DOUBLE PRECISION,
        last_position_at TIMESTAMPTZ,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS voyage_alerts (
        alert_id SERIAL PRIMARY KEY,
        voyage_id INT NOT NULL REFERENCES monitored_voyages(voyage_id) ON DELETE CASCADE,
        kind VARCHAR(30) NOT NULL,
        severity VARCHAR(10) NOT NULL,
        message TEXT NOT NULL,
        details JSONB,
        notified BOOLEAN NOT NULL DEFAULT FALSE,
        notification_receipt VARCHAR(64),
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )""",
    "CREATE INDEX IF NOT EXISTS idx_voyage_alerts_voyage_kind ON voyage_alerts (voyage_id, kind, created_at)",
]

_SEVERITY_RANK = {WARNING: 1, CRITICAL: 2}
_cycle_lock = asyncio.Lock()  # the background loop and POST /monitoring/check must not run at the same time

_VOYAGE_SELECT = """SELECT v.*, ve.vessel_name, ve.max_speed_knots
                    FROM monitored_voyages v JOIN vessels ve ON ve.vessel_id = v.vessel_id"""


# ---------- helpers ----------
def thresholds() -> Thresholds:
    return Thresholds(
        eta_buffer_min_hours=settings.eta_buffer_min_hours, eta_buffer_fraction=settings.eta_buffer_fraction,
        severe_overdue_multiplier=settings.severe_overdue_multiplier,
        ais_blackout_minutes=settings.ais_blackout_minutes, dark_fleet_blackout_hours=settings.dark_fleet_blackout_hours,
        route_deviation_nm=settings.route_deviation_nm, max_speed_jump_factor=settings.max_speed_jump_factor,
        arrival_radius_nm=settings.arrival_radius_nm)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # naive client timestamps are taken as UTC


def _loads(v):
    return json.loads(v) if isinstance(v, str) else v  # asyncpg returns jsonb as str through text() queries


def _state(row) -> VoyageState:
    has_pos = row["last_lon"] is not None and row["last_lat"] is not None
    return VoyageState(
        departed_at=row["departed_at"], planned_eta=row["planned_eta"],
        route_coordinates=_loads(row["route_coordinates"]), distance_nm=float(row["distance_nm"]),
        max_speed_knots=float(row["max_speed_knots"] or 20.0),
        last_position=[row["last_lon"], row["last_lat"]] if has_pos else None,
        last_position_at=row["last_position_at"])


def _finding_dict(f: Finding) -> dict:
    return {"kind": f.kind, "severity": f.severity, "message": f.message, "details": f.details}


def _evaluation_dict(ev: Evaluation) -> dict:
    return {"status": ev.status, "findings": [_finding_dict(f) for f in ev.findings], "metrics": ev.metrics}


async def _get_voyage(session: AsyncSession, voyage_id: int):
    row = (await session.execute(text(_VOYAGE_SELECT + " WHERE v.voyage_id = :id"), {"id": voyage_id})).mappings().first()
    if row is None:
        raise LookupError(f"Voyage {voyage_id} not found")
    return row


async def ensure_schema() -> None:
    async with engine.begin() as conn:
        for stmt in DDL:
            await conn.execute(text(stmt))


# ---------- registration / ingestion ----------
async def register_voyage(session: AsyncSession, vessel_id: int, origin: list[float], destination: list[float],
                          active_blockages: list[str], option: str, departed_at: datetime | None) -> dict:
    """Plan the trip (route + weather-adjusted ETA of the chosen option) and start monitoring it."""
    vessel = (await session.execute(text(
        "SELECT vessel_id, vessel_name, max_speed_knots, fuel_efficiency_rating FROM vessels WHERE vessel_id = :id"),
        {"id": vessel_id})).mappings().first()
    if vessel is None:
        raise LookupError(f"Vessel {vessel_id} not found")

    plan = await plan_trip_async(origin, destination, active_blockages,
                                 max_speed_knots=float(vessel["max_speed_knots"] or 20.0),
                                 fuel_efficiency_rating=vessel["fuel_efficiency_rating"])
    chosen = next((o for o in plan["options"] if o["name"] == option), None)
    if chosen is None:
        raise ValueError(f"Unknown option {option!r}. Known: {[o['name'] for o in plan['options']]}")

    departed = _aware(departed_at) if departed_at else _now()
    eta = departed + timedelta(hours=chosen["eta_hours"])
    voyage_id = (await session.execute(text(
        """INSERT INTO monitored_voyages (vessel_id, origin, destination, option_name, distance_nm,
                                          route_coordinates, departed_at, planned_eta)
           VALUES (:vid, CAST(:o AS jsonb), CAST(:d AS jsonb), :opt, :dist, CAST(:rc AS jsonb), :dep, :eta)
           RETURNING voyage_id"""),
        {"vid": vessel_id, "o": json.dumps(origin), "d": json.dumps(destination), "opt": option,
         "dist": plan["distance_nm"], "rc": json.dumps(plan["route_coordinates"]), "dep": departed, "eta": eta}
    )).scalar_one()
    await session.commit()
    return {"voyage_id": voyage_id, "vessel_id": vessel_id, "vessel_name": vessel["vessel_name"], "option": option,
            "departed_at": departed, "planned_eta": eta, "distance_nm": plan["distance_nm"],
            "detour_active": plan["detour_active"], "weather": plan["weather"], "plan_option": chosen}


async def record_position(session: AsyncSession, voyage_id: int, lon: float, lat: float,
                          at: datetime | None = None) -> dict:
    """Store an AIS fix, flag impossible jumps, then evaluate the voyage right away."""
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError(f"position must be lon -180..180, lat -90..90, got [{lon}, {lat}]")
    row = await _get_voyage(session, voyage_id)
    if row["status"] != "active":
        raise ValueError(f"Voyage {voyage_id} is {row['status']}, not active")
    now = _now()
    at = _aware(at) if at else now
    if at > now + timedelta(minutes=5):
        raise ValueError("position timestamp is in the future")
    prev_at = row["last_position_at"]
    if prev_at is not None and at <= prev_at:
        raise ValueError("position is not newer than the last stored one")

    anomaly = None
    if prev_at is not None and row["last_lon"] is not None:
        anomaly = check_position_jump([row["last_lon"], row["last_lat"]], prev_at, [lon, lat], at,
                                      float(row["max_speed_knots"] or 20.0), thresholds())
    await session.execute(text(
        "UPDATE monitored_voyages SET last_lon = :lon, last_lat = :lat, last_position_at = :at WHERE voyage_id = :id"),
        {"lon": lon, "lat": lat, "at": at, "id": voyage_id})
    await session.commit()

    alerts = [await _dispatch(session, row, anomaly)] if anomaly else []
    result = await check_voyage(session, await _get_voyage(session, voyage_id), now)
    result["alerts"] = alerts + result["alerts"]
    return result


# ---------- evaluation / alerting ----------
async def _dispatch(session: AsyncSession, voyage, finding: Finding) -> dict:
    """Persist the alert and send it via Pushover, with de-duplication (see module docstring)."""
    cutoff = _now() - timedelta(minutes=settings.alert_cooldown_minutes)
    last = (await session.execute(text(
        """SELECT alert_id, severity, notified FROM voyage_alerts
           WHERE voyage_id = :v AND kind = :k AND created_at > :cutoff ORDER BY alert_id DESC LIMIT 1"""),
        {"v": voyage["voyage_id"], "k": finding.kind, "cutoff": cutoff})).mappings().first()

    escalated = last is not None and _SEVERITY_RANK[finding.severity] > _SEVERITY_RANK[last["severity"]]
    if last is not None and not escalated:
        if last["notified"]:
            return {"kind": finding.kind, "severity": finding.severity, "skipped": "cooldown"}
        alert_id = last["alert_id"]  # previous delivery failed: retry on the same row
    else:
        alert_id = (await session.execute(text(
            """INSERT INTO voyage_alerts (voyage_id, kind, severity, message, details)
               VALUES (:v, :k, :s, :m, CAST(:d AS jsonb)) RETURNING alert_id"""),
            {"v": voyage["voyage_id"], "k": finding.kind, "s": finding.severity, "m": finding.message,
             "d": json.dumps(finding.details, default=str)})).scalar_one()
        await session.commit()

    title = f"[{finding.severity.upper()}] {voyage['vessel_name']}: {finding.kind}"
    message = f"{finding.message}\nVoyage #{voyage['voyage_id']}, planned ETA {voyage['planned_eta']:%Y-%m-%d %H:%M} UTC."
    try:
        if finding.severity == CRITICAL:
            result = await pushover.send_emergency(title, message)   # priority 2 + siren
        else:
            result = await pushover.send_alert(title, message, priority=pushover.PRIORITY_HIGH)
    except pushover.NotificationError as e:
        log.error("Alert #%s could not be delivered: %s", alert_id, e)
        result = {"sent": False, "reason": str(e)}

    if result["sent"]:
        await session.execute(text(
            "UPDATE voyage_alerts SET notified = TRUE, notification_receipt = :r WHERE alert_id = :id"),
            {"r": result.get("receipt"), "id": alert_id})
        await session.commit()
    return {"alert_id": alert_id, "kind": finding.kind, "severity": finding.severity, **result}


async def check_voyage(session: AsyncSession, voyage, now: datetime | None = None) -> dict:
    """Evaluate one voyage and send alerts for what it finds."""
    now = now or _now()
    ev = evaluate(_state(voyage), now, thresholds())
    if ev.status == ARRIVED:
        await session.execute(text("UPDATE monitored_voyages SET status = 'arrived' WHERE voyage_id = :id"),
                              {"id": voyage["voyage_id"]})
        await session.commit()
    alerts = [await _dispatch(session, voyage, f) for f in ev.findings]
    return {"voyage_id": voyage["voyage_id"], "vessel_name": voyage["vessel_name"], **_evaluation_dict(ev),
            "alerts": alerts}


async def run_monitor_cycle(session: AsyncSession) -> dict:
    async with _cycle_lock:
        rows = (await session.execute(text(_VOYAGE_SELECT + " WHERE v.status = 'active' ORDER BY v.voyage_id"))
                ).mappings().all()
        results = [await check_voyage(session, r) for r in rows]
    sent = sum(1 for r in results for a in r["alerts"] if a.get("sent"))
    return {"checked": len(results), "alerts_sent": sent, "voyages": results}


async def monitor_loop() -> None:
    """Background task started from the app lifespan."""
    log.info("Safety monitor started (every %.0fs)", settings.monitor_interval_s)
    schema_ready = False
    while True:
        try:
            if not schema_ready:  # the DB may have been down at startup
                await ensure_schema()
                schema_ready = True
            async with SessionLocal() as session:
                await run_monitor_cycle(session)
        except asyncio.CancelledError:
            raise
        except Exception:  # a DB hiccup must never kill the monitor
            log.exception("Monitor cycle failed")
        await asyncio.sleep(settings.monitor_interval_s)


# ---------- read models ----------
async def list_voyages(session: AsyncSession, status: str | None = None) -> list[dict]:
    q = _VOYAGE_SELECT + " WHERE (CAST(:s AS varchar) IS NULL OR v.status = CAST(:s AS varchar)) ORDER BY v.voyage_id DESC"
    rows = (await session.execute(text(q), {"s": status})).mappings().all()
    now, th = _now(), thresholds()
    out = []
    for r in rows:
        item = {k: r[k] for k in ("voyage_id", "vessel_id", "vessel_name", "option_name", "distance_nm", "departed_at",
                                  "planned_eta", "last_lon", "last_lat", "last_position_at", "status")}
        if r["status"] == "active":  # live status, computed without sending anything
            item["evaluation"] = _evaluation_dict(evaluate(_state(r), now, th))
        out.append(item)
    return out


async def list_alerts(session: AsyncSession, voyage_id: int | None = None, limit: int = 100) -> list[dict]:
    rows = await session.execute(text(
        """SELECT * FROM voyage_alerts WHERE (CAST(:v AS int) IS NULL OR voyage_id = CAST(:v AS int))
           ORDER BY alert_id DESC LIMIT :lim"""), {"v": voyage_id, "lim": limit})
    return [dict(r) for r in rows.mappings()]