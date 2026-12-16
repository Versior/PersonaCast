from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Path, Query, Request

from backend.routers import api_error, get_runtime, invoke, ok_response
from backend.schemas import ViewerDeleteData, ViewerProfile, ViewersData

router = APIRouter()


def _viewer_memory(runtime: Any) -> Any:
    memory = getattr(runtime, "viewer_memory", None)
    if memory is None:
        raise api_error("SERVICE_UNAVAILABLE", "观看者记忆尚未就绪")
    return memory


def _normalize_viewer(record: dict[str, Any]) -> ViewerProfile:
    return ViewerProfile.model_validate(record)


async def _list_viewers(runtime: Any, limit: int) -> dict[str, Any]:
    memory = _viewer_memory(runtime)
    records = await invoke(memory.list_viewers, limit)
    total = await invoke(memory.count)
    return ViewersData(
        viewers=[_normalize_viewer(record) for record in records],
        total=int(total),
    ).model_dump(mode="json")


async def _delete_viewer(runtime: Any, user: str) -> dict[str, Any]:
    memory = _viewer_memory(runtime)
    deleted = await invoke(memory.delete_viewer, user)
    return ViewerDeleteData(user=user, deleted=bool(deleted)).model_dump(mode="json")


@router.get("/api/viewers")
async def list_viewers(
    request: Request,
    limit: int = Query(default=50, ge=1, le=500),
):
    runtime = get_runtime(request)
    data = await invoke(_list_viewers, runtime, limit)
    return ok_response(data)


@router.delete("/api/viewers/{user}")
async def delete_viewer(
    request: Request,
    user: str = Path(min_length=1, max_length=128),
):
    runtime = get_runtime(request)
    data = await invoke(_delete_viewer, runtime, user)
    return ok_response(data)
