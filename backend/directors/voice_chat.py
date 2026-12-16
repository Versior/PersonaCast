from __future__ import annotations

import base64
import io
import logging
import struct
import wave
import time
from collections import deque
from typing import Any, Mapping

from backend.directors.base import BaseDirector, SYSTEM_PROMPT_CONSTRAINT

LOGGER = logging.getLogger(__name__)


def pcm_energy(pcm: bytes) -> float:
    if len(pcm) < 2:
        return 0.0
    samples = struct.unpack("<" + "h" * (len(pcm) // 2), pcm[: len(pcm) // 2 * 2])
    return (sum(sample * sample for sample in samples) / len(samples)) ** 0.5


class VoiceChatDirector(BaseDirector):
    mode = "VOICE_CHAT"

    def __init__(self, runtime: Any) -> None:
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

    async def on_danmaku(self, event: Mapping[str, Any] | Any) -> None:
        payload = event.model_dump(mode="json") if hasattr(event, "model_dump") else dict(event) if isinstance(event, Mapping) else vars(event)
        text = str(payload.get("text", "")).strip()
        if not text or not self.active:
            return
        if self._speaking:
            if payload.get("priority") not in {"P0", "P1"}:
                return
            pipeline = self.runtime.audio_pipeline
            if pipeline is None or pipeline.active_utterance_id is None:
                return
            reason = "danmaku_p0" if payload.get("priority") == "P0" else "user_barge_in"
            await pipeline.interrupt(reason=reason)
        self.last_viewer = str(payload.get("user", "朋友"))
        self.last_activity_at = time.monotonic()
        memory = self.viewer_context(self.last_viewer)
        self._speaking = True
        try:
            await self.speak_llm(
                f"请自然回应观众{self.last_viewer}的弹幕：{text}。观众记忆上下文：{memory or '无'}。"
                "像直播连麦一样简短、亲切地回答，并可顺着话题追问一句。",
                system_prompt=SYSTEM_PROMPT_CONSTRAINT,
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
        self._speaking = True
        self.last_activity_at = time.monotonic()
        try:
            await self.speak_llm(
                f"直播间安静了一会儿。根据观众{self.last_viewer}的记忆上下文：{memory or '暂无历史互动'}，"
                "自然提出一个轻松、容易回答的问题，邀请观众继续聊天。只输出一句问题。",
                system_prompt=SYSTEM_PROMPT_CONSTRAINT,
            )
        finally:
            self._speaking = False
            self.last_activity_at = time.monotonic()

    async def on_voice_pcm(self, pcm: bytes, *, source: str = "viewer_mic", is_speech_end: bool = False) -> None:
        if (not self.active and source != "operator_mic") or not pcm:
            return
        if source == "viewer_mic":
            if self.runtime.mode != "VOICE_CHAT" or not self._audio_input_enabled():
                return
        elif source == "operator_mic":
            if not self.runtime.operator_takeover.active or self.runtime.operator_takeover.action != "mic":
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
        config = getattr(self.runtime, "_runtime_config", {})
        return bool(config.get("audio_input_enabled", config.get("llm", {}).get("audio_input_enabled", True)))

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
        self._speaking = True
        try:
            await self.speak_llm(
                "请理解这段语音并自然回应。",
                system_prompt=SYSTEM_PROMPT_CONSTRAINT,
                audio={"base64": base64.b64encode(wav_buffer.getvalue()).decode("ascii"), "format": "wav"},
            )
        except Exception as error:
            LOGGER.warning("Voice response failed: %s", type(error).__name__, exc_info=error)
            self.runtime._record_upstream_error(error)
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
