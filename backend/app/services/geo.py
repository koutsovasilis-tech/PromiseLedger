"""Pure geometry helpers (no I/O, no app imports). All points are [lon, lat]; distances in nautical miles."""
import math

EARTH_RADIUS_NM = 3440.065


def haversine_nm(a: list[float], b: list[float]) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_NM * math.asin(min(1.0, math.sqrt(h)))


def bearing_deg(a: list[float], b: list[float]) -> float:
    """Initial great-circle bearing from `a` to `b`, degrees clockwise from true north (0..360)."""
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    y = math.sin(lon2 - lon1) * math.cos(lat2)
    x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lon2 - lon1)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def cumulative_nm(coords: list[list[float]]) -> list[float]:
    """Distance from the start of the polyline to each vertex."""
    cum = [0.0]
    for a, b in zip(coords, coords[1:]):
        cum.append(cum[-1] + haversine_nm(a, b))
    return cum


def point_at_distance(coords: list[list[float]], cum: list[float], d: float) -> list[float]:
    """Position `d` NM along the polyline (linear interpolation inside a segment)."""
    if d <= 0:
        return list(coords[0])
    if d >= cum[-1]:
        return list(coords[-1])
    i = next(k for k in range(1, len(cum)) if cum[k] >= d)
    seg = cum[i] - cum[i - 1]
    t = 0.0 if seg == 0 else (d - cum[i - 1]) / seg
    a, b = coords[i - 1], coords[i]
    dlon = (b[0] - a[0] + 180) % 360 - 180  # shortest way across the antimeridian
    return [((a[0] + t * dlon + 180) % 360) - 180, a[1] + t * (b[1] - a[1])]


def sample_route(coords: list[list[float]], n: int) -> list[list[float]]:
    """`n` points at the middle of `n` equal-length segments of the route."""
    cum = cumulative_nm(coords)
    return [point_at_distance(coords, cum, (i + 0.5) / n * cum[-1]) for i in range(n)]


def nearest_on_route(point: list[float], coords: list[list[float]]) -> tuple[float, float]:
    """(cross-track distance from the route in NM, distance along the route to the nearest point in NM)."""
    cum = cumulative_nm(coords)
    cos_lat = math.cos(math.radians(point[1]))
    best = (float("inf"), 0.0)

    def local(p):  # flat local frame in NM around `point` (fine at corridor scale)
        return ((p[0] - point[0] + 180) % 360 - 180) * 60 * cos_lat, (p[1] - point[1]) * 60

    for i in range(len(coords) - 1):
        ax, ay = local(coords[i])
        bx, by = local(coords[i + 1])
        dx, dy = bx - ax, by - ay
        seg2 = dx * dx + dy * dy
        t = 0.0 if seg2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg2))
        dist = math.hypot(ax + t * dx, ay + t * dy)
        if dist < best[0]:
            best = (dist, cum[i] + t * (cum[i + 1] - cum[i]))
    return best