from __future__ import annotations

from abc import ABC
import secrets
import time
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel

if TYPE_CHECKING:
    from backend.runtime import AppRuntime

from backend.schemas import Emotion, Mode, Motion, Speaker, UI, VoiceInputSource

_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def timestamp_ms() -> int:
    return time.time_ns() // 1_000_000


def new_ulid(prefix: str) -> str:
    value = (timestamp_ms() << 80) | secrets.randbits(80)
    encoded = "".join(_CROCKFORD[(value >> (5 * index)) & 31] for index in range(25, -1, -1))
    return f"{prefix}{encoded}"


def model_data(value: BaseModel | Mapping[str, Any]) -> dict[str, Any]:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json", by_alias=True)
    return dict(value)


SYSTEM_PROMPT_CONSTRAINT = "你是 PersonaCast 的直播数字人。每次回复必须以 <ctrl emotion=\"...\" motion=\"...\" ui=\"...\"/>开头，标签后紧接口语台词。不得输出 Markdown、JSON、括号说明或舞台指令。emotion、motion、ui 只能使用系统给定的枚举值。"


class BaseDirector(ABC):
    mode: Mode = "ECOMMERCE"
    active_product: dict[str, Any] | None = None

    def __init__(self, runtime: AppRuntime) -> None:
        self.runtime = runtime
        self.active = False
        self.active_product: dict[str, Any] | None = None

    async def on_enter(self) -> None:
        self.active = True

    async def on_exit(self) -> None:
        self.active = False

    async def on_user_text(self, text: str) -> None:
        await self.on_danmaku({"text": text, "event_type": "chat", "priority": "P1"})

    async def on_danmaku(self, event: Mapping[str, Any]) -> None:
        return None

    async def on_screen_frame(self, frame: Mapping[str, Any]) -> None:
        return None

    async def on_story_vote(self, option_id: str) -> None:
        return None

    async def on_operator_command(self, command: Mapping[str, Any]) -> None:
        return None

    async def on_voice_pcm(
        self,
        pcm: bytes,
        *,
        source: VoiceInputSource = "viewer_mic",
        is_speech_end: bool = False,
    ) -> None:
        return None

    async def tick_idle(self) -> None:
        return None

    async def reset(self) -> None:
        return None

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
        pipeline = self.runtime.audio_pipeline
        if pipeline is not None:
            await pipeline.speak_direct(
                text,
                utterance_id=utterance_id,
                emotion=emotion,
                motion=motion,
                ui=ui,
                ui_data=ui_data,
                speaker=speaker,
                preempt=preempt,
            )

    async def speak_llm(
        self,
        user_text: str,
        *,
        system_prompt: str,
        images: list[Mapping[str, str]] | None = None,
        audio: Mapping[str, str] | None = None,
        preempt: bool = True,
    ) -> str:
        pipeline = self.runtime.audio_pipeline
        if pipeline is None:
            return ""
        knowledge_context = self.runtime.retrieve_knowledge_prompt(user_text)
        if knowledge_context:
            system_prompt = f"{system_prompt}\n\n{knowledge_context}"
        spoken_text = await pipeline.speak_llm(
            system_prompt=system_prompt,
            user_text=user_text,
            images=images,
            audio=audio,
            history=self.runtime.get_conversation_history(self.mode),
            preempt=preempt,
        )
        if spoken_text:
            self.runtime.record_conversation_turn(self.mode, user_text, spoken_text)
        return spoken_text

    def build_system_prompt(self, scene_rules: str = "") -> str:
        persona = self.runtime._runtime_config.get("persona", {})
        parts = [
            f"主播身份：{persona.get('name', '')}",
            f"人设设定：{persona.get('system_prompt', '')}",
        ]
        if scene_rules.strip():
            parts.append(scene_rules.strip())
        parts.append(SYSTEM_PROMPT_CONSTRAINT)
        return "\n".join(parts)

    def viewer_context(self, user: str) -> str:
        return str(self.runtime.viewer_memory.prompt_context(user))

    async def on_product_deleted(self, product_id: str) -> None:
        return None

    async def on_story_deleted(self, story_id: str) -> None:
        return None
