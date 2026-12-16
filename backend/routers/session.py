from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import SessionStartRequest, SessionStopRequest

router = APIRouter()


@router.post("/api/session/start")
async def start_session(request: Request, body: SessionStartRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.start_session(body.mode))


@router.post("/api/session/stop")
async def stop_session(request: Request, body: SessionStopRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.stop_session())
