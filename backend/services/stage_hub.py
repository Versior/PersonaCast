from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import deque
from dataclasses import dataclass, field
from collections.abc import Mapping
from typing import Any, Callable

from pydantic import ValidationError
from starlette.websockets import WebSocket, WebSocketDisconnect

from backend.protocol.messages import (
    SERVER_BROADCAST_TYPES,
    STAGE_ONLY_TYPES,
    build_audio_chunk,
    build_ctrl_event,
    build_danmaku_event,
    build_hardware_telemetry,
    build_interrupt,
    build_product_update,
    build_pong,
    build_real_frame,
    build_state_snapshot,
    build_story_vote_update,
    build_subtitle_delta,
    validate_client_message,
    validate_server_message,
)
from backend.schemas import StageClipEvent, StageClipPayload

LOGGER = logging.getLogger(__name__)
MAX_QUEUE_BYTES = 8 * 1024 * 1024
IDLE_TIMEOUT_SEC = 45
PROTOCOL_WINDOW_SEC = 10
PROTOCOL_ERROR_LIMIT = 5


@dataclass
class _QueuedMessage:
    message_type: str
    encoded: str
    size: int
    utterance_id: str | None = None


@dataclass(eq=False)
class _Client:
    websocket: WebSocket
    role: str
    queue: deque[_QueuedMessage] = field(default_factory=deque)
    queue_bytes: int = 0
    queue_changed: asyncio.Event = field(default_factory=asyncio.Event)
    close_requested: tuple[int, str] | None = None
    close_sent: bool = False
    sender_task: asyncio.Task[None] | None = None
    ready: bool = False
    transparent: bool | None = None
    renderer_capabilities: dict[str, bool] = field(default_factory=dict)
    last_message_at: float = field(default_factory=time.monotonic)
    protocol_errors: deque[float] = field(default_factory=deque)


