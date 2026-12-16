from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from backend.routers import get_runtime, invoke, ok_response
from backend.schemas import (
    ComplianceAuditData,
    ComplianceAuditMetrics,
    ComplianceAuditRecord,
)

router = APIRouter()


def _audit_record(entry: dict[str, Any]) -> ComplianceAuditRecord:
    return ComplianceAuditRecord(
        ts_ms=int(entry.get("ts_ms", 0)),
        original_masked=str(
            entry.get("original_masked", "（旧审计记录未保存脱敏原文）")
        ),
        replaced=str(entry.get("replaced", "***")),
        matched_count=int(
            entry.get("matched_count", entry.get("replacement_count", 0))
        ),
    )


async def _viewer_count(runtime: Any) -> int:
    memory = getattr(runtime, "viewer_memory", None)
    if memory is None:
        return 0
    return int(await invoke(memory.count))


async def _compliance_audit(runtime: Any) -> dict[str, Any]:
    compliance = getattr(runtime, "compliance_filter", None)
    audio_pipeline = getattr(runtime, "audio_pipeline", None)
    entries = list(getattr(compliance, "audit", ()))
    records = [_audit_record(dict(entry)) for entry in reversed(entries)]
    llm_ttft_ms = getattr(
        runtime,
        "last_llm_ttft_ms",
        getattr(audio_pipeline, "last_ttft_ms", None),
    )
    tts_ttfb_ms = getattr(
        runtime,
        "last_tts_ttfb_ms",
        getattr(audio_pipeline, "last_ttfb_ms", None),
    )
    if tts_ttfb_ms is None:
        tts_ttfb_ms = getattr(
            getattr(runtime, "tts_client", None),
            "last_latency_ms",
            None,
        )
    return ComplianceAuditData(
        enabled=bool(getattr(compliance, "enabled", False)),
        total_records=len(records),
        records=records,
        metrics=ComplianceAuditMetrics(
            last_llm_ttft_ms=llm_ttft_ms,
            last_tts_ttfb_ms=tts_ttfb_ms,
            viewer_count=await _viewer_count(runtime),
        ),
    ).model_dump(mode="json")


@router.get("/api/compliance/audit")
async def compliance_audit(request: Request):
    runtime = get_runtime(request)
    data = await invoke(_compliance_audit, runtime)
    return ok_response(data)
