from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import (
    TalentCreateRequest,
    TalentPerformRequest,
    TalentUpdateRequest,
)

router = APIRouter()


@router.post("/api/talents/preview-clip")
async def preview_clip(request: Request, payload: TalentPerformRequest):
    runtime = get_runtime(request)
    return ok_response({"clip": await runtime.perform_ad_hoc_clip(payload)})


@router.post("/api/talents/stop")
async def stop_stage_clip(request: Request):
    runtime = get_runtime(request)
    return ok_response({"clip": await runtime.stop_stage_clip()})


@router.get("/api/talents")
async def list_talents(request: Request):
    runtime = get_runtime(request)
    return ok_response({"talents": await runtime.list_talents()})


@router.post("/api/talents", status_code=201)
async def create_talent(request: Request, payload: TalentCreateRequest):
    runtime = get_runtime(request)
    return ok_response({"talent": await runtime.create_talent(payload)}, 201)


@router.put("/api/talents/{talent_id}")
async def update_talent(request: Request, talent_id: str, payload: TalentUpdateRequest):
    runtime = get_runtime(request)
    return ok_response({"talent": await runtime.update_talent(talent_id, payload)})


@router.delete("/api/talents/{talent_id}")
async def delete_talent(request: Request, talent_id: str):
    runtime = get_runtime(request)
    return ok_response(await runtime.delete_talent(talent_id))


@router.post("/api/talents/{talent_id}/perform")
async def perform_talent(request: Request, talent_id: str):
    runtime = get_runtime(request)
    return ok_response({"clip": await runtime.perform_talent(talent_id)})
