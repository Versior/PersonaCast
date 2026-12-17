from __future__ import annotations

from fastapi import APIRouter, Body, Request

from backend.routers import api_error, get_runtime, ok_response
from backend.schemas import (
    ConfigModelsRequest,
    ConfigPatch,
    ConfigTestRequest,
    ConfigTTSProbeRequest,
    LiveEngineActionRequest,
    LiveEngineOfferRequest,
    LiveEngineProbeRequest,
)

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


@router.post("/api/config/tts/probe")
async def probe_tts_config(request: Request, payload: ConfigTTSProbeRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.probe_tts_config(payload))


@router.post("/api/live-engine/probe")
async def probe_live_engine(
    request: Request,
    payload: LiveEngineProbeRequest | None = Body(default=None),
):
    runtime = get_runtime(request)
    return ok_response(await runtime.probe_live_engine(payload))


@router.get("/api/live-engine/status")
async def get_live_engine_status(request: Request):
    runtime = get_runtime(request)
    return ok_response(await runtime.get_live_engine_status())


@router.post("/api/live-engine/action")
async def set_live_engine_action(
    request: Request,
    payload: LiveEngineActionRequest,
):
    runtime = get_runtime(request)
    return ok_response(await runtime.set_live_engine_action(payload))


@router.post("/api/live-engine/offer")
async def offer_live_engine(request: Request, payload: LiveEngineOfferRequest):
    runtime = get_runtime(request)
    try:
        result = await runtime.offer_live_engine(payload)
    except ValueError as error:
        raise api_error("INVALID_ARGUMENT", str(error)) from error
    except RuntimeError as error:
        raise api_error("UPSTREAM_UNAVAILABLE", str(error)) from error
    return ok_response(result)


@router.post("/api/live-engine/interrupt")
async def interrupt_live_engine(request: Request):
    runtime = get_runtime(request)
    return ok_response(await runtime.interrupt_live_engine())
