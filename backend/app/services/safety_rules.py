"""Pure safety rules for a voyage in progress: overdue, AIS blackout, Dark Fleet suspicion, AIS anomalies.

No I/O and no `app.config` import (thresholds are passed in), like the `optimizer` package: testable on its own.
Times must be timezone-aware. Points are [lon, lat].

Rules, from most to least severe signal:
  * DARK_FLEET_SUSPECTED (critical): AIS silent beyond the blackout limit AND (silent for a very long time OR the
                          last known position was far off the planned route).
  * BLACKOUT (critical): AIS silent beyond the blackout limit.
  * OVERDUE: now > planned ETA + safety buffer (warning); beyond `severe_overdue_multiplier` x buffer (critical).
  * BEHIND_SCHEDULE (warning): still before ETA, but the ship is further back along the route than the plan
                          says it should be by more than the buffer (early warning for a future overdue).
  * AIS_ANOMALY (critical): two consecutive positions imply an impossible speed (position jump / spoofing).
"""
from dataclasses import dataclass, field
from datetime import datetime

from app.services.geo import haversine_nm, nearest_on_route

OK, WARNING, CRITICAL, ARRIVED = "ok", "warning", "critical", "arrived"

BEHIND_SCHEDULE, OVERDUE = "BEHIND_SCHEDULE", "OVERDUE"
BLACKOUT, DARK_FLEET, AIS_ANOMALY = "BLACKOUT", "DARK_FLEET_SUSPECTED", "AIS_ANOMALY"


@dataclass(frozen=True)
class Thresholds:
    eta_buffer_min_hours: float = 2.0
    eta_buffer_fraction: float = 0.10
    severe_overdue_multiplier: float = 2.0
    ais_blackout_minutes: float = 90.0
    dark_fleet_blackout_hours: float = 6.0
    route_deviation_nm: float = 50.0
    max_speed_jump_factor: float = 1.5
    arrival_radius_nm: float = 5.0


@dataclass(frozen=True)
class VoyageState:
    departed_at: datetime
    planned_eta: datetime
    route_coordinates: list[list[float]]
    distance_nm: float
    max_speed_knots: float
    last_position: list[float] | None = None      # last AIS fix [lon, lat]
    last_position_at: datetime | None = None


@dataclass(frozen=True)
class Finding:
    kind: str
    severity: str  # WARNING | CRITICAL
    message: str
    details: dict = field(default_factory=dict)


@dataclass(frozen=True)
class Evaluation:
    status: str  # OK | WARNING | CRITICAL | ARRIVED
    findings: list[Finding]
    metrics: dict


def _hours(delta) -> float:
    return delta.total_seconds() / 3600.0


def eta_buffer_hours(planned_duration_h: float, th: Thresholds) -> float:
    return max(th.eta_buffer_min_hours, th.eta_buffer_fraction * planned_duration_h)


