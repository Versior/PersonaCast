from __future__ import annotations

import asyncio
import base64
import logging
import secrets
import threading
import time
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from enum import Enum, auto
from typing import Any

from backend.protocol.ctrl_parser import CtrlEvent, CtrlParser, ParserOutput
from backend.protocol.messages import (
    build_audio_chunk,
    build_ctrl_event,
    build_interrupt,
    build_subtitle_delta,
)
from backend.protocol.sentence_splitter import SentenceSplitter, split_sentences
from backend.schemas import Emotion, Motion, Speaker, UI
from backend.services.compliance_filter import ComplianceFilter
from backend.services.llm_client import LLMClient
from backend.services.volcengine_tts import AudioChunk, VolcengineTTS

Broadcast = Callable[[Mapping[str, Any]], Awaitable[None]]
ClearAudioQueue = Callable[[str | None], Awaitable[None]]
RealAvatarHook = Callable[[bytes, str, int, int, bool], Awaitable[None]]
UIDataResolver = Callable[
    [UI], Mapping[str, Any] | Awaitable[Mapping[str, Any]]
]
TTSMetricsCallback = Callable[[int], Awaitable[None] | None]
LLMMetricsCallback = Callable[[int], Awaitable[None] | None]
LOGGER = logging.getLogger(__name__)
_CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
_ULID_LOCK = threading.Lock()
_LAST_ULID_MS = 0
_LAST_ULID_RANDOM = 0


class _TTSFailure(RuntimeError):
    """Marks downstream synthesis errors so they aren't reported as LLM errors."""


@dataclass(frozen=True, slots=True)
class _CtrlItem:
    event: CtrlEvent


@dataclass(frozen=True, slots=True)
class _TextItem:
    text: str
    emotion: Emotion


@dataclass(frozen=True, slots=True)
class _ProducerFailure:
    error: Exception


class _ProducerDone(Enum):
    DONE = auto()


@dataclass(slots=True)
class _AudioState:
    sequence: int = 0
    offset_ms: float = 0
    pending: AudioChunk | None = None


_PRODUCER_DONE = _ProducerDone.DONE
_PipelineItem = _CtrlItem | _TextItem | _ProducerFailure | _ProducerDone


async def _get_queue_item(
    queue: asyncio.Queue[_PipelineItem],
    cancel_event: asyncio.Event,
) -> _PipelineItem:
    if cancel_event.is_set():
        return _PRODUCER_DONE

    queue_task = asyncio.create_task(queue.get())
    cancel_task = asyncio.create_task(cancel_event.wait())
    try:
        done, _ = await asyncio.wait(
            (queue_task, cancel_task),
            return_when=asyncio.FIRST_COMPLETED,
        )
        if cancel_task in done or cancel_event.is_set():
            return _PRODUCER_DONE
        return queue_task.result()
    finally:
        for task in (queue_task, cancel_task):
            if not task.done():
                task.cancel()
        await asyncio.gather(queue_task, cancel_task, return_exceptions=True)


_FILLER_MOTION = {
    "user_barge_in": "listen",
    "operator_takeover": "listen",
    "operator_manual": "listen",
    "mode_switch": "shocked",
    "avatar_switch": "shocked",
    "session_stop": "listen",
    "danmaku_p0": "shocked",
    "driver_fallback": "nod",
    "llm_error": "listen",
    "tts_error": "listen",
}


def _timestamp_ms() -> int:
    return time.time_ns() // 1_000_000


def _new_utterance_id() -> str:
    global _LAST_ULID_MS, _LAST_ULID_RANDOM
    now_ms = _timestamp_ms()
    with _ULID_LOCK:
        if now_ms > _LAST_ULID_MS:
            _LAST_ULID_MS = now_ms
            _LAST_ULID_RANDOM = secrets.randbits(80)
        else:
            now_ms = _LAST_ULID_MS
            _LAST_ULID_RANDOM = (_LAST_ULID_RANDOM + 1) & ((1 << 80) - 1)
        value = (now_ms << 80) | _LAST_ULID_RANDOM
    encoded = "".join(_CROCKFORD[(value >> (5 * index)) & 31] for index in range(25, -1, -1))
    return f"utt_{encoded}"


