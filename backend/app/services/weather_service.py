"""Open-Meteo wind along a route -> speed penalty and speed made good.

The route is cut into N equal segments; wind is read at the middle of each one (a single batched request).
Every segment gets its own speed factor, and the voyage-level factor is the distance-weighted harmonic mean:
    factor = D / sum(d_i / f_i)      =>      ETA = D / (speed * factor) = sum(d_i / (speed * f_i))
so using it for the whole voyage gives exactly the segment-by-segment ETA.

Limitation: Open-Meteo `current` is the wind *now*; it is not a forecast for the time the ship reaches each segment.
"""
import logging

import requests

from app.config import settings
from app.services.geo import sample_route

log = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"

# Wind penalty: calm up to 20 km/h, then 0.5% speed loss per extra km/h, capped at 25%.
WIND_CALM_KMH = 20.0
WIND_LOSS_PER_KMH = 0.005
MAX_WEATHER_SPEED_LOSS = 0.25


def weather_speed_factor(wind_speed_kmh: float) -> float:
    """Multiplier (0.75..1.0) applied to the speed through water to get the speed made good."""
    loss = min(max(0.0, wind_speed_kmh - WIND_CALM_KMH) * WIND_LOSS_PER_KMH, MAX_WEATHER_SPEED_LOSS)
    return 1.0 - loss


def speed_made_good(speed_knots: float, speed_factor: float) -> float:
    return speed_knots * speed_factor


def _calm() -> dict:
    return {"available": False, "wind_speed_kmh": None, "max_wind_speed_kmh": None, "speed_factor": 1.0,
            "speed_penalty_pct": 0.0, "samples": []}


def fetch_route_weather(coords: list[list[float]], distance_nm: float, n_samples: int | None = None) -> dict:
    """Wind along the route (km/h) and the resulting overall speed factor. Fails soft: on any error, calm seas."""
    n = n_samples or settings.weather_samples
    points = sample_route(coords, n)
    try:
        r = requests.get(OPEN_METEO_URL, timeout=settings.weather_timeout_s, params={
            "latitude": ",".join(f"{p[1]:.4f}" for p in points),
            "longitude": ",".join(f"{p[0]:.4f}" for p in points),
            "current": "wind_speed_10m",
        })
        r.raise_for_status()
        data = r.json()
        data = data if isinstance(data, list) else [data]  # one location -> object, several -> list
        if len(data) != n:
            raise ValueError(f"expected {n} locations, got {len(data)}")
        winds = [float(d["current"]["wind_speed_10m"]) for d in data]  # km/h
    except (requests.RequestException, KeyError, TypeError, ValueError) as e:
        log.warning("Open-Meteo unavailable, assuming no weather penalty: %s", e)
        return _calm()

    factors = [weather_speed_factor(w) for w in winds]
    seg_nm = distance_nm / n
    overall = distance_nm / sum(seg_nm / f for f in factors)
    return {
        "available": True,
        "wind_speed_kmh": round(sum(winds) / n, 1),
        "max_wind_speed_kmh": round(max(winds), 1),
        "speed_factor": round(overall, 3),
        "speed_penalty_pct": round((1 - overall) * 100, 1),
        "samples": [{"lon": round(p[0], 3), "lat": round(p[1], 3), "wind_speed_kmh": w, "speed_factor": round(f, 3)}
                    for p, w, f in zip(points, winds, factors)],
    }