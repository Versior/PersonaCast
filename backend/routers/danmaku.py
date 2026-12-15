from __future__ import annotations

from fastapi import APIRouter, Query, Request

from backend.routers import dump_model, get_runtime, invoke, ok_response
from backend.schemas import DanmakuConnectRequest, DanmakuDisconnectQuery, DanmakuInjectRequest, DanmakuPlatform

router = APIRouter()


@router.post("/api/danmaku/inject")
async def inject(request: Request, body: DanmakuInjectRequest):
    runtime = get_runtime(request)
    return ok_response(await invoke(runtime.inject_danmaku, dump_model(body)))


@router.post("/api/danmaku/connect")
async def connect(request: Request, body: DanmakuConnectRequest):
    runtime = get_runtime(request)
    return ok_response({"connection": await invoke(runtime.connect_danmaku, dump_model(body))})


@router.delete("/api/danmaku/connect")
async def disconnect(
    request: Request,
    platform: DanmakuPlatform = Query(...),
    room_id: str | None = Query(default=None),
):
    runtime = get_runtime(request)
    query = DanmakuDisconnectQuery(platform=platform, room_id=room_id)
    disconnected = await invoke(runtime.disconnect_danmaku, query.platform, query.room_id)
    return ok_response({"platform": query.platform, "room_id": query.room_id, "disconnected": bool(disconnected)})
