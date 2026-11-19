import asyncio
import email
import html
import imaplib
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email import policy
from email.utils import parseaddr, parsedate_to_datetime

from app.config import settings

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
REPLY_MARKER = re.compile(r"^(On .{5,200} wrote:|-{2,}\s*Original Message\s*-{2,})\s*$", re.IGNORECASE)


class InboxError(Exception):
    pass


@dataclass
class InboxMessage:
    message_id: str
    subject: str
    sender: str
    sent_at: datetime
    body: str

    def as_text(self) -> str:
        return f"Subject: {self.subject}\nFrom: {self.sender}\n\n{self.body}"


def is_configured() -> bool:
    return bool(settings.gmail_address and settings.gmail_app_password)


def mask_address(address: str) -> str:
    name, _, domain = address.partition("@")
    return f"{name[:1]}***@{domain}" if domain else "***"


def _imap_date(d: datetime) -> str:
    return f"{d.day:02d}-{MONTHS[d.month - 1]}-{d.year}"


# Κρατάμε μόνο το νέο μήνυμα: αφαιρούνται οι γραμμές citation (">") και ό,τι ακολουθεί το "On ... wrote:".
def clean_body(text: str, limit: int = 6000) -> str:
    lines = []
    for line in text.replace("\r\n", "\n").split("\n"):
        if REPLY_MARKER.match(line.strip()):
            break
        if line.lstrip().startswith(">"):
            continue
        lines.append(line.rstrip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()[:limit]


def _html_to_text(raw: str) -> str:
    raw = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", raw)
    raw = re.sub(r"<[^>]+>", " ", raw)
    return re.sub(r"[ \t]+", " ", html.unescape(raw))


def parse_message(raw: bytes, uid: str) -> InboxMessage:
    msg = email.message_from_bytes(raw, policy=policy.default)
    part = msg.get_body(preferencelist=("plain", "html"))
    text = ""
    if part is not None:
        content = part.get_content()
        text = _html_to_text(content) if part.get_content_type() == "text/html" else content

    try:
        sent_at = parsedate_to_datetime(msg["Date"]) if msg["Date"] else datetime.now(timezone.utc)
    except (TypeError, ValueError):
        sent_at = datetime.now(timezone.utc)
    if sent_at.tzinfo is None:
        sent_at = sent_at.replace(tzinfo=timezone.utc)

    name, address = parseaddr(str(msg["From"] or ""))
    sender = f"{name} <{address}>" if name and address else (address or name or "unknown")
    message_id = str(msg["Message-ID"] or "").strip() or f"uid:{uid}"
    return InboxMessage(message_id, str(msg["Subject"] or "(no subject)"), sender, sent_at, clean_body(text))


def _fetch_blocking() -> list[InboxMessage]:
    try:
        conn = imaplib.IMAP4_SSL(settings.gmail_imap_host, 993, timeout=30)
    except OSError as e:
        raise InboxError(f"Cannot reach {settings.gmail_imap_host}: {e}") from e
    try:
        try:
            conn.login(settings.gmail_address, settings.gmail_app_password)
        except imaplib.IMAP4.error as e:
            raise InboxError("Gmail rejected the login. Use a 16-character app password "
                             "(2-Step Verification must be on), not the normal account password.") from e

        status, _ = conn.select('"' + settings.gmail_folder.replace('"', "") + '"', readonly=True)
        if status != "OK":
            raise InboxError(f"Folder or label not found: {settings.gmail_folder}")

        since = _imap_date(datetime.now(timezone.utc) - timedelta(days=settings.gmail_lookback_days))
        status, data = conn.uid("SEARCH", None, "SINCE", since)
        if status != "OK":
            raise InboxError("Gmail search failed")

        uids = (data[0] or b"").split()[-settings.gmail_max_messages:]
        messages = []
        for uid in reversed(uids):  # πρώτα τα πιο πρόσφατα
            status, parts = conn.uid("FETCH", uid, "(BODY.PEEK[])")  # PEEK: δεν σημειώνεται ως διαβασμένο
            if status == "OK" and parts and isinstance(parts[0], tuple):
                messages.append(parse_message(parts[0][1], uid.decode()))
        return messages
    except (imaplib.IMAP4.error, OSError) as e:
        raise InboxError(f"Gmail connection problem: {e}") from e
    finally:
        try:
            conn.logout()
        except Exception:
            pass


async def fetch_recent() -> list[InboxMessage]:
    return await asyncio.to_thread(_fetch_blocking)