def evaluate(state: VoyageState, now: datetime, th: Thresholds) -> Evaluation:
    duration_h = _hours(state.planned_eta - state.departed_at)
    if duration_h <= 0:
        raise ValueError("planned_eta must be after departed_at")
    buffer_h = eta_buffer_hours(duration_h, th)
    metrics: dict = {"planned_duration_h": round(duration_h, 1), "buffer_h": round(buffer_h, 1)}

    if now < state.departed_at:  # not under way yet
        return Evaluation(OK, [], metrics)

    # --- arrival: close enough to the destination => nothing to watch any more
    off_route = progress = None
    if state.last_position:
        if haversine_nm(state.last_position, state.route_coordinates[-1]) <= th.arrival_radius_nm:
            return Evaluation(ARRIVED, [], metrics)
        off_route, progress = nearest_on_route(state.last_position, state.route_coordinates)
        metrics.update(off_route_nm=round(off_route, 1), progress_nm=round(progress, 1),
                       remaining_nm=round(max(0.0, state.distance_nm - progress), 1))

    findings: list[Finding] = []

    # --- AIS blackout / Dark Fleet. A ship that never reported counts as silent since departure.
    last_seen = state.last_position_at or state.departed_at
    silence_min = _hours(now - last_seen) * 60.0
    metrics["silence_min"] = round(silence_min, 1)
    blackout = silence_min > th.ais_blackout_minutes
    if blackout:
        silence_h = silence_min / 60.0
        far_off_route = off_route is not None and off_route > th.route_deviation_nm
        details = {"silence_hours": round(silence_h, 1), "last_position": state.last_position,
                   "last_position_at": state.last_position_at.isoformat() if state.last_position_at else None,
                   "off_route_nm": None if off_route is None else round(off_route, 1)}
        if silence_h >= th.dark_fleet_blackout_hours or far_off_route:
            why = (f"last known position {off_route:.0f} NM off the planned route" if far_off_route
                   else f"no signal for {silence_h:.1f} h")
            findings.append(Finding(DARK_FLEET, CRITICAL,
                                    f"AIS lost for {silence_h:.1f} h, {why}: possible dark fleet activity.", details))
        else:
            findings.append(Finding(BLACKOUT, CRITICAL, f"AIS signal lost for {silence_h:.1f} h.", details))

    # --- overdue vs. ETA + safety buffer
    overdue_h = _hours(now - state.planned_eta)
    metrics["overdue_h"] = round(overdue_h, 1)
    if overdue_h > buffer_h:
        severe = overdue_h > buffer_h * th.severe_overdue_multiplier
        findings.append(Finding(
            OVERDUE, CRITICAL if severe else WARNING,
            f"{overdue_h:.1f} h past the planned ETA (safety buffer {buffer_h:.1f} h)"
            + (": severely overdue." if severe else "."),
            {"overdue_hours": round(overdue_h, 1), "buffer_hours": round(buffer_h, 1),
             "planned_eta": state.planned_eta.isoformat()}))
    elif progress is not None and not blackout:
        # --- still before ETA: compare actual progress along the route with where the plan says it should be
        planned_sog = state.distance_nm / duration_h
        expected_nm = state.distance_nm * min(1.0, _hours(now - state.departed_at) / duration_h)
        slip_h = (expected_nm - progress) / planned_sog
        metrics["slip_h"] = round(slip_h, 1)
        if slip_h > buffer_h:
            findings.append(Finding(
                BEHIND_SCHEDULE, WARNING,
                f"{slip_h:.1f} h behind schedule ({expected_nm - progress:.0f} NM behind the planned position).",
                {"slip_hours": round(slip_h, 1), "behind_nm": round(expected_nm - progress, 1)}))

    status = CRITICAL if any(f.severity == CRITICAL for f in findings) else WARNING if findings else OK
    return Evaluation(status, findings, metrics)


def check_position_jump(prev: list[float], prev_at: datetime, new: list[float], new_at: datetime,
                        max_speed_knots: float, th: Thresholds) -> Finding | None:
    """Implied speed between two consecutive fixes far above the vessel's limit => jump / possible spoofing."""
    dt_h = _hours(new_at - prev_at)
    if dt_h <= 0:
        raise ValueError("new position must be later than the previous one")
    dist = haversine_nm(prev, new)
    implied = dist / dt_h
    limit = max_speed_knots * th.max_speed_jump_factor
    if dist > 1.0 and implied > limit:  # ignore sub-mile GPS noise
        return Finding(AIS_ANOMALY, CRITICAL,
                       f"Position jumped {dist:.0f} NM in {dt_h * 60:.0f} min (implied {implied:.0f} kn, "
                       f"vessel max {max_speed_knots:.0f} kn): possible AIS spoofing.",
                       {"distance_nm": round(dist, 1), "implied_speed_knots": round(implied, 1),
                        "minutes": round(dt_h * 60, 1)})
    return None