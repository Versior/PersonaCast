from __future__ import annotations

from fastapi import APIRouter, Query, Request

from backend.routers import get_runtime, ok_response

router = APIRouter()


@router.get("/api/system/hardware")
async def hardware(request: Request, refresh: bool = Query(default=False)):
    runtime = get_runtime(request)
    data = await runtime.hardware(refresh=refresh)
    return ok_response({"hardware": data})
