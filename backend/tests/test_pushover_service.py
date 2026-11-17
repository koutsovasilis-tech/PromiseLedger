import asyncio

import httpx
import pytest

from app.config import settings
from app.services import pushover_service as po


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(settings, "pushover_app_token", "tok")
    monkeypatch.setattr(settings, "pushover_user_key", "usr")


def test_emergency_payload_is_priority_2_siren_with_retry_and_expire(configured):
    p = po.build_payload("t", "m", po.PRIORITY_EMERGENCY, "siren")
    assert p["priority"] == 2 and p["sound"] == "siren" and p["retry"] >= 30 and p["expire"] <= 10800


def test_retry_and_expire_are_clamped_to_pushover_limits(configured, monkeypatch):
    monkeypatch.setattr(settings, "pushover_retry_s", 5)
    monkeypatch.setattr(settings, "pushover_expire_s", 999999)
    p = po.build_payload("t", "m", po.PRIORITY_EMERGENCY)
    assert p["retry"] == 30 and p["expire"] == 10800


def test_normal_priority_has_no_retry_and_texts_are_truncated(configured):
    p = po.build_payload("t" * 500, "m" * 5000)
    assert "retry" not in p and len(p["title"]) == 250 and len(p["message"]) == 1024


def test_not_configured_is_a_noop(monkeypatch):
    monkeypatch.setattr(settings, "pushover_app_token", "")
    assert asyncio.run(po.send_emergency("t", "m")) == {"sent": False, "reason": "pushover not configured"}


def _patch_post(monkeypatch, response):
    async def post(self, url, data=None, **kw):
        post.sent = data
        return response
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    return post


def test_send_emergency_posts_siren_and_returns_receipt(configured, monkeypatch):
    resp = httpx.Response(200, json={"status": 1, "request": "r1", "receipt": "rc1"}, request=httpx.Request("POST", po.PUSHOVER_URL))
    post = _patch_post(monkeypatch, resp)
    out = asyncio.run(po.send_emergency("t", "m"))
    assert out == {"sent": True, "request_id": "r1", "receipt": "rc1"}
    assert post.sent["priority"] == 2 and post.sent["sound"] == "siren"


def test_rejection_raises(configured, monkeypatch):
    resp = httpx.Response(400, json={"status": 0, "errors": ["user key is invalid"]}, request=httpx.Request("POST", po.PUSHOVER_URL))
    _patch_post(monkeypatch, resp)
    with pytest.raises(po.NotificationError, match="user key is invalid"):
        asyncio.run(po.send_emergency("t", "m"))