from __future__ import annotations

import asyncio
import gzip
import json
import math
import os
import struct
import uuid
from dataclasses import dataclass
from typing import Any, AsyncIterator, Mapping

from websockets.asyncio.client import connect

_WS_URL = "wss://openspeech.bytedance.com/api/v3/tts/bidirection"
_AUDIO_CHUNK_BYTES = 1920
_EMOTION_MAP = {
    "neutral": ("neutral", None, 1.0),
    "happy": ("happy", "[happy]", 1.2),
    "excited": ("excited", "[excited]", 1.4),
    "surprised": ("surprised", "[surprised]", 1.3),
    "sad": ("sad", "[sad]", 1.1),
    "angry": ("angry", "[angry]", 1.2),
    "thinking": ("neutral", "[thinking]", 1.0),
    "whisper": ("neutral", "[whispering]", 0.8),
}


@dataclass(frozen=True)
class WordTimestamp:
    word: str
    start_ms: int
    end_ms: int


@dataclass(frozen=True)
class AudioChunk:
    pcm: bytes
    seq: int
    timestamps: tuple[WordTimestamp, ...]
    rms: float
    viseme: str
    openness: float
    is_final: bool


@dataclass(frozen=True)
class _ServerMessage:
    message_type: int
    event_id: int | None
    payload: bytes
    error_code: int | None = None


class _StyleRejected(RuntimeError):
    """The upstream rejected the optional textual emotion marker."""


def _read_config(config: Mapping[str, Any] | object, key: str, env_name: str) -> str:
    env_value = os.environ.get(env_name)
    if env_value:
        return env_value
    value = config.get(key, "") if isinstance(config, Mapping) else getattr(config, key, "")
    return str(value or "")


def _config_number(config: Mapping[str, Any] | object, key: str, default: float) -> float:
    value = config.get(key, default) if isinstance(config, Mapping) else getattr(config, key, default)
    return float(value)


def _encode_event(event_id: int, *, session_id: str = "", payload: dict[str, Any] | None = None) -> bytes:
    frame = bytearray(b"\x11\x14\x10\x00")
    frame.extend(struct.pack(">i", event_id))
    if session_id:
        encoded_session = session_id.encode("utf-8")
        frame.extend(struct.pack(">I", len(encoded_session)))
        frame.extend(encoded_session)
    if payload is not None:
        encoded_payload = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        frame.extend(struct.pack(">I", len(encoded_payload)))
        frame.extend(encoded_payload)
    return bytes(frame)


def _decode_server_message(frame: bytes) -> _ServerMessage:
    if len(frame) < 8:
        raise ValueError("Invalid Volcengine TTS binary frame")
    message_type = frame[1] >> 4
    flags = frame[1] & 0x0F
    offset = (frame[0] & 0x0F) * 4
    if message_type == 0x0F:
        error_code, payload_size = struct.unpack_from(">II", frame, offset)
        payload = frame[offset + 8:offset + 8 + payload_size]
        return _ServerMessage(message_type, None, _decompress(frame, payload), error_code)

    event_id = None
    if flags & 0x04:
        event_id = struct.unpack_from(">i", frame, offset)[0]
        offset += 4
        if event_id in {150, 152, 153, 250, 350, 351, 352, 359, 362}:
            session_size = struct.unpack_from(">I", frame, offset)[0]
            offset += 4 + session_size
    elif flags in {0x1, 0x3}:
        offset += 4

    if offset == len(frame):
        return _ServerMessage(message_type, event_id, b"")
    payload_size = struct.unpack_from(">I", frame, offset)[0]
    payload = frame[offset + 4:offset + 4 + payload_size]
    return _ServerMessage(message_type, event_id, _decompress(frame, payload))


def _decompress(frame: bytes, payload: bytes) -> bytes:
    return gzip.decompress(payload) if frame[2] & 0x0F == 1 else payload


def _timestamps(payload: Any) -> list[WordTimestamp]:
    if not isinstance(payload, dict):
        return []
    sentence = payload.get("sentence", {})
    entries = sentence.get("words", []) if isinstance(sentence, dict) else []
    return [
        WordTimestamp(
            word=str(entry.get("text", entry.get("word", ""))),
            start_ms=int(entry.get("start_time", entry.get("start_ms", 0))),
            end_ms=int(entry.get("end_time", entry.get("end_ms", 0))),
        )
        for entry in entries
        if isinstance(entry, dict)
    ]


def _rms(pcm: bytes) -> float:
    sample_bytes = pcm[:len(pcm) - len(pcm) % 2]
    count = len(sample_bytes) // 2
    if count == 0:
        return 0.0
    squared_total = sum(sample[0] ** 2 for sample in struct.iter_unpack("<h", sample_bytes))
    return round(math.sqrt(squared_total / count) / 32768.0, 3)


