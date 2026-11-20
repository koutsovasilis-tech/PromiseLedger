from sqlalchemy import text

from app.config import settings
from app.db import engine
from app.services import llm


async def _database_ok() -> bool:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


async def check() -> dict:
    database = await _database_ok()
    model = await llm.status()
    return {
        "ready": database and model["model_ready"],
        "database": database,
        "llm_server": model["server"],
        "llm_model_ready": model["model_ready"],
        "model": settings.ollama_model,
    }
