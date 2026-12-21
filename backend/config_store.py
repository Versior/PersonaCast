from __future__ import annotations

import asyncio
import copy
import json
import os
import re
import threading
from pathlib import Path
from typing import Any, Generic, TypeVar

from backend.schemas import DEFAULT_AVATAR_STATE, ScreenCaptureConfig

try:
    from platformdirs import user_data_path
except ImportError:
    user_data_path = None

T = TypeVar("T")
MASKED_SECRET_PREFIX = "****"


def _data_directory() -> Path:
    requested = os.environ.get("PERSONACAST_DATA_DIR")
    candidates = [Path(requested).expanduser().absolute()] if requested else []
    if user_data_path is not None:
        try:
            platform_directory = user_data_path("PersonaCast", appauthor=False, roaming=True)
        except (OSError, RuntimeError):
            platform_directory = None
    else:
        platform_directory = None
    if platform_directory is not None:
        candidates.append(platform_directory)
    else:
        candidates.append(Path.home() / ".local" / "share" / "PersonaCast")

    for candidate in candidates:
        try:
            if candidate.is_symlink():
                continue
            candidate.mkdir(parents=True, exist_ok=True, mode=0o700)
            if candidate.is_dir() and not candidate.is_symlink():
                return candidate
        except (OSError, ValueError):
            continue
    raise OSError("PersonaCast data directory is unavailable")


def _deep_merge(current: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(current)
    for key, value in updates.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = copy.deepcopy(value)
    return merged


class JsonCollectionStore(Generic[T]):
    def __init__(self, filename: str, initial_value: T) -> None:
        self.path = _data_directory() / filename
        self._initial_value = copy.deepcopy(initial_value)
        self._async_lock = asyncio.Lock()
        self._thread_lock = threading.RLock()

    def read_sync(self) -> T:
        with self._thread_lock:
            try:
                with self.path.open("r", encoding="utf-8") as file:
                    return json.load(file)
            except FileNotFoundError:
                return copy.deepcopy(self._initial_value)

    def write_sync(self, value: T) -> None:
        with self._thread_lock:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            encoded = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)
            temporary_path = self.path.with_name(f"{self.path.name}.tmp")
            descriptor = -1
            try:
                flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
                descriptor = os.open(temporary_path, flags, 0o600)
                if os.name == "posix":
                    os.fchmod(descriptor, 0o600)
                with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as file:
                    descriptor = -1
                    file.write(encoded)
                    file.flush()
                    os.fsync(file.fileno())
                os.replace(temporary_path, self.path)
                if os.name == "posix":
                    os.chmod(self.path, 0o600)
            except BaseException:
                if descriptor >= 0:
                    os.close(descriptor)
                temporary_path.unlink(missing_ok=True)
                raise

    async def read(self) -> T:
        async with self._async_lock:
            return self.read_sync()

    async def write(self, value: T) -> None:
        async with self._async_lock:
            self.write_sync(value)


class ProductsStore(JsonCollectionStore[list[dict[str, Any]]]):
    def __init__(self) -> None:
        super().__init__("products.json", [])


class KnowledgeStore(JsonCollectionStore[list[dict[str, Any]]]):
    def __init__(self) -> None:
        super().__init__("knowledge.json", [])


class StoriesStore(JsonCollectionStore[list[dict[str, Any]]]):
    def __init__(self) -> None:
        super().__init__("stories.json", [])