class StageHub:
    def __init__(
        self,
        snapshot_provider: Callable[[], dict[str, Any]],
        client_message_handler: Callable[[str, Any], Any] | None = None,
    ) -> None:
        self._snapshot_provider = snapshot_provider
        self._client_message_handler = client_message_handler
        self._clients: set[_Client] = set()
        self._lock = asyncio.Lock()

    @property
    def client_count(self) -> int:
        return len(self._clients)

    async def _snapshot(self) -> dict[str, Any]:
        snapshot = self._snapshot_provider()
        if asyncio.iscoroutine(snapshot):
            snapshot = await snapshot
        return build_state_snapshot(snapshot)

    async def _send_initial_snapshot(self, websocket: WebSocket) -> None:
        await websocket.send_text(json.dumps(await self._snapshot(), ensure_ascii=False, separators=(",", ":")))

    async def handle_websocket(self, websocket: WebSocket) -> None:
        role = websocket.query_params.get("role", "stage")
        await websocket.accept()
        if role not in {"stage", "console"}:
            await websocket.close(code=1008, reason="policy_violation")
            return

        client = _Client(websocket=websocket, role=role)
        async with self._lock:
            self._clients.add(client)
        try:
            await self._send_initial_snapshot(websocket)
        except Exception:
            LOGGER.exception("Failed to send initial stage snapshot")
            async with self._lock:
                self._clients.discard(client)
            await websocket.close(code=1011, reason="internal_error")
            return

        client.sender_task = asyncio.create_task(self._send_loop(client))

        try:
            await self._receive_loop(client)
        except WebSocketDisconnect:
            return
        except Exception:
            LOGGER.exception("Stage WebSocket failed")
            await self._request_close(client, 1011, "internal_error")
        finally:
            client.queue_changed.set()
            sender_task = client.sender_task
            if sender_task is not None:
                if client.close_requested is not None:
                    await asyncio.gather(sender_task, return_exceptions=True)
                    if not client.close_sent:
                        code, reason = client.close_requested
                        try:
                            await websocket.close(code=code, reason=reason)
                            client.close_sent = True
                        except (RuntimeError, WebSocketDisconnect):
                            LOGGER.debug("WebSocket closed before close frame could be sent")
                else:
                    sender_task.cancel()
                    await asyncio.gather(sender_task, return_exceptions=True)
            async with self._lock:
                self._clients.discard(client)

    async def _receive_loop(self, client: _Client) -> None:
        while True:
            remaining = IDLE_TIMEOUT_SEC - (time.monotonic() - client.last_message_at)
            if remaining <= 0:
                await self._request_close(client, 1000, "idle_timeout")
                return
            try:
                incoming = await asyncio.wait_for(client.websocket.receive(), timeout=remaining)
            except asyncio.TimeoutError:
                await self._request_close(client, 1000, "idle_timeout")
                return

            if incoming["type"] == "websocket.disconnect":
                return
            if "bytes" in incoming and incoming["bytes"] is not None:
                await self._request_close(client, 1003, "unsupported_data")
                return
            text = incoming.get("text")
            if not isinstance(text, str):
                await self._record_protocol_error(client, "Non-text WebSocket frame")
                continue

            client.last_message_at = time.monotonic()
            try:
                data = json.loads(text)
                envelope = validate_client_message(data)
            except (json.JSONDecodeError, TypeError, ValueError, ValidationError):
                await self._record_protocol_error(client, "Invalid JSON or client message")
                continue

            payload = envelope.payload
            if not client.ready:
                if envelope.type != "client_ready":
                    await self._record_protocol_error(client, "client_ready must be the first client message")
                    continue
                if payload.role != client.role:
                    await self._request_close(client, 1008, "role_mismatch")
                    return
                client.ready = True
                client.transparent = payload.transparent
                client.renderer_capabilities = payload.renderer_capabilities.model_dump()
                await self._enqueue(client, await self._snapshot())
                continue

            if envelope.type == "client_ready":
                if payload.role != client.role:
                    await self._request_close(client, 1008, "role_mismatch")
                    return
                client.transparent = payload.transparent
                client.renderer_capabilities = payload.renderer_capabilities.model_dump()
                await self._enqueue(client, await self._snapshot())
            elif envelope.type == "ping":
                await self._enqueue(client, build_pong(payload.client_ts))
            elif envelope.type == "screen_frame" and client.role != "console":
                await self._request_close(client, 1008, "policy_violation")
                return
            elif self._client_message_handler is not None:
                result = self._client_message_handler(client.role, envelope)
                if asyncio.iscoroutine(result):
                    await result

    async def _record_protocol_error(self, client: _Client, message: str) -> None:
        now = time.monotonic()
        client.protocol_errors.append(now)
        while client.protocol_errors and now - client.protocol_errors[0] > PROTOCOL_WINDOW_SEC:
            client.protocol_errors.popleft()
        LOGGER.warning("Invalid WebSocket message from %s: %s", client.role, message)
        if len(client.protocol_errors) >= PROTOCOL_ERROR_LIMIT:
            await self._request_close(client, 1008, "protocol_violation")

    async def broadcast(self, message: Mapping[str, Any]) -> None:
        message_data = dict(message)
        envelope = validate_server_message(message_data)
        if envelope.type not in SERVER_BROADCAST_TYPES:
            raise ValueError(f"message_not_broadcastable:{envelope.type}")
        async with self._lock:
            clients = tuple(self._clients)
        for client in clients:
            if envelope.type in STAGE_ONLY_TYPES and client.role != "stage":
                continue
            await self._enqueue(client, message_data)

    async def broadcast_state_snapshot(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_state_snapshot(dict(payload), ts))

    async def broadcast_ctrl_event(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_ctrl_event(dict(payload), ts))

    async def broadcast_subtitle_delta(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_subtitle_delta(dict(payload), ts))

    async def broadcast_audio_chunk(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_audio_chunk(dict(payload), ts))

    async def broadcast_interrupt(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_interrupt(dict(payload), ts))

    async def broadcast_danmaku_event(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_danmaku_event(dict(payload), ts))

    async def broadcast_product_update(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_product_update(dict(payload), ts))

    async def broadcast_story_vote_update(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_story_vote_update(dict(payload), ts))

    async def broadcast_hardware_telemetry(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_hardware_telemetry(dict(payload), ts))

    async def broadcast_real_frame(self, payload: Mapping[str, Any], ts: int | None = None) -> None:
        await self.broadcast(build_real_frame(dict(payload), ts))

    async def broadcast_stage_clip(self, payload: Mapping[str, Any]) -> None:
        message = StageClipEvent(
            ts=time.time_ns() // 1_000_000,
            payload=StageClipPayload.model_validate(dict(payload)),
        ).model_dump(mode="json")
        async with self._lock:
            clients = tuple(self._clients)
        for client in clients:
            await self._enqueue(client, message)

    async def clear_audio_queue(self, utterance_id: str | None = None) -> None:
        async with self._lock:
            for client in self._clients:
                retained: deque[_QueuedMessage] = deque()
                while client.queue:
                    item = client.queue.popleft()
                    matches_utterance = utterance_id is None or item.utterance_id == utterance_id
                    if item.message_type == "audio_chunk" and matches_utterance:
                        client.queue_bytes -= item.size
                    else:
                        retained.append(item)
                client.queue = retained
                client.queue_changed.set()

    async def _enqueue(self, client: _Client, message: dict[str, Any]) -> None:
        envelope = validate_server_message(message)
        if envelope.type in STAGE_ONLY_TYPES and client.role != "stage":
            return
        encoded = json.dumps(message, ensure_ascii=False, separators=(",", ":"))
        utterance_id = envelope.payload.utterance_id if envelope.type == "audio_chunk" else None
        queued = _QueuedMessage(envelope.type, encoded, len(encoded.encode("utf-8")), utterance_id)
        if queued.size > MAX_QUEUE_BYTES:
            await self._request_close(client, 1013, "try_again_later")
            return

        async with self._lock:
            if client.close_requested is not None:
                return
            client.queue.append(queued)
            client.queue_bytes += queued.size
            if client.queue_bytes > MAX_QUEUE_BYTES:
                self._discard_queued_type(client, "real_frame")
                self._discard_queued_type(client, "hardware_telemetry")
            if client.queue_bytes > MAX_QUEUE_BYTES:
                client.close_requested = (1013, "try_again_later")
            client.queue_changed.set()

    @staticmethod
    def _discard_queued_type(client: _Client, message_type: str) -> None:
        retained: deque[_QueuedMessage] = deque()
        while client.queue:
            item = client.queue.popleft()
            if item.message_type == message_type:
                client.queue_bytes -= item.size
            else:
                retained.append(item)
        client.queue = retained

    async def _request_close(self, client: _Client, code: int, reason: str) -> None:
        async with self._lock:
            if client.close_requested is None:
                client.close_requested = (code, reason)
            client.queue_changed.set()

    async def _send_loop(self, client: _Client) -> None:
        while True:
            await client.queue_changed.wait()
            client.queue_changed.clear()
            while client.queue:
                async with self._lock:
                    if client.close_requested is not None:
                        break
                    item = client.queue.popleft()
                    client.queue_bytes -= item.size
                await client.websocket.send_text(item.encoded)
            if client.close_requested is not None:
                code, reason = client.close_requested
                await client.websocket.close(code=code, reason=reason)
                client.close_sent = True
                return
