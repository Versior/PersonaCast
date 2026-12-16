from __future__ import annotations

import time
from collections import deque
from typing import Any, Mapping

from backend.directors.base import BaseDirector, SYSTEM_PROMPT_CONSTRAINT, model_data


class GamingDirector(BaseDirector):
    mode = "GAMING"

    def __init__(self, runtime: Any) -> None:
        super().__init__(runtime)
        self.frames: deque[dict[str, Any]] = deque(maxlen=8)
        self.recent_danmaku: deque[str] = deque(maxlen=8)
        self.last_comment_at = 0.0
        self.cooldown_sec = 3.0
        self.diff_threshold = 0.08
        self.low_vram_mode = False
        self.last_frame_at = 0.0

    async def on_enter(self) -> None:
        await super().on_enter()
        profile = await self.runtime.hardware_detector.profile()
        self.low_vram_mode = profile.vram_gb > 0 and profile.vram_gb < 6
        self.cooldown_sec = 10.0 if self.low_vram_mode else 3.0
        self.frames = deque(maxlen=3 if self.low_vram_mode else 8)
        await self.runtime.screen_capture.start()

    async def on_exit(self) -> None:
        await self.runtime.screen_capture.stop()
        await super().on_exit()

    async def on_danmaku(self, event: Mapping[str, Any] | Any) -> None:
        payload = model_data(event) if hasattr(event, "model_dump") else dict(event) if isinstance(event, Mapping) else vars(event)
        text = str(payload.get("text", "")).strip()
        if text:
            self.recent_danmaku.append(text)
        event_type = str(payload.get("event_type", "chat"))
        priority = str(payload.get("priority", "P1"))
        is_question = any(
            marker in text
            for marker in ("?", "？", "吗", "呢", "什么", "怎么", "为什么", "哪", "谁", "多少", "是否")
        )
        if not text or not self.active or not (
            priority == "P0" or (priority == "P1" and event_type == "chat" and is_question)
        ):
            return
        latest = self.runtime.screen_capture.get_latest_frame()
        if latest is None:
            return
        frame = model_data(latest) if hasattr(latest, "model_dump") else dict(latest)
        user = str(payload.get("user", "观众"))
        memory = self.viewer_context(user)
        images = self._recent_images(frame)
        if self.runtime.audio_pipeline is not None and self.runtime.audio_pipeline.active_utterance_id:
            reason = "danmaku_p0" if priority == "P0" else "user_barge_in"
            await self.runtime.audio_pipeline.interrupt(reason=reason)
        await self.speak_llm(
            f"请结合观众{user}的提问或互动直接回应：{text}。观众记忆：{memory or '无'}。"
            "使用最新捕获的游戏画面作为事实依据，不等待画面差分。只描述可以确认的内容。",
            system_prompt=SYSTEM_PROMPT_CONSTRAINT,
            images=images,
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

    async def on_screen_frame(self, frame: Mapping[str, Any] | Any) -> None:
        payload = model_data(frame) if hasattr(frame, "model_dump") else dict(frame) if isinstance(frame, Mapping) else vars(frame)
        if not self.frames or self.frames[-1].get("frame_b64") != payload.get("frame_b64"):
            self.frames.append(payload)
        now = time.monotonic()
        if now - self.last_frame_at < (2.0 if self.low_vram_mode else 0.5):
            return
        self.last_frame_at = now
        screen_config = getattr(self.runtime, "screen_config", None)
        threshold = getattr(screen_config, "diff_threshold", self.diff_threshold)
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
            system_prompt=SYSTEM_PROMPT_CONSTRAINT,
            images=images,
        )

    async def tick_idle(self) -> None:
        if self.active and self.runtime.screen_capture.get_latest_frame() is not None:
            latest = self.runtime.screen_capture.get_latest_frame()
            if latest is not None:
                await self.on_screen_frame(latest)
