from __future__ import annotations

import asyncio
import gzip
import json
import logging
import math
import os
import re
import struct
import uuid
from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass
from enum import Enum, auto
from typing import Any

import websockets.exceptions as websocket_exceptions
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed
from websockets.protocol import State

_WS_URL = "wss://openspeech.bytedance.com/api/v3/tts/bidirection"
_AUDIO_CHUNK_BYTES = 1920
_CANCEL_DRAIN_TIMEOUT_SEC = 0.5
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
LOGGER = logging.getLogger(__name__)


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


class _TextStreamEnd(Enum):
    END = auto()


@dataclass(frozen=True, slots=True)
class _TextStreamError:
    error: Exception


_TEXT_STREAM_END = _TextStreamEnd.END
_TextStreamItem = str | _TextStreamEnd | _TextStreamError


class _StyleRejected(RuntimeError):
    """The upstream rejected the optional textual emotion marker."""


class VolcengineTTSHandshakeError(RuntimeError):
    def __init__(self, status_code: int | None, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail
        status = f"HTTP {status_code}" if status_code is not None else "HTTP unknown"
        super().__init__(f"Volcengine TTS handshake failed ({status}): {detail}")


def _sanitize_handshake_detail(body: bytes | bytearray | str, credentials: tuple[str, ...]) -> str:
    text = body.decode("utf-8", errors="replace") if isinstance(body, (bytes, bytearray)) else str(body)
    for credential in credentials:
        if credential:
            text = text.replace(credential, "[redacted]")
    text = re.sub(
        r'(?i)(authorization\s*[:=]\s*["\']?)[^"\'\r\n,}]+',
        r"\1[redacted]",
        text,
    )
    text = re.sub(
        r'(?i)("?(?:x-api-)?(?:app[_-]?(?:id|key)|access[_-]?(?:key|token)|connect[_-]?id|token|authorization|cookie|secret|api[_-]?key)"?\s*[:=]\s*"?)[^",}\s]+',
        r'\1[redacted]',
        text,
    )
    text = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._~+/-]+=*", r"\1[redacted]", text)
    text = " ".join(text.split())
    return text[:400] or "服务端拒绝 WebSocket 握手"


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
    encoded_payload = json.dumps(
        payload if payload is not None else {},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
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
        if offset + 8 > len(frame):
            return _ServerMessage(message_type, None, b"")
        error_code, payload_size = struct.unpack_from(">II", frame, offset)
        payload = frame[offset + 8:min(len(frame), offset + 8 + payload_size)]
        return _ServerMessage(message_type, None, _decompress(frame, payload), error_code)

    event_id = None
    if flags & 0x04:
        if offset + 4 > len(frame):
            return _ServerMessage(message_type, None, b"")
        event_id = struct.unpack_from(">i", frame, offset)[0]
        offset += 4
        id_events = {50, 51, 52, 150, 152, 153, 250, 350, 351, 352, 359, 362}
        if event_id in id_events:
            if offset + 4 > len(frame):
                return _ServerMessage(message_type, event_id, b"")
            id_size = struct.unpack_from(">I", frame, offset)[0]
            if offset + 4 + id_size <= len(frame):
                offset += 4 + id_size
            else:
                return _ServerMessage(message_type, event_id, b"")
    elif flags in {0x1, 0x3}:
        offset += 4

    if offset >= len(frame) or offset + 4 > len(frame):
        return _ServerMessage(message_type, event_id, b"")
    payload_size = struct.unpack_from(">I", frame, offset)[0]
    payload = frame[offset + 4:min(len(frame), offset + 4 + payload_size)]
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


def _audio_timestamps(
    words: list[WordTimestamp], start_ms: int, end_ms: int
) -> tuple[WordTimestamp, ...]:
    return tuple(
        word
        for word in words
        if start_ms <= (word.start_ms + word.end_ms) / 2 < end_ms
    )


def _is_style_rejection(detail: str) -> bool:
    normalized = detail.casefold()
    return any(
        marker in normalized
        for marker in (
            "emotion",
            "style",
            "unsupported tag",
            "invalid tag",
            "[happy]",
            "[whispering]",
            "情绪",
            "风格",
        )
    )


class VolcengineTTS:
    def __init__(self, config: Mapping[str, Any] | object, *, websocket_url: str = _WS_URL) -> None:
        self._config = config.get("tts", config) if isinstance(config, Mapping) else getattr(config, "tts", config)
        self._websocket_url = websocket_url
        self._connection_lock = asyncio.Lock()
        self._websocket: ClientConnection | None = None
        self._connection_fingerprint: tuple[str, ...] | None = None
        self._rejected_styles: set[tuple[tuple[str, ...], str]] = set()

    async def update_config(self, config: Mapping[str, Any] | object) -> None:
        updated_config = config.get("tts", config) if isinstance(config, Mapping) else getattr(config, "tts", config)
        async with self._connection_lock:
            self._config = updated_config
            if (
                self._websocket is not None
                and self._connection_fingerprint != self._current_fingerprint()
            ):
                await self._close_connection(send_finish=True)

    async def close(self) -> None:
        async with self._connection_lock:
            await self._close_connection(send_finish=True)

    async def synthesize(
        self,
        text: str,
        *,
        emotion: str,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[AudioChunk]:
        async def single_text() -> AsyncIterator[str]:
            if text.strip():
                yield text

        async for chunk in self.synthesize_stream(
            single_text(), emotion=emotion, cancel_event=cancel_event
        ):
            yield chunk

    async def synthesize_stream(
        self,
        text_stream: AsyncIterator[str],
        *,
        emotion: str,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[AudioChunk]:
        if cancel_event.is_set():
            return
        if emotion not in _EMOTION_MAP:
            emotion = "neutral"
        tts_emotion, style_tag, emotion_scale = _EMOTION_MAP[emotion]
        async with self._connection_lock:
            settings = self._connection_settings()
            fingerprint = self._current_fingerprint(settings)
            if not await self._ensure_connection(settings, fingerprint, cancel_event):
                return
            websocket = self._websocket
            if websocket is None:
                raise RuntimeError("Volcengine TTS connection is unavailable")

            input_queue: asyncio.Queue[_TextStreamItem] = asyncio.Queue(maxsize=16)
            source_finished = asyncio.Event()
            feeder_task: asyncio.Task[None] | None = None
            sender_task: asyncio.Task[None] | None = None
            receive_task: asyncio.Task[Any] | None = None
            cancel_task = asyncio.create_task(cancel_event.wait())
            session_id: str | None = None
            active_finish_sent: asyncio.Event | None = None
            session_finished = False
            preserve_connection = False
            cancellation_requested = False
            audio_started = False
            pcm_buffer = bytearray()
            words: list[WordTimestamp] = []
            pending_pcm: bytes | None = None
            audio_offset_ms = 0
            chunk_seq = 0

            try:
                replay_texts: list[str] = []
                retry_without_style = bool(
                    style_tag and (fingerprint, style_tag) in self._rejected_styles
                )
                feeder_task = asyncio.create_task(
                    self._feed_text_stream(text_stream, input_queue, source_finished, cancel_event)
                )

                while not session_finished and not cancel_event.is_set():
                    if cancel_event.is_set():
                        break
                    session_id = str(uuid.uuid4())
                    try:
                        await websocket.send(
                            _encode_event(
                                100,
                                session_id=session_id,
                                payload=self._session_payload(
                                    settings,
                                    tts_emotion="neutral" if retry_without_style else tts_emotion,
                                    emotion_scale=1.0 if retry_without_style else emotion_scale,
                                ),
                            )
                        )
                        session_start = await self._receive_expected_or_cancel(
                            websocket, {150}, cancel_event
                        )
                    except RuntimeError as error:
                        if (
                            tts_emotion != "neutral"
                            and not retry_without_style
                            and _is_style_rejection(str(error))
                        ):
                            self._rejected_styles.add((fingerprint, style_tag or tts_emotion))
                            retry_without_style = True
                            session_id = None
                            active_finish_sent = None
                            await self._close_connection(send_finish=False)
                            if not await self._ensure_connection(settings, fingerprint, cancel_event):
                                break
                            websocket = self._websocket
                            if websocket is None:
                                raise RuntimeError("Volcengine TTS connection is unavailable")
                            continue
                        raise
                    except ConnectionClosed:
                        session_id = None
                        active_finish_sent = None
                        await self._close_connection(send_finish=False)
                        if not await self._ensure_connection(settings, fingerprint, cancel_event):
                            break
                        websocket = self._websocket
                        if websocket is None:
                            raise RuntimeError("Volcengine TTS connection is unavailable")
                        continue
                    if session_start is None:
                        break

                    sent_texts: list[str] = []
                    finish_sent = asyncio.Event()
                    active_finish_sent = finish_sent
                    style_marker_sent = asyncio.Event()
                    use_style = bool(style_tag and not retry_without_style)
                    sender_task = asyncio.create_task(
                        self._send_text_requests(
                            websocket,
                            session_id,
                            input_queue,
                            replay_texts,
                            sent_texts,
                            source_finished,
                            finish_sent,
                            style_marker_sent,
                            style_tag if use_style else None,
                            settings,
                        )
                    )
                    receive_task = asyncio.create_task(websocket.recv())
                    style_rejected = False
                    retry_session = False

                    try:
                        while not session_finished and not cancel_event.is_set():
                            wait_for: set[asyncio.Task[Any]] = {receive_task, cancel_task}
                            if sender_task is not None and not sender_task.done():
                                wait_for.add(sender_task)
                            done, _ = await asyncio.wait(
                                wait_for, return_when=asyncio.FIRST_COMPLETED
                            )
                            if cancel_task in done and cancel_task.result():
                                cancellation_requested = True
                                break
                            if sender_task is not None and sender_task in done:
                                sender_error = sender_task.exception()
                                if sender_error is not None:
                                    raise sender_error
                                sender_task = None
                            if receive_task not in done:
                                continue

                            frame = receive_task.result()
                            receive_task = asyncio.create_task(websocket.recv())
                            if not isinstance(frame, bytes):
                                continue
                            message = _decode_server_message(frame)
                            if message.message_type == 0x0F or message.event_id in {51, 153}:
                                try:
                                    raise self._session_error(
                                        message,
                                        use_style=use_style,
                                        style_marker_sent=style_marker_sent.is_set(),
                                        audio_started=audio_started,
                                    )
                                except _StyleRejected:
                                    style_rejected = True
                                    break
                            if message.event_id in {350, 351, 352}:
                                is_metadata = (
                                    message.event_id in {350, 351}
                                    or message.payload.lstrip().startswith(b"{")
                                )
                                if is_metadata:
                                    try:
                                        response = json.loads(message.payload.decode("utf-8"))
                                    except (UnicodeDecodeError, json.JSONDecodeError) as error:
                                        LOGGER.warning(
                                            "Skipping malformed Volcengine TTS metadata frame (%s)",
                                            type(error).__name__,
                                        )
                                        continue
                                    if not isinstance(response, Mapping):
                                        LOGGER.warning(
                                            "Skipping malformed Volcengine TTS metadata frame (expected object)"
                                        )
                                        continue
                                    words.extend(_timestamps(response.get("result", response)))
                                elif message.event_id == 352:
                                    audio_started = audio_started or bool(message.payload)
                                    pcm_buffer.extend(message.payload)
                            elif message.message_type == 0x0B:
                                audio_started = audio_started or bool(message.payload)
                                pcm_buffer.extend(message.payload)
                            elif message.event_id == 152:
                                session_finished = True

                            if message.event_id == 352 or message.message_type == 0x0B:
                                if message.payload:
                                    while len(pcm_buffer) >= _AUDIO_CHUNK_BYTES:
                                        pcm = bytes(pcm_buffer[:_AUDIO_CHUNK_BYTES])
                                        del pcm_buffer[:_AUDIO_CHUNK_BYTES]
                                        if pending_pcm is not None:
                                            yield self._make_chunk(
                                                pending_pcm,
                                                chunk_seq,
                                                words,
                                                audio_offset_ms,
                                                final=False,
                                            )
                                            chunk_seq += 1
                                            audio_offset_ms += 40
                                        pending_pcm = pcm
                    except ConnectionClosed:
                        if audio_started:
                            raise
                        await self._cancel_task(sender_task)
                        sender_task = None
                        await self._cancel_task(receive_task)
                        receive_task = None
                        replay_texts = sent_texts
                        words.clear()
                        await self._close_connection(send_finish=False)
                        session_id = None
                        active_finish_sent = None
                        if cancel_event.is_set():
                            cancellation_requested = True
                        elif await self._ensure_connection(settings, fingerprint, cancel_event):
                            websocket = self._websocket
                            if websocket is None:
                                raise RuntimeError("Volcengine TTS connection is unavailable")
                            retry_session = True
                        if not retry_session:
                            break

                    if retry_session:
                        session_id = None
                        active_finish_sent = None
                        continue

                    if cancellation_requested or cancel_event.is_set():
                        break
                    if style_rejected:
                        await self._cancel_task(sender_task)
                        sender_task = None
                        await self._cancel_task(receive_task)
                        receive_task = None
                        if style_tag is not None:
                            self._rejected_styles.add((fingerprint, style_tag))
                        retry_without_style = True
                        replay_texts = sent_texts
                        words.clear()
                        clean_session = await self._finish_and_drain_session(
                            websocket, session_id, finish_sent.is_set()
                        )
                        session_id = None
                        if not clean_session:
                            await self._close_connection(send_finish=False)
                            if not await self._ensure_connection(settings, fingerprint, cancel_event):
                                break
                            websocket = self._websocket
                            if websocket is None:
                                raise RuntimeError("Volcengine TTS connection is unavailable")
                        active_finish_sent = None
                        continue

                    await self._cancel_task(sender_task)
                    sender_task = None
                    await self._cancel_task(receive_task)
                    receive_task = None

                if cancellation_requested or cancel_event.is_set():
                    await self._cancel_task(feeder_task)
                    feeder_task = None
                    await self._cancel_task(sender_task)
                    sender_task = None
                    await self._cancel_task(receive_task)
                    receive_task = None
                    clean_session = (
                        session_id is None
                        or session_finished
                        or await self._finish_and_drain_session(
                            websocket,
                            session_id,
                            active_finish_sent.is_set()
                            if active_finish_sent is not None
                            else False,
                        )
                    )
                    session_id = None
                    active_finish_sent = None
                    preserve_connection = clean_session
                    return

                if not session_finished:
                    raise RuntimeError("Volcengine TTS session ended without FINISH_SESSION")
                session_id = None
                active_finish_sent = None
                await self._cancel_task(feeder_task)
                feeder_task = None
                preserve_connection = True
                if pcm_buffer:
                    if pending_pcm is not None:
                        yield self._make_chunk(
                            pending_pcm,
                            chunk_seq,
                            words,
                            audio_offset_ms,
                            final=False,
                        )
                        chunk_seq += 1
                        audio_offset_ms += 40
                    pending_pcm = bytes(pcm_buffer)
                if pending_pcm is not None:
                    yield self._make_chunk(
                        pending_pcm,
                        chunk_seq,
                        words,
                        audio_offset_ms,
                        final=True,
                    )
            except asyncio.CancelledError:
                cancellation_requested = True
                raise
            finally:
                cancel_task.cancel()
                await asyncio.gather(cancel_task, return_exceptions=True)
                await self._cancel_task(feeder_task)
                await self._cancel_task(sender_task)
                await self._cancel_task(receive_task)
                if session_id is not None and (cancel_event.is_set() or cancellation_requested):
                    clean_session = await self._finish_and_drain_session(
                        websocket,
                        session_id,
                        active_finish_sent.is_set() if active_finish_sent is not None else False,
                    )
                    preserve_connection = preserve_connection or clean_session
                if not preserve_connection:
                    await self._close_connection(send_finish=False)

    async def _feed_text_stream(
        self,
        text_stream: AsyncIterator[str],
        input_queue: asyncio.Queue[_TextStreamItem],
        source_finished: asyncio.Event,
        cancel_event: asyncio.Event,
    ) -> None:
        try:
            async for text in text_stream:
                if cancel_event.is_set():
                    return
                if text.strip():
                    await input_queue.put(text)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            if not cancel_event.is_set():
                await input_queue.put(_TextStreamError(error))
        finally:
            source_finished.set()
            if not cancel_event.is_set():
                await input_queue.put(_TEXT_STREAM_END)

    async def _send_text_requests(
        self,
        websocket: ClientConnection,
        session_id: str,
        input_queue: asyncio.Queue[_TextStreamItem],
        replay_texts: list[str],
        sent_texts: list[str],
        source_finished: asyncio.Event,
        finish_sent: asyncio.Event,
        style_marker_sent: asyncio.Event,
        style_tag: str | None,
        settings: Mapping[str, Any],
    ) -> None:
        for index, text in enumerate(replay_texts):
            request_text = f"{style_tag}{text}" if style_tag is not None and index == 0 else text
            sent_texts.append(text)
            if style_tag is not None and index == 0:
                style_marker_sent.set()
            await websocket.send(
                _encode_event(
                    200,
                    session_id=session_id,
                    payload=self._request_payload(request_text, settings),
                )
            )

        if source_finished.is_set() and input_queue.empty():
            await self._finish_session(websocket, session_id, finish_sent)
            return

        while True:
            item = await input_queue.get()
            if isinstance(item, _TextStreamEnd):
                await self._finish_session(websocket, session_id, finish_sent)
                return
            if isinstance(item, _TextStreamError):
                raise item.error
            request_text = f"{style_tag}{item}" if style_tag is not None and not sent_texts else item
            is_styled_request = style_tag is not None and not sent_texts
            sent_texts.append(item)
            if is_styled_request:
                style_marker_sent.set()
            await websocket.send(
                _encode_event(
                    200,
                    session_id=session_id,
                    payload=self._request_payload(request_text, settings),
                )
            )

    @staticmethod
    async def _finish_session(
        websocket: ClientConnection,
        session_id: str,
        finish_sent: asyncio.Event,
    ) -> None:
        finish_sent.set()
        await websocket.send(_encode_event(102, session_id=session_id))

    @staticmethod
    def _request_payload(text: str, settings: Mapping[str, Any]) -> dict[str, Any]:
        return {
            "user": {"uid": "personacast"},
            "event": 200,
            "namespace": "BidirectionalTTS",
            "req_params": {
                "text": text,
                "speaker": settings["voice_type"],
                "audio_params": {"format": "pcm", "sample_rate": 24000},
            },
        }

    @staticmethod
    def _session_error(
        message: _ServerMessage,
        *,
        use_style: bool,
        style_marker_sent: bool,
        audio_started: bool,
    ) -> RuntimeError:
        detail = message.payload.decode("utf-8", errors="replace")
        if (
            use_style
            and style_marker_sent
            and not audio_started
            and _is_style_rejection(detail)
        ):
            return _StyleRejected(detail)
        if message.message_type == 0x0F:
            return RuntimeError(
                f"Volcengine TTS server error {message.error_code}: {detail}"
            )
        return RuntimeError(f"Volcengine TTS session failed: {detail}")

    @staticmethod
    def _session_payload(
        settings: Mapping[str, Any], *, tts_emotion: str, emotion_scale: float
    ) -> dict[str, Any]:
        audio_params: dict[str, Any] = {
            "format": "pcm",
            "sample_rate": 24000,
            "speech_rate": max(-50, min(100, round((float(settings["speed_ratio"]) - 1.0) * 100))),
            "loudness_rate": max(-50, min(100, round((float(settings["loudness_ratio"]) - 1.0) * 100))),
            "enable_timestamp": True,
        }
        req_params: dict[str, Any] = {
            "speaker": settings["voice_type"],
            "audio_params": audio_params,
        }
        payload: dict[str, Any] = {
            "user": {"uid": "personacast"},
            "event": 100,
            "namespace": "BidirectionalTTS",
            "req_params": req_params,
        }
        if tts_emotion and tts_emotion != "neutral":
            audio_params["emotion"] = tts_emotion
            audio_params["emotion_scale"] = emotion_scale
        return payload

    def _connection_settings(self) -> dict[str, Any]:
        app_id = _read_config(self._config, "app_id", "VOLCENGINE_TTS_APP_ID")
        access_token = _read_config(self._config, "access_token", "VOLCENGINE_TTS_ACCESS_TOKEN")
        resource_id = _read_config(self._config, "resource_id", "VOLCENGINE_TTS_RESOURCE_ID")
        voice_type = _read_config(self._config, "voice_type", "VOLCENGINE_TTS_VOICE_TYPE")
        cluster = _read_config(self._config, "cluster", "VOLCENGINE_TTS_CLUSTER")
        return {
            "app_id": app_id,
            "access_token": access_token,
            "resource_id": resource_id,
            "voice_type": voice_type,
            "cluster": cluster,
            "speed_ratio": _config_number(self._config, "speed_ratio", 1.0),
            "loudness_ratio": _config_number(self._config, "loudness_ratio", 1.0),
        }

    def _current_fingerprint(
        self, settings: Mapping[str, Any] | None = None
    ) -> tuple[str, ...]:
        current = settings or self._connection_settings()
        return (
            self._websocket_url,
            str(current["app_id"]),
            str(current["access_token"]),
            str(current["resource_id"]),
            str(current["cluster"]),
            str(current["voice_type"]),
            str(current["speed_ratio"]),
            str(current["loudness_ratio"]),
            "24000",
        )

    async def _ensure_connection(
        self,
        settings: Mapping[str, Any],
        fingerprint: tuple[str, ...],
        cancel_event: asyncio.Event,
    ) -> bool:
        websocket = self._websocket
        if websocket is not None:
            if self._connection_fingerprint == fingerprint and websocket.state is State.OPEN:
                return not cancel_event.is_set()
            await self._close_connection(send_finish=websocket.state is State.OPEN)
        if cancel_event.is_set():
            return False

        headers = {
            "X-Api-App-Key": settings["app_id"],
            "X-Api-Access-Key": settings["access_token"],
            "X-Api-Resource-Id": settings["resource_id"],
            "X-Api-Connect-Id": str(uuid.uuid4()),
        }

        async def _open_websocket() -> ClientConnection:
            return await connect(
                self._websocket_url,
                additional_headers=headers,
                open_timeout=10,
                ping_interval=20,
                ping_timeout=20,
                close_timeout=0.25,
                max_size=None,
            )

        connection_task = asyncio.create_task(_open_websocket())
        cancel_task = asyncio.create_task(cancel_event.wait())
        done, _ = await asyncio.wait(
            (connection_task, cancel_task), return_when=asyncio.FIRST_COMPLETED
        )
        if cancel_task in done and cancel_task.result():
            connection_task.cancel()
            result = await asyncio.gather(connection_task, return_exceptions=True)
            if result and isinstance(result[0], ClientConnection):
                await self._close_websocket(result[0])
            cancel_task.cancel()
            await asyncio.gather(cancel_task, return_exceptions=True)
            return False
        cancel_task.cancel()
        await asyncio.gather(cancel_task, return_exceptions=True)
        invalid_status_types = tuple(
            exception_type
            for exception_type in (
                getattr(websocket_exceptions, "InvalidStatus", None),
                getattr(websocket_exceptions, "InvalidStatusCode", None),
            )
            if isinstance(exception_type, type)
        )
        try:
            websocket = connection_task.result()
        except invalid_status_types as error:
            response = getattr(error, "response", None)
            status_code = getattr(response, "status_code", getattr(error, "status_code", None))
            body = getattr(response, "body", b"")
            detail = _sanitize_handshake_detail(
                body,
                (str(settings.get("app_id", "")), str(settings.get("access_token", ""))),
            )
            raise VolcengineTTSHandshakeError(
                status_code if isinstance(status_code, int) else None,
                detail,
            ) from None
        self._websocket = websocket
        try:
            await websocket.send(_encode_event(1))
            acknowledgement = await self._receive_expected_or_cancel(
                websocket, {50}, cancel_event
            )
            if acknowledgement is None:
                await self._close_connection(send_finish=False)
                return False
            self._connection_fingerprint = fingerprint
            return True
        except BaseException:
            await self._close_connection(send_finish=False)
            raise

    async def _receive_expected_or_cancel(
        self,
        websocket: ClientConnection,
        expected_events: set[int],
        cancel_event: asyncio.Event,
    ) -> _ServerMessage | None:
        receive_task = asyncio.create_task(self._receive_expected(websocket, expected_events))
        cancel_task = asyncio.create_task(cancel_event.wait())
        done, _ = await asyncio.wait(
            (receive_task, cancel_task), return_when=asyncio.FIRST_COMPLETED
        )
        if cancel_task in done and cancel_task.result():
            receive_task.cancel()
            await asyncio.gather(receive_task, return_exceptions=True)
            cancel_task.cancel()
            await asyncio.gather(cancel_task, return_exceptions=True)
            return None
        cancel_task.cancel()
        await asyncio.gather(cancel_task, return_exceptions=True)
        return receive_task.result()

    async def _close_connection(self, *, send_finish: bool) -> None:
        websocket = self._websocket
        self._websocket = None
        self._connection_fingerprint = None
        if websocket is None:
            return
        if send_finish and websocket.state is State.OPEN:
            try:
                async with asyncio.timeout(_CANCEL_DRAIN_TIMEOUT_SEC):
                    await websocket.send(_encode_event(2))
                    await self._receive_expected(websocket, {52})
            except Exception:
                LOGGER.debug("Volcengine TTS connection finish did not complete cleanly", exc_info=True)
        await self._close_websocket(websocket)

    @staticmethod
    async def _close_websocket(websocket: ClientConnection) -> None:
        try:
            await asyncio.wait_for(websocket.close(), timeout=0.5)
        except Exception:
            LOGGER.debug("Volcengine TTS WebSocket close did not complete cleanly", exc_info=True)

    async def _finish_and_drain_session(
        self,
        websocket: ClientConnection,
        session_id: str,
        finish_sent: bool,
    ) -> bool:
        if websocket.state is not State.OPEN:
            return False
        try:
            async with asyncio.timeout(_CANCEL_DRAIN_TIMEOUT_SEC):
                if not finish_sent:
                    await websocket.send(_encode_event(102, session_id=session_id))
                while True:
                    frame = await websocket.recv()
                    if not isinstance(frame, bytes):
                        continue
                    message = _decode_server_message(frame)
                    if message.event_id == 152:
                        return True
                    if message.message_type == 0x0F or message.event_id in {51, 153}:
                        return False
        except Exception:
            return False

    @staticmethod
    async def _cancel_task(task: asyncio.Task[Any] | None) -> None:
        if task is not None:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    @staticmethod
    async def _receive_expected(
        websocket: ClientConnection, expected_events: set[int]
    ) -> _ServerMessage:
        while True:
            frame = await websocket.recv()
            if not isinstance(frame, bytes):
                continue
            message = _decode_server_message(frame)
            if message.message_type == 0x0F:
                detail = message.payload.decode("utf-8", errors="replace")
                raise RuntimeError(
                    f"Volcengine TTS connection error {message.error_code}: {detail}"
                )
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


_TTS_RESOURCE_CATALOG = (
    {
        "resource_id": "seed-tts-2.0",
        "label": "豆包语音合成大模型 2.0",
        "recommended_voices": [
            {"label": "Vivi 2.0", "voice_type": "zh_female_vv_uranus_bigtts"},
            {"label": "知性灿灿 2.0", "voice_type": "zh_female_cancan_uranus_bigtts"},
            {"label": "爽快思思 2.0", "voice_type": "zh_female_shuangkuaisisi_uranus_bigtts"},
            {"label": "甜美小源 2.0", "voice_type": "zh_female_tianmeixiaoyuan_uranus_bigtts"},
            {"label": "小何 2.0", "voice_type": "zh_female_xiaohe_uranus_bigtts"},
            {"label": "云舟 2.0", "voice_type": "zh_male_m191_uranus_bigtts"},
            {"label": "少年梓辛 2.0", "voice_type": "zh_male_shaonianzixin_uranus_bigtts"},
        ],
    },
    {
        "resource_id": "seed-tts-1.0",
        "label": "豆包语音合成大模型 1.0",
        "recommended_voices": [
            {"label": "爽快思思", "voice_type": "zh_female_shuangkuaisisi_moon_bigtts"},
            {"label": "灿灿", "voice_type": "zh_female_cancan_mars_bigtts"},
            {"label": "甜美小源", "voice_type": "zh_female_tianmeixiaoyuan_moon_bigtts"},
            {"label": "阳光青年", "voice_type": "zh_male_yangguangqingnian_moon_bigtts"},
            {"label": "少年梓辛", "voice_type": "zh_male_shaonianzixin_moon_bigtts"},
        ],
    },
    {
        "resource_id": "volc.service_type.10029",
        "label": "豆包语音大模型（通用 1.0）",
        "recommended_voices": [
            {"label": "爽快思思", "voice_type": "zh_female_shuangkuaisisi_moon_bigtts"},
            {"label": "灿灿", "voice_type": "zh_female_cancan_mars_bigtts"},
            {"label": "甜美小源", "voice_type": "zh_female_tianmeixiaoyuan_moon_bigtts"},
            {"label": "阳光青年", "voice_type": "zh_male_yangguangqingnian_moon_bigtts"},
            {"label": "少年梓辛", "voice_type": "zh_male_shaonianzixin_moon_bigtts"},
        ],
    },
    {"resource_id": "seed-icl-2.0", "label": "豆包声音复刻 2.0", "recommended_voices": []},
    {"resource_id": "seed-icl-1.0", "label": "豆包声音复刻 1.0", "recommended_voices": []},
)


async def probe_volcengine_resources(
    app_id: str,
    access_token: str,
    websocket_url: str = _WS_URL,
) -> dict[str, Any]:
    async def probe(catalog_item: Mapping[str, Any]) -> dict[str, Any]:
        websocket: ClientConnection | None = None
        status_code: int | None = None
        failure: Exception | None = None
        headers = {
            "X-Api-App-Key": app_id,
            "X-Api-Access-Key": access_token,
            "X-Api-Resource-Id": str(catalog_item["resource_id"]),
            "X-Api-Connect-Id": str(uuid.uuid4()),
        }
        try:
            async with asyncio.timeout(6.0):
                websocket = await connect(
                    websocket_url,
                    additional_headers=headers,
                    open_timeout=6,
                    ping_interval=20,
                    ping_timeout=20,
                    close_timeout=0.25,
                    max_size=None,
                )
                await websocket.send(_encode_event(1))
                await VolcengineTTS._receive_expected(websocket, {50})
                try:
                    await websocket.send(_encode_event(2))
                    await VolcengineTTS._receive_expected(websocket, {52})
                except Exception:
                    pass
        except Exception as error:
            failure = error
            response = getattr(error, "response", None)
            response_status = getattr(response, "status_code", getattr(error, "status_code", None))
            status_code = response_status if isinstance(response_status, int) else None
        finally:
            if websocket is not None:
                await VolcengineTTS._close_websocket(websocket)

        item = {
            "resource_id": catalog_item["resource_id"],
            "label": catalog_item["label"],
            "granted": failure is None,
            "reason": None,
            "recommended_voices": catalog_item["recommended_voices"],
        }
        if failure is None:
            return item
        if isinstance(failure, (TimeoutError, asyncio.TimeoutError)):
            reason = "连接火山语音服务超时"
        elif status_code == 403 and any(
            marker in str(failure).casefold()
            for marker in ("quota", "limit", "额度")
        ):
            reason = "账户调用额度不足或语音资源未授权，请在火山控制台检查资源开通状态与配额"
        elif status_code == 403 or any(
            marker in str(failure).casefold()
            for marker in ("permission", "not granted", "resource denied", "forbidden")
        ):
            reason = "该语音资源未授权，请在火山控制台开通对应 Resource ID 与语音模型"
        elif status_code == 401 or any(
            marker in str(failure).casefold()
            for marker in ("auth", "signature", "token", "app_key", "appid", "unauthorized")
        ):
            reason = "App ID 或 Access Token 无效"
        elif isinstance(failure, (OSError, ConnectionError, ConnectionClosed)):
            reason = "无法连接到火山语音服务"
        else:
            code = getattr(failure, "error_code", None)
            reason = f"火山语音服务错误 {code}" if isinstance(code, int) else "该资源暂不可用"
        item["reason"] = reason
        return item

    results = await asyncio.gather(*(probe(item) for item in _TTS_RESOURCE_CATALOG))
    granted = [item for item in results if item["granted"]]
    denied = [item for item in results if not item["granted"]]
    suggestion = next((item for item in granted if item["recommended_voices"]), None)
    suggestion = suggestion or (granted[0] if granted else None)
    first_voice = suggestion["recommended_voices"][0] if suggestion and suggestion["recommended_voices"] else None
    return {
        "granted": granted,
        "denied": denied,
        "suggested_resource_id": suggestion["resource_id"] if suggestion else None,
        "suggested_voice_type": first_voice["voice_type"] if first_voice else None,
    }
