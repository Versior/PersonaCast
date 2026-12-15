from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass
from typing import Any, AsyncIterator, Mapping

import httpx

SYSTEM_PROMPT_CONSTRAINT = '你是 PersonaCast 的直播数字人。每次回复必须以 <ctrl emotion="..." motion="..." ui="..."/> 开头，标签后紧接口语台词。不得输出 Markdown、JSON、括号说明或舞台指令。emotion、motion、ui 只能使用系统给定的枚举值。'


@dataclass(frozen=True)
class LLMChunk:
    text: str
    ttft_ms: int | None = None


def _config_value(config: Mapping[str, Any] | object, key: str, default: Any = "") -> Any:
    if isinstance(config, Mapping):
        return config.get(key, default)
    return getattr(config, key, default)


def _image_part(image: Mapping[str, str]) -> dict[str, Any]:
    mime_type = image.get("mime_type", "image/jpeg")
    encoded = image.get("base64", "")
    if image.get("url"):
        image_url = image["url"]
    else:
        image_url = f"data:{mime_type};base64,{encoded}"
    return {"type": "image_url", "image_url": {"url": image_url}}


def _audio_part(audio: Mapping[str, str]) -> dict[str, Any]:
    return {
        "type": "input_audio",
        "input_audio": {
            "data": audio.get("base64", ""),
            "format": audio.get("format", "pcm16"),
        },
    }


class LLMClient:
    def __init__(
        self,
        config: Mapping[str, Any] | object,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        if isinstance(config, Mapping):
            self._config = config.get("llm", config)
        else:
            self._config = getattr(config, "llm", config)
        self._client = client
        self._owns_client = client is None

    async def close(self) -> None:
        if self._client is not None and self._owns_client:
            await self._client.aclose()
            self._client = None

    async def stream(
        self,
        *,
        system_prompt: str,
        user_text: str,
        images: list[Mapping[str, str]] | None = None,
        audio: Mapping[str, str] | None = None,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[LLMChunk]:
        if cancel_event.is_set():
            return
        owns_request_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=None)
        base_url = str(_config_value(self._config, "base_url")).rstrip("/")
        model = str(_config_value(self._config, "model"))
        api_key = str(_config_value(self._config, "api_key"))
        timeout_sec = float(_config_value(self._config, "timeout_sec", 30))
        request_messages: list[dict[str, Any]] = [
            {"role": "system", "content": f"{system_prompt.rstrip()}\n{SYSTEM_PROMPT_CONSTRAINT}"}
        ]
        user_content: list[dict[str, Any]] = [{"type": "text", "text": user_text}]
        user_content.extend(_image_part(image) for image in images or [])
        if audio is not None:
            user_content.append(_audio_part(audio))
        if len(user_content) == 1:
            request_messages.append({"role": "user", "content": user_text})
        else:
            request_messages.append({"role": "user", "content": user_content})

        request_started = time.perf_counter()
        first_token_seen = False
        request_payload = {
            "model": model,
            "messages": request_messages,
            "temperature": float(_config_value(self._config, "temperature", 0.7)),
            "max_tokens": int(_config_value(self._config, "max_tokens", 1024)),
            "stream": True,
        }
        headers = {"Accept": "text/event-stream", "Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        try:
            async with client.stream(
                "POST",
                f"{base_url}/chat/completions",
                json=request_payload,
                headers=headers,
                timeout=timeout_sec,
            ) as response:
                response.raise_for_status()
                line_iterator = response.aiter_lines().__aiter__()
                while not cancel_event.is_set():
                    line_task = asyncio.create_task(line_iterator.__anext__())
                    cancel_task = asyncio.create_task(cancel_event.wait())
                    done, pending = await asyncio.wait(
                        (line_task, cancel_task), return_when=asyncio.FIRST_COMPLETED
                    )
                    for task in pending:
                        task.cancel()
                    if cancel_task in done and cancel_task.result():
                        line_task.cancel()
                        await asyncio.gather(line_task, return_exceptions=True)
                        break
                    cancel_task.cancel()
                    await asyncio.gather(cancel_task, return_exceptions=True)
                    try:
                        line = line_task.result()
                    except StopAsyncIteration:
                        break
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    event = json.loads(data)
                    choices = event.get("choices", [])
                    if not choices:
                        continue
                    delta = choices[0].get("delta", {}).get("content", "")
                    if isinstance(delta, list):
                        delta = "".join(part.get("text", "") for part in delta if isinstance(part, dict))
                    if not delta:
                        continue
                    if cancel_event.is_set():
                        break
                    ttft_ms = None
                    if not first_token_seen:
                        first_token_seen = True
                        ttft_ms = round((time.perf_counter() - request_started) * 1000)
                    yield LLMChunk(text=str(delta), ttft_ms=ttft_ms)
        finally:
            if owns_request_client:
                await client.aclose()
