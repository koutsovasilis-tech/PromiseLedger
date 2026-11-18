from datetime import datetime, timedelta, timezone

import pytest

from app.services.safety_rules import (AIS_ANOMALY, ARRIVED, BEHIND_SCHEDULE, BLACKOUT, CRITICAL, DARK_FLEET, OK,
                                       OVERDUE, WARNING, Thresholds, VoyageState, check_position_jump, evaluate)

T0 = datetime(2026, 11, 1, tzinfo=timezone.utc)
ROUTE = [[0, 0], [10, 0], [20, 0]]  # ~1200 NM, planned 60 h => 20 kn over ground; buffer = max(2, 6) = 6 h
TH = Thresholds()


def state(**kw):
    return VoyageState(T0, T0 + timedelta(hours=60), ROUTE, 1200.0, 20.0, **kw)


def kinds(ev):
    return [(f.kind, f.severity) for f in ev.findings]


def at(hours):
    return T0 + timedelta(hours=hours)


def test_on_schedule_is_ok():
    ev = evaluate(state(last_position=[10, 0], last_position_at=at(30)), at(30), TH)
    assert ev.status == OK and ev.findings == []


def test_not_departed_yet_is_ok():
    assert evaluate(state(), T0 - timedelta(hours=1), TH).status == OK


def test_arrival_stops_monitoring():
    ev = evaluate(state(last_position=[20, 0], last_position_at=at(80)), at(80), TH)
    assert ev.status == ARRIVED and ev.findings == []


def test_behind_schedule_warning_before_eta():
    ev = evaluate(state(last_position=[5, 0], last_position_at=at(40)), at(40), TH)
    assert kinds(ev) == [(BEHIND_SCHEDULE, WARNING)]


def test_overdue_within_buffer_is_silent_then_warning_then_critical():
    s = state(last_position=[19, 0])
    assert evaluate(VoyageState(**{**s.__dict__, "last_position_at": at(65)}), at(65), TH).findings == []  # 5 h < buffer 6 h
    w = evaluate(VoyageState(**{**s.__dict__, "last_position_at": at(70)}), at(70), TH)   # 10 h > 6 h
    assert kinds(w) == [(OVERDUE, WARNING)]
    c = evaluate(VoyageState(**{**s.__dict__, "last_position_at": at(80)}), at(80), TH)   # 20 h > 2 x 6 h
    assert kinds(c) == [(OVERDUE, CRITICAL)]


def test_blackout_is_critical():
    ev = evaluate(state(last_position=[10, 0], last_position_at=at(30)), at(33), TH)  # 3 h silence > 90 min
    assert kinds(ev) == [(BLACKOUT, CRITICAL)] and ev.status == CRITICAL


def test_long_silence_is_dark_fleet():
    ev = evaluate(state(last_position=[10, 0], last_position_at=at(30)), at(37), TH)  # 7 h >= 6 h
    assert kinds(ev) == [(DARK_FLEET, CRITICAL)]


def test_blackout_far_off_route_is_dark_fleet():
    ev = evaluate(state(last_position=[10, 3], last_position_at=at(30)), at(32), TH)  # 2 h silent, ~180 NM off route
    assert kinds(ev) == [(DARK_FLEET, CRITICAL)]


def test_never_reported_counts_as_silent_since_departure():
    ev = evaluate(state(), at(2), TH)
    assert kinds(ev) == [(BLACKOUT, CRITICAL)]


def test_naive_behind_schedule_not_reported_during_blackout():
    ev = evaluate(state(last_position=[5, 0], last_position_at=at(30)), at(40), TH)
    assert BEHIND_SCHEDULE not in [f.kind for f in ev.findings]


def test_invalid_eta_rejected():
    with pytest.raises(ValueError):
        evaluate(VoyageState(T0, T0, ROUTE, 1200.0, 20.0), T0, TH)


def test_position_jump_detected():
    f = check_position_jump([0, 0], at(0), [10, 0], at(0.5), 20.0, TH)  # 600 NM in 30 min
    assert f and f.kind == AIS_ANOMALY and f.severity == CRITICAL


def test_normal_movement_and_gps_noise_ignored():
    assert check_position_jump([0, 0], at(0), [0.3, 0], at(1), 20.0, TH) is None   # 18 NM in 1 h
    assert check_position_jump([0, 0], at(0), [0.005, 0], at(0.001), 20.0, TH) is None  # <1 NM noise


def test_out_of_order_fix_rejected():
    with pytest.raises(ValueError):
        check_position_jump([0, 0], at(1), [1, 0], at(1), 20.0, TH)