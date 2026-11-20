"""Maritime route planning + weather-adjusted ETA / fuel / CO2 estimation (wind comes from weather_service).

Conventions reused from the rest of the backend:
  * tunables come from `app.config.settings` (fuel price, min speed, hourly cost)
  * fuel physics comes from the pure `optimizer` package (cube law) via `vessel_k`
  * a service-specific exception (like `LLMError`) is raised; the router maps it to HTTP 503
  * invalid input raises `ValueError` (like the optimizer); the router maps it to HTTP 422

Coordinates are always [lon, lat] (GeoJSON / searoute order).
"""
import asyncio
import logging
import threading
import warnings
from datetime import datetime, timezone
from typing import Iterable

import searoute as sr

from app.config import settings
from app.schemas import MLFuelBenchmark
from app.services.fuel_model import vessel_k
from app.services.ml_prediction_service import get_ml_prediction_service
from app.services.weather_service import fetch_route_weather
from optimizer import CostParams, Voyage, optimize, tons_per_day

log = logging.getLogger(__name__)


class RoutingError(Exception):
    """searoute could not produce a route."""


class NoRouteError(RoutingError):
    """No sea route exists with the requested chokepoints closed (e.g. a Gulf port with Hormuz blocked)."""


# ---------- Constants ----------
# A blocked chokepoint is NOT modelled as a fixed waypoint (a single point forces zig-zags: the ship sails up
# to the canal, then doubles back). Instead the matching searoute "passages" are removed from the sea-lane graph
# and searoute re-routes on its own (e.g. Suez closed -> Gibraltar -> Cape of Good Hope -> Indian Ocean).
CHOKEPOINT_PASSAGES: dict[str, list[str]] = {
    "suez": ["suez"],
    "hormuz": ["ormuz"],  # note: Gulf ports become unreachable by sea while it is closed
    "bab_el_mandeb": ["babalmandab"],
    "gibraltar": ["gibraltar"],
    "panama": ["panama"],
    "bosporus": ["bosporus"],
}
ALWAYS_RESTRICTED = ["northwest"]  # searoute's default (Arctic passage); passing `restrictions` replaces it

# searoute keeps its graph and `restrictions` in module-level state, so calls must not interleave.
_SEAROUTE_LOCK = threading.Lock()

# Option speeds as a fraction of the vessel's max speed.
STANDARD_SPEED_FRACTION = 0.85
FASTEST_SPEED_FRACTION = 1.0  # full speed: the shortest ETA the vessel can make
ECO_SPEED_FRACTION = 0.65  # slow steaming

CO2_TONS_PER_FUEL_TON = 3.114  # IMO factor for HFO/VLSFO


# ---------- Routing ----------
def _validate_point(name: str, point: list[float]) -> None:
    if len(point) != 2 or not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
        raise ValueError(f"{name} must be [lon, lat] within [-180..180, -90..90], got {point}")


def _sea_route(origin: list[float], destination: list[float], restrictions: list[str]) -> tuple[float, list[list[float]]]:
    """Shortest sea path with the given searoute passages closed -> (distance in NM, coordinates)."""
    try:
        with _SEAROUTE_LOCK, warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            feature = sr.searoute(origin, destination, units="naut", append_orig_dest=True,
                                  restrictions=restrictions)
        distance = float(feature["properties"]["length"])
        coords = feature["geometry"]["coordinates"]
    except Exception as e:  # searoute raises assorted errors (networkx, KeyError, ...)
        raise RoutingError(f"searoute failed for {origin} -> {destination}: {e}") from e

    # With no path searoute does not raise: it warns and returns a straight line across land.
    if any("No path found" in str(w.message) for w in caught):
        raise NoRouteError(f"No sea route from {origin} to {destination} with {restrictions} closed")
    if distance <= 0:
        raise RoutingError("Route has zero length (origin and destination are the same sea node)")
    return distance, coords


def _normalize(name: str) -> str:
    return name.strip().lower().replace("-", "_").replace(" ", "_")


def calculate_route(origin: list[float], destination: list[float],
                    active_blockages: Iterable[str] | None = None) -> dict:
    """Shortest sea route that avoids every blocked chokepoint.

    `detour_active` is True only when the blockage actually changes the route (closing Suez does not affect
    Piraeus -> Rotterdam). `extra_distance_nm` is the cost of the detour versus the unrestricted route.
    """
    _validate_point("origin", origin)
    _validate_point("destination", destination)

    blocked = sorted({_normalize(b) for b in (active_blockages or [])})
    unknown = [b for b in blocked if b not in CHOKEPOINT_PASSAGES]
    if unknown:
        raise ValueError(f"Unknown chokepoint(s): {unknown}. Known: {sorted(CHOKEPOINT_PASSAGES)}")

    closed = ALWAYS_RESTRICTED + [p for b in blocked for p in CHOKEPOINT_PASSAGES[b]]
    distance_nm, coords = _sea_route(origin, destination, closed)

    baseline_nm = distance_nm
    if blocked:
        baseline_nm, _ = _sea_route(origin, destination, ALWAYS_RESTRICTED)

    extra = max(0.0, distance_nm - baseline_nm)
    return {
        "distance_nm": round(distance_nm, 1),
        "detour_active": extra > 0.5,
        "baseline_distance_nm": round(baseline_nm, 1),
        "extra_distance_nm": round(extra, 1),
        "blocked_chokepoints": blocked,
        "route_coordinates": coords,
    }


