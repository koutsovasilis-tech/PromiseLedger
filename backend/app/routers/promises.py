from app.schemas import OptimizeOut, OptimizeRequest, OutcomeRequest, PredictionOut, ScoreboardOut

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.schemas import OptimizeOut, OptimizeRequest, OutcomeRequest, PredictionOut
from app.services.delay_model import predict_delay
from app.services.fuel_model import vessel_k
from optimizer import CostParams, Voyage, optimize as optimize_voyage

router = APIRouter(prefix="/promises", tags=["promises"])


async def _get_promise(session: AsyncSession, promise_id: int):
    row = (await session.execute(text(
        """SELECT p.promise_id, p.counterparty_id, c.name AS cp_name, c.type AS cp_type, p.port,
                  p.promise_type, p.promised_time, p.extraction_confidence
           FROM promises p JOIN counterparties c USING (counterparty_id)
           WHERE p.promise_id = :id"""), {"id": promise_id})).mappings().first()
    if row is None:
        raise HTTPException(404, "Promise not found")
    return row


@router.get("")
async def list_promises(limit: int = 50, session: AsyncSession = Depends(get_session)):
    rows = await session.execute(text(
        """SELECT p.promise_id, c.name AS counterparty, c.type AS counterparty_type, p.port,
                  p.promise_type, p.promised_time, p.actual_time,
                  EXTRACT(EPOCH FROM (p.actual_time - p.promised_time)) / 3600.0 AS delay_hours
           FROM promises p JOIN counterparties c USING (counterparty_id)
           ORDER BY p.created_at DESC LIMIT :limit"""), {"limit": min(limit, 500)})
    return [dict(r) for r in rows.mappings()]


@router.post("/{promise_id}/outcome", status_code=204)
async def record_outcome(promise_id: int, body: OutcomeRequest, session: AsyncSession = Depends(get_session)):
    """Καταγράφει την πραγματική ώρα → τροφοδοτεί το ιστορικό από το οποίο μαθαίνει το μοντέλο."""
    res = await session.execute(text("UPDATE promises SET actual_time = :t WHERE promise_id = :id"),
                                {"t": body.actual_time, "id": promise_id})
    if res.rowcount == 0:
        raise HTTPException(404, "Promise not found")
    await session.commit()


async def _predict(session: AsyncSession, p) -> PredictionOut:
    d = await predict_delay(session, p["counterparty_id"], p["port"], p["promise_type"])
    promised = p["promised_time"]
    return PredictionOut(
        promise_id=p["promise_id"], promised_time=promised,
        predicted_time=promised + timedelta(hours=d.median_hours),
        p80_time=promised + timedelta(hours=d.p80_hours),
        median_delay_hours=round(d.median_hours, 2), p80_delay_hours=round(d.p80_hours, 2),
        n_own_samples=d.n_own, n_prior_samples=d.n_prior, basis=d.basis)


@router.post("/{promise_id}/predict", response_model=PredictionOut)
async def predict(promise_id: int, session: AsyncSession = Depends(get_session)):
    return await _predict(session, await _get_promise(session, promise_id))


