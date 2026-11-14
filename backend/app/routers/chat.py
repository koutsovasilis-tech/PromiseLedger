from fastapi import APIRouter, HTTPException

from app.schemas import ChatOut, ChatRequest
from app.services.llm import LLMError
from app.services.text2sql import answer_question

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatOut)
async def chat(req: ChatRequest):
    try:
        return await answer_question(req.question)
    except LLMError as e:
        raise HTTPException(503, f"LLM unavailable: {e}")
