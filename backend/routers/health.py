from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response

router = APIRouter()


@router.get("/api/health")
async def health(request: Request):
    runtime = get_runtime(request)
    data = await runtime.health()
    return ok_response(data)
