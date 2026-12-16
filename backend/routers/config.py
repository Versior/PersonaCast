from __future__ import annotations

import asyncio
import base64
import copy
import inspect
import time
from typing import Any

from fastapi import APIRouter, Request

from backend.routers import dump_model, get_runtime, invoke, ok_response
from backend.schemas import (
    ConfigPatch,
    ConfigTestData,
    ConfigTestLLMData,
    ConfigTestRequest,
    ConfigTestTTSData,
)
from backend.services.llm_client import LLMClient
from backend.services.volcengine_tts import VolcengineTTS

router = APIRouter()
_CONFIG_TEST_TIMEOUT_SEC = 12
_TTS_SAMPLE_RATE = 24000


def _failed_llm_test(message: str) -> ConfigTestLLMData:
    return ConfigTestLLMData(
        tested=True,
        ok=False,
        ttft_ms=None,
        preview=None,
        error=message,
    )


def _skipped_llm_test() -> ConfigTestLLMData:
    return ConfigTestLLMData(
        tested=False,
        ok=False,
        ttft_ms=None,
        preview=None,
        error=None,
    )


def _failed_tts_test(message: str) -> ConfigTestTTSData:
    return ConfigTestTTSData(
        tested=True,
        ok=False,
        ttfb_ms=None,
        sample_pcm_b64=None,
        sample_rate=_TTS_SAMPLE_RATE,
        duration_ms=None,
        error=message,
    )


def _skipped_tts_test() -> ConfigTestTTSData:
    return ConfigTestTTSData(
        tested=False,
        ok=False,
        ttfb_ms=None,
        sample_pcm_b64=None,
        sample_rate=_TTS_SAMPLE_RATE,
        duration_ms=None,
        error=None,
    )


def _set_writable_fallback(runtime: Any, *attribute_names: str, value: int) -> None:
    for attribute_name in attribute_names:
        descriptor = inspect.getattr_static(runtime, attribute_name, None)
        if descriptor is None:
            continue
        if isinstance(descriptor, property) and descriptor.fset is None:
            continue
        setattr(runtime, attribute_name, value)


def _set_llm_latency(runtime: Any, ttft_ms: int) -> None:
    audio_pipeline = getattr(runtime, "audio_pipeline", None)
    if audio_pipeline is not None:
        audio_pipeline.last_ttft_ms = ttft_ms
        return
    _set_writable_fallback(
        runtime,
        "last_llm_ttft_ms",
        "last_ttft_ms",
        value=ttft_ms,
    )


def _set_tts_latency(runtime: Any, ttfb_ms: int) -> None:
    audio_pipeline = getattr(runtime, "audio_pipeline", None)
    if audio_pipeline is not None:
        audio_pipeline.last_ttfb_ms = ttfb_ms
    else:
        _set_writable_fallback(
            runtime,
            "last_tts_ttfb_ms",
            "last_ttfb_ms",
            value=ttfb_ms,
        )
    record_ttfb = getattr(runtime, "_record_tts_ttfb", None)
    if callable(record_ttfb):
        record_ttfb(ttfb_ms)


async def _test_llm(config: dict[str, Any], sample_text: str, runtime: Any) -> ConfigTestLLMData:
    probe_config = copy.deepcopy(config)
    probe_llm = probe_config.setdefault("llm", {})
    probe_llm["max_tokens"] = min(int(probe_llm.get("max_tokens", 64)), 64)
    client = LLMClient(probe_config)
    started = time.perf_counter()
    parts: list[str] = []
    ttft_ms: int | None = None
    try:
        async with asyncio.timeout(_CONFIG_TEST_TIMEOUT_SEC):
            async for chunk in client.stream(
                system_prompt="这是配置连通性测试。请用一句简短中文回复，不要提及密钥或配置细节。",
                user_text=sample_text,
                cancel_event=asyncio.Event(),
            ):
                if ttft_ms is None:
                    ttft_ms = (
                        int(chunk.ttft_ms)
                        if chunk.ttft_ms is not None
                        else round((time.perf_counter() - started) * 1000)
                    )
                if chunk.text:
                    parts.append(str(chunk.text))
        preview = "".join(parts)[:2000] or None
        if preview is None:
            return _failed_llm_test("LLM 未返回文本")
        if ttft_ms is None:
            return _failed_llm_test("LLM 未返回有效响应")
        _set_llm_latency(runtime, ttft_ms)
        return ConfigTestLLMData(
            tested=True,
            ok=True,
            ttft_ms=ttft_ms,
            preview=preview,
            error=None,
        )
    except TimeoutError:
        return _failed_llm_test("LLM 测试超时（12 秒）")
    except Exception:
        return _failed_llm_test("LLM 连接测试失败")
    finally:
        await client.close()


async def _test_tts(config: dict[str, Any], sample_text: str, runtime: Any) -> ConfigTestTTSData:
    client = VolcengineTTS(config)
    started = time.perf_counter()
    pcm = bytearray()
    ttfb_ms: int | None = None
    try:
        async with asyncio.timeout(_CONFIG_TEST_TIMEOUT_SEC):
            async for chunk in client.synthesize(
                sample_text,
                emotion="neutral",
                cancel_event=asyncio.Event(),
            ):
                if not chunk.pcm:
                    continue
                if ttfb_ms is None:
                    ttfb_ms = round((time.perf_counter() - started) * 1000)
                pcm.extend(chunk.pcm)
        if ttfb_ms is None or not pcm:
            return _failed_tts_test("TTS 未返回有效音频")
        duration_ms = round(len(pcm) / (_TTS_SAMPLE_RATE * 2) * 1000)
        _set_tts_latency(runtime, ttfb_ms)
        if getattr(runtime, "tts_client", None) is not None:
            runtime.tts_client.last_latency_ms = ttfb_ms
        return ConfigTestTTSData(
            tested=True,
            ok=True,
            ttfb_ms=ttfb_ms,
            sample_pcm_b64=base64.b64encode(pcm).decode("ascii"),
            sample_rate=_TTS_SAMPLE_RATE,
            duration_ms=duration_ms,
            error=None,
        )
    except TimeoutError:
        return _failed_tts_test("TTS 测试超时（12 秒）")
    except Exception:
        return _failed_tts_test("TTS 连接测试失败")


async def _run_config_test(
    runtime: Any,
    payload: ConfigTestRequest,
) -> dict[str, Any]:
    config = await runtime.config_store.get_raw()
    llm = _skipped_llm_test()
    tts = _skipped_tts_test()
    if payload.target in {"llm", "all"}:
        llm = await _test_llm(config, payload.sample_text, runtime)
    if payload.target in {"tts", "all"}:
        tts = await _test_tts(config, payload.sample_text, runtime)
    return ConfigTestData(llm=llm, tts=tts).model_dump(mode="json")


@router.get("/api/config")
async def get_config(request: Request):
    runtime = get_runtime(request)
    config = await invoke(runtime.config_store.get)
    return ok_response({"config": config})


@router.put("/api/config")
async def update_config(request: Request, patch: ConfigPatch):
    runtime = get_runtime(request)
    config = await invoke(runtime.config_store.update_config, dump_model(patch, exclude_none=True))
    await invoke(runtime.refresh_config, config)
    return ok_response({"config": config})


@router.post("/api/config/test")
async def test_config(request: Request, payload: ConfigTestRequest):
    runtime = get_runtime(request)
    data = await invoke(_run_config_test, runtime, payload)
    return ok_response(data)
