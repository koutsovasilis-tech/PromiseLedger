from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.services.delay_math import combine

_BASE = """SELECT EXTRACT(EPOCH FROM (actual_time - promised_time)) / 3600.0 AS d
           FROM promises WHERE actual_time IS NOT NULL AND promise_type = :ptype"""


@dataclass
class DelayPrediction:
    median_hours: float
    p80_hours: float
    n_own: int
    n_prior: int
    basis: str


async def _fetch(session: AsyncSession, extra_where: str, params: dict) -> list[float]:
    rows = await session.execute(text(f"{_BASE} {extra_where}"), params)
    return [float(r[0]) for r in rows]


async def predict_delay(session: AsyncSession, counterparty_id: int, port: str,
                        promise_type: str) -> DelayPrediction:
    ptype = {"ptype": promise_type}
    own = await _fetch(session, "AND counterparty_id = :cp AND port = :port",
                       {**ptype, "cp": counterparty_id, "port": port})

    # prior: ίδιο λιμάνι (όλοι οι αντισυμβαλλόμενοι), αλλιώς global ανά τύπο υπόσχεσης
    prior = await _fetch(session, "AND port = :port AND counterparty_id <> :cp",
                         {**ptype, "cp": counterparty_id, "port": port})
    scope = "port"
    if len(prior) < settings.min_prior_samples:
        prior = await _fetch(session, "AND counterparty_id <> :cp", {**ptype, "cp": counterparty_id})
        scope = "global"

    if not own and not prior:
        return DelayPrediction(0.0, 0.0, 0, 0, "no history: προβλέπεται η υποσχεθείσα ώρα")

    p50, p80 = combine(own, prior, settings.shrinkage_pseudo_obs)
    return DelayPrediction(p50, p80, len(own), len(prior), f"counterparty({len(own)}) + {scope} prior({len(prior)})")