class ReviewsStore(JsonCollectionStore[list[dict[str, Any]]]):
    def __init__(self) -> None:
        super().__init__("reviews.json", [])

    @staticmethod
    def _newest_first(reviews: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return sorted(reviews, key=lambda review: review["ended_at_ms"], reverse=True)[:50]

    async def load(self) -> list[dict[str, Any]]:
        return self._newest_first(await self.read())

    async def save(self, reviews: list[dict[str, Any]]) -> None:
        await self.write(self._newest_first(reviews))


class AvatarStore(JsonCollectionStore[dict[str, Any]]):
    def __init__(self) -> None:
        super().__init__("avatar.json", DEFAULT_AVATAR_STATE)

    async def load(self) -> dict[str, Any]:
        return await self.read()

    async def save(self, avatar: dict[str, Any]) -> None:
        await self.write(avatar)


class TalentsStore(JsonCollectionStore[list[dict[str, Any]]]):
    def __init__(self) -> None:
        super().__init__("talents.json", [])


class ConfigStore(JsonCollectionStore[dict[str, Any]]):
    DEFAULTS: dict[str, Any] = {
        "llm": {"base_url": "https://ark.cn-beijing.volces.com/api/v3", "model": "doubao-1.5-vision-pro", "api_key": "", "temperature": 0.7, "max_tokens": 1024, "timeout_sec": 30},
        "tts": {"app_id": "", "access_token": "", "resource_id": "", "voice_type": "", "cluster": "", "sample_rate": 24000, "speed_ratio": 1.0, "loudness_ratio": 1.0},
        "persona": {"name": "PersonaCast", "system_prompt": "你是一位专业、亲切、反应迅速的中文直播数字人。", "welcome_text": "家人们晚上好，欢迎来到直播间！", "language": "zh-CN"},
        "compliance_filter_enabled": True,
        "obs": {"transparent": True, "width": 1920, "height": 1080, "fps": 60},
        "screen_capture": ScreenCaptureConfig().model_dump(mode="json"),
        "audio": {"output_device": "default", "input_device": "default", "monitor_gain_db": 0, "bgm_gain_db": -12},
        "stage_decor": {
            "background_preset": "studio_warm",
            "background_url": "",
            "particle_effect": "starlight",
            "banner_enabled": False,
            "banner_title": "",
            "banner_subtitle": "",
            "vignette_glow": True,
        },
        "live_engine": {
            "enabled": False,
            "provider": "livetalking",
            "base_url": "http://127.0.0.1:8010",
            "push_audio": True,
        },
        "danmaku_rules": [],
        "danmaku_ai_budget": 0,
        "live_moderator": {
            "welcome_enabled": False,
            "welcome_cooldown_sec": 20,
            "welcome_templates": [
                "欢迎{user}来到直播间，想看哪款直接扣在公屏上哦！",
                "哈喽{user}，欢迎新来的朋友，点个关注不迷路！",
            ],
            "gift_thanks_enabled": True,
            "gift_min_value": 0,
            "gift_templates": [
                "超级感谢{user}送出的{gift}，祝老板发大财！",
                "谢谢{user}的{gift}支持，爱你哟！",
            ],
            "blocked_keywords": [],
            "blocked_users": [],
        },
        "custom_banned_words": [],
    }
    SECRET_PATHS = (("llm", "api_key"), ("tts", "access_token"))

    def __init__(self) -> None:
        super().__init__("config.json", self.DEFAULTS)

    def _stored_config(self) -> dict[str, Any]:
        existing = super().read_sync()
        return _deep_merge(self.DEFAULTS, existing)

    def read_sync(self) -> dict[str, Any]:
        return self._masked_view(self._stored_config())

    def _preserve_secrets(self, current: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
        normalized = copy.deepcopy(updates)
        for section, field in self.SECRET_PATHS:
            incoming = normalized.get(section)
            old_section = current.get(section, {})
            if not isinstance(incoming, dict):
                continue
            if field not in incoming:
                if field in old_section:
                    normalized.setdefault(section, {})[field] = old_section[field]
            elif incoming[field] is None or (
                isinstance(incoming[field], str) and incoming[field].startswith(MASKED_SECRET_PREFIX)
            ):
                if field in old_section:
                    normalized[section][field] = old_section[field]
        return normalized

    def _masked_view(self, config: dict[str, Any]) -> dict[str, Any]:
        masked = mask_secrets(config)
        transparent = masked.get("obs", {}).get("transparent", True)
        masked.setdefault("obs", {})["stage_url"] = "http://127.0.0.1:8765/stage?transparent=1" if transparent else "http://127.0.0.1:8765/stage"
        return masked

    async def get(self) -> dict[str, Any]:
        async with self._async_lock:
            with self._thread_lock:
                return self._masked_view(self._stored_config())

    async def get_raw(self) -> dict[str, Any]:
        async with self._async_lock:
            with self._thread_lock:
                return self._stored_config()

    async def update_config(self, patch: dict[str, Any]) -> dict[str, Any]:
        async with self._async_lock:
            with self._thread_lock:
                current = self._stored_config()
                safe_updates = self._preserve_secrets(current, patch)
                if isinstance(safe_updates.get("obs"), dict):
                    safe_updates["obs"].pop("stage_url", None)
                merged = _deep_merge(current, safe_updates)
                self.write_sync(merged)
                return self._masked_view(merged)

    async def update(self, updates: dict[str, Any]) -> dict[str, Any]:
        return await self.update_config(updates)


def mask_secrets(config: dict[str, Any]) -> dict[str, Any]:
    sensitive_key = re.compile(r"(?:^|_)(?:api_key|access_token|token|cookie|secret)(?:_|$)")

    def mask_value(value: Any, key: str | None = None) -> Any:
        if isinstance(value, dict):
            return {name: mask_value(item, name if isinstance(name, str) else None) for name, item in value.items()}
        if isinstance(value, list):
            return [mask_value(item) for item in value]
        if key is not None and isinstance(value, str) and sensitive_key.search(key.lower()):
            if not value:
                return value
            return MASKED_SECRET_PREFIX if len(value) <= 4 else MASKED_SECRET_PREFIX + value[-4:]
        return value

    return mask_value(config)
