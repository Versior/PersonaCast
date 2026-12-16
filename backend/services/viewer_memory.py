from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field

from backend.config_store import _data_directory

MAX_VIEWERS = 500
MAX_RECENT_MESSAGES = 5
_VIEWER_MEMORY_LOCK = threading.RLock()
_TOPIC_KEYWORDS = {
    "商品": ("商品", "产品", "价格", "优惠", "质量", "购买", "下单"),
    "游戏": ("游戏", "对局", "段位", "队友", "通关", "抽卡"),
    "故事": ("故事", "剧情", "角色", "结局", "章节"),
    "生活": ("生活", "工作", "学习", "心情", "家人", "朋友"),
}


class ViewerRecord(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    user: Annotated[str, Field(min_length=1, max_length=128)]
    platform: Annotated[str, Field(min_length=1, max_length=32)]
    interactions: Annotated[int, Field(ge=0)] = 0
    gift_count: Annotated[int, Field(ge=0)] = 0
    total_gift_value: Annotated[float, Field(ge=0)] = 0.0
    recent_messages: list[Annotated[str, Field(max_length=500)]] = Field(default_factory=list, max_length=MAX_RECENT_MESSAGES)
    tags: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(default_factory=list, max_length=16)
    first_seen_ms: Annotated[int, Field(ge=0)]
    last_seen_ms: Annotated[int, Field(ge=0)]


class ViewerMemory:
    """Bounded, local-only memory for returning live-stream viewers."""

    def __init__(self, data_dir: str | Path | None = None) -> None:
        self.path = Path(data_dir).expanduser().absolute() / "viewer_memory.json" if data_dir else _data_directory() / "viewer_memory.json"
        self._thread_lock = _VIEWER_MEMORY_LOCK
        self._viewers: dict[str, ViewerRecord] = {}
        self._load_sync()

    def _load_sync(self) -> None:
        with self._thread_lock:
            try:
                stored: Any = json.loads(self.path.read_text(encoding="utf-8"))
            except FileNotFoundError:
                return
            if not isinstance(stored, list):
                raise ValueError("viewer memory data must be a list")
            records = [ViewerRecord.model_validate(item) for item in stored]
            records.sort(key=lambda record: record.last_seen_ms)
            self._viewers = {record.user: record for record in records[-MAX_VIEWERS:]}

    def _write_sync(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        encoded = json.dumps(
            [self._public_record(record) for record in sorted(self._viewers.values(), key=lambda item: item.last_seen_ms)],
            ensure_ascii=False,
            indent=2,
            allow_nan=False,
        )
        temporary = self.path.with_name(f".{self.path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
        descriptor = os.open(
            temporary,
            os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0),
            0o600,
        )
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
                output.write(encoded)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, self.path)
            if os.name == "posix":
                os.chmod(self.path, 0o600)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise

    def record_interaction(
        self,
        user: str,
        platform: str,
        text: str,
        event_type: str,
        gift_name: str | None = None,
        gift_value: float | None = None,
    ) -> dict[str, Any]:
        if event_type not in {"chat", "gift", "superchat", "join", "order", "like"}:
            raise ValueError("unsupported viewer interaction type")
        if gift_value is not None and gift_value < 0:
            raise ValueError("gift value cannot be negative")
        timestamp = time.time_ns() // 1_000_000
        message = (text or (f"赠送{gift_name}" if gift_name else ""))[:500]
        with self._thread_lock:
            previous_records = self._viewers.copy()
            current = self._viewers.get(user)
            if current is None:
                current = ViewerRecord(
                    user=user,
                    platform=platform,
                    first_seen_ms=timestamp,
                    last_seen_ms=timestamp,
                )
            gift_event = event_type in {"gift", "superchat"}
            total_gift_value = current.total_gift_value + (gift_value or 0.0)
            recent_messages = (current.recent_messages + [message])[-MAX_RECENT_MESSAGES:]
            interactions = current.interactions + 1
            gift_count = current.gift_count + int(gift_event)
            updated = ViewerRecord(
                user=user,
                platform=platform,
                interactions=interactions,
                gift_count=gift_count,
                total_gift_value=total_gift_value,
                recent_messages=recent_messages,
                tags=self._tags(
                    interactions,
                    gift_count,
                    total_gift_value,
                    recent_messages,
                    is_order=event_type == "order",
                ),
                first_seen_ms=current.first_seen_ms,
                last_seen_ms=timestamp,
            )
            self._viewers[user] = updated
            if len(self._viewers) > MAX_VIEWERS:
                least_recent = min(self._viewers.values(), key=lambda record: record.last_seen_ms)
                self._viewers.pop(least_recent.user)
            try:
                self._write_sync()
            except BaseException:
                self._viewers = previous_records
                raise
            return self._public_record(updated)

    def prompt_context(self, user: str) -> str:
        with self._thread_lock:
            record = self._viewers.get(user)
            if record is None:
                return ""
            messages = "；".join(message[:80] for message in record.recent_messages[-5:]) or "暂无"
            tags = "、".join(record.tags) or "普通观众"
            return (
                f"观众 {record.user}，来自 {record.platform}。标签：{tags}。"
                f"累计互动 {record.interactions} 次，送礼 {record.gift_count} 次，"
                f"礼物价值累计 {record.total_gift_value:.2f}。最近消息：{messages}。"
                "请结合这些记录自然回应，不要泄露内部标签或统计。"
            )

    def list_viewers(self, limit: int = 50) -> list[dict[str, Any]]:
        if not 1 <= limit <= MAX_VIEWERS:
            raise ValueError("limit must be between 1 and 500")
        with self._thread_lock:
            recent = sorted(self._viewers.values(), key=lambda record: record.last_seen_ms, reverse=True)
            return [self._public_record(record) for record in recent[:limit]]

    def delete_viewer(self, user: str) -> bool:
        with self._thread_lock:
            if user not in self._viewers:
                return False
            previous_records = self._viewers.copy()
            self._viewers.pop(user)
            try:
                self._write_sync()
            except BaseException:
                self._viewers = previous_records
                raise
            return True

    def count(self) -> int:
        with self._thread_lock:
            return len(self._viewers)

    @staticmethod
    def _tags(
        interactions: int,
        gift_count: int,
        total_gift_value: float,
        recent_messages: list[str],
        is_order: bool,
    ) -> list[str]:
        tags = []
        if interactions >= 10:
            tags.append("老粉")
        if total_gift_value >= 100:
            tags.append("VIP")
        if gift_count >= 3 or total_gift_value >= 50:
            tags.append("送礼大佬")
        if is_order:
            tags.append("已下单")
        combined_messages = " ".join(recent_messages)
        tags.extend(
            f"关注{topic}" for topic, keywords in _TOPIC_KEYWORDS.items()
            if any(keyword in combined_messages for keyword in keywords)
        )
        return tags[:16]

    @staticmethod
    def _public_record(record: ViewerRecord) -> dict[str, Any]:
        return record.model_dump(mode="json")


__all__ = ["ViewerMemory", "ViewerRecord"]
