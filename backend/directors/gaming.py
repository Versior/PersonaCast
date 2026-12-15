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

    async def on_screen_frame(self, frame: Mapping[str, Any] | Any) -> None:
        payload = model_data(frame) if hasattr(frame, "model_dump") else dict(frame) if isinstance(frame, Mapping) else vars(frame)
        self.frames.append(payload)
        now = time.monotonic()
        if now - self.last_frame_at < (2.0 if self.low_vram_mode else 0.5):
            return
        self.last_frame_at = now
        if float(payload.get("diff_score", 0.0)) < self.diff_threshold:
            return
        if now - self.last_comment_at < self.cooldown_sec:
            return
        self.last_comment_at = now
        context = "；".join(self.recent_danmaku) or "无"
        image = payload.get("frame_b64", "")
        mime = payload.get("mime", "image/jpeg")
        if not image:
            return
        await self.speak_llm(
            f"根据当前游戏画面做简短实时解说。最近观众弹幕：{context}。只评论画面中可确认的内容。",
            system_prompt=SYSTEM_PROMPT_CONSTRAINT,
            images=[{"base64": image, "mime_type": mime}],
        )

    async def tick_idle(self) -> None:
        if self.active and self.runtime.screen_capture.get_latest_frame() is not None:
            latest = self.runtime.screen_capture.get_latest_frame()
            if latest is not None:
                await self.on_screen_frame(latest)
