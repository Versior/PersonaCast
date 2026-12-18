from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import KnowledgeCreateRequest, KnowledgeUpdateRequest

router = APIRouter()


@router.get("/api/knowledge")
async def list_knowledge(request: Request):
    runtime = get_runtime(request)
    return ok_response({"entries": await runtime.list_knowledge()})


@router.post("/api/knowledge", status_code=201)
async def create_knowledge(request: Request, payload: KnowledgeCreateRequest):
    runtime = get_runtime(request)
    return ok_response({"entry": await runtime.create_knowledge(payload)}, 201)


@router.put("/api/knowledge/{entry_id}")
async def update_knowledge(
    request: Request,
    entry_id: str,
    payload: KnowledgeUpdateRequest,
):
    runtime = get_runtime(request)
    return ok_response({"entry": await runtime.update_knowledge(entry_id, payload)})


@router.delete("/api/knowledge/{entry_id}")
async def delete_knowledge(request: Request, entry_id: str):
    runtime = get_runtime(request)
    return ok_response(await runtime.delete_knowledge(entry_id))


@router.post("/api/knowledge/seed")
async def seed_knowledge(request: Request):
    runtime = get_runtime(request)
    return ok_response(await runtime.seed_knowledge())