@router.post("/{promise_id}/optimize", response_model=OptimizeOut)
async def optimize(promise_id: int, req: OptimizeRequest, session: AsyncSession = Depends(get_session)):
    p = await _get_promise(session, promise_id)
    pred = await _predict(session, p)

    vessel = (await session.execute(text("SELECT * FROM vessels WHERE vessel_id = :id"),
                                    {"id": req.vessel_id})).mappings().first()
    route = (await session.execute(text("SELECT * FROM routes WHERE route_id = :id"),
                                   {"id": req.route_id})).mappings().first()
    if vessel is None or route is None:
        raise HTTPException(404, "Vessel or route not found")
    if vessel["max_speed_knots"] is None:
        raise HTTPException(422, "Vessel has no max_speed_knots")
    distance = req.distance_remaining_nm or (float(route["distance_nm"]) if route["distance_nm"] else None)
    if distance is None:
        raise HTTPException(422, "Distance unknown: provide distance_remaining_nm")

    now = req.now or datetime.now(timezone.utc)
    if now.tzinfo is None:  # ώρα χωρίς ζώνη → θεωρείται UTC
        now = now.replace(tzinfo=timezone.utc)
    v_max = float(vessel["max_speed_knots"])
    v_min = min(settings.min_speed_knots, v_max)
    baseline_v = min(req.current_speed_knots, v_max)
    k = vessel_k(v_max, vessel["fuel_efficiency_rating"])
    fuel_price = req.fuel_price_usd_per_ton or settings.fuel_price_usd_per_ton
    available_h = (pred.predicted_time - now).total_seconds() / 3600.0

    try:
        result = optimize_voyage(
            Voyage(distance_nm=distance, available_in_hours=available_h, v_min=v_min, v_max=v_max, k=k),
            CostParams(fuel_price_usd_per_ton=fuel_price,
                       wait_cost_usd_per_hour=settings.wait_cost_usd_per_hour,
                       late_cost_usd_per_hour=settings.late_cost_usd_per_hour),
            baseline_speed_knots=baseline_v)
    except ValueError as e:
        raise HTTPException(422, f"Invalid optimization input: {e}")
    best, base, feasible = result.best, result.baseline, result.feasible

    rec_id = (await session.execute(text(
        """INSERT INTO recommendations(promise_id, vessel_id, route_id, baseline_speed_knots,
               recommended_speed_knots, predicted_berth_time, fuel_saved_tons, cost_saved_usd)
           VALUES (:pid, :vid, :rid, :bv, :rv, :pt, :fs, :cs) RETURNING recommendation_id"""),
        {"pid": promise_id, "vid": req.vessel_id, "rid": req.route_id,
         "bv": Decimal(str(round(baseline_v, 1))), "rv": Decimal(str(round(best.speed_knots, 1))),
         "pt": pred.predicted_time,
         "fs": Decimal(str(round(base.fuel_tons - best.fuel_tons, 2))),
         "cs": Decimal(str(round(base.cost_usd - best.cost_usd, 2)))})).scalar_one()
    await session.commit()

    return OptimizeOut(
        recommendation_id=rec_id, status="pending", baseline_speed_knots=round(baseline_v, 1),
        recommended_speed_knots=round(best.speed_knots, 1), predicted_berth_time=pred.predicted_time,
        eta_at_recommended=now + timedelta(hours=best.eta_hours),
        baseline_fuel_tons=round(base.fuel_tons, 2), recommended_fuel_tons=round(best.fuel_tons, 2),
        fuel_saved_tons=round(base.fuel_tons - best.fuel_tons, 2),
        cost_saved_usd=round(base.cost_usd - best.cost_usd, 2), feasible=feasible,
        assumptions={"fuel_price_usd_per_ton": fuel_price, "wait_cost_usd_per_hour": settings.wait_cost_usd_per_hour,
                     "late_cost_usd_per_hour": settings.late_cost_usd_per_hour, "fuel_constant_k": k,
                     "distance_nm": distance, "prediction_basis": pred.basis})


@router.get("/scoreboard", response_model=ScoreboardOut)
async def get_scoreboard(session: AsyncSession = Depends(get_session)):
    """
    Συγκρίνει το Promised Time με το Actual Time και εξάγει 
    τα KPIs (πόσα άργησαν, μέσος χρόνος καθυστέρησης) για το UI.
    """
    row = (await session.execute(text(
        """SELECT 
            COUNT(*) as total_completed,
            COUNT(CASE WHEN EXTRACT(EPOCH FROM (actual_time - promised_time))/3600.0 > 1 THEN 1 END) as delayed_count,
            COUNT(CASE WHEN EXTRACT(EPOCH FROM (actual_time - promised_time))/3600.0 <= 1 THEN 1 END) as on_time_count,
            COALESCE(AVG(CASE WHEN EXTRACT(EPOCH FROM (actual_time - promised_time))/3600.0 > 1 
                         THEN EXTRACT(EPOCH FROM (actual_time - promised_time))/3600.0 
                         ELSE NULL END), 0) as avg_delay_hours
           FROM promises 
           WHERE actual_time IS NOT NULL"""
    ))).mappings().first()

    total = row["total_completed"]
    on_time = row["on_time_count"]
    delayed = row["delayed_count"]
    avg_delay = float(row["avg_delay_hours"])
    accuracy = (on_time / total * 100) if total > 0 else 0.0

    return ScoreboardOut(
        total_completed_trips=total,
        on_time_count=on_time,
        delayed_count=delayed,
        avg_delay_hours=round(avg_delay, 1),
        accuracy_percentage=round(accuracy, 1)
    )