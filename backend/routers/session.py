from __future__ import annotations

from fastapi import APIRouter, Query, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import (
    Mode,
    SessionChatRequest,
    SessionStartRequest,
    SessionStopRequest,
)

router = APIRouter()


@router.post("/api/session/start")
async def start_session(request: Request, body: SessionStartRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.start_session(body.mode))


@router.post("/api/session/stop")
async def stop_session(request: Request, body: SessionStopRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.stop_session())


@router.post("/api/session/chat")
async def chat_session(request: Request, body: SessionChatRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.chat_session(body))


@router.get("/api/session/history")
async def get_session_history(
    request: Request,
    mode: Mode | None = Query(default=None),
):
    runtime = get_runtime(request)
    return ok_response(await runtime.get_session_history(mode))


@router.delete("/api/session/history")
async def clear_session_history(
    request: Request,
    mode: Mode | None = Query(default=None),
    all: bool = Query(default=False),
):
    runtime = get_runtime(request)
    return ok_response(await runtime.clear_session_history(mode, clear_all=all))
