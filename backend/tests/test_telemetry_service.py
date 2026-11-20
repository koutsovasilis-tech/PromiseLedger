import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.schemas import TelemetryControl, TelemetrySessionCreate, WindSample
from app.services import telemetry_service as t

# ~600 NM east along the equator, two vertices
ROUTE = [[0.0, 0.0], [5.0, 0.0], [10.0, 0.0]]


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    t._sessions.clear()
    monkeypatch.setattr(settings, "telemetry_feed_url", "")
    yield
    t._sessions.clear()


def make(**kw):
    kw.setdefault("route_coordinates", ROUTE)
    kw.setdefault("speed_knots", 20.0)
    kw.setdefault("time_scale", 3600.0)
    return TelemetrySessionCreate(**kw)


def run(coro):
    return asyncio.run(coro)


def test_session_starts_at_origin():
    snap = t.create_session(make(), now=0.0)
    assert snap["position"] == [0.0, 0.0]
    assert snap["progress_pct"] == 0 and snap["status"] == "ON_COURSE"
    assert 85 < snap["heading_deg"] < 95  # due east
    assert abs(snap["total_distance_nm"] - 600) < 2


def test_ship_moves_along_route_and_burns_fuel():
    sid = t.create_session(make(), now=0.0)["session_id"]
    snap = run(t.read_session(sid, now=2.5))  # 2.5 real s * 3600 = 2.5 h at ~20 kn
    assert 45 < snap["distance_covered_nm"] < 55
    assert snap["position"][0] > 0.7 and abs(snap["position"][1]) < 1e-6   # [lon, lat] order
    assert snap["fuel_used_tons"] > 0 and snap["eta_hours_remaining"] > 20
    assert snap["distance_covered_nm"] + snap["distance_remaining_nm"] == pytest.approx(snap["total_distance_nm"], abs=0.2)


def test_tick_is_capped_so_a_paused_ui_does_not_teleport():
    sid = t.create_session(make(), now=0.0)["session_id"]
    snap = run(t.read_session(sid, now=600.0))  # ten real minutes of silence
    assert snap["distance_covered_nm"] < 20 * settings.telemetry_max_tick_s * 1.01


def test_resume_rebases_the_clock():
    sid = t.create_session(make(), now=0.0)["session_id"]
    run(t.read_session(sid, now=2.0))
    before = t._sessions[sid].covered_nm
    t.control_session(sid, TelemetryControl(), now=300.0)          # UI was paused for 5 minutes, then resumes
    snap = run(t.read_session(sid, now=302.5))
    assert snap["distance_covered_nm"] - before < 20 * 2.5 * 1.01   # only the 2.5 s since the resume are simulated


def test_storm_slows_the_ship_and_delays_eta():
    sid = t.create_session(make(), now=0.0)["session_id"]
    calm = run(t.read_session(sid, now=1.0))
    t.control_session(sid, TelemetryControl(storm=True), now=1.0)
    for i in range(2, 8):  # wind ramps up over a few polls
        snap = run(t.read_session(sid, now=float(i)))
    assert snap["storm_active"] and snap["wind_kmh"] > 60
    assert snap["sog_knots"] < calm["sog_knots"] and snap["status"] == "WEATHER_DELAY"
    assert snap["delay_hours"] > 0
    t.control_session(sid, TelemetryControl(storm=False), now=8.0)


def test_arrival_stops_the_simulation():
    sid = t.create_session(make(time_scale=100000), now=0.0)["session_id"]
    snap = run(t.read_session(sid, now=5.0))
    assert snap["status"] == "ARRIVED" and snap["progress_pct"] == 100
    assert snap["position"] == [10.0, 0.0] and snap["sog_knots"] == 0 and snap["fuel_burn_tons_per_day"] == 0
    again = run(t.read_session(sid, now=10.0))
    assert again["fuel_used_tons"] == snap["fuel_used_tons"]
    restarted = t.control_session(sid, TelemetryControl(restart=True), now=11.0)
    assert restarted["progress_pct"] == 0 and restarted["status"] == "ON_COURSE"


