from __future__ import annotations

import time
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, TypeAdapter

from backend.schemas import (
    AudioChunkMessage,
    AudioChunkPayload,
    CtrlEventMessage,
    CtrlEventPayload,
    DanmakuEventMessage,
    DanmakuEventPayload,
    HardwareTelemetryMessage,
    HardwareTelemetryPayload,
    InterruptMessage,
    InterruptPayload,
    ProductUpdateMessage,
    ProductUpdatePayload,
    RealFrameMessage,
    RealFramePayload,
    StateSnapshotMessage,
    StateSnapshotPayload,
    StoryVoteUpdateMessage,
    StoryVoteUpdatePayload,
    SubtitleDeltaMessage,
    SubtitleDeltaPayload,
    WebSocketClientMessage,
    WebSocketClientReadyMessage,
    WebSocketManualInterruptMessage,
    WebSocketPingMessage,
    WebSocketScreenFrameMessage,
    WebSocketServerMessage,
    WebSocketVoiceInputPcmMessage,
    WebSocketServerMessageType,
    PongMessage,
    PongPayload,
)

SERVER_MESSAGE_ADAPTER = TypeAdapter(WebSocketServerMessage)
CLIENT_MESSAGE_ADAPTER = TypeAdapter(WebSocketClientMessage)
SERVER_BROADCAST_TYPES = frozenset({
    "state_snapshot",
    "ctrl_event",
    "subtitle_delta",
    "interrupt",
    "danmaku_event",
    "product_update",
    "story_vote_update",
    "hardware_telemetry",
    "audio_chunk",
    "real_frame",
})
STAGE_ONLY_TYPES = frozenset({"audio_chunk", "real_frame"})

_SERVER_MODELS: dict[str, tuple[type[BaseModel], type[BaseModel]]] = {
    "state_snapshot": (StateSnapshotMessage, StateSnapshotPayload),
    "ctrl_event": (CtrlEventMessage, CtrlEventPayload),
    "subtitle_delta": (SubtitleDeltaMessage, SubtitleDeltaPayload),
    "audio_chunk": (AudioChunkMessage, AudioChunkPayload),
    "interrupt": (InterruptMessage, InterruptPayload),
    "danmaku_event": (DanmakuEventMessage, DanmakuEventPayload),
    "product_update": (ProductUpdateMessage, ProductUpdatePayload),
    "story_vote_update": (StoryVoteUpdateMessage, StoryVoteUpdatePayload),
    "hardware_telemetry": (HardwareTelemetryMessage, HardwareTelemetryPayload),
    "real_frame": (RealFrameMessage, RealFramePayload),
    "pong": (PongMessage, PongPayload),
}
_CLIENT_MODELS: dict[str, type[BaseModel]] = {
    "ping": WebSocketPingMessage,
    "client_ready": WebSocketClientReadyMessage,
    "voice_input_pcm": WebSocketVoiceInputPcmMessage,
    "manual_interrupt": WebSocketManualInterruptMessage,
    "screen_frame": WebSocketScreenFrameMessage,
}


def validate_client_message(data: Any) -> BaseModel:
    return CLIENT_MESSAGE_ADAPTER.validate_python(data, strict=True)


def validate_server_message(data: Any) -> BaseModel:
    message = SERVER_MESSAGE_ADAPTER.validate_python(data, strict=True)
    if message.type == "hardware_telemetry":
        telemetry = message.payload
        if "stage_fps" in telemetry.model_fields_set:
            raise ValueError("stage_fps_is_not_sent_in_contract_v1")
        optional_fields = ("gpu_util_percent", "vram_used_mb", "tts_latency_ms", "llm_ttft_ms")
        if any(field in telemetry.model_fields_set and getattr(telemetry, field) is None for field in optional_fields):
            raise ValueError("optional_hardware_telemetry_fields_must_be_omitted_when_unknown")
    if (
        message.type == "ctrl_event"
        and message.payload.ui == "none"
        and "ui_data" in message.payload.model_fields_set
    ):
        raise ValueError("ui_data_must_be_omitted_when_ui_is_none")
    return message


def validate_envelope(data: Any) -> BaseModel:
    if not isinstance(data, dict) or not {"type", "ts", "payload"}.issubset(data):
        raise ValueError("invalid_message_envelope")
    if not isinstance(data["type"], str) or not isinstance(data["ts"], int) or isinstance(data["ts"], bool):
        raise ValueError("invalid_message_envelope")
    if not isinstance(data["payload"], dict):
        raise ValueError("invalid_message_envelope")
    return validate_client_message(data) if data["type"] in {"ping", "client_ready", "voice_input_pcm", "manual_interrupt", "screen_frame"} else validate_server_message(data)


def _build(message_type: WebSocketServerMessageType, payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    message_model, payload_model = _SERVER_MODELS[message_type]
    payload_data = dict(payload)
    if message_type == "hardware_telemetry":
        payload_data.pop("stage_fps", None)
        payload_data = {key: value for key, value in payload_data.items() if value is not None}
    if message_type == "ctrl_event" and payload_data.get("ui") == "none":
        payload_data.pop("ui_data", None)
    validated_payload = payload_model.model_validate(payload_data)
    timestamp = time.time_ns() // 1_000_000 if ts is None else ts
    message = message_model.model_validate({"type": message_type, "ts": timestamp, "payload": validated_payload})
    message_data = message.model_dump(mode="json", by_alias=True)
    if message_type == "ctrl_event" and message_data["payload"]["ui"] == "none":
        message_data["payload"].pop("ui_data", None)
    if message_type == "hardware_telemetry":
        telemetry = message_data["payload"]
        for field in ("gpu_util_percent", "vram_used_mb", "tts_latency_ms", "llm_ttft_ms", "stage_fps"):
            if telemetry.get(field) is None or field == "stage_fps":
                telemetry.pop(field, None)
    return message_data


def build_state_snapshot(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("state_snapshot", payload, ts)


def build_ctrl_event(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("ctrl_event", payload, ts)


def build_subtitle_delta(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("subtitle_delta", payload, ts)


def build_audio_chunk(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("audio_chunk", payload, ts)


def build_interrupt(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("interrupt", payload, ts)


def build_danmaku_event(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("danmaku_event", payload, ts)


def build_product_update(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("product_update", payload, ts)


def build_story_vote_update(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("story_vote_update", payload, ts)


def build_hardware_telemetry(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("hardware_telemetry", payload, ts)


def build_real_frame(payload: dict[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build("real_frame", payload, ts)


def build_pong(client_ts: int, ts: int | None = None) -> dict[str, Any]:
    server_ts = time.time_ns() // 1_000_000 if ts is None else ts
    return _build("pong", {"client_ts": client_ts, "server_ts": server_ts}, server_ts)


def _build_client(message_type: str, payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    message_model = _CLIENT_MODELS[message_type]
    timestamp = time.time_ns() // 1_000_000 if ts is None else ts
    message = message_model.model_validate({"type": message_type, "ts": timestamp, "payload": dict(payload)})
    return message.model_dump(mode="json", by_alias=True)


def build_ping(payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build_client("ping", payload, ts)


def build_client_ready(payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build_client("client_ready", payload, ts)


def build_voice_input_pcm(payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build_client("voice_input_pcm", payload, ts)


def build_manual_interrupt(payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build_client("manual_interrupt", payload, ts)


def build_screen_frame(payload: Mapping[str, Any], ts: int | None = None) -> dict[str, Any]:
    return _build_client("screen_frame", payload, ts)
