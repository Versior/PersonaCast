from __future__ import annotations

import asyncio
from abc import ABC
import inspect
import logging
import secrets
import time
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel

from backend.schemas import (
    AvatarState,
    Mode,
    OperatorTakeover,
    Product,
    ProductCreateRequest,
    ProductUpdateRequest,
    ScreenCaptureConfig,
    StateSnapshotPayload,
    Story,
    StoryCreateRequest,
    StoryState,
    StoryUpdateRequest,
    StoryVoteRequest,
)

LOGGER = logging.getLogger(__name__)
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
_MODE_ORDER: tuple[Mode, ...] = ("ECOMMERCE", "GAMING", "STORY", "VOICE_CHAT")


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

    def __init__(self, runtime: Any) -> None:
        self.runtime = runtime
        self.active = False

    async def on_enter(self) -> None:
        self.active = True

    async def on_exit(self) -> None:
        self.active = False

    async def on_user_text(self, text: str) -> None:
        await self.on_danmaku({"text": text, "event_type": "chat", "priority": "P1"})

    async def on_danmaku(self, event: Mapping[str, Any] | Any) -> None:
        return None

    async def on_screen_frame(self, frame: Mapping[str, Any] | Any) -> None:
        return None

    async def on_story_vote(self, option_id: str) -> None:
        return None

    async def on_operator_command(self, command: Mapping[str, Any] | Any) -> None:
        return None

    async def on_voice_pcm(self, pcm: bytes, *, source: str = "viewer_mic", is_speech_end: bool = False) -> None:
        return None

    async def tick_idle(self) -> None:
        return None

    async def reset(self) -> None:
        return None

    async def speak_direct(self, text: str, **kwargs: Any) -> None:
        if self.runtime.audio_pipeline is not None:
            await self.runtime.audio_pipeline.speak_direct(text, **kwargs)

    async def speak_llm(self, user_text: str, *, system_prompt: str, images: list[Mapping[str, str]] | None = None, audio: Mapping[str, str] | None = None) -> None:
        if self.runtime.audio_pipeline is not None:
            await self.runtime.audio_pipeline.speak_llm(system_prompt=system_prompt, user_text=user_text, images=images, audio=audio)

    def viewer_context(self, user: str) -> str:
        viewer_memory = getattr(self.runtime, "viewer_memory", None)
        if viewer_memory is None:
            return ""
        return str(viewer_memory.prompt_context(user))

    async def on_product_deleted(self, product_id: str) -> None:
        return None

    async def on_story_deleted(self, story_id: str) -> None:
        return None


