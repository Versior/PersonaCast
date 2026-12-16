from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import ScreenCaptureConfigUpdate

router = APIRouter()


@router.put("/api/screen/capture-config")
async def update_capture_config(request: Request, body: ScreenCaptureConfigUpdate):
    runtime = get_runtime(request)
    config = await runtime.update_screen_config(body)
    config = {key: config[key] for key in ("enabled", "fps", "diff_threshold", "monitor_index", "capture_source", "max_width")}
    return ok_response({"screen_capture_config": config})
