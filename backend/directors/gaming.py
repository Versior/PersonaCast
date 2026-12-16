from __future__ import annotations

import asyncio
import time
from collections import deque
from typing import TYPE_CHECKING, Any, Mapping

from backend.directors.base import BaseDirector

if TYPE_CHECKING:
    from backend.runtime import AppRuntime


class GamingDirector(BaseDirector):
    mode = "GAMING"

    def __init__(self, runtime: AppRuntime) -> None:
        super().__init__(runtime)
        self.frames: deque[dict[str, Any]] = deque(maxlen=8)
        self.recent_danmaku: deque[str] = deque(maxlen=8)
        self.last_comment_at = 0.0
        self.cooldown_sec = 3.0
        self.diff_threshold = 0.08
        self.low_vram_mode = False
        self.last_frame_at = 0.0
        self._speech_lock = asyncio.Lock()

    async def on_enter(self) -> None:
        await super().on_enter()
        profile = self.runtime.hardware_detector.profile()
        self.low_vram_mode = profile.vram_gb > 0 and profile.vram_gb < 6
        self.cooldown_sec = 10.0 if self.low_vram_mode else 3.0
        self.frames = deque(maxlen=3 if self.low_vram_mode else 8)
        await self.runtime.screen_capture.start()

    async def on_exit(self) -> None:
        await self.runtime.screen_capture.stop()
        await super().on_exit()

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
        self.recent_danmaku.append(text)
        if (
            priority == "P0"
            and self.runtime.audio_pipeline is not None
            and self.runtime.audio_pipeline.active_utterance_id is not None
        ):
            await self.runtime.audio_pipeline.interrupt(reason="danmaku_p0")
        latest = self.runtime.screen_capture.get_latest_frame()
        user = str(payload.get("user", "观众"))
        memory = self.viewer_context(user)
        images = self._recent_images(latest) if latest is not None else None
        if not images:
            images = None
        if images:
            user_prompt = (
                f"请结合观众{user}的游戏弹幕直接回应：{text}。观众记忆：{memory or '无'}。"
                "你正在看直播中的游戏画面，请明确围绕可见的游戏画面作答，只描述可以确认的内容。"
            )
        else:
            user_prompt = (
                f"请回应观众{user}的游戏弹幕：{text}。观众记忆：{memory or '无'}。"
                "你现在没有收到游戏画面，只能根据弹幕和观众记忆回复，做一个有活力的游戏搭档。"
                "不得声称看见、推断或描述任何游戏画面内容。"
            )
        async with self._speech_lock:
            await self.speak_llm(
                user_prompt,
                system_prompt=self.build_system_prompt(),
                images=images,
                preempt=False,
            )

    def _recent_images(self, latest: Mapping[str, Any]) -> list[dict[str, str]]:
        frames = list(self.frames)
        if not frames or frames[-1].get("frame_b64") != latest.get("frame_b64"):
            frames.append(dict(latest))
        selected = frames[-2:]
        return [
            {"base64": str(frame["frame_b64"]), "mime_type": str(frame.get("mime", "image/jpeg"))}
            for frame in selected
            if frame.get("frame_b64")
        ]

    async def on_screen_frame(self, frame: Mapping[str, Any]) -> None:
        async with self._speech_lock:
            await self._on_screen_frame_locked(frame)

    async def _on_screen_frame_locked(self, frame: Mapping[str, Any]) -> None:
        payload = dict(frame)
        if not self.frames or self.frames[-1].get("frame_b64") != payload.get("frame_b64"):
            self.frames.append(payload)
        now = time.monotonic()
        if now - self.last_frame_at < (2.0 if self.low_vram_mode else 0.5):
            return
        self.last_frame_at = now
        threshold = self.runtime.screen_config.diff_threshold
        if float(payload.get("diff_score", 0.0)) < threshold:
            return
        if now - self.last_comment_at < self.cooldown_sec:
            return
        self.last_comment_at = now
        context = "；".join(self.recent_danmaku) or "无"
        images = self._recent_images(payload)
        if not images:
            return
        await self.speak_llm(
            f"根据当前游戏画面做简短实时解说。最近观众弹幕：{context}。只评论画面中可确认的内容。",
            system_prompt=self.build_system_prompt(),
            images=images,
            preempt=False,
        )

    async def tick_idle(self) -> None:
        if self.active and self.runtime.screen_capture.get_latest_frame() is not None:
            latest = self.runtime.screen_capture.get_latest_frame()
            if latest is not None:
                await self.on_screen_frame(latest)
