from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas import ExtractRequest, PromiseOut
from app.services.extraction import extract_promise
from app.services.llm import LLMError

router = APIRouter(prefix="/promises", tags=["promises"])


@router.post("/extract", response_model=PromiseOut, status_code=201)
async def extract(req: ExtractRequest, session: AsyncSession = Depends(get_session)):
    sent_at = req.sent_at or datetime.now(timezone.utc)
    if sent_at.tzinfo is None:
        sent_at = sent_at.replace(tzinfo=timezone.utc)
    try:
        result = await extract_promise(req.email_text, sent_at)
    except LLMError as e:
        raise HTTPException(503, f"LLM unavailable: {e}")
    except ValidationError as e:
        raise HTTPException(422, f"LLM output failed validation: {e.errors()}")

    ex = result.extracted
    cp_id = (await session.execute(text(
        """INSERT INTO counterparties(name, type) VALUES (:n, :t)
           ON CONFLICT (name, type) DO UPDATE SET name = EXCLUDED.name
           RETURNING counterparty_id"""),
        {"n": ex.counterparty_name.strip(), "t": ex.counterparty_type})).scalar_one()
    promise_id = (await session.execute(text(
        """INSERT INTO promises(counterparty_id, port, promise_type, promised_time,
                                email_sent_at, raw_email, extraction_confidence)
           VALUES (:cp, :port, :ptype, :pt, :sent, :raw, :conf) RETURNING promise_id"""),
        {"cp": cp_id, "port": ex.port.strip(), "ptype": ex.promise_type, "pt": result.promised_time,
         "sent": sent_at, "raw": req.email_text, "conf": Decimal(str(round(ex.confidence, 2)))})).scalar_one()
    await session.commit()

    return PromiseOut(
        promise_id=promise_id, counterparty_id=cp_id, counterparty_name=ex.counterparty_name.strip(),
        counterparty_type=ex.counterparty_type, port=ex.port.strip(), promise_type=ex.promise_type,
        promised_time=result.promised_time, confidence=ex.confidence,
        needs_review=bool(result.reasons), review_reasons=result.reasons)
