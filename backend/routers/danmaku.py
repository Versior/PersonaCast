from __future__ import annotations

from fastapi import APIRouter, Query, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import (
    DanmakuConnectRequest,
    DanmakuDisconnectQuery,
    DanmakuInjectRequest,
    DanmakuPlatform,
    DanmakuWebhookBatchRequest,
    DanmakuWebhookEvent,
)

router = APIRouter()


@router.post("/api/danmaku/inject")
async def inject(request: Request, body: DanmakuInjectRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.inject_danmaku(body))


@router.get("/api/danmaku/platforms")
async def list_platforms(request: Request):
    runtime = get_runtime(request)
    return ok_response(await runtime.list_danmaku_platforms())


@router.get("/api/danmaku/bridge-script/{platform}")
async def get_bridge_script(request: Request, platform: DanmakuPlatform):
    runtime = get_runtime(request)
    return ok_response(await runtime.get_danmaku_bridge_script(platform))


@router.post("/api/danmaku/webhook/{platform}")
async def ingest_webhook(
    request: Request,
    platform: DanmakuPlatform,
    body: DanmakuWebhookEvent | DanmakuWebhookBatchRequest,
):
    runtime = get_runtime(request)
    return ok_response(await runtime.ingest_webhook_danmaku(platform, body))


@router.post("/api/danmaku/connect")
async def connect(request: Request, body: DanmakuConnectRequest):
    runtime = get_runtime(request)
    return ok_response({"connection": await runtime.connect_danmaku(body)})


@router.delete("/api/danmaku/connect")
async def disconnect(
    request: Request,
    platform: DanmakuPlatform = Query(...),
    room_id: str | None = Query(default=None),
):
    runtime = get_runtime(request)
    query = DanmakuDisconnectQuery(platform=platform, room_id=room_id)
    disconnected = await runtime.disconnect_danmaku(query.platform, query.room_id)
    return ok_response({"platform": query.platform, "room_id": query.room_id, "disconnected": bool(disconnected)})


@router.get("/api/danmaku/stats")
async def get_stats(request: Request):
    runtime = get_runtime(request)
    return ok_response({"stats": runtime.get_danmaku_stats()})


@router.post("/api/danmaku/stats/reset")
async def reset_stats(request: Request):
    runtime = get_runtime(request)
    return ok_response({"stats": runtime.reset_danmaku_stats()})
