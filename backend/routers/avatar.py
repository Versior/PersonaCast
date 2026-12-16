from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import AvatarState

router = APIRouter()


@router.put("/api/avatar")
async def update_avatar(request: Request, body: AvatarState):
    runtime = get_runtime(request)
    avatar = await runtime.update_avatar(body)
    return ok_response({"avatar": avatar})
