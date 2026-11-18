from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas import PositionReport, VoyageCreate
from app.services import monitoring_service as svc
from app.services import pushover_service as pushover
from app.services.trip_service import NoRouteError, RoutingError

router = APIRouter(prefix="/monitoring", tags=["monitoring"])


@router.post("/voyages", status_code=201)
async def register_voyage(req: VoyageCreate, session: AsyncSession = Depends(get_session)):
    try:
        return await svc.register_voyage(session, req.vessel_id, req.origin, req.destination,
                                         req.active_blockages, req.option, req.departed_at)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except (ValueError, NoRouteError) as e:
        raise HTTPException(422, str(e))
    except RoutingError as e:
        raise HTTPException(503, f"Routing unavailable: {e}")


@router.get("/voyages")
async def list_voyages(status: str | None = None, session: AsyncSession = Depends(get_session)):
    return await svc.list_voyages(session, status)


@router.post("/voyages/{voyage_id}/position")
async def report_position(voyage_id: int, body: PositionReport, session: AsyncSession = Depends(get_session)):
    try:
        return await svc.record_position(session, voyage_id, body.lon, body.lat, body.timestamp)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.post("/check")
async def run_check(session: AsyncSession = Depends(get_session)):
    """Run one monitoring cycle now (the background loop does the same every MONITOR_INTERVAL_S)."""
    return await svc.run_monitor_cycle(session)


@router.get("/alerts")
async def list_alerts(voyage_id: int | None = None, limit: int = 100, session: AsyncSession = Depends(get_session)):
    return await svc.list_alerts(session, voyage_id, min(limit, 500))


@router.post("/test-notification")
async def test_notification(emergency: bool = False):
    """Verify the Pushover setup. emergency=true sends the real priority-2 siren (it WILL ring the phone)."""
    try:
        if emergency:
            return await pushover.send_emergency("TEST: emergency siren", "Test of the emergency channel. Acknowledge it.")
        return await pushover.send_alert("TEST: notification", "Pushover is configured correctly.")
    except pushover.NotificationError as e:
        raise HTTPException(503, f"Pushover unavailable: {e}")