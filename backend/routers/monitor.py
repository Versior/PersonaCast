from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response

router = APIRouter()


@router.get("/api/monitor/status")
def monitor_status(request: Request):
    runtime = get_runtime(request)
    return ok_response(runtime.get_monitor_status())


@router.post("/api/monitor/alerts/clear")
async def clear_monitor_alerts(request: Request):
    runtime = get_runtime(request)
    return ok_response(runtime.clear_monitor_alerts())


@router.get("/api/handoffs")
async def list_handoffs(request: Request):
    runtime = get_runtime(request)
    return ok_response({"items": runtime.list_handoffs()})


@router.delete("/api/handoffs/{handoff_id}")
async def dismiss_handoff(request: Request, handoff_id: str):
    runtime = get_runtime(request)
    return ok_response(runtime.dismiss_handoff(handoff_id))


@router.get("/api/reviews")
async def list_reviews(request: Request):
    runtime = get_runtime(request)
    return ok_response({"reports": await runtime.list_reviews()})


@router.post("/api/reviews/generate", status_code=201)
async def generate_review_report(request: Request):
    runtime = get_runtime(request)
    report = await runtime.generate_review_report()
    return ok_response({"report": report}, 201)


@router.get("/api/reviews/{report_id}/markdown")
async def export_review_markdown(request: Request, report_id: str):
    runtime = get_runtime(request)
    return ok_response(await runtime.export_review_markdown(report_id))


@router.delete("/api/reviews/{report_id}")
async def delete_review(request: Request, report_id: str):
    runtime = get_runtime(request)
    return ok_response(await runtime.delete_review(report_id))
