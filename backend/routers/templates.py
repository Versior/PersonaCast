from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import TemplateSeedRequest

router = APIRouter()


@router.post("/api/templates/seed")
async def seed_templates(request: Request, payload: TemplateSeedRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.seed_templates(payload.kind))
