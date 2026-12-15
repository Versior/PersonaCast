from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query, Request

from backend.routers import get_runtime, invoke, ok_response

router = APIRouter()


@router.get("/api/system/hardware")
async def hardware(request: Request, refresh: Literal[1] | None = Query(default=None)):
    runtime = get_runtime(request)
    data = await invoke(runtime.hardware, refresh=refresh == 1)
    return ok_response({"hardware": data})