def test_wind_is_interpolated_from_plan_samples():
    snap = t.create_session(make(weather_samples=[WindSample(lon=0, lat=0, wind_speed_kmh=45)]), now=0.0)
    assert snap["wind_kmh"] == pytest.approx(45, abs=0.1) and snap["speed_factor"] < 0.9


def test_validation_and_unknown_session():
    with pytest.raises(ValueError):
        t.create_session(make(route_coordinates=[[0, 0], [200, 0]]))
    with pytest.raises(ValueError):
        t.create_session(make(route_coordinates=[[1, 1], [1, 1]]))
    with pytest.raises(LookupError):
        run(t.read_session("nope"))


def test_session_cap_evicts_the_oldest(monkeypatch):
    monkeypatch.setattr(settings, "telemetry_max_sessions", 2)
    ids = [t.create_session(make(), now=float(i))["session_id"] for i in range(3)]
    assert ids[0] not in t._sessions and ids[2] in t._sessions


def test_normalize_feed_fix_aliases():
    fix = t.normalize_feed_fix({"data": {"latitude": "37.9", "lng": 23.6, "speed": 14.2, "course": 270}})
    assert fix["lat"] == 37.9 and fix["lon"] == 23.6 and fix["sog_knots"] == 14.2 and fix["cog_deg"] == 270
    with pytest.raises(ValueError):
        t.normalize_feed_fix({"lat": 95, "lon": 0})
    with pytest.raises(ValueError):
        t.normalize_feed_fix({"foo": 1})


def test_real_feed_is_used_when_configured_and_falls_back_on_error(monkeypatch):
    monkeypatch.setattr(settings, "telemetry_feed_url", "https://feed.example/{id}")
    sid = t.create_session(make(feed_id="239000000"), now=0.0)["session_id"]

    async def good(_s):
        return {"lon": 4.0, "lat": 0.2, "sog_knots": 15.0, "cog_deg": 91.0, "timestamp": None}

    monkeypatch.setattr(t, "_fetch_feed_fix", good)
    snap = run(t.read_session(sid, now=1.0))
    assert snap["source"] == "feed" and snap["position"] == [4.0, 0.2] and snap["heading_deg"] == 91.0
    assert snap["sog_knots"] == 15.0 and 10 < snap["off_route_nm"] < 14 and 235 < snap["distance_covered_nm"] < 245

    async def bad(_s):
        raise httpx.ConnectError("feed down")

    monkeypatch.setattr(t, "_fetch_feed_fix", bad)
    snap = run(t.read_session(sid, now=2.0))
    assert snap["source"] == "simulation" and "ConnectError" in snap["feed_error"]


def test_http_endpoints_round_trip():
    from app.main import app
    body = {"route_coordinates": ROUTE, "speed_knots": 18, "weather_samples": [{"lon": 5, "lat": 0, "wind_speed_kmh": 20}]}
    with TestClient(app) as c:  # note: lifespan tries the DB and logs a warning if it is down; telemetry does not need it
        r = c.post("/monitoring/telemetry/sessions", json=body)
        assert r.status_code == 201, r.text
        sid = r.json()["session_id"]
        assert c.get(f"/monitoring/telemetry/sessions/{sid}").json()["position"][0] >= 0
        assert c.post(f"/monitoring/telemetry/sessions/{sid}/control", json={"storm": True}).json()["storm_active"] is True
        assert c.delete(f"/monitoring/telemetry/sessions/{sid}").status_code == 204
        assert c.get(f"/monitoring/telemetry/sessions/{sid}").status_code == 404
        assert c.post("/monitoring/telemetry/sessions", json={**body, "route_coordinates": [[0, 0], [999, 0]]}).status_code == 422