class DirectorManager:
    """Application runtime shared by the FastAPI routers and directors."""

    def __init__(
        self,
        app_version: str = "1.0.0",
        contract_version: str = "1.0.0",
        *,
        config_store: Any | None = None,
        products_store: Any | None = None,
        stories_store: Any | None = None,
        stage_hub: Any | None = None,
        audio_pipeline: Any | None = None,
        llm_client: Any | None = None,
        tts_client: Any | None = None,
        compliance_filter: Any | None = None,
        hardware_detector: Any | None = None,
        real_avatar_engine: Any | None = None,
        danmaku_hub: Any | None = None,
        screen_capture: Any | None = None,
        asset_store: Any | None = None,
        viewer_memory: Any | None = None,
    ) -> None:
        self.app_version = app_version
        self.contract_version = contract_version
        self.started_at = time.monotonic()
        self.last_upstream_error_at: float | None = None
        self.last_upstream_error: str | None = None
        self._tts_connected = False
        self._last_tts_ttfb_ms: int | None = None
        self.config_store = config_store
        self.products_store = products_store
        self.stories_store = stories_store
        self.stage_hub = stage_hub
        self.audio_pipeline = audio_pipeline
        self.llm_client = llm_client
        self.tts_client = tts_client
        self.compliance_filter = compliance_filter
        self.hardware_detector = hardware_detector
        self.real_avatar_engine = real_avatar_engine
        self.danmaku_hub = danmaku_hub
        self.screen_capture = screen_capture
        self.asset_store = asset_store
        self.viewer_memory = viewer_memory

        self.mode: Mode = "ECOMMERCE"
        self.avatar = AvatarState.model_validate(
            {
                "avatar_type": "vrm",
                "asset_id": None,
                "model_url": None,
                "real_driver": None,
                "video_states": {key: None for key in ("idle", "talk", "wave", "point_card", "nod", "cheer", "shocked", "listen")},
            }
        )
        self.operator_takeover = OperatorTakeover(active=False, action="none", since_ms=None)
        self.session_id: str | None = None
        self.started_at_ms: int | None = None
        self.directors: dict[str, Any] = {}
        self._tasks: set[asyncio.Task[Any]] = set()
        self._running = False
        self._shutdown_event = asyncio.Event()
        self._products: list[dict[str, Any]] = []
        self._stories: list[dict[str, Any]] = []
        self._runtime_config: dict[str, Any] = {}
        self._session_lock = asyncio.Lock()
        self._data_lock = asyncio.Lock()
        self.screen_config = ScreenCaptureConfig()
        self._avatar_lock = asyncio.Lock()
        self._owns_tasks: set[asyncio.Task[Any]] = set()
        if all(
            dependency is None
            for dependency in (
                config_store, products_store, stories_store, stage_hub, audio_pipeline,
                llm_client, tts_client, compliance_filter, hardware_detector,
                real_avatar_engine, danmaku_hub, screen_capture, asset_store,
                viewer_memory,
            )
        ):
            self._initialize_dependencies()

    def _initialize_dependencies(self) -> None:
        from backend.config_store import ConfigStore, ProductsStore, StoriesStore
        from backend.services.asset_store import AssetStore
        from backend.services.audio_pipeline import AudioPipeline
        from backend.services.compliance_filter import ComplianceFilter
        from backend.services.danmaku_hub import DanmakuHub
        from backend.services.hardware_detector import HardwareDetector
        from backend.services.llm_client import LLMClient
        from backend.services.real_avatar_engine import RealAvatarEngine
        from backend.services.screen_capture import ScreenCaptureService
        from backend.services.stage_hub import StageHub
        from backend.services.volcengine_tts import VolcengineTTS
        from backend.services.viewer_memory import ViewerMemory

        self.config_store = ConfigStore()
        self.products_store = ProductsStore()
        self.stories_store = StoriesStore()
        self.hardware_detector = HardwareDetector()
        self.stage_hub = StageHub(self.snapshot, self.handle_client_message)
        self.asset_store = AssetStore()
        self.real_avatar_engine = RealAvatarEngine(
            self.hardware_detector,
            self.stage_hub,
            state_snapshot_provider=self.snapshot,
            asset_store=self.asset_store,
        )
        self.danmaku_hub = DanmakuHub(
            self.stage_hub,
            interrupt_callback=self._interrupt_for_danmaku,
        )
        self.screen_capture = ScreenCaptureService(frame_callback=self.push_screen_frame)
        if self.viewer_memory is None:
            self.viewer_memory = ViewerMemory()
        self.compliance_filter = ComplianceFilter()
        raw_config = self.config_store._stored_config()
        self._runtime_config = raw_config
        self.llm_client = LLMClient(raw_config)
        self.tts_client = VolcengineTTS(raw_config.get("tts", {}))
        self.audio_pipeline = AudioPipeline(
            llm=self.llm_client,
            tts=self.tts_client,
            compliance=self.compliance_filter,
            broadcast=self.stage_hub.broadcast,
            clear_audio_queue=self.stage_hub.clear_audio_queue,
            real_avatar_hook=self.real_avatar_engine.audio_hook,
            ui_data_resolver=self._resolve_ui_data,
            ttfb_callback=self._record_tts_ttfb,
        )

    @property
    def session_active(self) -> bool:
        return self.session_id is not None

    @property
    def current_director(self) -> Any | None:
        return self.directors.get(self.mode)

    async def start(self) -> None:
        await self.initialize()

    async def initialize(self) -> None:
        if self.directors:
            return
        from backend.directors.ecommerce import EcommerceDirector
        from backend.directors.gaming import GamingDirector
        from backend.directors.story import StoryDirector
        from backend.directors.voice_chat import VoiceChatDirector

        if self.products_store is None or self.stories_store is None or self.config_store is None:
            self._initialize_dependencies()
        elif self.viewer_memory is None:
            from backend.services.viewer_memory import ViewerMemory

            self.viewer_memory = ViewerMemory()
        self._products = await self.products_store.read()
        self._stories = await self.stories_store.read()
        self.directors = {
            "ECOMMERCE": EcommerceDirector(self),
            "GAMING": GamingDirector(self),
            "STORY": StoryDirector(self),
            "VOICE_CHAT": VoiceChatDirector(self),
        }
        self._running = True
        self._shutdown_event.clear()
        self._create_task(self._idle_loop(), "director-idle")
        self._create_task(self._danmaku_loop(), "danmaku-consumer")
        self._create_task(self._telemetry_loop(), "hardware-telemetry")

    async def shutdown(self) -> None:
        await self.stop_session()
        self._running = False
        self._shutdown_event.set()
        for task in tuple(self._tasks):
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        self._owns_tasks.clear()
        for service, method_name in (
            (self.danmaku_hub, "close"),
            (self.screen_capture, "close"),
            (self.real_avatar_engine, "close"),
            (self.tts_client, "close"),
            (self.llm_client, "close"),
        ):
            method = getattr(service, method_name, None)
            if method is not None:
                result = method()
                if asyncio.iscoroutine(result):
                    await result

    def _create_task(self, coroutine: Any, name: str) -> asyncio.Task[Any]:
        task = asyncio.create_task(coroutine, name=name)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    async def health(self) -> dict[str, Any]:
        raw = await self.config_store.get_raw() if self.config_store is not None else {}
        configured = self._llm_configured(raw)
        recent_upstream_error = (
            self.last_upstream_error_at is not None
            and time.monotonic() - self.last_upstream_error_at <= 60
        )
        return {
            "status": "degraded" if not configured or recent_upstream_error else "ok",
            "version": self.app_version,
            "contract_version": self.contract_version,
            "uptime_sec": max(0, int(time.monotonic() - self.started_at)),
            "session_active": self.session_active,
            "ws_clients": self.stage_hub.client_count if self.stage_hub is not None else 0,
            "tts_connected": self._tts_connected,
            "llm_configured": configured,
        }

    async def hardware(self, refresh: bool = False) -> Any:
        if self.hardware_detector is None:
            raise RuntimeError("hardware_detector_unavailable")
        profile = self.hardware_detector.refresh() if refresh else self.hardware_detector.profile()
        return profile.model_dump(mode="json", by_alias=True)

    async def refresh_config(self, config: Mapping[str, Any] | None = None) -> dict[str, Any]:
        if config is None:
            if self.config_store is None:
                return dict(self._runtime_config)
            config = await self.config_store.get_raw()
        self._runtime_config = dict(config)
        self.compliance_filter.enabled = bool(self._runtime_config.get("compliance_filter_enabled", True))
        self.screen_config = ScreenCaptureConfig.model_validate(self._runtime_config.get("screen_capture", self.screen_config.model_dump()))
        return dict(self._runtime_config)

    async def start_session(self, mode: Mode | None = None) -> dict[str, Any]:
        async with self._session_lock:
            if self.session_active:
                raise RuntimeError("SESSION_ALREADY_ACTIVE")
            await self.initialize()
            await self.refresh_config()
            missing = self._missing_session_config(self._runtime_config)
            if missing:
                raise RuntimeError(f"CONFIG_INCOMPLETE:{','.join(missing)}")
            requested_mode = mode or self.mode
            if requested_mode not in self.directors:
                raise ValueError(f"INVALID_MODE:{requested_mode}")
            if self.tts_client is None:
                raise RuntimeError("UPSTREAM_UNAVAILABLE:tts_client_missing")
            try:
                ensure_connected = getattr(self.tts_client, "ensure_connected", None)
                if ensure_connected is not None:
                    result = ensure_connected()
                    if asyncio.iscoroutine(result):
                        await result
                self._tts_connected = True
            except Exception as error:
                self._record_upstream_error(error)
                code = "UPSTREAM_AUTH_FAILED" if self._looks_like_auth_error(error) else "UPSTREAM_UNAVAILABLE"
                raise RuntimeError(f"{code}:{type(error).__name__}") from error

            self.mode = requested_mode
            self.session_id = new_ulid("sess_")
            self.started_at_ms = timestamp_ms()
            await self.current_director.on_enter()
            await self.broadcast_snapshot()
            welcome_text = str(self._runtime_config.get("persona", {}).get("welcome_text", ""))
            if welcome_text:
                self._create_task(self.audio_pipeline.speak_direct(welcome_text), "session-welcome")
            return {
                "session_id": self.session_id,
                "mode": self.mode,
                "started_at_ms": self.started_at_ms,
                "tts_connected": self._tts_connected,
                "llm_configured": True,
            }

    async def stop_session(self) -> dict[str, Any]:
        async with self._session_lock:
            if not self.session_active:
                return {"session_id": None, "stopped": False, "stopped_at_ms": None}
            session_id = self.session_id
            if self.audio_pipeline is not None:
                await self.audio_pipeline.interrupt(reason="session_stop")
            if self.current_director is not None:
                await self.current_director.on_exit()
            if self.tts_client is not None:
                close = getattr(self.tts_client, "close", None)
                if close is not None:
                    result = close()
                    if asyncio.iscoroutine(result):
                        await result
            self._tts_connected = False
            self.session_id = None
            self.started_at_ms = None
            await self.broadcast_snapshot()
            return {"session_id": session_id, "stopped": True, "stopped_at_ms": timestamp_ms()}

    async def switch_mode(self, mode: Mode) -> dict[str, Any]:
        await self.initialize()
        if mode == self.mode:
            return {"mode": mode}
        if self.session_active and self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason="mode_switch")
        if self.current_director is not None:
            await self.current_director.on_exit()
        self.mode = mode
        if self.session_active and self.current_director is not None:
            await self.current_director.on_enter()
        await self.broadcast_snapshot()
        return {"mode": mode}

    async def update_avatar(self, payload: AvatarState | Mapping[str, Any]) -> AvatarState:
        avatar = payload if isinstance(payload, AvatarState) else AvatarState.model_validate(payload)
        if avatar.real_driver and self.real_avatar_engine is not None:
            try:
                self.real_avatar_engine.select_driver(avatar.real_driver, allow_fallback=False)
                self.real_avatar_engine.configure(
                    avatar.real_driver,
                    source=avatar.asset_id or avatar.model_url,
                )
                await self.real_avatar_engine.astart(avatar.real_driver)
            except ValueError as error:
                raise RuntimeError("AVATAR_DRIVER_UNAVAILABLE") from error
        elif self.real_avatar_engine is not None:
            await self.real_avatar_engine.astop()
        async with self._avatar_lock:
            if self.session_active and self.audio_pipeline is not None:
                await self.audio_pipeline.interrupt(reason="avatar_switch")
            self.avatar = avatar
        await self.broadcast_snapshot()
        return self.avatar

    async def list_products(self) -> list[dict[str, Any]]:
        await self.initialize()
        return [dict(item) for item in sorted(self._products, key=lambda item: (item["slot_index"], item["id"]))]

    async def create_product(self, payload: ProductCreateRequest | Mapping[str, Any]) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        if data.get("slot_index") is None:
            data["slot_index"] = max((item["slot_index"] for item in self._products), default=-1) + 1
        if int(data["slot_index"]) > 99:
            raise ValueError("INVALID_ARGUMENT")
        if any(item["slot_index"] == data["slot_index"] for item in self._products):
            raise RuntimeError("SLOT_CONFLICT")
        data["id"] = new_ulid("prod_")
        product = Product.model_validate(data).model_dump(mode="json")
        async with self._data_lock:
            self._products.append(product)
            await self.products_store.write(self._products)
        await self._broadcast_products()
        return product

    async def update_product(self, product_id: str, payload: ProductUpdateRequest | Mapping[str, Any]) -> dict[str, Any]:
        await self.initialize()
        data = Product.model_validate({**model_data(payload), "id": product_id}).model_dump(mode="json")
        async with self._data_lock:
            if any(item["id"] != product_id and item["slot_index"] == data["slot_index"] for item in self._products):
                raise RuntimeError("SLOT_CONFLICT")
            for index, item in enumerate(self._products):
                if item["id"] == product_id:
                    if data.get("stock") is None and item.get("stock") is not None:
                        data["stock"] = item["stock"]
                    self._products[index] = data
                    break
            else:
                raise KeyError(product_id)
            await self.products_store.write(self._products)
        await self._broadcast_products()
        return data

    async def delete_product(self, product_id: str) -> None:
        await self.initialize()
        async with self._data_lock:
            updated = [item for item in self._products if item["id"] != product_id]
            if len(updated) == len(self._products):
                raise KeyError(product_id)
            self._products = updated
            await self.products_store.write(updated)
        for director in self.directors.values():
            await director.on_product_deleted(product_id)
        await self._broadcast_products()

    async def list_stories(self) -> list[dict[str, Any]]:
        await self.initialize()
        return sorted((dict(item) for item in self._stories), key=lambda item: item["updated_at_ms"], reverse=True)

    async def create_story(self, payload: StoryCreateRequest | Mapping[str, Any]) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        now = timestamp_ms()
        data.update({"id": new_ulid("story_"), "created_at_ms": now, "updated_at_ms": now})
        story = Story.model_validate(data).model_dump(mode="json")
        async with self._data_lock:
            if any(existing["id"] == story["id"] for existing in self._stories):
                raise ValueError("DUPLICATE_ID")
            if story["is_active"]:
                for existing in self._stories:
                    existing["is_active"] = False
            self._stories.append(story)
            await self.stories_store.write(self._stories)
        await self._broadcast_snapshot()
        return story

    async def update_story(self, story_id: str, payload: StoryUpdateRequest | Mapping[str, Any]) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        async with self._data_lock:
            for index, existing in enumerate(self._stories):
                if existing["id"] == story_id:
                    data.update({"id": story_id, "created_at_ms": existing["created_at_ms"], "updated_at_ms": timestamp_ms()})
                    story = Story.model_validate(data).model_dump(mode="json")
                    if story["is_active"]:
                        for other in self._stories:
                            if other["id"] != story_id:
                                other["is_active"] = False
                    self._stories[index] = story
                    break
            else:
                raise KeyError(story_id)
            await self.stories_store.write(self._stories)
        await self._broadcast_snapshot()
        return story

    async def delete_story(self, story_id: str) -> None:
        await self.initialize()
        async with self._data_lock:
            updated = [item for item in self._stories if item["id"] != story_id]
            if len(updated) == len(self._stories):
                raise KeyError(story_id)
            self._stories = updated
            await self.stories_store.write(updated)
        for director in self.directors.values():
            await director.on_story_deleted(story_id)
        await self._broadcast_snapshot()

    async def vote_story(self, request: StoryVoteRequest | Mapping[str, Any], story_id: str | None = None) -> dict[str, Any]:
        await self.initialize()
        vote = request if isinstance(request, StoryVoteRequest) else StoryVoteRequest.model_validate(request)
        director = self.directors["STORY"]
        result = await director.accept_vote(vote, story_id=story_id)
        return result

    async def inject_danmaku(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        result = await self.danmaku_hub.inject(payload)
        return {
            "danmaku_id": result["event"]["id"],
            "priority": result["event"]["priority"],
            "queued": result["queued"],
            "dropped": result["dropped"],
            "drop_reason": result["drop_reason"],
        }

    async def push_danmaku(self, event: Mapping[str, Any]) -> None:
        payload = model_data(event) if isinstance(event, BaseModel) else dict(event)
        if not payload.get("dropped", False) and self.viewer_memory is not None:
            record_interaction = self.viewer_memory.record_interaction(
                str(payload.get("user", "")),
                str(payload.get("platform", "")),
                str(payload.get("text", "")),
                str(payload.get("event_type", "chat")),
                payload.get("gift_name"),
                payload.get("gift_value"),
            )
            if inspect.isawaitable(record_interaction):
                await record_interaction
        if self.current_director is not None:
            await self.current_director.on_danmaku(payload)

    @property
    def last_llm_ttft_ms(self) -> int | None:
        return getattr(self.audio_pipeline, "last_ttft_ms", None)

    @property
    def last_ttft_ms(self) -> int | None:
        return self.last_llm_ttft_ms

    @property
    def last_tts_ttfb_ms(self) -> int | None:
        return getattr(self.audio_pipeline, "last_ttfb_ms", self._last_tts_ttfb_ms)

    @property
    def last_ttfb_ms(self) -> int | None:
        return self.last_tts_ttfb_ms

    def _record_tts_ttfb(self, value_ms: int) -> None:
        self._last_tts_ttfb_ms = value_ms

    async def connect_danmaku(self, payload: Mapping[str, Any]) -> Any:
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        try:
            return await self.danmaku_hub.connect(**dict(payload))
        except RuntimeError:
            raise
        except Exception as error:
            self._record_upstream_error(error)
            raise RuntimeError("PLATFORM_CONNECT_FAILED") from error

    async def disconnect_danmaku(self, platform: str, room_id: str | None = None) -> bool:
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        return await self.danmaku_hub.disconnect(platform, room_id)

    async def update_screen_config(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        self.screen_config = ScreenCaptureConfig.model_validate(payload)
        if self.screen_capture is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        return await self.screen_capture.configure(self.screen_config.model_dump(mode="json"))

    async def upload_asset(self, category: str, file: Any) -> Any:
        if self.asset_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        filename = getattr(file, "filename", None)
        return await self.asset_store.save_upload(file, category, filename)

    async def operator_takeover(self, payload: Any) -> dict[str, Any]:
        data = model_data(payload)
        action = data["action"]
        if action in {"speak_text", "mic_start"} and data.get("interrupt", True) and self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason="operator_takeover")
        now = timestamp_ms()
        if action == "release":
            self.operator_takeover = OperatorTakeover(active=False, action="none", since_ms=None)
        elif action == "mic_stop":
            self.operator_takeover = OperatorTakeover(active=True, action="none", since_ms=now)
        elif action == "mic_start":
            self.operator_takeover = OperatorTakeover(active=True, action="mic", since_ms=now)
        elif action == "speak_text":
            self.operator_takeover = OperatorTakeover(active=True, action="speak_text", since_ms=now)
        utterance_id: str | None = None
        if action == "speak_text":
            utterance_id = await self._operator_speak(data)
            self.operator_takeover = OperatorTakeover(active=True, action="none", since_ms=now)
        await self.broadcast_snapshot()
        return {"operator_takeover": self.operator_takeover.model_dump(mode="json"), "utterance_id": utterance_id}

    async def _operator_speak(self, payload: Mapping[str, Any]) -> str | None:
        if self.audio_pipeline is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        utterance_id = new_ulid("utt_")
        await self.audio_pipeline.speak_direct(
            str(payload["text"]), utterance_id=utterance_id,
            emotion=payload.get("emotion", "neutral"),
            motion=payload.get("motion", "talk"), ui=payload.get("ui", "none"),
            speaker="operator",
        )
        return utterance_id

    async def _interrupt_for_danmaku(self, *, reason: str = "danmaku_p0") -> None:
        if self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason=reason)

    async def operator_interrupt(self, payload: Any = None) -> dict[str, Any]:
        interrupted_id = self.audio_pipeline.active_utterance_id if self.audio_pipeline is not None else None
        if self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason="operator_manual")
        return {"interrupted_utterance_id": interrupted_id, "clear_audio_queue": True}

    async def push_screen_frame(self, frame: Mapping[str, Any]) -> None:
        if self.screen_capture is not None:
            normalized = await self.screen_capture.ingest_electron_frame(frame)
            if normalized is not None and self.current_director is not None:
                await self.current_director.on_screen_frame(normalized)

    async def push_voice_pcm(self, pcm: bytes, source: str, is_speech_end: bool = False) -> None:
        if source == "operator_mic":
            director = self.directors.get("VOICE_CHAT")
        elif self.mode == "VOICE_CHAT":
            director = self.current_director
        else:
            director = None
        if director is None:
            return
        await director.on_voice_pcm(pcm, source=source, is_speech_end=is_speech_end)

    async def handle_client_message(self, role: str, envelope: Any) -> None:
        message_type = getattr(envelope, "type", None)
        payload = getattr(envelope, "payload", None)
        if message_type == "screen_frame" and payload is not None:
            await self.push_screen_frame(payload.model_dump(mode="json"))
        elif message_type == "voice_input_pcm" and payload is not None:
            import base64
            await self.push_voice_pcm(
                base64.b64decode(payload.pcm_b64),
                source=payload.source,
                is_speech_end=payload.is_speech_end,
            )
        elif message_type == "manual_interrupt":
            await self.operator_interrupt(payload)

    async def snapshot(self) -> dict[str, Any]:
        await self.initialize()
        active_product = self.current_director.active_product if self.current_director is not None else None
        story_state = self.directors["STORY"].story_state
        payload = {
            "session_active": self.session_active,
            "mode": self.mode,
            "avatar": self.avatar.model_dump(mode="json"),
            "active_product": active_product,
            "story_state": story_state,
            "danmaku_connected": bool(self.danmaku_hub and self.danmaku_hub.connected),
            "screen_capture_config": self.screen_config.model_dump(mode="json"),
            "hardware": (await self.hardware_detector.profile()).model_dump(mode="json", by_alias=True),
            "operator_takeover": self.operator_takeover.model_dump(mode="json"),
        }
        return StateSnapshotPayload.model_validate(payload).model_dump(mode="json", by_alias=True)

    async def broadcast_snapshot(self) -> None:
        if self.stage_hub is not None:
            await self.stage_hub.broadcast_state_snapshot(await self.snapshot())

    async def _broadcast_snapshot(self) -> None:
        await self.broadcast_snapshot()

    async def _broadcast_products(self) -> None:
        products = [Product.model_validate(item).model_dump(mode="json") for item in await self.list_products()]
        director = self.directors.get("ECOMMERCE")
        active = director.active_product if director is not None else None
        active_id = active.get("id") if active else None
        slot = int(active.get("slot_index", 0)) if active else 0
        payload = {
            "products": products,
            "active_product_id": active_id,
            "current_slot_index": slot,
            "highlight_price": False,
            "show_coupon": False,
        }
        if self.stage_hub is not None:
            await self.stage_hub.broadcast_product_update(payload)
            await self.broadcast_snapshot()

    async def _resolve_ui_data(self, ui: str) -> Mapping[str, Any]:
        director = self.directors.get("ECOMMERCE")
        product = director.active_product if director is not None else None
        if ui == "highlight_price" and product:
            return {"product_id": product["id"], "price": product["price"], "original_price": product["original_price"], "coupon_text": product["coupon_text"]}
        if ui == "show_coupon" and product:
            return {"coupon_text": product["coupon_text"]}
        raise ValueError(f"ui_data_unavailable:{ui}")

    def _llm_configured(self, config: Mapping[str, Any] | None = None) -> bool:
        current = config or self._runtime_config
        llm = current.get("llm", {})
        return all(llm.get(key) for key in ("base_url", "model", "api_key"))

    @staticmethod
    def _missing_session_config(config: Mapping[str, Any]) -> list[str]:
        missing: list[str] = []
        for section, fields in (("llm", ("base_url", "model", "api_key")), ("tts", ("app_id", "access_token", "resource_id", "voice_type", "cluster"))):
            values = config.get(section, {})
            missing.extend(f"{section}.{field}" for field in fields if not values.get(field))
        return missing

    @staticmethod
    def _looks_like_auth_error(error: Exception) -> bool:
        text = f"{type(error).__name__} {error}".lower()
        return any(token in text for token in ("401", "403", "unauthorized", "invalid token", "authentication"))

    def _record_upstream_error(self, error: Exception) -> None:
        self.last_upstream_error_at = time.monotonic()
        self.last_upstream_error = type(error).__name__
        LOGGER.warning("Upstream operation failed: %s", type(error).__name__, exc_info=error)

    async def _idle_loop(self) -> None:
        while self._running:
            try:
                await asyncio.wait_for(self._shutdown_event.wait(), timeout=1.0)
                continue
            except asyncio.TimeoutError:
                timed_out = True
            if self.session_active and self.current_director is not None:
                try:
                    await self.current_director.tick_idle()
                except Exception as error:
                    self._record_upstream_error(error)

    async def _danmaku_loop(self) -> None:
        while self._running:
            try:
                event = await self.danmaku_hub.get_next(timeout=1.0)
                if event is not None:
                    await self.push_danmaku(event)
            except asyncio.TimeoutError:
                continue
            except Exception as error:
                self._record_upstream_error(error)
                await asyncio.sleep(0.25)

    async def _telemetry_loop(self) -> None:
        while self._running:
            try:
                await asyncio.wait_for(self._shutdown_event.wait(), timeout=5.0)
                continue
            except asyncio.TimeoutError:
                timed_out = True
            try:
                telemetry = self.hardware_detector.get_telemetry()
                try:
                    import psutil

                    ram_percent = float(psutil.virtual_memory().percent)
                except (ImportError, OSError, AttributeError, ValueError):
                    ram_percent = 0.0
                payload = {
                    "cpu_percent": float(telemetry.get("cpu_percent") or 0.0),
                    "ram_percent": ram_percent,
                    "gpu_util_percent": telemetry.get("gpu_util"),
                    "vram_used_mb": telemetry.get("vram_used_mb"),
                    "active_real_driver": getattr(self.real_avatar_engine, "active_driver", "realtime-video-canvas"),
                    "llm_ttft_ms": getattr(self.audio_pipeline, "last_ttft_ms", None),
                    "tts_latency_ms": getattr(self.tts_client, "last_latency_ms", None),
                }
                if self.stage_hub is not None:
                    await self.stage_hub.broadcast_hardware_telemetry(payload)
            except Exception as error:
                self._record_upstream_error(error)


AppRuntime = DirectorManager