# ---------- Operational options ----------
def _option(name: str, speed_knots: float, k: float, distance_nm: float, speed_factor: float,
            fuel_price: float, time_cost_per_hour: float) -> dict:
    """The engine runs at `speed_knots`; weather only reduces the speed actually made good,
    so the same power is burnt for longer (more fuel, later ETA)."""
    effective_speed = speed_knots * speed_factor
    eta_hours = distance_nm / effective_speed
    fuel_tons = tons_per_day(k, speed_knots) * eta_hours / 24.0
    fuel_cost = fuel_tons * fuel_price
    time_cost = eta_hours * time_cost_per_hour
    return {
        "name": name,
        "speed_knots": round(speed_knots, 2),
        "effective_speed_knots": round(effective_speed, 2),
        "eta_hours": round(eta_hours, 1),
        "fuel_tons": round(fuel_tons, 1),
        "fuel_cost_usd": round(fuel_cost, 2),
        "co2_emissions_tons": round(fuel_tons * CO2_TONS_PER_FUEL_TON, 1),
        "total_cost_usd": round(fuel_cost + time_cost, 2),  # fuel + time-related cost
    }


def _ml_fuel_benchmark(distance_nm: float, weather: dict, ship_type: str | None, fuel_type: str | None) -> dict:
    """One benchmark per route (the model has no speed input). Never raises: any problem becomes a status."""
    try:
        leg = {"distance_nm": distance_nm, "ship_type": ship_type, "fuel_type": fuel_type,
               "date": datetime.now(timezone.utc)}  # month of the voyage; the planner has no departure date yet
        return MLFuelBenchmark(**get_ml_prediction_service().predict_leg(leg, weather)).model_dump()
    except Exception as e:  # noqa: BLE001 - the benchmark must never break trip planning
        log.exception("ML fuel benchmark failed")
        return MLFuelBenchmark(status="inference_failed", message=f"Benchmark unavailable: {e}").model_dump()


def plan_trip(origin: list[float], destination: list[float],
              active_blockages: Iterable[str] | None = None,
              max_speed_knots: float = 20.0,
              fuel_efficiency_rating: int | None = None,
              fuel_price_usd_per_ton: float | None = None,
              time_cost_usd_per_hour: float | None = None,
              ship_type: str | None = None,
              fuel_type: str | None = None) -> dict:
    """Route + weather-adjusted STANDARD / FASTEST / ECO / BUDGET options (blocking: does network I/O).

    ETA and fuel of every option come from the cube-law model only. `ml_fuel_benchmark` is an extra,
    informational field (XGBoost, no speed input): it is computed once per route and never changes the options.
    """
    route = calculate_route(origin, destination, active_blockages)
    distance_nm = route["distance_nm"]
    coords = route["route_coordinates"]

    weather = fetch_route_weather(coords, distance_nm)  # wind sampled along the whole route
    factor = weather["speed_factor"]  # voyage-level speed made good / speed through water

    price = fuel_price_usd_per_ton if fuel_price_usd_per_ton is not None else settings.fuel_price_usd_per_ton
    hourly = time_cost_usd_per_hour if time_cost_usd_per_hour is not None else settings.wait_cost_usd_per_hour
    k = vessel_k(max_speed_knots, fuel_efficiency_rating)  # raises ValueError if max speed <= 0
    v_min = min(settings.min_speed_knots, max_speed_knots)

    # BUDGET: speed minimising fuel + time cost. Reuses the optimizer with no berth window
    # (available_in_hours=0): every hour counts as a cost at `hourly`, so it picks the cube-law optimum.
    budget_speed = optimize(
        Voyage(distance_nm=distance_nm, available_in_hours=0.0, v_min=v_min, v_max=max_speed_knots, k=k),
        CostParams(fuel_price_usd_per_ton=price, wait_cost_usd_per_hour=0.0, late_cost_usd_per_hour=hourly),
        baseline_speed_knots=max_speed_knots,
    ).best.speed_knots

    specs = [
        ("STANDARD", STANDARD_SPEED_FRACTION * max_speed_knots),
        ("FASTEST", FASTEST_SPEED_FRACTION * max_speed_knots),
        ("ECO-FRIENDLY", max(v_min, ECO_SPEED_FRACTION * max_speed_knots)),
        ("BUDGET-OPTIMIZED", budget_speed),
    ]
    return {
        "distance_nm": distance_nm,
        "ml_fuel_benchmark": _ml_fuel_benchmark(distance_nm, weather, ship_type, fuel_type),
        "detour_active": route["detour_active"],
        "baseline_distance_nm": route["baseline_distance_nm"],
        "extra_distance_nm": route["extra_distance_nm"],
        "blocked_chokepoints": route["blocked_chokepoints"],
        "route_coordinates": coords,
        "weather": weather,
        "options": [_option(n, v, k, distance_nm, factor, price, hourly) for n, v in specs],
    }


async def plan_trip_async(*args, **kwargs) -> dict:
    """Async entry point for FastAPI routers: keeps the blocking searoute / Open-Meteo calls off the event loop."""
    return await asyncio.to_thread(plan_trip, *args, **kwargs)