from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import dump_model, get_runtime, invoke, ok_response
from backend.schemas import ConfigPatch

router = APIRouter()


@router.get("/api/config")
async def get_config(request: Request):
    runtime = get_runtime(request)
    config = await invoke(runtime.config_store.get)
    return ok_response({"config": config})


@router.put("/api/config")
async def update_config(request: Request, patch: ConfigPatch):
    runtime = get_runtime(request)
    config = await invoke(runtime.config_store.update_config, dump_model(patch, exclude_none=True))
    await invoke(runtime.refresh_config, config)
    return ok_response({"config": config})
