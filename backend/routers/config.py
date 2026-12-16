from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import ConfigModelsRequest, ConfigPatch, ConfigTestRequest

router = APIRouter()


@router.get("/api/config")
async def get_config(request: Request):
    runtime = get_runtime(request)
    return ok_response({"config": await runtime.get_config()})


@router.put("/api/config")
async def update_config(request: Request, patch: ConfigPatch):
    runtime = get_runtime(request)
    return ok_response({"config": await runtime.update_config(patch)})


@router.post("/api/config/test")
async def test_config(request: Request, payload: ConfigTestRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.test_config(payload))


@router.post("/api/config/models")
async def list_config_models(request: Request, payload: ConfigModelsRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.list_llm_models(payload))
