from __future__ import annotations

from fastapi import APIRouter, Path, Query, Request

from backend.routers import get_runtime, ok_response

router = APIRouter()


@router.get("/api/viewers")
async def list_viewers(
    request: Request,
    limit: int = Query(default=50, ge=1, le=500),
):
    runtime = get_runtime(request)
    return ok_response(await runtime.list_viewers(limit))


@router.delete("/api/viewers/{user}")
async def delete_viewer(
    request: Request,
    user: str = Path(min_length=1, max_length=128),
):
    runtime = get_runtime(request)
    return ok_response(await runtime.delete_viewer(user))
