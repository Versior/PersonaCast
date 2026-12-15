from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import api_error, dump_model, get_runtime, invoke, ok_response
from backend.schemas import OperatorInterruptRequest, OperatorTakeoverRequest

router = APIRouter()


@router.post("/api/operator/takeover")
async def takeover(request: Request, body: OperatorTakeoverRequest):
    runtime = get_runtime(request)
    if not getattr(runtime, "session_active", False):
        raise api_error("SESSION_NOT_ACTIVE", "当前没有活动会话")
    result = await invoke(runtime.operator_takeover, dump_model(body, exclude_none=True))
    return ok_response(result)


@router.post("/api/operator/interrupt")
async def interrupt(request: Request, body: OperatorInterruptRequest):
    runtime = get_runtime(request)
    if not getattr(runtime, "session_active", False):
        raise api_error("SESSION_NOT_ACTIVE", "当前没有活动会话")
    result = await invoke(runtime.operator_interrupt, dump_model(body))
    return ok_response(result or {"interrupted_utterance_id": None, "clear_audio_queue": True})
