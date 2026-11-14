from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas import DecisionRequest

router = APIRouter(prefix="/recommendations", tags=["recommendations"])


async def _decide(session: AsyncSession, rec_id: int, status: str, body: DecisionRequest) -> dict:
    row = (await session.execute(text(
        """UPDATE recommendations SET status = :s, decided_by = :u, decided_at = now(), decision_note = :n
           WHERE recommendation_id = :id AND status = 'pending'
           RETURNING recommendation_id, status, decided_by, decided_at"""),
        {"s": status, "u": body.decided_by, "n": body.note, "id": rec_id})).mappings().first()
    if row is None:
        raise HTTPException(409, "Recommendation not found or already decided")
    await session.commit()
    return dict(row)


@router.get("")
async def list_recommendations(status: str | None = None, session: AsyncSession = Depends(get_session)):
    rows = await session.execute(text(
        """SELECT * FROM recommendations WHERE (CAST(:s AS varchar) IS NULL OR status = CAST(:s AS varchar))
           ORDER BY created_at DESC LIMIT 100"""), {"s": status})
    return [dict(r) for r in rows.mappings()]


@router.post("/{rec_id}/approve")
async def approve(rec_id: int, body: DecisionRequest, session: AsyncSession = Depends(get_session)):
    return await _decide(session, rec_id, "approved", body)


@router.post("/{rec_id}/reject")
async def reject(rec_id: int, body: DecisionRequest, session: AsyncSession = Depends(get_session)):
    return await _decide(session, rec_id, "rejected", body)
