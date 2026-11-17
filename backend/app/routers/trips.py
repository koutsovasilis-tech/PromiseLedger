from fastapi import APIRouter, HTTPException

from app.schemas import TripPlanRequest
from app.services.trip_service import CHOKEPOINT_PASSAGES, NoRouteError, RoutingError, plan_trip_async

router = APIRouter(prefix="/trips", tags=["trips"])


@router.get("/chokepoints")
async def chokepoints():
    return {"data": sorted(CHOKEPOINT_PASSAGES)}


@router.post("/plan")
async def plan(req: TripPlanRequest):
    try:
        return await plan_trip_async(**req.model_dump())
    except (ValueError, NoRouteError) as e:  # bad input, or no sea route with those chokepoints closed
        raise HTTPException(422, str(e))
    except RoutingError as e:
        raise HTTPException(503, f"Routing unavailable: {e}")