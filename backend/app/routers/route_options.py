from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.services.fuel_model import vessel_k
from optimizer import calculate_total_voyage_cost, carbon_cost, eu_ets_scope_factor, route_options

router = APIRouter(tags=["route-options"])

LABELS = {"eco": "Eco-friendly", "budget": "Budget", "fast": "Fast"}


class RouteOptionsRequest(BaseModel):
    vessel_id: int
    distance_nm: float = Field(gt=0)
    port_fee_usd: float = Field(0, ge=0)
    operating_cost_usd_per_hour: float | None = Field(None, ge=0)
    fuel_price_usd_per_ton: float | None = Field(None, gt=0)
    origin_in_eu: bool = True
    destination_in_eu: bool = True
    eua_price_per_ton: float | None = Field(None, ge=0)


@router.post("/route-options")
async def get_route_options(req: RouteOptionsRequest, session: AsyncSession = Depends(get_session)):
    vessel = (await session.execute(
        text("SELECT vessel_id, vessel_name, max_speed_knots, fuel_efficiency_rating FROM vessels WHERE vessel_id = :id"),
        {"id": req.vessel_id})).mappings().first()
    if vessel is None:
        raise HTTPException(404, "Vessel not found")
    if vessel["max_speed_knots"] is None:
        raise HTTPException(422, "Vessel has no max_speed_knots")

    v_max = float(vessel["max_speed_knots"])
    v_min = min(settings.min_speed_knots, v_max)
    k = vessel_k(v_max, vessel["fuel_efficiency_rating"])
    price = req.fuel_price_usd_per_ton or settings.fuel_price_usd_per_ton
    hourly = (settings.operating_cost_usd_per_hour if req.operating_cost_usd_per_hour is None
              else req.operating_cost_usd_per_hour)
    eua = settings.eua_price_per_ton if req.eua_price_per_ton is None else req.eua_price_per_ton
    scope = eu_ets_scope_factor(req.origin_in_eu, req.destination_in_eu)
    carbon_per_ton_fuel = carbon_cost(settings.co2_tons_per_ton_fuel, scope, eua)

    try:
        plans = route_options(req.distance_nm, k, v_min, v_max, price, hourly,
                              settings.eco_speed_fraction, carbon_per_ton_fuel)
    except ValueError as e:
        raise HTTPException(422, str(e))

    def totals(p):
        co2 = p.fuel_tons * settings.co2_tons_per_ton_fuel
        fuel_and_carbon = calculate_total_voyage_cost(p.fuel_tons, price, co2, scope_factor=scope,
                                                      eua_price_per_ton=eua)
        return co2, carbon_cost(co2, scope, eua), fuel_and_carbon + p.time_cost_usd + req.port_fee_usd

    fast = plans["fast"]
    fast_co2, _, fast_total = totals(fast)
    options = []
    for key in ("eco", "budget", "fast"):
        p = plans[key]
        co2, carbon, total = totals(p)
        options.append({
            "key": key,
            "label": LABELS[key],
            "speed_knots": round(p.speed_knots, 2),
            "hours": round(p.hours, 3),
            "fuel_tons": round(p.fuel_tons, 3),
            "co2_tons": round(co2, 3),
            "fuel_cost_usd": round(p.fuel_cost_usd, 2),
            "carbon_cost_usd": round(carbon, 2),
            "time_cost_usd": round(p.time_cost_usd, 2),
            "port_fee_usd": round(req.port_fee_usd, 2),
            "total_cost_usd": round(total, 2),
            "extra_hours_vs_fast": round(p.hours - fast.hours, 3),
            "co2_saved_vs_fast_tons": round(fast_co2 - co2, 3),
            "cost_saved_vs_fast_usd": round(fast_total - total, 2),
            "same_speed_as": "budget" if key == "eco" and abs(plans["eco"].speed_knots - plans["budget"].speed_knots) < 0.01 else None,
        })

    return {
        "vessel": {"vessel_id": vessel["vessel_id"], "name": vessel["vessel_name"], "max_speed_knots": v_max},
        "distance_nm": req.distance_nm,
        "options": options,
        "assumptions": {
            "fuel_price_usd_per_ton": price,
            "operating_cost_usd_per_hour": hourly,
            "co2_tons_per_ton_fuel": settings.co2_tons_per_ton_fuel,
            "ets_scope_factor": scope,
            "eua_price_per_ton": eua,
            "eco_speed_fraction_of_max": settings.eco_speed_fraction,
            "min_speed_knots": v_min,
            "fuel_constant_k": k,
        },
    }
