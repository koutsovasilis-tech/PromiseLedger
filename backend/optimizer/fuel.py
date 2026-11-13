# Νόμος του κύβου: κατανάλωση (t/day) = k * V^3


def _positive(name: str, value: float) -> None:
    if not value > 0:
        raise ValueError(f"{name} must be > 0, got {value}")


def cube_law_k(max_speed_knots: float, tons_per_day_at_max: float) -> float:
    _positive("max_speed_knots", max_speed_knots)
    _positive("tons_per_day_at_max", tons_per_day_at_max)
    return tons_per_day_at_max / max_speed_knots ** 3


def tons_per_day(k: float, speed_knots: float) -> float:
    return k * speed_knots ** 3


def fuel_tons(k: float, speed_knots: float, distance_nm: float) -> float:
    _positive("speed_knots", speed_knots)
    _positive("distance_nm", distance_nm)
    # (k V^3) * (D / (24 V)) = k V^2 D / 24
    return k * speed_knots ** 2 * distance_nm / 24.0
