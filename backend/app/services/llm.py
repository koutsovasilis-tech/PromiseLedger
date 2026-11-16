import json

import httpx

from app.config import settings


class LLMError(Exception):
    pass


async def _chat(system: str, user: str, fmt: dict | None = None) -> str:
    payload = {
        "model": settings.ollama_model,
        "stream": False,
        "options": {"temperature": 0},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    }
    if fmt is not None:
        payload["format"] = fmt  # JSON schema → structured output
    try:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_s, trust_env=False) as client:
            r = await client.post(f"{settings.ollama_url}/api/chat", json=payload)
            r.raise_for_status()
        return r.json()["message"]["content"]
    except (httpx.HTTPError, KeyError) as e:
        raise LLMError(f"Ollama call failed: {e}") from e


async def chat_json(system: str, user: str, schema: dict) -> dict:
    raw = await _chat(system, user, fmt=schema)
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise LLMError(f"LLM returned invalid JSON: {raw[:200]}") from e


async def chat_text(system: str, user: str) -> str:
    return (await _chat(system, user)).strip()
