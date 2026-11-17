"""Pushover notifications (https://pushover.net/api).

`send_emergency` uses priority 2 + sound "siren": it bypasses the phone's silent/quiet mode and Pushover keeps
re-alerting every `retry` seconds until the administrator acknowledges it or `expire` seconds pass.
"""
import logging

import httpx

from app.config import settings

log = logging.getLogger(__name__)

PUSHOVER_URL = "https://api.pushover.net/1/messages.json"

PRIORITY_NORMAL = 0
PRIORITY_HIGH = 1       # bypasses quiet hours
PRIORITY_EMERGENCY = 2  # repeats until acknowledged; needs retry + expire

MIN_RETRY_S, MAX_EXPIRE_S = 30, 10800  # Pushover limits for priority 2


class NotificationError(Exception):
    """Pushover rejected or could not be reached."""


def is_configured() -> bool:
    return bool(settings.pushover_app_token and settings.pushover_user_key)


def build_payload(title: str, message: str, priority: int = PRIORITY_NORMAL, sound: str | None = None,
                  url: str | None = None, url_title: str | None = None) -> dict:
    payload = {
        "token": settings.pushover_app_token,
        "user": settings.pushover_user_key,
        "title": title[:250],
        "message": message[:1024],
        "priority": priority,
    }
    if sound:
        payload["sound"] = sound
    if url:
        payload["url"] = url[:512]
        if url_title:
            payload["url_title"] = url_title[:100]
    if priority == PRIORITY_EMERGENCY:
        retry = max(MIN_RETRY_S, settings.pushover_retry_s)
        payload["retry"] = retry
        payload["expire"] = min(MAX_EXPIRE_S, max(retry, settings.pushover_expire_s))
    return payload


async def send_alert(title: str, message: str, priority: int = PRIORITY_NORMAL, sound: str | None = None,
                     url: str | None = None, url_title: str | None = None) -> dict:
    """Send one notification. Returns {"sent": bool, ...}; raises NotificationError on delivery failure.
    When Pushover is not configured nothing is sent (sent=False) so monitoring keeps working in dev."""
    if not is_configured():
        log.warning("Pushover not configured (PUSHOVER_APP_TOKEN / PUSHOVER_USER_KEY): not sent: %s", title)
        return {"sent": False, "reason": "pushover not configured"}
    payload = build_payload(title, message, priority, sound, url, url_title)
    try:
        async with httpx.AsyncClient(timeout=settings.pushover_timeout_s) as client:
            r = await client.post(PUSHOVER_URL, data=payload)
        body = r.json() if r.content else {}
    except (httpx.HTTPError, ValueError) as e:
        raise NotificationError(f"Pushover request failed: {e}") from e
    if r.status_code != 200 or body.get("status") != 1:
        raise NotificationError(f"Pushover rejected the message (HTTP {r.status_code}): {body.get('errors') or body}")
    return {"sent": True, "request_id": body.get("request"), "receipt": body.get("receipt")}


async def send_emergency(title: str, message: str, url: str | None = None, url_title: str | None = None) -> dict:
    """Critical alert: priority 2 + siren, repeated until acknowledged."""
    return await send_alert(title, message, priority=PRIORITY_EMERGENCY, sound="siren", url=url, url_title=url_title)