def _audio_timestamps(
    words: list[WordTimestamp], start_ms: int, end_ms: int
) -> tuple[WordTimestamp, ...]:
    return tuple(
        word
        for word in words
        if start_ms <= (word.start_ms + word.end_ms) / 2 < end_ms
    )


class VolcengineTTS:
    def __init__(self, config: Mapping[str, Any] | object, *, websocket_url: str = _WS_URL) -> None:
        self._config = config.get("tts", config) if isinstance(config, Mapping) else getattr(config, "tts", config)
        self._websocket_url = websocket_url

    async def synthesize(
        self,
        text: str,
        *,
        emotion: str,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[AudioChunk]:
        if cancel_event.is_set():
            return
        if emotion not in _EMOTION_MAP:
            emotion = "neutral"
        tts_emotion, style_tag, emotion_scale = _EMOTION_MAP[emotion]
        for attempt in range(2):
            request_text = f"{style_tag}{text}" if style_tag and attempt == 0 else text
            try:
                async for audio_chunk in self._synthesize_once(
                    text,
                    request_text=request_text,
                    tts_emotion=tts_emotion,
                    emotion_scale=emotion_scale,
                    cancel_event=cancel_event,
                ):
                    yield audio_chunk
                return
            except _StyleRejected:
                if attempt == 0 and style_tag:
                    continue
                raise

    async def _synthesize_once(
        self,
        text: str,
        *,
        request_text: str,
        tts_emotion: str,
        emotion_scale: float,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[AudioChunk]:
        app_id = _read_config(self._config, "app_id", "VOLCENGINE_TTS_APP_ID")
        access_token = _read_config(self._config, "access_token", "VOLCENGINE_TTS_ACCESS_TOKEN")
        resource_id = _read_config(self._config, "resource_id", "VOLCENGINE_TTS_RESOURCE_ID")
        voice_type = _read_config(self._config, "voice_type", "VOLCENGINE_TTS_VOICE_TYPE")
        cluster = _read_config(self._config, "cluster", "VOLCENGINE_TTS_CLUSTER")
        headers = {
            "X-Api-App-Key": app_id,
            "X-Api-Access-Key": access_token,
            "X-Api-Resource-Id": resource_id,
            "X-Api-Connect-Id": str(uuid.uuid4()),
        }
        session_payload = {
            "app": {"appid": app_id, "token": access_token, "cluster": cluster},
            "user": {"uid": "personacast"},
            "audio": {
                "voice_type": voice_type,
                "encoding": "pcm",
                "sample_rate": 24000,
                "speed_ratio": _config_number(self._config, "speed_ratio", 1.0),
                "loudness_ratio": _config_number(self._config, "loudness_ratio", 1.0),
                "emotion": tts_emotion,
                "emotion_scale": emotion_scale,
                "with_timestamp": "word",
                "enable_timestamp": True,
            },
        }
        request_payload = {
            "reqid": str(uuid.uuid4()),
            "text": request_text,
            "text_type": "plain",
            "operation": "submit",
            "with_timestamp": "word",
        }
        session_id = str(uuid.uuid4())
        pcm_buffer = bytearray()
        words: list[WordTimestamp] = []
        pending_pcm: bytes | None = None
        audio_offset_ms = 0
        chunk_seq = 0

        async with connect(
            self._websocket_url,
            additional_headers=headers,
            open_timeout=10,
            ping_interval=20,
            ping_timeout=20,
            max_size=None,
        ) as websocket:
            await websocket.send(_encode_event(1))
            await self._receive_expected(websocket, {50})
            await websocket.send(_encode_event(100, session_id=session_id, payload=session_payload))
            await self._receive_expected(websocket, {150})
            await websocket.send(_encode_event(200, session_id=session_id, payload=request_payload))

            receive_task = asyncio.create_task(websocket.recv())
            cancel_task = asyncio.create_task(cancel_event.wait())
            session_finished = False
            cancelled = False
            try:
                while not session_finished:
                    done, _ = await asyncio.wait((receive_task, cancel_task), return_when=asyncio.FIRST_COMPLETED)
                    if cancel_task in done and cancel_task.result():
                        cancelled = True
                        break

                    frame = receive_task.result()
                    receive_task = asyncio.create_task(websocket.recv())
                    if not isinstance(frame, bytes):
                        continue
                    message = _decode_server_message(frame)
                    if message.message_type == 0x0F:
                        detail = message.payload.decode("utf-8", errors="replace")
                        raise RuntimeError(f"Volcengine TTS server error {message.error_code}: {detail}")
                    if message.event_id in {51, 153}:
                        detail = message.payload.decode("utf-8", errors="replace")
                        if any(marker in detail.lower() for marker in ("emotion", "style")) or "情绪" in detail or "风格" in detail:
                            raise _StyleRejected(f"Volcengine TTS rejected style tag: {detail}")
                        raise RuntimeError(f"Volcengine TTS session failed: {detail}")
                    if message.event_id in {350, 351, 352}:
                        if message.payload.startswith(b"{"):
                            response = json.loads(message.payload.decode("utf-8"))
                            words.extend(_timestamps(response.get("result", response)))
                        elif message.event_id == 352:
                            pcm_buffer.extend(message.payload)
                    elif message.message_type == 0x0B:
                        pcm_buffer.extend(message.payload)
                    elif message.event_id == 152:
                        session_finished = True

                    while len(pcm_buffer) >= _AUDIO_CHUNK_BYTES:
                        pcm = bytes(pcm_buffer[:_AUDIO_CHUNK_BYTES])
                        del pcm_buffer[:_AUDIO_CHUNK_BYTES]
                        if pending_pcm is not None:
                            yield self._make_chunk(pending_pcm, chunk_seq, words, audio_offset_ms, final=False)
                            chunk_seq += 1
                            audio_offset_ms += 40
                        pending_pcm = pcm
            finally:
                cancel_task.cancel()
                receive_task.cancel()
                await asyncio.gather(cancel_task, receive_task, return_exceptions=True)

            if cancelled:
                await websocket.send(_encode_event(102, session_id=session_id))
                await self._receive_expected(websocket, {152})
            await websocket.send(_encode_event(2))
            await self._receive_expected(websocket, {52})
            if cancelled:
                return
            if pcm_buffer:
                if pending_pcm is not None:
                    yield self._make_chunk(pending_pcm, chunk_seq, words, audio_offset_ms, final=False)
                    chunk_seq += 1
                    audio_offset_ms += 40
                pending_pcm = bytes(pcm_buffer)
            if pending_pcm is not None:
                yield self._make_chunk(pending_pcm, chunk_seq, words, audio_offset_ms, final=True)

    @staticmethod
    async def _receive_expected(websocket: Any, expected_events: set[int]) -> _ServerMessage:
        while True:
            frame = await websocket.recv()
            if not isinstance(frame, bytes):
                continue
            message = _decode_server_message(frame)
            if message.message_type == 0x0F:
                detail = message.payload.decode("utf-8", errors="replace")
                raise RuntimeError(f"Volcengine TTS connection error {message.error_code}: {detail}")
            if message.event_id in expected_events:
                return message
            if message.event_id in {51, 153}:
                detail = message.payload.decode("utf-8", errors="replace")
                raise RuntimeError(f"Volcengine TTS startup failed: {detail}")

    @staticmethod
    def _make_chunk(
        pcm: bytes,
        seq: int,
        words: list[WordTimestamp],
        offset_ms: int,
        *,
        final: bool,
    ) -> AudioChunk:
        duration_ms = len(pcm) / 48
        chunk_words = _audio_timestamps(words, offset_ms, offset_ms + duration_ms)
        samples = struct.iter_unpack("<h", pcm[:len(pcm) - len(pcm) % 2])
        sample_values = [sample[0] / 32768.0 for sample in samples]
        rms_unrounded = math.sqrt(sum(value * value for value in sample_values) / max(len(sample_values), 1))
        rms = round(rms_unrounded, 3)
        zero_crossings = sum(
            (left < 0) != (right < 0)
            for left, right in zip(sample_values, sample_values[1:])
        )
        zero_crossing_rate = zero_crossings / max(len(sample_values) - 1, 1)
        difference_energy = sum(
            (right - left) ** 2
            for left, right in zip(sample_values, sample_values[1:])
        ) / max(len(sample_values) - 1, 1)
        high_frequency_proxy = math.sqrt(difference_energy) / max(rms_unrounded, 0.001)
        openness = round(min(1.0, max(0.0, rms_unrounded * 2.0)), 3)
        if rms_unrounded < 0.015:
            viseme = "sil"
        elif high_frequency_proxy > 1.35 or zero_crossing_rate > 0.22:
            viseme = "ih" if openness < 0.55 else "ee"
        elif openness > 0.65:
            viseme = "aa"
        elif high_frequency_proxy < 0.55:
            viseme = "ou"
        else:
            viseme = "oh"
        return AudioChunk(
            pcm=pcm,
            seq=seq,
            timestamps=chunk_words,
            rms=rms,
            viseme=viseme,
            openness=openness,
            is_final=final,
        )

