from __future__ import annotations

import asyncio
import math
import time
from typing import TYPE_CHECKING, Any, Mapping

from backend.directors.base import BaseDirector, new_ulid
from backend.schemas import StoryState, StoryVoteRequest

if TYPE_CHECKING:
    from backend.runtime import AppRuntime


class StoryDirector(BaseDirector):
    mode = "STORY"
    VOTE_DURATION_SEC = 15

    def __init__(self, runtime: AppRuntime) -> None:
        super().__init__(runtime)
        self.story: dict[str, Any] | None = None
        self.chapter_index = 0
        self.beat_index = 0
        self.votes: dict[str, int] = {}
        self._voters: set[str] = set()
        self.vote_deadline: float | None = None
        self.winner_option_id: str | None = None
        self._vote_task: asyncio.Task[None] | None = None
        self._speaking = False
        self._speech_lock = asyncio.Lock()
        self._danmaku_generation = 0
        self._spoken_script_chapter_ids: set[str] = set()

    @property
    def story_state(self) -> dict[str, Any] | None:
        if self.story is None:
            return None
        chapter = self._current_chapter()
        if chapter is None:
            return None
        vote = chapter.get("vote", {})
        voting_active = bool(vote.get("enabled")) and self.vote_deadline is not None
        remaining = max(0, math.ceil(self.vote_deadline - time.monotonic())) if voting_active and self.vote_deadline else 0
        options = vote.get("options", []) if vote.get("enabled") else []
        return StoryState.model_validate({
            "story_id": self.story["id"],
            "chapter_id": chapter["chapter_id"],
            "voting_active": voting_active,
            "remaining_sec": remaining,
            "options": [
                {"id": option["option_id"], "label": option["label"], "votes": self.votes.get(option["option_id"], 0)}
                for option in options
            ],
            "winner_option_id": self.winner_option_id if not voting_active else None,
        }).model_dump(mode="json")

    async def on_enter(self) -> None:
        await super().on_enter()
        stories = await self.runtime.list_stories()
        self.story = next((item for item in stories if item.get("is_active")), stories[0] if stories else None)
        entry_id = self.story.get("entry_chapter_id") if self.story else None
        self.chapter_index = next(
            (index for index, chapter in enumerate(self.story.get("chapters", [])) if chapter.get("chapter_id") == entry_id),
            0,
        ) if self.story else 0
        self.beat_index = 0
        self.votes.clear()
        self._voters.clear()
        self.vote_deadline = None
        self.winner_option_id = None
        self._danmaku_generation = 0
        self._spoken_script_chapter_ids.clear()
        await self.runtime.broadcast_snapshot()

    async def on_exit(self) -> None:
        await self._cancel_vote_timer()
        self._speaking = False
        await super().on_exit()

    def _current_chapter(self) -> dict[str, Any] | None:
        if self.story is None:
            return None
        chapters = self.story.get("chapters", [])
        if not chapters:
            return None
        self.chapter_index = min(self.chapter_index, len(chapters) - 1)
        return chapters[self.chapter_index]

    async def tick_idle(self) -> None:
        if not self.active or self._speaking or self.story is None:
            return
        chapter = self._current_chapter()
        if chapter is None:
            return
        if self.vote_deadline is not None:
            if time.monotonic() >= self.vote_deadline:
                await self._finish_vote()
            return
        beats = chapter.get("beats", [])
        if self.beat_index < len(beats):
            beat = beats[self.beat_index]
            generation = self._danmaku_generation
            try:
                async with self._speech_lock:
                    if generation != self._danmaku_generation:
                        return
                    self._speaking = True
                    await self.speak_direct(
                        beat["text"], emotion=beat["emotion"], motion=beat["motion"], ui=beat["ui"], preempt=False
                    )
            finally:
                self._speaking = False
            if generation != self._danmaku_generation:
                return
            self.beat_index += 1
            pause_ms = int(beat.get("pause_ms", 0))
            if pause_ms:
                await asyncio.sleep(pause_ms / 1000)
            return
        chapter_id = str(chapter["chapter_id"])
        if chapter.get("script") and not beats and chapter_id not in self._spoken_script_chapter_ids:
            generation = self._danmaku_generation
            try:
                async with self._speech_lock:
                    if generation != self._danmaku_generation:
                        return
                    self._speaking = True
                    await self.speak_llm(
                        f"按照故事章节文本自然讲述，不添加原文没有的剧情。\n章节：{chapter['title']}\n{chapter['script']}",
                        system_prompt=self.build_system_prompt(
                            f"当前剧情节拍保持 {chapter.get('bgm_ducking_db', -12)} dB 的背景音乐闪避。"
                        ),
                        preempt=False,
                    )
            finally:
                self._speaking = False
            if generation != self._danmaku_generation:
                return
            self._spoken_script_chapter_ids.add(chapter_id)
            return
        vote = chapter.get("vote", {})
        if vote.get("enabled"):
            self.vote_deadline = time.monotonic() + self.VOTE_DURATION_SEC
            self.votes = {option["option_id"]: 0 for option in vote.get("options", [])}
            self._voters.clear()
            if self.runtime.stage_hub is not None:
                await self.runtime.stage_hub.broadcast_ctrl_event(
                    {
                        "utterance_id": new_ulid("utt_"),
                        "emotion": "neutral",
                        "motion": "idle",
                        "ui": "vote_start",
                        "ui_data": {
                            "story_id": self.story["id"],
                            "chapter_id": chapter["chapter_id"],
                            "timer_sec": self.VOTE_DURATION_SEC,
                            "options": [
                                {"id": option["option_id"], "label": option["label"]}
                                for option in vote.get("options", [])
                            ],
                        },
                    }
                )
            await self._broadcast_vote_state()
            return
        self._advance_chapter(None)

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
        if event_type == "chat" and self.vote_deadline is not None:
            if await self._count_vote_text(text):
                return
        is_p0 = priority == "P0"
        if is_p0:
            self._danmaku_generation += 1
            pipeline = self.runtime.audio_pipeline
            if pipeline is not None and pipeline.active_utterance_id is not None:
                await pipeline.interrupt(reason="danmaku_p0")
        user = str(payload.get("user", "观众"))
        memory = self.viewer_context(user)
        try:
            async with self._speech_lock:
                chapter = self._current_chapter()
                if chapter is None:
                    return
                beats = chapter.get("beats", [])
                current_beat = beats[self.beat_index] if self.beat_index < len(beats) else None
                current_text = current_beat.get("text", "") if current_beat else chapter.get("script", "")
                event_context = f"当前事件类型：{event_type}。"
                if event_type in {"order", "gift", "superchat"}:
                    event_context += "请先对观众的支持表达恰当感谢，再自然承接当前故事场景。"
                self._speaking = True
                await self.speak_llm(
                    f"请以当前故事中的角色身份回应观众{user}的弹幕：{text}。{event_context}观众记忆：{memory or '无'}。"
                    f"当前章节：{chapter.get('title', '')}。当前剧情内容：{current_text}。"
                    "只基于当前剧情互动，不改写或扩展既定剧本。回应后用自然桥接语回到当前节拍继续讲述。",
                    system_prompt=self.build_system_prompt(),
                    preempt=False,
                )
        finally:
            self._speaking = False

    async def _count_vote_text(self, text: str) -> bool:
        chapter = self._current_chapter()
        if chapter is None:
            return False
        options = chapter.get("vote", {}).get("options", [])
        for index, option in enumerate(options, start=1):
            option_id = option["option_id"]
            if text == str(index) or text.lower() == option_id.lower():
                self.votes[option_id] = self.votes.get(option_id, 0) + 1
                await self._broadcast_vote_state()
                return True
        return False

    async def accept_vote(self, request: StoryVoteRequest, *, story_id: str | None = None) -> dict[str, Any]:
        chapter = self._current_chapter()
        if self.story is None or chapter is None or (story_id and story_id != self.story["id"]):
            raise KeyError(story_id or "active_story")
        if self.vote_deadline is None:
            raise RuntimeError("VOTE_CLOSED")
        option_ids = {option["option_id"] for option in chapter.get("vote", {}).get("options", [])}
        if request.option_id not in option_ids:
            raise ValueError("INVALID_ARGUMENT")
        if request.voter_id is not None:
            if request.voter_id in self._voters:
                raise RuntimeError("DUPLICATE_VOTE")
            self._voters.add(request.voter_id)
        self.votes[request.option_id] = self.votes.get(request.option_id, 0) + 1
        await self._broadcast_vote_state()
        return {
            "story_id": self.story["id"],
            "chapter_id": chapter["chapter_id"],
            "option_id": request.option_id,
            "accepted": True,
            "votes": [{"option_id": option_id, "votes": count} for option_id, count in self.votes.items()],
            "remaining_sec": max(0, int((self.vote_deadline or time.monotonic()) - time.monotonic())),
        }

    async def on_story_vote(self, option_id: str) -> None:
        if self.vote_deadline is not None:
            self.votes[option_id] = self.votes.get(option_id, 0) + 1
            await self._broadcast_vote_state()

    async def _finish_vote(self) -> None:
        chapter = self._current_chapter()
        if chapter is None:
            return
        self.winner_option_id = (
            min(self.votes, key=lambda option_id: (-self.votes[option_id], option_id))
            if self.votes else None
        )
        self.vote_deadline = None
        await self._broadcast_vote_state()
        if self.runtime.stage_hub is not None and self.story is not None:
            await self.runtime.stage_hub.broadcast_ctrl_event(
                {
                    "utterance_id": new_ulid("utt_"),
                    "emotion": "neutral",
                    "motion": "idle",
                    "ui": "vote_end",
                    "ui_data": {
                        "story_id": self.story["id"],
                        "chapter_id": chapter["chapter_id"],
                        "winner_option_id": self.winner_option_id,
                        "votes": [
                            {"id": option_id, "votes": count}
                            for option_id, count in self.votes.items()
                        ],
                    },
                }
            )
        self._advance_chapter(self.winner_option_id)
        self.votes.clear()
        self._voters.clear()
        await self.runtime.broadcast_snapshot()

    def _advance_chapter(self, winner_option_id: str | None) -> None:
        if self.story is None:
            return
        chapters = self.story.get("chapters", [])
        current = self._current_chapter()
        next_id = None
        if current is not None and winner_option_id:
            option = next((item for item in current.get("vote", {}).get("options", []) if item["option_id"] == winner_option_id), None)
            if option:
                next_id = option.get("next_chapter_id") or None
                if next_id is None:
                    self.story = None
                    self.chapter_index = 0
                    self.beat_index = 0
                    self.winner_option_id = None
                    return
        next_index = next((index for index, item in enumerate(chapters) if item["chapter_id"] == next_id), -1)
        self.chapter_index = next_index if next_index >= 0 else min(self.chapter_index + 1, len(chapters) - 1)
        self.beat_index = 0
        self.winner_option_id = None

    async def _broadcast_vote_state(self) -> None:
        if self.runtime.stage_hub is not None and self.story_state is not None:
            await self.runtime.stage_hub.broadcast_story_vote_update(self.story_state)

    async def _cancel_vote_timer(self) -> None:
        if self._vote_task is not None:
            self._vote_task.cancel()
            await asyncio.gather(self._vote_task, return_exceptions=True)
            self._vote_task = None
        self.vote_deadline = None

    async def on_story_deleted(self, story_id: str) -> None:
        if self.story is not None and self.story.get("id") == story_id:
            self.story = None
            await self._cancel_vote_timer()

    async def reset(self) -> None:
        await self._cancel_vote_timer()
        self.story = None
        self.beat_index = 0
        self.chapter_index = 0
        self.votes.clear()
        self._voters.clear()
        self.winner_option_id = None
        self._danmaku_generation = 0
        self._spoken_script_chapter_ids.clear()
