import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone

from dateutil import parser as dtparser

from app.schemas import ExtractedPromise
from app.services.llm import chat_json

SYSTEM_PROMPT = """You extract a single operational promise from a shipping email.
Return ONLY JSON matching the schema. Rules:
- counterparty_name: the company/person making the promise (agent, supplier or terminal), from the signature or sender.
- port: the port or location the promise refers to.
- promise_type: berth (berth/quay availability), bunkers (fuel delivery), eta (arrival/departure estimate), pilot, or other.
- date_text: copy the date expression EXACTLY as written (e.g. "Tuesday", "tomorrow", "17 Nov"), or null. Do NOT convert it.
- time_text: copy the time EXACTLY as written (e.g. "06:00", "0600 LT"), or null. Do NOT convert it.
- confidence: 0..1, how sure you are that all fields are correct.
Never invent values. If something is missing, use null (or lower the confidence)."""

WEEKDAYS = {d: i for i, d in enumerate(
    ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])}
DEFAULT_TIME = time(12, 0)


@dataclass
class ExtractionResult:
    extracted: ExtractedPromise
    promised_time: datetime
    reasons: list[str]  # λόγοι που χρειάζεται ανθρώπινος έλεγχος


_AMPM = re.compile(r"(\d{1,2})(?:[:.]?(\d{2}))?\s*([ap])\.?m\b", re.IGNORECASE)
_H24 = re.compile(r"(\d{1,2})[:.]?(\d{2})")


def _parse_time(time_text: str | None) -> time | None:
    if not time_text:
        return None
    m = _AMPM.search(time_text)
    if m:  # 12ωρο ρολόι: "2:30 pm", "11 AM", "8.30 p.m."
        h, mi = int(m.group(1)), int(m.group(2) or 0)
        if not (1 <= h <= 12 and mi < 60):
            return None
        return time(h % 12 + (12 if m.group(3).lower() == "p" else 0), mi)
    m = _H24.search(time_text)
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2))
    return time(h, mi) if h < 24 and mi < 60 else None


def resolve_datetime(date_text: str | None, time_text: str | None,
                     sent_at: datetime) -> tuple[datetime, list[str]]:
    """Ντετερμινιστική μετατροπή σχετικών εκφράσεων σε απόλυτη ώρα (UTC)."""
    if sent_at.tzinfo is None:
        sent_at = sent_at.replace(tzinfo=timezone.utc)
    reasons: list[str] = []

    t = _parse_time(time_text)
    if t is None:
        t = DEFAULT_TIME
        reasons.append("Δεν βρέθηκε ώρα: υποτέθηκε 12:00")

    day = sent_at.date()
    if date_text:
        key = date_text.strip().lower()
        if key == "today":
            pass
        elif key == "tomorrow":
            day = day + timedelta(days=1)
        elif key in WEEKDAYS:
            ahead = (WEEKDAYS[key] - sent_at.weekday()) % 7
            if ahead == 0 and datetime.combine(day, t, tzinfo=timezone.utc) <= sent_at:
                ahead = 7
            day = day + timedelta(days=ahead)
        else:
            try:
                parsed = dtparser.parse(date_text, dayfirst=True, default=sent_at.replace(tzinfo=None))
                day = parsed.date()
                if day < sent_at.date():  # π.χ. "17 Jan" χωρίς έτος, ήδη παρελθόν
                    day = day.replace(year=day.year + 1)
            except (ValueError, OverflowError):
                reasons.append(f"Μη κατανοητή ημερομηνία '{date_text}': υποτέθηκε η ημέρα του email")
    else:
        reasons.append("Δεν βρέθηκε ημερομηνία: υποτέθηκε η ημέρα του email")

    # TODO: ζώνη ώρας ανά λιμάνι (προς το παρόν όλα σε UTC)
    return datetime.combine(day, t, tzinfo=timezone.utc), reasons


async def extract_promise(email_text: str, sent_at: datetime) -> ExtractionResult:
    data = await chat_json(
        SYSTEM_PROMPT,
        f"Email sent at {sent_at.isoformat()}:\n\n{email_text}",
        ExtractedPromise.model_json_schema(),
    )
    extracted = ExtractedPromise.model_validate(data)  # ValidationError → 422 στο router
    promised_time, reasons = resolve_datetime(extracted.date_text, extracted.time_text, sent_at)
    if extracted.confidence < 0.7:
        reasons.append(f"Χαμηλή βεβαιότητα LLM ({extracted.confidence:.2f})")
    return ExtractionResult(extracted, promised_time, reasons)
