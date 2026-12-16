from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, AsyncIterator, Mapping

import httpx

LOGGER = logging.getLogger(__name__)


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


class _ThinkTagFilter:
    _open_tag = re.compile(r"<think>", re.IGNORECASE)
    _close_tag = re.compile(r"</think>", re.IGNORECASE)

    def __init__(self) -> None:
        self._buffer = ""
        self._depth = 0

    def feed(self, text: str, *, final: bool = False) -> str:
        self._buffer += text
        output: list[str] = []
        while self._buffer:
            open_match = self._open_tag.search(self._buffer)
            close_match = self._close_tag.search(self._buffer)
            if self._depth == 0:
                next_match = min(
                    (match for match in (open_match, close_match) if match is not None),
                    key=lambda match: match.start(),
                    default=None,
                )
                if next_match is not None:
                    output.append(self._buffer[:next_match.start()])
                    self._buffer = self._buffer[next_match.end():]
                    if next_match.re is self._open_tag:
                        self._depth = 1
                    continue
                if final:
                    output.append(self._buffer)
                    self._buffer = ""
                    break
                hold_from = self._partial_tag_start(self._buffer)
                output.append(self._buffer[:hold_from])
                self._buffer = self._buffer[hold_from:]
                break

            next_match = min(
                (match for match in (open_match, close_match) if match is not None),
                key=lambda match: match.start(),
                default=None,
            )
            if next_match is None:
                if final:
                    self._buffer = ""
                    break
                self._buffer = self._buffer[self._partial_tag_start(self._buffer):]
                break
            self._buffer = self._buffer[next_match.end():]
            if next_match.re is self._open_tag:
                self._depth += 1
            else:
                self._depth -= 1
        return "".join(output)

    @staticmethod
    def _partial_tag_start(text: str) -> int:
        lowered = text.lower()
        candidates = ("<think>", "</think>")
        for start in range(max(0, len(text) - 8), len(text)):
            suffix = lowered[start:]
            if any(candidate.startswith(suffix) for candidate in candidates):
                return start
        return len(text)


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
        self._client_lock = asyncio.Lock()
        self._client_config_key = self._configuration_key(self._config)

    @staticmethod
    def _configuration_key(
        config: Mapping[str, Any] | object,
    ) -> tuple[str, float, str, tuple[tuple[str, str], ...]]:
        base_url = str(_config_value(config, "base_url")).rstrip("/")
        timeout_sec = float(_config_value(config, "timeout_sec", 30))
        api_key = str(_config_value(config, "api_key"))
        headers = (("Authorization", f"Bearer {api_key}"),) if api_key else ()
        return base_url, timeout_sec, api_key, headers

    @staticmethod
    def _llm_config(config: Mapping[str, Any] | object) -> Mapping[str, Any] | object:
        if isinstance(config, Mapping):
            return config.get("llm", config)
        return getattr(config, "llm", config)

    async def update_config(self, config: Mapping[str, Any]) -> None:
        next_config = self._llm_config(config)
        next_key = self._configuration_key(next_config)
        async with self._client_lock:
            changed = next_key != self._client_config_key
            self._config = next_config
            self._client_config_key = next_key
            if changed and self._client is not None and self._owns_client:
                await self._client.aclose()
                self._client = None
                self._owns_client = True

    async def _get_client(self) -> httpx.AsyncClient:
        async with self._client_lock:
            if self._client is None:
                _, timeout_sec, _, headers = self._client_config_key
                self._client = httpx.AsyncClient(
                    timeout=timeout_sec,
                    headers=dict(headers),
                )
                self._owns_client = True
            return self._client

    async def close(self) -> None:
        async with self._client_lock:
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
        history: Sequence[Mapping[str, str]] | None = None,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[LLMChunk]:
        if cancel_event.is_set():
            return
        client = await self._get_client()
        base_url = str(_config_value(self._config, "base_url")).rstrip("/")
        model = str(_config_value(self._config, "model"))
        api_key = str(_config_value(self._config, "api_key"))
        timeout_sec = float(_config_value(self._config, "timeout_sec", 30))
        request_messages: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt.rstrip()}
        ]
        for message in history or ():
            role = message.get("role", "")
            if role not in {"user", "assistant"}:
                continue
            content = message.get("content", "").strip()
            if content:
                request_messages.append({"role": role, "content": content})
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
        think_filter = _ThinkTagFilter()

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
                try:
                    done, _ = await asyncio.wait(
                        (line_task, cancel_task), return_when=asyncio.FIRST_COMPLETED
                    )
                    if cancel_task in done and cancel_task.result():
                        break
                    try:
                        line = line_task.result()
                    except StopAsyncIteration:
                        break
                finally:
                    for task in (line_task, cancel_task):
                        if not task.done():
                            task.cancel()
                    await asyncio.gather(line_task, cancel_task, return_exceptions=True)
                if not line.startswith("data:"):
                    if line.startswith(":"):
                        LOGGER.debug("Skipping LLM SSE heartbeat")
                    continue
                data = line[5:].strip()
                if not data:
                    LOGGER.debug("Skipping empty LLM SSE data frame")
                    continue
                if data == "[DONE]":
                    break
                try:
                    event = json.loads(data)
                except json.JSONDecodeError:
                    LOGGER.debug("Skipping malformed LLM SSE data frame")
                    continue
                if not isinstance(event, Mapping):
                    LOGGER.debug("Skipping non-object LLM SSE data frame")
                    continue
                choices = event.get("choices", [])
                if not isinstance(choices, list) or not choices or not isinstance(choices[0], Mapping):
                    continue
                delta_data = choices[0].get("delta", {})
                if not isinstance(delta_data, Mapping):
                    continue
                delta = delta_data.get("content", "")
                if isinstance(delta, list):
                    delta = "".join(
                        part.get("text", "")
                        for part in delta
                        if isinstance(part, Mapping) and isinstance(part.get("text", ""), str)
                    )
                if not isinstance(delta, str) or not delta:
                    continue
                if cancel_event.is_set():
                    break
                filtered = think_filter.feed(delta)
                if not filtered:
                    continue
                ttft_ms = None
                if not first_token_seen:
                    first_token_seen = True
                    ttft_ms = round((time.perf_counter() - request_started) * 1000)
                yield LLMChunk(text=filtered, ttft_ms=ttft_ms)
            trailing_text = think_filter.feed("", final=True)
            if trailing_text and not cancel_event.is_set():
                yield LLMChunk(text=trailing_text)
