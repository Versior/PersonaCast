from __future__ import annotations

import asyncio
import base64
import io
import logging
import struct
import wave
import time
from collections import deque
from typing import TYPE_CHECKING, Any, Mapping

from backend.directors.base import BaseDirector, new_ulid
from backend.schemas import VoiceInputSource

if TYPE_CHECKING:
    from backend.runtime import AppRuntime

LOGGER = logging.getLogger(__name__)


def pcm_energy(pcm: bytes) -> float:
    if len(pcm) < 2:
        return 0.0
    samples = struct.unpack("<" + "h" * (len(pcm) // 2), pcm[: len(pcm) // 2 * 2])
    return (sum(sample * sample for sample in samples) / len(samples)) ** 0.5


class VoiceChatDirector(BaseDirector):
    mode = "VOICE_CHAT"

    def __init__(self, runtime: AppRuntime) -> None:
        super().__init__(runtime)
        self.buffer = bytearray()
        self.silence_chunks = 0
        self.speech_started = False
        self.sample_rate = 16000
        self.vad_threshold = 2500.0
        self._ambient_rms: deque[float] = deque(maxlen=50)
        self.silence_hangover = 8
        self.last_source: str | None = None
        self.last_viewer = "朋友"
        self.last_activity_at = time.monotonic()
        self._speaking = False
        self._speech_lock = asyncio.Lock()

    async def on_danmaku(self, event: Mapping[str, Any]) -> None:
        payload = dict(event)
        text = str(payload.get("text", "")).strip()
        event_type = str(payload.get("event_type", "chat"))
        priority = str(payload.get("priority", "P1"))
        if (
            not text
            or not self.active
            or event_type not in {"chat", "order", "gift", "superchat"}
            or priority not in {"P0", "P1"}
        ):
            return
        if priority == "P0":
            pipeline = self.runtime.audio_pipeline
            if pipeline is not None and pipeline.active_utterance_id is not None:
                await pipeline.interrupt(reason="danmaku_p0")
        self.last_viewer = str(payload.get("user", "朋友"))
        self.last_activity_at = time.monotonic()
        memory = self.viewer_context(self.last_viewer)
        async with self._speech_lock:
            self._speaking = True
            try:
                event_context = ""
                if event_type in {"order", "gift", "superchat"}:
                    event_context = "请先对观众的支持表达恰当感谢，再自然回应弹幕。"
                await self.speak_llm(
                    f"请自然回应观众{self.last_viewer}的弹幕：{text}。{event_context}观众记忆上下文：{memory or '无'}。"
                    "像直播连麦一样简短、亲切地回答，并可顺着话题追问一句。",
                    system_prompt=self.build_system_prompt(),
                    preempt=False,
                )
            finally:
                self._speaking = False
                self.last_activity_at = time.monotonic()

    async def tick_idle(self) -> None:
        if not self.active or self._speaking or self.speech_started:
            return
        if time.monotonic() - self.last_activity_at < 18.0:
            return
        memory = self.viewer_context(self.last_viewer)
        async with self._speech_lock:
            self._speaking = True
            self.last_activity_at = time.monotonic()
            try:
                await self.speak_llm(
                    f"直播间安静了一会儿。根据观众{self.last_viewer}的记忆上下文：{memory or '暂无历史互动'}，"
                    "自然提出一个轻松、容易回答的问题，邀请观众继续聊天。只输出一句问题。",
                    system_prompt=self.build_system_prompt(),
                    preempt=False,
                )
            finally:
                self._speaking = False
                self.last_activity_at = time.monotonic()

    async def on_voice_pcm(
        self,
        pcm: bytes,
        *,
        source: VoiceInputSource = "viewer_mic",
        is_speech_end: bool = False,
    ) -> None:
        if (not self.active and source != "operator_mic") or not pcm:
            return
        if source == "viewer_mic":
            if self.runtime.mode != "VOICE_CHAT" or not self._audio_input_enabled():
                return
        elif source == "operator_mic":
            if (
                not self.runtime.operator_takeover_state.active
                or self.runtime.operator_takeover_state.action != "mic"
            ):
                return
        else:
            return
        self.last_source = source
        energy = pcm_energy(pcm)
        speaking = energy >= self.vad_threshold
        if not speaking and not self.speech_started:
            self._ambient_rms.append(energy)
            ambient_floor = sum(self._ambient_rms) / len(self._ambient_rms)
            self.vad_threshold = min(2500.0, max(300.0, ambient_floor * 2.5))
        if speaking:
            self.last_activity_at = time.monotonic()
        if speaking and not self.speech_started:
            self.speech_started = True
            if self.runtime.audio_pipeline is not None and self.runtime.audio_pipeline.active_utterance_id:
                await self.runtime.audio_pipeline.interrupt(reason="user_barge_in")
        if self.speech_started:
            self.buffer.extend(pcm)
        self.silence_chunks = 0 if speaking else self.silence_chunks + 1
        if is_speech_end or (self.speech_started and self.silence_chunks >= self.silence_hangover):
            await self._flush_audio()

    def _audio_input_enabled(self) -> bool:
        return self.runtime.audio_input_enabled

    async def _flush_audio(self) -> None:
        raw = bytes(self.buffer)
        self.buffer.clear()
        self.speech_started = False
        self.silence_chunks = 0
        self.last_activity_at = time.monotonic()
        if not raw or self.runtime.audio_pipeline is None:
            return
        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(self.sample_rate)
            wav_file.writeframes(raw)
        async with self._speech_lock:
            self._speaking = True
            try:
                await self.speak_llm(
                    "请理解这段语音并自然回应。",
                    system_prompt=self.build_system_prompt(),
                    audio={"base64": base64.b64encode(wav_buffer.getvalue()).decode("ascii"), "format": "wav"},
                    preempt=False,
                )
            except Exception as error:
                LOGGER.warning("Voice response failed: %s", type(error).__name__, exc_info=error)
                self.runtime.record_upstream_error(error)
                try:
                    await self.runtime.stage_hub.broadcast_subtitle_delta({
                        "utterance_id": new_ulid("utt_"),
                        "seq": 1,
                        "text_delta": "语音处理暂时失败，可能是当前模型不支持音频输入，或语音服务连接异常。请稍后重试，或改用文字互动。",
                        "full_text": "语音处理暂时失败，可能是当前模型不支持音频输入，或语音服务连接异常。请稍后重试，或改用文字互动。",
                        "is_final": True,
                        "speaker": "avatar",
                    })
                except Exception as subtitle_error:
                    LOGGER.warning("Voice error subtitle broadcast failed: %s", type(subtitle_error).__name__, exc_info=subtitle_error)
                    self.runtime.record_upstream_error(subtitle_error)
            finally:
                self._speaking = False
                self.last_activity_at = time.monotonic()

    async def on_enter(self) -> None:
        await super().on_enter()
        self.buffer.clear()
        self.speech_started = False
        self.silence_chunks = 0
        self._ambient_rms.clear()
        self.vad_threshold = 2500.0
        self.last_activity_at = time.monotonic()
        self.last_viewer = "朋友"
        self._speaking = False

    async def on_exit(self) -> None:
        self.buffer.clear()
        self.speech_started = False
        self._speaking = False
        await super().on_exit()
