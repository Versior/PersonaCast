from __future__ import annotations

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

from backend.routers import get_runtime, ok_response
from backend.schemas import (
    BroadcastObsConnectRequest,
    BroadcastPrepareRequest,
    StageLayout,
)

router = APIRouter()


@router.get("/api/system/hardware")
async def hardware(request: Request, refresh: bool = Query(default=False)):
    runtime = get_runtime(request)
    data = await runtime.hardware(refresh=refresh)
    return ok_response({"hardware": data})


@router.get("/api/system/broadcast-apps")
async def broadcast_apps(request: Request) -> JSONResponse:
    runtime = get_runtime(request)
    return ok_response(await runtime.list_broadcast_apps())


@router.post("/api/system/broadcast-apps/prepare")
async def prepare_broadcast_app(
    request: Request,
    payload: BroadcastPrepareRequest,
) -> JSONResponse:
    runtime = get_runtime(request)
    return ok_response(await runtime.prepare_broadcast_app(payload))


@router.post("/api/system/broadcast-apps/obs/connect")
async def connect_broadcast_obs(
    request: Request,
    payload: BroadcastObsConnectRequest,
) -> JSONResponse:
    runtime = get_runtime(request)
    return ok_response(await runtime.connect_broadcast_obs(payload))


@router.get("/api/system/broadcast-apps/obs-scene")
async def export_obs_scene(
    request: Request,
    layout: StageLayout = Query(default="landscape"),
) -> JSONResponse:
    runtime = get_runtime(request)
    scene = runtime.export_obs_scene(layout)
    return JSONResponse(
        content=scene,
        headers={
            "Content-Disposition": 'attachment; filename="PersonaCast-OBS-Scene.json"'
        },
    )
