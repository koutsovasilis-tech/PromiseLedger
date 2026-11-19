from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.services import gmail_inbox
from app.services.extraction import extract_promise
from app.services.llm import LLMError

router = APIRouter(prefix="/inbox", tags=["inbox"])

_schema_ready = False


async def _ensure_schema(session: AsyncSession) -> None:
    global _schema_ready
    if _schema_ready:
        return
    await session.execute(text("ALTER TABLE promises ADD COLUMN IF NOT EXISTS gmail_message_id TEXT"))
    await session.execute(text(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_promises_gmail_message_id ON promises (gmail_message_id)"))
    await session.commit()
    _schema_ready = True


async def _save(session: AsyncSession, m: gmail_inbox.InboxMessage, result) -> dict | None:
    ex = result.extracted
    cp_id = (await session.execute(text(
        """INSERT INTO counterparties(name, type) VALUES (:n, :t)
           ON CONFLICT (name, type) DO UPDATE SET name = EXCLUDED.name
           RETURNING counterparty_id"""),
        {"n": ex.counterparty_name.strip(), "t": ex.counterparty_type})).scalar_one()
    row = (await session.execute(text(
        """INSERT INTO promises(counterparty_id, port, promise_type, promised_time, email_sent_at,
                                raw_email, extraction_confidence, gmail_message_id)
           VALUES (:cp, :port, :ptype, :pt, :sent, :raw, :conf, :gid)
           ON CONFLICT (gmail_message_id) DO NOTHING
           RETURNING promise_id"""),
        {"cp": cp_id, "port": ex.port.strip(), "ptype": ex.promise_type, "pt": result.promised_time,
         "sent": m.sent_at, "raw": m.as_text(), "conf": Decimal(str(round(ex.confidence, 2))),
         "gid": m.message_id})).first()
    await session.commit()
    if row is None:
        return None
    return {
        "promise_id": row[0], "subject": m.subject, "sender": m.sender, "sent_at": m.sent_at,
        "counterparty_name": ex.counterparty_name.strip(), "counterparty_type": ex.counterparty_type,
        "port": ex.port.strip(), "promise_type": ex.promise_type, "promised_time": result.promised_time,
        "confidence": ex.confidence, "needs_review": bool(result.reasons), "review_reasons": result.reasons,
    }


@router.get("/status")
async def status():
    return {
        "configured": gmail_inbox.is_configured(),
        "address": gmail_inbox.mask_address(settings.gmail_address) if settings.gmail_address else None,
        "folder": settings.gmail_folder,
        "lookback_days": settings.gmail_lookback_days,
    }


@router.post("/sync")
async def sync(session: AsyncSession = Depends(get_session)):
    if not gmail_inbox.is_configured():
        raise HTTPException(400, "Gmail is not configured. Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD in .env")
    await _ensure_schema(session)
    try:
        messages = await gmail_inbox.fetch_recent()
    except gmail_inbox.InboxError as e:
        raise HTTPException(502, str(e))

    imported, duplicates, failed = [], 0, []
    for m in messages:
        known = (await session.execute(
            text("SELECT 1 FROM promises WHERE gmail_message_id = :id"), {"id": m.message_id})).first()
        if known:
            duplicates += 1
            continue
        try:
            result = await extract_promise(m.as_text(), m.sent_at)
        except LLMError as e:
            raise HTTPException(503, f"LLM unavailable: {e}")
        except ValidationError:
            failed.append({"subject": m.subject, "error": "The model's output could not be validated"})
            continue
        saved = await _save(session, m, result)
        if saved is None:
            duplicates += 1
        else:
            imported.append(saved)

    return {"fetched": len(messages), "imported": imported, "duplicates": duplicates, "failed": failed}
