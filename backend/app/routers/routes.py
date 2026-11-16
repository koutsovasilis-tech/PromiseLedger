from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session

router = APIRouter(tags=["routes"])


@router.get("/routes")
async def get_routes(session: AsyncSession = Depends(get_session)):
    try:
        rows = await session.execute(text("SELECT * FROM routes ORDER BY route_id"))
        return {"success": True, "data": [dict(r) for r in rows.mappings()]}
    except Exception as e:
        return {"success": False, "error": str(e)}
