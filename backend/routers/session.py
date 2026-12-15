from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import api_error, get_runtime, invoke, ok_response
from backend.schemas import SessionStartRequest, SessionStopRequest

router = APIRouter()


@router.post("/api/session/start")
async def start_session(request: Request, body: SessionStartRequest):
    runtime = get_runtime(request)
    if getattr(runtime, "session_active", False):
        raise api_error("SESSION_ALREADY_ACTIVE", "当前已有活动会话")
    store = getattr(runtime, "config_store", None)
    if store is not None and hasattr(store, "get_raw"):
        config = await invoke(store.get_raw)
        missing = [
            name
            for section, fields in (("llm", ("base_url", "model", "api_key")), ("tts", ("app_id", "access_token", "resource_id", "voice_type", "cluster")))
            for name in (f"{section}.{field}" for field in fields)
            if not config.get(section, {}).get(name.rsplit(".", 1)[1])
        ]
        if missing:
            raise api_error("CONFIG_INCOMPLETE", "缺少配置字段: " + ", ".join(missing))
    return ok_response(await invoke(runtime.start_session, body.mode))


@router.post("/api/session/stop")
async def stop_session(request: Request, body: SessionStopRequest):
    runtime = get_runtime(request)
    return ok_response(await invoke(runtime.stop_session))
