from __future__ import annotations

import base64
import io
import logging
import struct
import wave
from typing import Any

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
        self.vad_threshold = 500.0
        self.silence_hangover = 8
        self.last_source: str | None = None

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
        speaking = pcm_energy(pcm) >= self.vad_threshold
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
        if not raw or self.runtime.audio_pipeline is None:
            return
        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(self.sample_rate)
            wav_file.writeframes(raw)
        try:
            await self.speak_llm(
                "请理解这段语音并自然回应。",
                system_prompt=SYSTEM_PROMPT_CONSTRAINT,
                audio={"base64": base64.b64encode(wav_buffer.getvalue()).decode("ascii"), "format": "wav"},
            )
        except Exception as error:
            LOGGER.warning("Voice response failed: %s", type(error).__name__, exc_info=error)
            self.runtime._record_upstream_error(error)

    async def on_enter(self) -> None:
        await super().on_enter()
        self.buffer.clear()
        self.speech_started = False
        self.silence_chunks = 0

    async def on_exit(self) -> None:
        self.buffer.clear()
        self.speech_started = False
        await super().on_exit()
