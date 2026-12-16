from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response

router = APIRouter()


@router.get("/api/compliance/audit")
async def compliance_audit(request: Request):
    runtime = get_runtime(request)
    return ok_response(await runtime.get_compliance_audit())
