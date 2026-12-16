from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import OperatorInterruptRequest, OperatorTakeoverRequest

router = APIRouter()


@router.post("/api/operator/takeover")
async def takeover(request: Request, body: OperatorTakeoverRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.operator_takeover(body))


@router.post("/api/operator/interrupt")
async def interrupt(request: Request, body: OperatorInterruptRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.operator_interrupt(body, require_session=True))
