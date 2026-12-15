from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import ApiRouterError, api_error, dump_model, get_runtime, invoke, ok_response
from backend.schemas import AvatarState

router = APIRouter()


@router.put("/api/avatar")
async def update_avatar(request: Request, body: AvatarState):
    runtime = get_runtime(request)
    if body.avatar_type == "real_human" and body.real_driver is not None:
        detector = getattr(runtime, "hardware_detector", None)
        if detector is not None:
            profile = await invoke(detector.detect, refresh=False) if hasattr(detector, "detect") else await invoke(detector.get_profile)
            available = getattr(profile, "available_drivers", profile.get("available_drivers", []) if isinstance(profile, dict) else [])
            if body.real_driver not in available:
                raise api_error("AVATAR_DRIVER_UNAVAILABLE", "所选真人驱动当前不可用")
    if body.asset_id is not None:
        store = getattr(runtime, "asset_store", None)
        if store is not None and not store.get_asset(body.asset_id):
            raise api_error("NOT_FOUND", "关联资产不存在")
    if getattr(runtime, "session_active", False):
        pipeline = getattr(runtime, "audio_pipeline", None)
        if pipeline is not None and getattr(pipeline, "active_utterance_id", None):
            await invoke(pipeline.interrupt, reason="avatar_switch")
    avatar = await invoke(runtime.update_avatar, dump_model(body))
    return ok_response({"avatar": dump_model(avatar)})