class AudioPipeline:
    """Connect streamed LLM text to compliance, speech, and stage messages."""

    def __init__(
        self,
        *,
        llm: LLMClient,
        tts: VolcengineTTS,
        compliance: ComplianceFilter,
        broadcast: Broadcast,
        clear_audio_queue: ClearAudioQueue,
        ui_data_resolver: UIDataResolver | None = None,
        real_avatar_hook: RealAvatarHook | None = None,
        ttft_callback: LLMMetricsCallback | None = None,
        ttfb_callback: TTSMetricsCallback | None = None,
        on_utterance_pcm: Callable[[bytes, int], Awaitable[None]] | None = None,
        on_interrupt: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        self._llm = llm
        self._tts = tts
        self._compliance = compliance
        self._broadcast = broadcast
        self._clear_audio_queue = clear_audio_queue
        self._ui_data_resolver = ui_data_resolver
        self._real_avatar_hook = real_avatar_hook
        self._ttft_callback = ttft_callback
        self._ttfb_callback = ttfb_callback
        self.on_utterance_pcm = on_utterance_pcm
        self.on_interrupt = on_interrupt
        self._active_id: str | None = None
        self._active_cancel: asyncio.Event | None = None
        self._active_queue: asyncio.Queue[_PipelineItem] | None = None
        self._active_pcm_buffer: bytearray | None = None
        self._background_tasks: set[asyncio.Task[None]] = set()
        self._active_done = asyncio.Event()
        self._active_done.set()
        self._start_lock = asyncio.Lock()
        self._emit_lock = asyncio.Lock()

    @property
    def active_utterance_id(self) -> str | None:
        return self._active_id

    async def speak_direct(
        self,
        text: str,
        *,
        utterance_id: str | None = None,
        emotion: Emotion = "neutral",
        motion: Motion = "talk",
        ui: UI = "none",
        ui_data: Mapping[str, Any] | None = None,
        speaker: Speaker = "avatar",
        preempt: bool = True,
    ) -> None:
        utterance_id = utterance_id or _new_utterance_id()
        cancel_event = await self._begin_after_interrupt(utterance_id, preempt=preempt)
        completed = False
        try:
            if speaker == "avatar":
                await self._send_ctrl(utterance_id, emotion, motion, ui, ui_data, cancel_event=cancel_event)
            subtitle_seq, audio_seq, spoken_text, pending_audio, audio_offset_ms = await self._speak_segments(
                utterance_id,
                split_sentences(text),
                cancel_event=cancel_event,
                emotion=emotion,
                speaker=speaker,
                audio_offset_ms=0,
            )
            if pending_audio is not None and not cancel_event.is_set():
                await self._send_audio(
                    utterance_id, audio_seq, pending_audio, final=True, cancel_event=cancel_event
                )
            if spoken_text and not cancel_event.is_set():
                await self._send_message(
                    "subtitle_delta",
                    {
                        "utterance_id": utterance_id,
                        "seq": subtitle_seq + 1,
                        "text_delta": "",
                        "full_text": spoken_text,
                        "is_final": True,
                        "speaker": speaker,
                    },
                    cancel_event=cancel_event,
                )
            completed = not cancel_event.is_set()
        finally:
            self._end(utterance_id, completed=completed)

    async def speak_llm(
        self,
        *,
        utterance_id: str | None = None,
        system_prompt: str,
        user_text: str,
        images: list[Mapping[str, str]] | None = None,
        audio: Mapping[str, str] | None = None,
        history: Sequence[Mapping[str, str]] | None = None,
        preempt: bool = True,
    ) -> str:
        utterance_id = utterance_id or _new_utterance_id()
        cancel_event = await self._begin_after_interrupt(utterance_id, preempt=preempt)
        queue: asyncio.Queue[_PipelineItem] = asyncio.Queue(maxsize=16)
        self._active_queue = queue
        producer_task = asyncio.create_task(
            self._produce_llm(
                queue,
                system_prompt=system_prompt,
                user_text=user_text,
                images=images,
                audio=audio,
                history=history,
                cancel_event=cancel_event,
                utterance_id=utterance_id,
            ),
            name=f"llm-producer-{utterance_id}",
        )
        consumer_task = asyncio.create_task(
            self._consume_llm_queue(utterance_id, queue, cancel_event),
            name=f"tts-consumer-{utterance_id}",
        )
        cancel_task = asyncio.create_task(cancel_event.wait())
        spoken_text = ""
        completed = False
        try:
            while not cancel_event.is_set():
                if producer_task.done() and consumer_task.done():
                    for task in (producer_task, consumer_task):
                        if task.cancelled():
                            continue
                        error = task.exception()
                        if error is not None:
                            raise error
                    break
                wait_tasks = [
                    task
                    for task in (producer_task, consumer_task, cancel_task)
                    if not task.done()
                ]
                done, _ = await asyncio.wait(
                    wait_tasks,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for task in (producer_task, consumer_task):
                    if task.done() and not task.cancelled():
                        error = task.exception()
                        if error is not None:
                            raise error
                if cancel_task in done and cancel_task.result():
                    break
            if not cancel_event.is_set():
                spoken_text = producer_task.result()
                completed = True
        except asyncio.CancelledError:
            cancel_event.set()
            raise
        except _TTSFailure:
            if not cancel_event.is_set():
                await self.interrupt(reason="tts_error", utterance_id=utterance_id)
            raise
        except Exception:
            if not cancel_event.is_set():
                await self.interrupt(reason="llm_error", utterance_id=utterance_id)
            raise
        finally:
            cancel_task.cancel()
            await asyncio.gather(cancel_task, return_exceptions=True)
            for task in (producer_task, consumer_task):
                if cancel_event.is_set() or not task.done():
                    if not task.done():
                        task.cancel()
            await asyncio.gather(producer_task, consumer_task, return_exceptions=True)
            if self._active_queue is queue:
                self._active_queue = None
            self._end(utterance_id, completed=completed)
        return "" if cancel_event.is_set() else spoken_text

    async def _produce_llm(
        self,
        queue: asyncio.Queue[_PipelineItem],
        *,
        system_prompt: str,
        user_text: str,
        images: list[Mapping[str, str]] | None,
        audio: Mapping[str, str] | None,
        history: Sequence[Mapping[str, str]] | None,
        cancel_event: asyncio.Event,
        utterance_id: str,
    ) -> str:
        parser = CtrlParser()
        splitter = SentenceSplitter()
        current_emotion: Emotion = "neutral"
        subtitle_seq = 0
        spoken_text = ""

        async def publish_segments(segments: list[str]) -> None:
            nonlocal subtitle_seq, spoken_text
            for segment in segments:
                if cancel_event.is_set():
                    return
                filtered = self._compliance.filter_text(segment)
                if not filtered:
                    continue
                subtitle_seq += 1
                spoken_text += filtered
                await self._send_message(
                    "subtitle_delta",
                    {
                        "utterance_id": utterance_id,
                        "seq": subtitle_seq,
                        "text_delta": filtered,
                        "full_text": spoken_text,
                        "is_final": False,
                        "speaker": "avatar",
                    },
                    cancel_event=cancel_event,
                )
                if not cancel_event.is_set():
                    await queue.put(_TextItem(filtered, current_emotion))

        async def publish_output(output: ParserOutput, *, final: bool = False) -> None:
            nonlocal current_emotion
            for part in output.parts:
                if cancel_event.is_set():
                    return
                if isinstance(part, CtrlEvent):
                    await publish_segments(splitter.flush())
                    splitter.reset()
                    if not cancel_event.is_set():
                        await queue.put(_CtrlItem(part))
                    current_emotion = part.emotion
                else:
                    await publish_segments(splitter.feed(part, final=final))

        try:
            async for chunk in self._llm.stream(
                system_prompt=system_prompt,
                user_text=user_text,
                images=images,
                audio=audio,
                history=history,
                cancel_event=cancel_event,
            ):
                if cancel_event.is_set():
                    break
                if chunk.ttft_ms is not None and self._ttft_callback is not None:
                    try:
                        result = self._ttft_callback(chunk.ttft_ms)
                        if asyncio.iscoroutine(result):
                            await result
                    except Exception:
                        LOGGER.exception("LLM TTFT metrics callback failed")
                await publish_output(parser.feed(chunk.text))

            if not cancel_event.is_set():
                await publish_output(parser.finish(), final=True)
                await publish_segments(splitter.flush())
                if spoken_text:
                    await self._send_message(
                        "subtitle_delta",
                        {
                            "utterance_id": utterance_id,
                            "seq": subtitle_seq + 1,
                            "text_delta": "",
                            "full_text": spoken_text,
                            "is_final": True,
                            "speaker": "avatar",
                        },
                        cancel_event=cancel_event,
                    )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            if not cancel_event.is_set():
                await queue.put(_ProducerFailure(error))
        finally:
            await self._signal_producer_done(queue, cancel_event)

        return spoken_text

    @staticmethod
    async def _signal_producer_done(
        queue: asyncio.Queue[_PipelineItem],
        cancel_event: asyncio.Event,
    ) -> None:
        try:
            queue.put_nowait(_PRODUCER_DONE)
            return
        except asyncio.QueueFull:
            if cancel_event.is_set():
                return

        put_task = asyncio.create_task(queue.put(_PRODUCER_DONE))
        cancel_task = asyncio.create_task(cancel_event.wait())
        try:
            await asyncio.wait(
                (put_task, cancel_task),
                return_when=asyncio.FIRST_COMPLETED,
            )
        finally:
            for task in (put_task, cancel_task):
                if not task.done():
                    task.cancel()
            await asyncio.gather(put_task, cancel_task, return_exceptions=True)

    async def _consume_llm_queue(
        self,
        utterance_id: str,
        queue: asyncio.Queue[_PipelineItem],
        cancel_event: asyncio.Event,
    ) -> None:
        ready_items: deque[_PipelineItem] = deque()
        audio_state = _AudioState()

        while not cancel_event.is_set():
            item = ready_items.popleft() if ready_items else await _get_queue_item(queue, cancel_event)
            if isinstance(item, _ProducerDone):
                break
            if isinstance(item, _ProducerFailure):
                raise item.error
            if isinstance(item, _CtrlItem):
                await self._send_ctrl(
                    utterance_id,
                    item.event.emotion,
                    item.event.motion,
                    item.event.ui,
                    cancel_event=cancel_event,
                )
                continue

            request_started = time.perf_counter()
            measured_ttfb = False
            try:
                async for chunk in self._tts.synthesize_stream(
                    self._text_group(item, queue, ready_items, cancel_event),
                    emotion=item.emotion,
                    cancel_event=cancel_event,
                ):
                    if cancel_event.is_set():
                        break
                    if not chunk.pcm:
                        continue
                    if not measured_ttfb:
                        measured_ttfb = True
                        if self._ttfb_callback is not None:
                            try:
                                result = self._ttfb_callback(
                                    round((time.perf_counter() - request_started) * 1000)
                                )
                                if asyncio.iscoroutine(result):
                                    await result
                            except Exception:
                                LOGGER.exception("TTS TTFB metrics callback failed")
                    await self._hold_audio_chunk(
                        utterance_id,
                        chunk,
                        audio_state,
                        cancel_event=cancel_event,
                    )
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if cancel_event.is_set():
                    return
                raise _TTSFailure("Text-to-speech failed") from error

        if audio_state.pending is not None and not cancel_event.is_set():
            await self._send_audio(
                utterance_id,
                audio_state.sequence,
                audio_state.pending,
                final=True,
                cancel_event=cancel_event,
            )

    async def _text_group(
        self,
        first: _TextItem,
        queue: asyncio.Queue[_PipelineItem],
        ready_items: deque[_PipelineItem],
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[str]:
        yield first.text
        while not cancel_event.is_set():
            item = await _get_queue_item(queue, cancel_event)
            if item is None:
                return
            if isinstance(item, _TextItem) and item.emotion == first.emotion:
                yield item.text
            else:
                ready_items.append(item)
                return

    async def _hold_audio_chunk(
        self,
        utterance_id: str,
        chunk: AudioChunk,
        state: _AudioState,
        *,
        cancel_event: asyncio.Event,
    ) -> None:
        if cancel_event.is_set():
            return
        chunk = replace(
            chunk,
            timestamps=tuple(
                replace(
                    timestamp,
                    start_ms=round(timestamp.start_ms + state.offset_ms),
                    end_ms=round(timestamp.end_ms + state.offset_ms),
                )
                for timestamp in chunk.timestamps
            ),
        )
        if state.pending is not None:
            await self._send_audio(
                utterance_id,
                state.sequence,
                state.pending,
                final=False,
                cancel_event=cancel_event,
            )
            state.sequence += 1
        state.pending = chunk
        state.offset_ms += len(chunk.pcm) / 48

    async def close(self) -> None:
        if self._active_cancel is not None:
            await self.interrupt(reason="session_stop")
            await self._active_done.wait()
        if self._background_tasks:
            await asyncio.gather(*tuple(self._background_tasks), return_exceptions=True)
        await self._tts.close()

    def _begin(self, utterance_id: str) -> asyncio.Event:
        if self._active_id is not None:
            raise RuntimeError("An utterance is already active")
        cancel_event = asyncio.Event()
        self._active_id = utterance_id
        self._active_cancel = cancel_event
        self._active_pcm_buffer = bytearray()
        self._active_done.clear()
        return cancel_event

    async def _begin_after_interrupt(
        self,
        utterance_id: str,
        preempt: bool = True,
    ) -> asyncio.Event:
        async with self._start_lock:
            while self._active_id is not None:
                active_cancel = self._active_cancel
                if active_cancel is not None and not active_cancel.is_set() and preempt:
                    await self.interrupt(reason="user_barge_in", utterance_id=self._active_id)
                await self._wait_for_active_done()
            return self._begin(utterance_id)

    async def _wait_for_active_done(self) -> None:
        wait_task = asyncio.create_task(self._active_done.wait())
        try:
            await asyncio.shield(wait_task)
        except asyncio.CancelledError:
            wait_task.cancel()
            await asyncio.gather(wait_task, return_exceptions=True)
            raise

    def _end(self, utterance_id: str, *, completed: bool = False) -> None:
        if self._active_id == utterance_id:
            cancel_event = self._active_cancel
            pcm_buffer = self._active_pcm_buffer
            if (
                completed
                and cancel_event is not None
                and not cancel_event.is_set()
                and pcm_buffer
                and self.on_utterance_pcm is not None
            ):
                self._schedule_background_hook(
                    self.on_utterance_pcm,
                    bytes(pcm_buffer),
                    24000,
                    name=f"utterance-pcm-{utterance_id}",
                    label="Utterance PCM hook",
                )
            self._active_id = None
            self._active_cancel = None
            self._active_pcm_buffer = None
            self._active_done.set()

    def _schedule_background_hook(
        self,
        callback: Callable[..., Awaitable[None]],
        *args: Any,
        name: str,
        label: str,
    ) -> None:
        async def invoke() -> None:
            try:
                await callback(*args)
            except asyncio.CancelledError:
                raise
            except Exception:
                LOGGER.exception("%s failed", label)

        task = asyncio.create_task(invoke(), name=name)
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)

    async def interrupt(self, *, reason: str, utterance_id: str | None = None) -> None:
        active_id = self._active_id
        if self._active_cancel is not None:
            self._active_cancel.set()
        if self._active_queue is not None:
            while True:
                try:
                    self._active_queue.get_nowait()
                except asyncio.QueueEmpty:
                    break
        if self.on_interrupt is not None:
            self._schedule_background_hook(
                self.on_interrupt,
                name="audio-interrupt-hook",
                label="Audio interrupt hook",
            )
        interrupted_id = utterance_id or active_id
        async with self._emit_lock:
            await self._clear_audio_queue(interrupted_id)
            filler_motion = _FILLER_MOTION.get(reason, "listen")
            message = build_interrupt(
                {
                    "utterance_id": interrupted_id,
                    "reason": reason,
                    "clear_audio_queue": True,
                    "filler_motion": filler_motion,
                },
                ts=_timestamp_ms(),
            )
            await self._broadcast(message)

    async def _speak_segments(
        self,
        utterance_id: str,
        segments: list[str],
        *,
        cancel_event: asyncio.Event,
        emotion: Emotion,
        speaker: Speaker = "avatar",
        subtitle_seq: int = 0,
        audio_seq: int = 0,
        spoken_text: str = "",
        pending_audio: AudioChunk | None = None,
        audio_offset_ms: float = 0,
    ) -> tuple[int, int, str, AudioChunk | None, float]:
        for segment in segments:
            if cancel_event.is_set():
                break
            filtered = self._compliance.filter_text(segment)
            if not filtered:
                continue
            subtitle_seq += 1
            spoken_text += filtered
            await self._send_message(
                "subtitle_delta",
                {
                    "utterance_id": utterance_id,
                    "seq": subtitle_seq,
                    "text_delta": filtered,
                    "full_text": spoken_text,
                    "is_final": False,
                    "speaker": speaker,
                },
                cancel_event=cancel_event,
            )
            try:
                request_started = time.perf_counter()
                measured_ttfb = False
                async for chunk in self._tts.synthesize(filtered, emotion=emotion, cancel_event=cancel_event):
                    if cancel_event.is_set():
                        break
                    if not chunk.pcm:
                        continue
                    if not measured_ttfb:
                        measured_ttfb = True
                        ttfb_ms = round((time.perf_counter() - request_started) * 1000)
                        if self._ttfb_callback is not None:
                            try:
                                result = self._ttfb_callback(ttfb_ms)
                                if asyncio.iscoroutine(result):
                                    await result
                            except Exception:
                                LOGGER.exception("TTS TTFB metrics callback failed")
                    chunk = replace(
                        chunk,
                        timestamps=tuple(
                            replace(
                                timestamp,
                                start_ms=round(timestamp.start_ms + audio_offset_ms),
                                end_ms=round(timestamp.end_ms + audio_offset_ms),
                            )
                            for timestamp in chunk.timestamps
                        ),
                    )
                    if pending_audio is not None:
                        await self._send_audio(utterance_id, audio_seq, pending_audio, final=False, cancel_event=cancel_event)
                        audio_seq += 1
                    pending_audio = chunk
                    audio_offset_ms += len(chunk.pcm) / 48
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if not cancel_event.is_set():
                    await self.interrupt(reason="tts_error", utterance_id=utterance_id)
                raise _TTSFailure("Text-to-speech failed") from error
        return subtitle_seq, audio_seq, spoken_text, pending_audio, audio_offset_ms

    async def _invoke_real_avatar_hook(
        self,
        pcm_bytes: bytes,
        utterance_id: str,
        seq: int,
        is_final: bool,
        cancel_event: asyncio.Event,
    ) -> None:
        if self._real_avatar_hook is None:
            return
        hook_task = asyncio.create_task(
            self._real_avatar_hook(pcm_bytes, utterance_id, seq, 24000, is_final)
        )
        cancel_task = asyncio.create_task(cancel_event.wait())
        try:
            done, _ = await asyncio.wait(
                (hook_task, cancel_task),
                return_when=asyncio.FIRST_COMPLETED,
            )
            if cancel_task in done or cancel_event.is_set():
                hook_task.cancel()
                await asyncio.gather(hook_task, return_exceptions=True)
                return
            await hook_task
        finally:
            for task in (hook_task, cancel_task):
                if not task.done():
                    task.cancel()
            await asyncio.gather(hook_task, cancel_task, return_exceptions=True)

    async def _send_ctrl(
        self,
        utterance_id: str,
        emotion: Emotion,
        motion: Motion,
        ui: UI,
        ui_data: Mapping[str, Any] | None = None,
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> None:
        payload: dict[str, Any] = {
            "utterance_id": utterance_id,
            "emotion": emotion,
            "motion": motion,
            "ui": ui,
        }
        if ui != "none":
            resolved_ui_data = ui_data
            if resolved_ui_data is None:
                if self._ui_data_resolver is None:
                    raise ValueError(f"ui_data_resolver required for ui={ui!r}")
                resolved_ui_data = self._ui_data_resolver(ui)
                if asyncio.isawaitable(resolved_ui_data):
                    resolved_ui_data = await resolved_ui_data
                if resolved_ui_data is None:
                    raise ValueError(f"ui_data_resolver returned no data for ui={ui!r}")
            payload["ui_data"] = dict(resolved_ui_data)
        await self._send_message("ctrl_event", payload, cancel_event=cancel_event)

    async def _send_audio(
        self,
        utterance_id: str,
        seq: int,
        chunk: AudioChunk,
        *,
        final: bool,
        cancel_event: asyncio.Event | None = None,
    ) -> None:
        if (
            self._active_id == utterance_id
            and self._active_pcm_buffer is not None
            and (cancel_event is None or not cancel_event.is_set())
        ):
            self._active_pcm_buffer.extend(chunk.pcm)
        if cancel_event is not None and self._real_avatar_hook is not None:
            await self._invoke_real_avatar_hook(
                chunk.pcm, utterance_id, seq, final, cancel_event
            )
        await self._send_message(
            "audio_chunk",
            self._audio_payload(utterance_id, seq, chunk, final=final),
            cancel_event=cancel_event,
        )

    @staticmethod
    def _audio_payload(
        utterance_id: str, seq: int, chunk: AudioChunk, *, final: bool
    ) -> dict[str, Any]:
        return {
            "utterance_id": utterance_id,
            "seq": seq,
            "pcm_b64": base64.b64encode(chunk.pcm).decode("ascii"),
            "sample_rate": 24000,
            "channels": 1,
            "timestamps": [
                {"word": item.word, "start_ms": item.start_ms, "end_ms": item.end_ms}
                for item in chunk.timestamps
            ],
            "rms": chunk.rms,
            "viseme": chunk.viseme,
            "is_final": final,
        }

    async def _send_message(
        self,
        message_type: str,
        payload: dict[str, Any],
        *,
        cancel_event: asyncio.Event | None = None,
    ) -> None:
        async with self._emit_lock:
            if cancel_event is not None and cancel_event.is_set():
                return
            builders = {
                "ctrl_event": build_ctrl_event,
                "subtitle_delta": build_subtitle_delta,
                "audio_chunk": build_audio_chunk,
                "interrupt": build_interrupt,
            }
            message = builders[message_type](payload, ts=_timestamp_ms())
            await self._broadcast(message)
