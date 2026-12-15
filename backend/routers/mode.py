from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, invoke, ok_response
from backend.schemas import ModeUpdateRequest

router = APIRouter()


@router.put("/api/mode")
async def update_mode(request: Request, body: ModeUpdateRequest):
    runtime = get_runtime(request)
    return ok_response(await invoke(runtime.switch_mode, body.mode))
