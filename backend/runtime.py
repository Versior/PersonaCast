from __future__ import annotations

import asyncio
import base64
import copy
import logging
import random
import time
from collections import deque
from collections.abc import Awaitable, Callable, Coroutine, Mapping
from contextvars import ContextVar
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import UploadFile

from backend import CONTRACT_VERSION
from backend.config_store import (
    MASKED_SECRET_PREFIX,
    AvatarStore,
    ConfigStore,
    KnowledgeStore,
    ProductsStore,
    ReviewsStore,
    StoriesStore,
    TalentsStore,
)
from backend.schemas import (
    AssetCategory,
    AlertItem,
    AlertLevel,
    BroadcastObsConnectData,
    BroadcastObsConnectRequest,
    AvatarState,
    BroadcastAppInfo,
    BroadcastAppsData,
    BroadcastPrepareData,
    BroadcastPrepareRequest,
    ComplianceAuditData,
    ComplianceAuditMetrics,
    ComplianceAuditRecord,
    ConfigModelsData,
    ConfigModelsRequest,
    ConfigPatch,
    _is_valid_llm_base_url,
    ConfigTestData,
    ConfigTestLLMData,
    ConfigTestRequest,
    ConfigTestTTSData,
    ConfigTTSProbeData,
    ConfigTTSProbeRequest,
    DanmakuBridgeScriptData,
    DanmakuConnectRequest,
    DanmakuInjectData,
    DanmakuInjectRequest,
    DanmakuPlatform,
    DanmakuPlatformsData,
    DanmakuStatsData,
    DanmakuWebhookBatchRequest,
    DanmakuWebhookData,
    DanmakuWebhookEvent,
    HardwareProfile,
    KnowledgeCreateRequest,
    KnowledgeEntry,
    KnowledgeUpdateRequest,
    LiveEngineActionData,
    LiveEngineActionRequest,
    LiveEngineOfferData,
    LiveEngineOfferRequest,
    LiveEngineProbeData,
    LiveEngineProbeRequest,
    LiveEngineStatusData,
    Mode,
    ManualHandoffItem,
    MonitorStatusData,
    OBSConfigPatch,
    OperatorTakeover,
    OperatorTakeoverRequest,
    OperatorInterruptRequest,
    DEFAULT_AVATAR_STATE,
    Product,
    ProductCreateRequest,
    ProductSelectData,
    ProductUpdateRequest,
    ReviewReport,
    ScreenCaptureConfig,
    ScreenCaptureConfigUpdate,
    SessionChatData,
    SessionChatRequest,
    SessionHistoryClearData,
    SessionHistoryData,
    SessionHistoryMessage,
    StateSnapshotPayload,
    Story,
    StoryCreateRequest,
    StoryUpdateRequest,
    StoryVoteRequest,
    StageClipPayload,
    StageLayout,
    TalentCategory,
    TalentClip,
    TalentCreateRequest,
    TalentPerformRequest,
    TalentUpdateRequest,
    TemplateSeedData,
    TemplateSeedKind,
    ViewerDeleteData,
    ViewerProfile,
    VoiceInputSource,
    ViewersData,
    WebSocketClientMessage,
    WebSocketManualInterruptMessage,
    WebSocketScreenFrameMessage,
    WebSocketVoiceInputPcmMessage,
    ManualInterruptPayload,
)
from backend.services.asset_store import AssetStore
from backend.services.audio_pipeline import AudioPipeline
from backend.services.broadcast_apps import (
    build_first_time_steps,
    build_obs_scene_collection,
    build_stage_url,
    launch_broadcast_app,
    layout_dimensions,
    scan_broadcast_apps,
)
from backend.services.compliance_filter import ComplianceFilter
from backend.services.danmaku_hub import DanmakuHub
from backend.services.hardware_detector import HardwareDetector
from backend.services.knowledge_base import (
    SEED_KNOWLEDGE_ENTRIES,
    format_knowledge_prompt,
    retrieve_knowledge,
)
from backend.services.obs_websocket import ensure_obs_scene
from backend.services.llm_client import (
    LLMClient,
    is_local_llm_base_url,
    normalize_openai_base_url,
    same_origin,
)
from backend.services.livetalking_client import LiveTalkingClient
from backend.services.platform_catalog import (
    build_platform_metadata_list,
    generate_bridge_script,
)
from backend.services.real_avatar_engine import RealAvatarEngine
from backend.services.review_reporter import build_next_actions, render_review_markdown
from backend.services.screen_capture import ScreenCaptureService
from backend.services.stage_hub import StageHub
from backend.services.viewer_memory import ViewerMemory
from backend.services.volcengine_tts import (
    VolcengineTTS,
    VolcengineTTSHandshakeError,
    probe_volcengine_resources,
)
from backend.directors.base import BaseDirector, model_data, new_ulid, timestamp_ms

LOGGER = logging.getLogger(__name__)
_CONFIG_TEST_TIMEOUT_SEC = 12
_CONVERSATION_MAX_TURNS = 6
_TTS_SAMPLE_RATE = 24000


def _format_config_test_error(service: str, error: Exception) -> str:
    response = getattr(error, "response", None)
    status_code = getattr(response, "status_code", None)
    if status_code is None:
        status_code = getattr(error, "status_code", None)
    if service == "TTS":
        detail = str(error).casefold()
        if isinstance(error, VolcengineTTSHandshakeError):
            status_code = getattr(error, "status_code", status_code)
        if status_code == 403 and any(
            marker in detail
            for marker in ("quota", "limit", "额度")
        ):
            message = (
                "火山语音账户调用额度不足或资源未授权，请在火山控制台检查资源开通状态与配额"
            )
        elif status_code == 403 or any(
            marker in detail
            for marker in ("not granted", "permission", "resource denied")
        ) or ("resource" in detail and "denied" in detail):
            message = (
                "该火山语音资源尚未授权，请在控制台开通对应 Resource ID 与语音模型"
            )
        elif status_code == 401 or any(
            marker in detail
            for marker in (
                "unauthorized",
                "auth",
                "invalid token",
                "access key",
                "signature",
                "app_key",
                "appid",
            )
        ):
            message = "App ID 或 Access Token 鉴权失败，请检查火山语音凭证"
        elif any(
            marker in detail
            for marker in (
                "speaker",
                "voice_type",
                "voice",
                "uranus",
                "moon",
                "mars",
                "not found",
                "unsupported",
            )
        ) and any(
            marker in detail
            for marker in ("voice", "speaker", "resource", "model", "音色")
        ):
            message = "音色与当前 Resource ID 版本不匹配（2.0 需使用 _uranus_bigtts 音色）"
        elif isinstance(
            error,
            (httpx.ConnectError, httpx.TimeoutException, TimeoutError, ConnectionError, OSError),
        ):
            message = "无法连接到火山语音服务，请检查网络或代理设置"
        else:
            message = "TTS 连接测试失败，请核对 App ID、Access Token、Resource ID 与音色"
        return message[:200]
    if isinstance(status_code, int):
        if status_code in {401, 403}:
            message = "鉴权失败（HTTP 401/403），请检查 API Key"
        elif status_code == 404:
            message = "接口或模型不存在（HTTP 404），请核对 API 地址与模型名"
        elif status_code == 429:
            message = "请求限流或余额不足（HTTP 429）"
        elif status_code == 400:
            message = "请求参数被上游拒绝（HTTP 400），请检查模型名或兼容性"
        elif 500 <= status_code < 600:
            message = "上游服务异常（HTTP 5xx）"
        else:
            message = f"上游返回异常状态（HTTP {status_code}）"
        return message[:200]
    if isinstance(
        error,
        (httpx.ConnectError, httpx.TimeoutException, TimeoutError, ConnectionError, OSError),
    ):
        return "无法连接到 API 地址，请检查网络或代理设置"
    return "LLM 连接测试失败"[:200]


_SEED_PRODUCTS: tuple[dict[str, Any], ...] = (
    {
        "name": "极光 Pro 主动降噪蓝牙耳机",
        "price": 549.0,
        "original_price": 599.0,
        "coupon_text": "下单立减 50 元",
        "selling_points": [
            "自适应主动降噪",
            "双设备快速切换",
            "单次续航约 8 小时",
            "通透模式清晰聆听环境声",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1505740420928-5e560c06d30e"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": True,
        "stock": 120,
    },
    {
        "name": "星耀 75% 客制化机械键盘",
        "price": 399.0,
        "original_price": 459.0,
        "coupon_text": "晒单再享 20 元返现",
        "selling_points": [
            "75% 紧凑配列保留功能区",
            "全键热插拔卫星轴结构",
            "三模连接支持多设备切换",
            "RGB 灯效与实心铝合金旋钮",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1587829741301-dc798b83add3"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": False,
        "stock": 80,
    },
    {
        "name": "云雾庄园手冲挂耳咖啡礼盒",
        "price": 168.0,
        "original_price": 198.0,
        "coupon_text": "新客领券再减 10 元",
        "selling_points": [
            "精选高海拔阿拉比卡豆",
            "浅中深三种烘焙风味",
            "独立氮气锁鲜包装",
            "礼盒内含手冲分享杯",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1511081692775-05d0f180a065"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": False,
        "stock": 200,
    },
)
_ENTRY_CHAPTER_ID = "ch_7a3f2b10"
_FIRST_ENDING_ID = "ch_1d4e9c20"
_SECOND_ENDING_ID = "ch_8b6a2f30"
_SEED_STORY: dict[str, Any] = {
    "title": "午夜信号站",
    "synopsis": (
        "午夜零点，废弃信号站突然收到来自未来的求救广播。"
        "你必须在十五秒内决定追踪地下频段，还是回到直播间接线。"
    ),
    "is_active": True,
    "entry_chapter_id": _ENTRY_CHAPTER_ID,
    "chapters": [
        {
            "chapter_id": _ENTRY_CHAPTER_ID,
            "title": "第一章：失真的求救",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_2c7d9a01",
                    "text": "雨点砸在废弃信号站的铁皮屋顶，午夜零点，沉睡十年的主机忽然亮起。",
                    "emotion": "neutral",
                    "motion": "listen",
                    "ui": "none",
                    "pause_ms": 500,
                },
                {
                    "beat_id": "beat_6f1b3e02",
                    "text": "扬声器里传来你自己的声音：十五秒后做出选择，否则这条时间线会被永久静音。",
                    "emotion": "surprised",
                    "motion": "shocked",
                    "ui": "none",
                    "pause_ms": 300,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {
                "enabled": True,
                "timer_sec": 15,
                "prompt": "十五秒内选择行动：追踪地下频段，还是回到直播间接线？",
                "options": [
                    {
                        "option_id": "opt_a194c720",
                        "label": "追踪地下频段",
                        "next_chapter_id": _FIRST_ENDING_ID,
                    },
                    {
                        "option_id": "opt_5bc3e810",
                        "label": "回到直播间接线",
                        "next_chapter_id": _SECOND_ENDING_ID,
                    },
                ],
            },
        },
        {
            "chapter_id": _FIRST_ENDING_ID,
            "title": "结局一：地下回声",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_91c4a303",
                    "text": "你钻入地下机房，发现求救信号来自一台仍在运转的时间广播器。",
                    "emotion": "thinking",
                    "motion": "nod",
                    "ui": "none",
                    "pause_ms": 300,
                },
                {
                    "beat_id": "beat_3e8f6b04",
                    "text": "你切断电源，城市的钟表同时停在零点，窗外却亮起了从未见过的晨光。",
                    "emotion": "excited",
                    "motion": "cheer",
                    "ui": "none",
                    "pause_ms": 0,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {"enabled": False, "timer_sec": 15, "prompt": "", "options": []},
        },
        {
            "chapter_id": _SECOND_ENDING_ID,
            "title": "结局二：直播间的陌生人",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_7d2a5c05",
                    "text": "你冲回直播间接通线路，屏幕里出现的却是今晚所有观众的脸。",
                    "emotion": "surprised",
                    "motion": "shocked",
                    "ui": "none",
                    "pause_ms": 300,
                },
                {
                    "beat_id": "beat_c05e1d06",
                    "text": "他们齐声说出同一个名字，而那个名字正是你明天才会使用的身份。",
                    "emotion": "whisper",
                    "motion": "listen",
                    "ui": "none",
                    "pause_ms": 0,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {"enabled": False, "timer_sec": 15, "prompt": "", "options": []},
        },
    ],
}


class AppRuntime:
    """Application runtime shared by the FastAPI routers and directors."""

    def __init__(
        self,
        app_version: str = "1.0.0",
        contract_version: str = CONTRACT_VERSION,
        *,
        config_store: ConfigStore | None = None,
        products_store: ProductsStore | None = None,
        reviews_store: ReviewsStore | None = None,
        knowledge_store: KnowledgeStore | None = None,
        stories_store: StoriesStore | None = None,
        avatar_store: AvatarStore | None = None,
        talents_store: TalentsStore | None = None,
        stage_hub: StageHub | None = None,
        audio_pipeline: AudioPipeline | None = None,
        llm_client: LLMClient | None = None,
        tts_client: VolcengineTTS | None = None,
        compliance_filter: ComplianceFilter | None = None,
        hardware_detector: HardwareDetector | None = None,
        real_avatar_engine: RealAvatarEngine | None = None,
        danmaku_hub: DanmakuHub | None = None,
        screen_capture: ScreenCaptureService | None = None,
        asset_store: AssetStore | None = None,
        viewer_memory: ViewerMemory | None = None,
    ) -> None:
        self.app_version: str = app_version
        self.contract_version: str = contract_version
        self.started_at: float = time.monotonic()
        self.last_upstream_error_at: float | None = None
        self.last_upstream_error: str | None = None
        self._tts_connected: bool = False
        self.last_llm_ttft_ms: int | None = None
        self.last_tts_ttfb_ms: int | None = None
        self.config_store: ConfigStore | None = config_store
        self.products_store: ProductsStore | None = products_store
        self.reviews_store: ReviewsStore = reviews_store or ReviewsStore()
        self.knowledge_store: KnowledgeStore = knowledge_store or KnowledgeStore()
        self.stories_store: StoriesStore | None = stories_store
        self.avatar_store: AvatarStore = avatar_store or AvatarStore()
        self.talents_store: TalentsStore = talents_store or TalentsStore()
        self.stage_hub: StageHub | None = stage_hub
        self.audio_pipeline: AudioPipeline | None = audio_pipeline
        self.llm_client: LLMClient | None = llm_client
        self.tts_client: VolcengineTTS | None = tts_client
        self.compliance_filter: ComplianceFilter | None = compliance_filter
        self.hardware_detector: HardwareDetector | None = hardware_detector
        self.real_avatar_engine: RealAvatarEngine | None = real_avatar_engine
        self.danmaku_hub: DanmakuHub | None = danmaku_hub
        self.screen_capture: ScreenCaptureService | None = screen_capture
        self.asset_store: AssetStore | None = asset_store
        self.viewer_memory: ViewerMemory | None = viewer_memory
        self.livetalking_client = LiveTalkingClient()

        self.mode: Mode = "ECOMMERCE"
        self.avatar: AvatarState = AvatarState.model_validate(DEFAULT_AVATAR_STATE)
        self._session_stopping = False
        self.operator_takeover_state: OperatorTakeover = OperatorTakeover(
            active=False, action="none", since_ms=None
        )
        self.session_id: str | None = None
        self.started_at_ms: int | None = None
        self.active_stage_clip: StageClipPayload | None = None
        self.directors: dict[str, BaseDirector] = {}
        self._tasks: set[asyncio.Task[Any]] = set()
        self._welcome_task: asyncio.Task[Any] | None = None
        self._running: bool = False
        self._shutdown_event: asyncio.Event = asyncio.Event()
        self._products: list[dict[str, Any]] = []
        self._reviews: list[dict[str, Any]] = []
        self._alerts: deque[dict[str, Any]] = deque(maxlen=100)
        self._handoffs: deque[dict[str, Any]] = deque(maxlen=100)
        self._handoff_total = 0
        self._knowledge: list[dict[str, Any]] = []
        self._stories: list[dict[str, Any]] = []
        self._talents: list[dict[str, Any]] = []
        self._runtime_config: dict[str, Any] = {}
        self._last_welcome_monotonic: float = 0.0
        self._danmaku_stats: dict[str, int] = {
            "total_danmaku": 0,
            "total_joins": 0,
            "welcomed_count": 0,
            "replied_count": 0,
            "local_rule_hits": 0,
            "ai_reply_count": 0,
        }
        self._danmaku_reply_context: ContextVar[bool] = ContextVar(
            "personacast_danmaku_reply_context",
            default=False,
        )
        self._conversation_history: dict[str, list[dict[str, str]]] = {}
        self._session_lock: asyncio.Lock = asyncio.Lock()
        self._data_lock: asyncio.Lock = asyncio.Lock()
        self._seed_lock: asyncio.Lock = asyncio.Lock()
        self.screen_config: ScreenCaptureConfig = ScreenCaptureConfig()
        self._avatar_lock: asyncio.Lock = asyncio.Lock()
        self._takeover_lock: asyncio.Lock = asyncio.Lock()
        self._takeover_generation = 0
        self._operator_speak_tasks: set[asyncio.Task[Any]] = set()
        self._session_operations: set[asyncio.Task[Any]] = set()
        if self.audio_pipeline is not None:
            self.audio_pipeline.on_utterance_pcm = self._push_livetalking_audio
            self.audio_pipeline.on_interrupt = self._interrupt_livetalking
        if all(
            dependency is None
            for dependency in (
                config_store, products_store, stories_store, stage_hub, audio_pipeline,
                llm_client, tts_client, compliance_filter, hardware_detector,
                real_avatar_engine, danmaku_hub, screen_capture, asset_store,
                viewer_memory, avatar_store, talents_store,
            )
        ):
            self._initialize_dependencies()

    def _initialize_dependencies(self) -> None:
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
            ttft_callback=self.record_llm_ttft,
            ttfb_callback=self.record_tts_ttfb,
            on_utterance_pcm=self._push_livetalking_audio,
            on_interrupt=self._interrupt_livetalking,
        )

    @property
    def session_active(self) -> bool:
        return self.session_id is not None and not self._session_stopping

    def _session_operation_is_current(self, session_id: str) -> bool:
        return self.session_active and self.session_id == session_id

    async def _run_session_operation(
        self,
        operation: Callable[[], Awaitable[Any]],
        *,
        session_id: str,
    ) -> Any | None:
        """Run a tracked child without passing stop cancellation to its caller.

        Child errors propagate. Stop cancellation returns None. Caller cancellation
        cancels and joins the child before propagating.
        """
        if not self._session_operation_is_current(session_id):
            return None

        async def run() -> Any:
            if not self._session_operation_is_current(session_id):
                return None
            return await operation()

        task = asyncio.create_task(
            run(),
            name=f"session-operation-{session_id}",
        )
        self._session_operations.add(task)
        caller_task = asyncio.current_task()
        cancellation_count = (
            caller_task.cancelling() if caller_task is not None else 0
        )
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            caller_was_cancelled = (
                caller_task is not None
                and caller_task.cancelling() > cancellation_count
            )
            if caller_was_cancelled or not task.cancelled():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                raise
            if task.cancelled() and not self._session_operation_is_current(session_id):
                return None
            raise
        finally:
            if task.done():
                self._session_operations.discard(task)

    @property
    def current_director(self) -> BaseDirector | None:
        return self.directors.get(self.mode)

    @property
    def audio_input_enabled(self) -> bool:
        llm_config = self._runtime_config.get("llm", {})
        return bool(
            self._runtime_config.get(
                "audio_input_enabled",
                llm_config.get("audio_input_enabled", True),
            )
        )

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
            self.viewer_memory = ViewerMemory()
        assert self.products_store is not None
        assert self.stories_store is not None
        self.avatar = AvatarState.model_validate(await self.avatar_store.load())
        self._products = [
            Product.model_validate(item).model_dump(mode="json")
            for item in await self.products_store.read()
        ]
        self._knowledge = [
            KnowledgeEntry.model_validate(item).model_dump(mode="json")
            for item in await self.knowledge_store.read()
        ]
        self._stories = await self.stories_store.read()
        self._talents = [
            TalentClip.model_validate(item).model_dump(mode="json")
            for item in await self.talents_store.read()
        ]
        self._reviews = [
            ReviewReport.model_validate(item).model_dump(mode="json")
            for item in await self.reviews_store.load()
        ]
        await self.refresh_config()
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
        try:
            await self.stop_session()
            await self._cancel_welcome_task()
            self._running = False
            self._shutdown_event.set()
            for task in tuple(self._tasks):
                task.cancel()
            if self._tasks:
                await asyncio.gather(*self._tasks, return_exceptions=True)
            self._tasks.clear()
            if self.asset_store is not None:
                self.asset_store.close()
            if self.audio_pipeline is not None:
                await self.audio_pipeline.close()
            elif self.tts_client is not None:
                await self.tts_client.close()
            for service in (self.danmaku_hub, self.screen_capture, self.real_avatar_engine):
                if service is not None:
                    await service.close()
        finally:
            try:
                await self.livetalking_client.aclose()
            finally:
                if self.llm_client is not None:
                    await self.llm_client.close()

    def _create_task(self, coroutine: Coroutine[Any, Any, Any], name: str) -> asyncio.Task[Any]:
        task = asyncio.create_task(coroutine, name=name)
        self._tasks.add(task)

        def handle_task_completion(completed_task: asyncio.Task[Any]) -> None:
            self._tasks.discard(completed_task)
            if completed_task.cancelled():
                return
            error = completed_task.exception()
            if error is not None:
                try:
                    raise error.with_traceback(error.__traceback__)
                except Exception:
                    LOGGER.exception("Background task %s failed", completed_task.get_name())

        task.add_done_callback(handle_task_completion)
        return task

    def get_conversation_history(self, mode: str) -> list[dict[str, str]]:
        return [dict(message) for message in self._conversation_history.get(mode, ())]

    def record_conversation_turn(self, mode: str, user_text: str, assistant_text: str) -> None:
        user_content = user_text.strip()
        assistant_content = assistant_text.strip()
        if not user_content or not assistant_content:
            return
        history = self._conversation_history.setdefault(mode, [])
        history.extend(
            (
                {"role": "user", "content": user_content},
                {"role": "assistant", "content": assistant_content},
            )
        )
        del history[: -(_CONVERSATION_MAX_TURNS * 2)]

    def clear_conversation_history(self, mode: str | None = None) -> None:
        if mode is None:
            self._conversation_history.clear()
        else:
            self._conversation_history.pop(mode, None)

    async def chat_session(self, payload: SessionChatRequest) -> SessionChatData:
        session_id = self.session_id
        if session_id is None or not self._session_operation_is_current(session_id):
            raise RuntimeError("SESSION_NOT_ACTIVE")
        result = await self._run_session_operation(
            lambda: self._chat_session(payload, session_id),
            session_id=session_id,
        )
        if result is None:
            raise RuntimeError("SESSION_NOT_ACTIVE")
        return result

    async def _chat_session(
        self, payload: SessionChatRequest, session_id: str
    ) -> SessionChatData:
        if not self._session_operation_is_current(session_id):
            raise RuntimeError("SESSION_NOT_ACTIVE")
        director = self.current_director
        if director is None or self.audio_pipeline is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")

        if payload.interrupt:
            await self._cancel_welcome_task()
            await self.audio_pipeline.interrupt(reason="operator_manual")
        if not self._session_operation_is_current(session_id):
            raise RuntimeError("SESSION_NOT_ACTIVE")

        scene_rules = self._build_chat_scene_rules(payload.user)
        if self.viewer_memory is not None and payload.user != "主播测试":
            self.viewer_memory.record_interaction(
                payload.user,
                "console",
                payload.text,
                "chat",
            )

        try:
            spoken_text = await director.speak_llm(
                user_text=f"{payload.user}：{payload.text}",
                system_prompt=director.build_system_prompt(scene_rules),
            )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            self.record_upstream_error(error)
            raise RuntimeError(
                "UPSTREAM_UNAVAILABLE:LLM 或语音合成服务暂时不可用，请检查 API 配置、"
                "语音资源授权、账户额度与网络后重试"
            ) from error
        return SessionChatData(
            mode=self.mode,
            user_text=payload.text,
            spoken_text=spoken_text,
            history_turns=len(self.get_conversation_history(self.mode)) // 2,
        )

    def _build_chat_scene_rules(self, user: str) -> str:
        scene_rules = [
            "这是对直播间实时聊天的互动回复，请直接回应当前消息并保持主播口吻。"
        ]

        if self.mode == "ECOMMERCE":
            from backend.directors.ecommerce import EcommerceDirector

            ecommerce_director = self.directors.get("ECOMMERCE")
            if isinstance(ecommerce_director, EcommerceDirector):
                active_product = ecommerce_director.active_product
                if active_product is not None:
                    selling_points = "、".join(
                        str(point)
                        for point in active_product.get("selling_points", [])
                    )
                    scene_rules.append(
                        "当前商品真实信息如下。回答商品事实时严格依据这些信息，不推测或编造价格、优惠与商品属性。\n"
                        f"商品名称：{active_product.get('name', '')}。\n"
                        f"售价：{active_product.get('price', '')}。\n"
                        f"原价：{active_product.get('original_price', '')}。\n"
                        f"优惠信息：{active_product.get('coupon_text', '')}。\n"
                        f"卖点：{selling_points}。"
                    )
        elif self.mode == "STORY":
            from backend.directors.story import StoryDirector

            story_director = self.directors.get("STORY")
            if isinstance(story_director, StoryDirector):
                story_state = story_director.story_state
                if story_state is not None:
                    story = story_director.story
                    if story is not None:
                        scene_rules.append(
                            f"当前故事：{story.get('title', '')}。"
                            f"故事简介：{story.get('synopsis', '')}。"
                        )
                    chapter_id = story_state["chapter_id"]
                    chapter = None
                    if story is not None:
                        chapter = next(
                            (
                                item
                                for item in story.get("chapters", [])
                                if item.get("chapter_id") == chapter_id
                            ),
                            None,
                        )
                    chapter_title = (
                        chapter.get("title") if chapter is not None else None
                    )
                    chapter_context = f"当前章节 ID：{chapter_id}。"
                    if chapter_title:
                        chapter_context = f"当前章节：{chapter_title}（{chapter_id}）。"
                    voting_status = (
                        "投票进行中"
                        if story_state["voting_active"]
                        else "当前没有进行中的投票"
                    )
                    scene_rules.append(
                        f"{chapter_context}{voting_status}。请沉浸在故事世界中回应，不改变既定剧情。"
                    )
        elif self.mode == "GAMING":
            scene_rules.append(
                "采用轻快、有活力的游戏搭档风格，反应鲜活，像直播中的游戏搭档一样陪伴观众。"
            )
        elif self.mode == "VOICE_CHAT":
            scene_rules.append("采用温暖、自然、像正在实时连麦的主持人风格，认真倾听并轻松接话。")

        if self.viewer_memory is not None:
            director = self.current_director
            if director is None:
                raise RuntimeError("SERVICE_UNAVAILABLE")
            viewer_ctx = director.viewer_context(user)
            if viewer_ctx:
                scene_rules.append(f"观众记忆上下文：{viewer_ctx}")

        return "\n".join(scene_rules)

    async def get_session_history(self, mode: Mode | None = None) -> SessionHistoryData:
        target_mode = mode or self.mode
        messages = [
            SessionHistoryMessage.model_validate(item)
            for item in self.get_conversation_history(target_mode)
        ]
        return SessionHistoryData(
            mode=target_mode,
            max_turns=_CONVERSATION_MAX_TURNS,
            messages=messages,
        )

    async def clear_session_history(
        self,
        mode: Mode | None = None,
        *,
        clear_all: bool = False,
    ) -> SessionHistoryClearData:
        if clear_all:
            cleared_count = sum(
                len(messages) for messages in self._conversation_history.values()
            )
            self.clear_conversation_history(None)
            return SessionHistoryClearData(mode=None, cleared_count=cleared_count)

        target_mode = mode or self.mode
        cleared_count = len(self._conversation_history.get(target_mode, ()))
        self.clear_conversation_history(target_mode)
        return SessionHistoryClearData(
            mode=target_mode,
            cleared_count=cleared_count,
        )

    async def health(self) -> dict[str, Any]:
        raw = await self.config_store.get_raw() if self.config_store is not None else {}
        configured = self.is_llm_configured(raw)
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

    async def hardware(self, refresh: bool = False) -> HardwareProfile:
        if self.hardware_detector is None:
            raise RuntimeError("hardware_detector_unavailable")
        return self.hardware_detector.refresh() if refresh else self.hardware_detector.profile()

    async def list_broadcast_apps(self) -> BroadcastAppsData:
        scan_data = await asyncio.to_thread(scan_broadcast_apps)
        return BroadcastAppsData.model_validate(scan_data)

    async def prepare_broadcast_app(
        self,
        payload: BroadcastPrepareRequest,
    ) -> BroadcastPrepareData:
        scan_data = await self.list_broadcast_apps()
        app: BroadcastAppInfo | None = next(
            (item for item in scan_data.apps if item.id == payload.app_id),
            None,
        )
        if app is None:
            raise KeyError(payload.app_id)

        layout: StageLayout = payload.layout or app.recommended_layout
        width, height = layout_dimensions(layout)
        stage_url = build_stage_url(layout)
        app_info = app.model_copy(
            update={"width": width, "height": height, "stage_url": stage_url}
        )
        await self.update_config(
            ConfigPatch(
                obs=OBSConfigPatch(
                    width=width,
                    height=height,
                    transparent=True,
                )
            )
        )

        target_mode = payload.mode
        if target_mode is None and not self.session_active:
            if app.recommended_mode != self.mode:
                target_mode = app.recommended_mode
        if target_mode is not None and target_mode != self.mode:
            await self.switch_mode(target_mode)

        session_started = False
        if payload.start_session and not self.session_active:
            await self.start_session()
            session_started = True

        if payload.launch_app:
            app_launched, launch_note = await asyncio.to_thread(
                launch_broadcast_app,
                app_info.model_dump(),
            )
        else:
            app_launched = False
            launch_note = f"已为 {app_info.name} 准备好直播舞台，未自动拉起外部软件"

        first_time_steps = build_first_time_steps(
            app_info.id,
            layout,
            stage_url,
            scan_data.virtual_audio_device,
        )
        return BroadcastPrepareData(
            app=app_info,
            layout=layout,
            stage_url=stage_url,
            session_started=session_started,
            session_active=self.session_active,
            app_launched=app_launched,
            launch_note=launch_note,
            audio_tip=scan_data.recommended_audio_tip,
            first_time_steps=first_time_steps,
        )

    async def connect_broadcast_obs(
        self,
        payload: BroadcastObsConnectRequest,
    ) -> BroadcastObsConnectData:
        result = await ensure_obs_scene(
            layout=payload.layout,
            port=payload.port,
            password=payload.password,
        )
        return BroadcastObsConnectData.model_validate(result)

    def export_obs_scene(self, layout: StageLayout = "landscape") -> dict[str, Any]:
        return build_obs_scene_collection(layout, build_stage_url(layout))

    async def refresh_config(self, config: Mapping[str, Any] | None = None) -> dict[str, Any]:
        if config is None:
            if self.config_store is None:
                return dict(self._runtime_config)
            config = await self.config_store.get_raw()
        previous_live_engine = self._live_engine_settings()
        previous_enabled = previous_live_engine.get("enabled") is True
        previous_base_url = str(
            previous_live_engine.get("base_url", "http://127.0.0.1:8010")
            or "http://127.0.0.1:8010"
        )
        next_live_engine = config.get("live_engine", {})
        if not isinstance(next_live_engine, Mapping):
            next_live_engine = {}
        next_enabled = next_live_engine.get("enabled") is True
        next_base_url = str(
            next_live_engine.get("base_url", "http://127.0.0.1:8010")
            or "http://127.0.0.1:8010"
        )
        if (
            (previous_enabled and not next_enabled)
            or previous_base_url != next_base_url
        ):
            self.livetalking_client.clear_session()
        next_screen_config = ScreenCaptureConfig.model_validate(
            config.get("screen_capture", self.screen_config.model_dump(mode="json"))
        )
        if self.screen_capture is not None:
            previous_screen_config = self.screen_config.model_dump(mode="json")
            try:
                await self.screen_capture.configure(
                    next_screen_config.model_dump(mode="json")
                )
            except BaseException as error:
                try:
                    await self.screen_capture.configure(previous_screen_config)
                except BaseException as restore_error:
                    raise BaseExceptionGroup(
                        "Screen capture refresh and rollback failed",
                        [error, restore_error],
                    ) from error
                raise
        self.screen_config = next_screen_config
        self._runtime_config = dict(config)
        if self.llm_client is not None:
            await self.llm_client.update_config(self._runtime_config)
        if self.tts_client is not None:
            await self.tts_client.update_config(self._runtime_config.get("tts", {}))
        if self.compliance_filter is not None:
            custom_banned_words = self._runtime_config.get(
                "custom_banned_words",
                [],
            )
            self.compliance_filter.set_custom_terms(
                custom_banned_words
                if isinstance(custom_banned_words, list)
                else []
            )
            self.compliance_filter.enabled = bool(
                self._runtime_config.get("compliance_filter_enabled", True)
            )
        return dict(self._runtime_config)

    def _live_engine_settings(self) -> Mapping[str, Any]:
        settings = self._runtime_config.get("live_engine", {})
        return settings if isinstance(settings, Mapping) else {}

    def _live_engine_base_url(self) -> str:
        return str(
            self._live_engine_settings().get(
                "base_url",
                "http://127.0.0.1:8010",
            )
            or "http://127.0.0.1:8010"
        )

    async def _push_livetalking_audio(
        self,
        pcm_bytes: bytes,
        sample_rate: int,
    ) -> None:
        settings = self._live_engine_settings()
        if (
            self.session_active
            and settings.get("enabled") is True
            and settings.get("push_audio") is True
            and self.livetalking_client.active_sessionid is not None
        ):
            await self.livetalking_client.push_pcm_audio(
                self._live_engine_base_url(),
                pcm_bytes,
                sample_rate=sample_rate,
            )

    async def _interrupt_livetalking(self) -> None:
        if (
            self._live_engine_settings().get("enabled") is True
            and self.livetalking_client.active_sessionid is not None
        ):
            await self.livetalking_client.interrupt(
                self._live_engine_base_url()
            )

    async def probe_live_engine(
        self,
        payload: LiveEngineProbeRequest | None = None,
    ) -> dict[str, Any]:
        requested_url = payload.base_url if payload is not None else None
        base_url = (
            requested_url.strip()
            if requested_url and requested_url.strip()
            else self._live_engine_base_url()
        )
        result = await self.livetalking_client.probe(base_url)
        return LiveEngineProbeData.model_validate(result).model_dump(mode="json")

    async def offer_live_engine(
        self,
        payload: LiveEngineOfferRequest,
    ) -> dict[str, Any]:
        requested_url = payload.base_url
        base_url = (
            requested_url.strip()
            if requested_url and requested_url.strip()
            else self._live_engine_base_url()
        )
        result = await self.livetalking_client.exchange_offer(
            base_url,
            payload.sdp,
            payload.type,
        )
        return LiveEngineOfferData.model_validate(result).model_dump(mode="json")

    async def interrupt_live_engine(self) -> dict[str, Any]:
        interrupted = await self.livetalking_client.interrupt(
            self._live_engine_base_url()
        )
        return {
            "interrupted": interrupted,
            "sessionid": self.livetalking_client.active_sessionid,
        }

    async def get_live_engine_status(self) -> dict[str, Any]:
        live_engine = self._live_engine_settings()
        base_url = self._live_engine_base_url()
        sid = self.livetalking_client.active_sessionid
        enabled = bool(live_engine.get("enabled", False))
        push_audio = bool(live_engine.get("push_audio", False))
        speaking = False
        if enabled is True and sid is not None:
            speaking = await self.livetalking_client.is_speaking(base_url)
        return LiveEngineStatusData(
            enabled=enabled,
            base_url=base_url,
            push_audio=push_audio,
            active_sessionid=sid,
            current_audiotype=self.livetalking_client.current_audiotype,
            speaking=speaking,
        ).model_dump(mode="json")

    async def set_live_engine_action(
        self,
        payload: LiveEngineActionRequest,
    ) -> dict[str, Any]:
        live_engine = self._live_engine_settings()
        if live_engine.get("enabled") is not True:
            return LiveEngineActionData(
                applied=False,
                audiotype=payload.audiotype,
                sessionid=None,
                message="请先开启 LiveTalking GPU 实时引擎",
            ).model_dump(mode="json")

        sid = self.livetalking_client.active_sessionid
        if sid is None:
            return LiveEngineActionData(
                applied=False,
                audiotype=payload.audiotype,
                sessionid=None,
                message="GPU 实时引擎尚未建立舞台视频连接，请先打开直播舞台",
            ).model_dump(mode="json")

        applied = await self.livetalking_client.set_action(
            self._live_engine_base_url(),
            payload.audiotype,
            reinit=payload.reinit,
        )
        return LiveEngineActionData(
            applied=applied,
            audiotype=payload.audiotype,
            sessionid=sid,
            message=(
                f"已切换 GPU 动作编号 {payload.audiotype}"
                if applied
                else f"切换 GPU 动作编号 {payload.audiotype} 失败，请检查 LiveTalking 服务状态"
            ),
        ).model_dump(mode="json")

    async def get_config(self) -> dict[str, Any]:
        if self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        return await self.config_store.get()

    async def update_config(self, patch: ConfigPatch) -> dict[str, Any]:
        if self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        config = await self.config_store.update_config(
            patch.model_dump(mode="json", by_alias=True, exclude_none=True)
        )
        await self.refresh_config()
        return config

    async def test_config(self, payload: ConfigTestRequest) -> ConfigTestData:
        if self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        stored_config = await self.config_store.get_raw()
        config = copy.deepcopy(stored_config)
        if payload.llm is not None:
            stored_llm = stored_config.get("llm", {})
            if not isinstance(stored_llm, Mapping):
                stored_llm = {}
            effective_llm = config.setdefault("llm", {})
            draft_llm = payload.llm.model_dump(mode="python", exclude_none=True)
            effective_llm.update(draft_llm)
            stored_base_url = normalize_openai_base_url(
                str(stored_llm.get("base_url") or "")
            )
            effective_base_url = normalize_openai_base_url(
                str(effective_llm.get("base_url") or "")
            )
            stored_api_key = str(stored_llm.get("api_key") or "").strip()
            draft_api_key = payload.llm.api_key
            if draft_api_key is None:
                reuse_key = same_origin(effective_base_url, stored_base_url) or (
                    payload.llm.base_url is None or effective_base_url == stored_base_url
                )
                effective_llm["api_key"] = stored_api_key if reuse_key else ""
            elif not draft_api_key.strip():
                effective_llm["api_key"] = ""
            elif draft_api_key.strip().startswith(MASKED_SECRET_PREFIX):
                effective_llm["api_key"] = (
                    stored_api_key
                    if same_origin(effective_base_url, stored_base_url)
                    else ""
                )
            else:
                effective_llm["api_key"] = draft_api_key.strip()

        if payload.tts is not None:
            stored_tts = stored_config.get("tts", {})
            if not isinstance(stored_tts, Mapping):
                stored_tts = {}
            effective_tts = config.setdefault("tts", {})
            draft_tts = payload.tts.model_dump(mode="python", exclude_none=True)
            effective_tts.update(draft_tts)
            stored_app_id = str(stored_tts.get("app_id") or "").strip()
            effective_app_id = str(effective_tts.get("app_id") or "").strip()
            same_app = (
                not effective_app_id
                or not stored_app_id
                or effective_app_id == stored_app_id
            )
            stored_access_token = str(stored_tts.get("access_token") or "").strip()
            draft_access_token = payload.tts.access_token
            if draft_access_token is None:
                effective_tts["access_token"] = stored_access_token if same_app else ""
            elif not draft_access_token.strip():
                effective_tts["access_token"] = ""
            elif draft_access_token.strip().startswith(MASKED_SECRET_PREFIX):
                effective_tts["access_token"] = stored_access_token if same_app else ""
            else:
                effective_tts["access_token"] = draft_access_token.strip()

        llm = self._skipped_llm_test()
        tts = self._skipped_tts_test()
        if payload.target in {"llm", "all"}:
            llm_config = config.get("llm", {})
            if not all(
                llm_config.get(field) for field in ("base_url", "model")
            ):
                llm = self._failed_llm_test("LLM 配置不完整，请填写 API 地址与模型名")
            elif (
                not is_local_llm_base_url(str(llm_config.get("base_url") or ""))
                and not llm_config.get("api_key")
            ):
                llm = self._failed_llm_test("LLM 配置不完整，请填写 API Key")
            else:
                llm = await self._test_llm_config(config, payload.sample_text)
        if payload.target in {"tts", "all"}:
            tts_config = config.get("tts", {})
            if not all(
                tts_config.get(field)
                for field in ("app_id", "access_token", "resource_id", "voice_type")
            ):
                tts = self._failed_tts_test(
                    "TTS 配置不完整，请填写 App ID、Access Token、Resource ID 与音色"
                )
            else:
                tts = await self._test_tts_config(config, payload.sample_text)
        return ConfigTestData(llm=llm, tts=tts)

    async def list_llm_models(self, payload: ConfigModelsRequest) -> ConfigModelsData:
        if self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        raw = await self.config_store.get_raw()
        raw_llm = raw.get("llm", {})
        if not isinstance(raw_llm, Mapping):
            raw_llm = {}
        stored_base_url = str(raw_llm.get("base_url", "") or "")
        normalized_stored_base_url = normalize_openai_base_url(stored_base_url)
        stored_api_key = str(raw_llm.get("api_key", "") or "").strip()

        requested_base_url = payload.base_url
        if not isinstance(requested_base_url, str) or not requested_base_url.strip():
            requested_base_url = str(raw_llm.get("base_url", "") or "")
        normalized_base_url = normalize_openai_base_url(requested_base_url)
        try:
            parsed_base_url = urlsplit(normalized_base_url)
            hostname = parsed_base_url.hostname
            parsed_base_url.port
        except ValueError as error:
            raise ValueError("INVALID_ARGUMENT") from error
        if (
            parsed_base_url.scheme not in {"http", "https"}
            or not hostname
            or not _is_valid_llm_base_url(normalized_base_url)
        ):
            raise ValueError("INVALID_ARGUMENT")

        same_base_url = same_origin(normalized_base_url, normalized_stored_base_url)
        if payload.api_key is not None:
            stripped_api_key = payload.api_key.strip()
            if payload.api_key == "" or stripped_api_key == "":
                resolved_api_key = ""
            elif payload.api_key.startswith(MASKED_SECRET_PREFIX) or stripped_api_key.startswith(
                MASKED_SECRET_PREFIX
            ):
                resolved_api_key = stored_api_key if same_base_url else ""
            else:
                resolved_api_key = stripped_api_key
        else:
            resolved_api_key = (
                stored_api_key if (payload.base_url is None or same_base_url) else ""
            )

        client = LLMClient(
            {
                "llm": {
                    "base_url": normalized_base_url,
                    "api_key": resolved_api_key,
                    "timeout_sec": 10,
                }
            }
        )
        try:
            try:
                resolved_base_url, models = await client.list_models(
                    base_url=normalized_base_url,
                    api_key=resolved_api_key,
                )
            except httpx.HTTPStatusError as error:
                if error.response.status_code in {401, 403}:
                    raise RuntimeError("UPSTREAM_AUTH_FAILED") from error
                raise RuntimeError("UPSTREAM_UNAVAILABLE") from error
            except (
                httpx.HTTPError,
                TimeoutError,
                ConnectionError,
                OSError,
                ValueError,
            ) as error:
                raise RuntimeError("UPSTREAM_UNAVAILABLE") from error
        finally:
            await client.close()
        return ConfigModelsData(
            base_url=resolved_base_url,
            models=models,
            count=len(models),
        )

    async def probe_tts_config(
        self, payload: ConfigTTSProbeRequest
    ) -> ConfigTTSProbeData:
        if self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        raw = await self.config_store.get_raw()
        stored_tts = raw.get("tts", {})
        if not isinstance(stored_tts, Mapping):
            stored_tts = {}
        stored_app_id = str(stored_tts.get("app_id") or "").strip()
        app_id = (
            payload.app_id.strip()
            if payload.app_id is not None
            else stored_app_id
        )
        stored_access_token = str(stored_tts.get("access_token") or "").strip()
        same_app = not stored_app_id or stored_app_id == app_id
        if payload.access_token is None:
            access_token = (
                stored_access_token
                if payload.app_id is None or same_app
                else ""
            )
        elif not payload.access_token.strip():
            access_token = ""
        elif payload.access_token.strip().startswith(MASKED_SECRET_PREFIX):
            access_token = stored_access_token if same_app else ""
        else:
            access_token = payload.access_token.strip()
        if not app_id or not access_token:
            raise ValueError("INVALID_ARGUMENT")
        result = await probe_volcengine_resources(app_id, access_token)
        return ConfigTTSProbeData.model_validate(result)

    async def _test_llm_config(
        self, config: Mapping[str, Any], sample_text: str
    ) -> ConfigTestLLMData:
        probe_config = copy.deepcopy(dict(config))
        probe_llm = probe_config.setdefault("llm", {})
        probe_llm["max_tokens"] = min(int(probe_llm.get("max_tokens", 64)), 64)
        client = LLMClient(probe_config)
        started = time.perf_counter()
        parts: list[str] = []
        ttft_ms: int | None = None
        try:
            async with asyncio.timeout(_CONFIG_TEST_TIMEOUT_SEC):
                async for chunk in client.stream(
                    system_prompt="这是配置连通性测试。请用一句简短中文回复，不要提及密钥或配置细节。",
                    user_text=sample_text,
                    cancel_event=asyncio.Event(),
                ):
                    if ttft_ms is None:
                        ttft_ms = (
                            int(chunk.ttft_ms)
                            if chunk.ttft_ms is not None
                            else round((time.perf_counter() - started) * 1000)
                        )
                    if chunk.text:
                        parts.append(chunk.text)
            preview = "".join(parts)[:2000] or None
            if preview is None:
                return self._failed_llm_test("LLM 未返回文本")
            if ttft_ms is None:
                return self._failed_llm_test("LLM 未返回有效响应")
            self.record_llm_ttft(ttft_ms)
            return ConfigTestLLMData(
                tested=True,
                ok=True,
                ttft_ms=ttft_ms,
                preview=preview,
                error=None,
            )
        except Exception as error:
            return self._failed_llm_test(_format_config_test_error("LLM", error))
        finally:
            await client.close()

    async def _test_tts_config(
        self, config: Mapping[str, Any], sample_text: str
    ) -> ConfigTestTTSData:
        client = VolcengineTTS(config)
        started = time.perf_counter()
        pcm = bytearray()
        ttfb_ms: int | None = None
        try:
            async with asyncio.timeout(_CONFIG_TEST_TIMEOUT_SEC):
                async for chunk in client.synthesize(
                    sample_text,
                    emotion="neutral",
                    cancel_event=asyncio.Event(),
                ):
                    if not chunk.pcm:
                        continue
                    if ttfb_ms is None:
                        ttfb_ms = round((time.perf_counter() - started) * 1000)
                    pcm.extend(chunk.pcm)
            if ttfb_ms is None or not pcm:
                return self._failed_tts_test("TTS 未返回有效音频")
            self.record_tts_ttfb(ttfb_ms)
            return ConfigTestTTSData(
                tested=True,
                ok=True,
                ttfb_ms=ttfb_ms,
                sample_pcm_b64=base64.b64encode(pcm).decode("ascii"),
                sample_rate=_TTS_SAMPLE_RATE,
                duration_ms=round(len(pcm) / (_TTS_SAMPLE_RATE * 2) * 1000),
                error=None,
            )
        except Exception as error:
            LOGGER.warning("Config TTS test failed (%s)", type(error).__name__)
            return self._failed_tts_test(_format_config_test_error("TTS", error))
        finally:
            await client.close()

    @staticmethod
    def _failed_llm_test(message: str) -> ConfigTestLLMData:
        return ConfigTestLLMData(
            tested=True,
            ok=False,
            ttft_ms=None,
            preview=None,
            error=message,
        )

    @staticmethod
    def _skipped_llm_test() -> ConfigTestLLMData:
        return ConfigTestLLMData(
            tested=False,
            ok=False,
            ttft_ms=None,
            preview=None,
            error=None,
        )

    @staticmethod
    def _failed_tts_test(message: str) -> ConfigTestTTSData:
        return ConfigTestTTSData(
            tested=True,
            ok=False,
            ttfb_ms=None,
            sample_pcm_b64=None,
            sample_rate=_TTS_SAMPLE_RATE,
            duration_ms=None,
            error=message,
        )

    @staticmethod
    def _skipped_tts_test() -> ConfigTestTTSData:
        return ConfigTestTTSData(
            tested=False,
            ok=False,
            ttfb_ms=None,
            sample_pcm_b64=None,
            sample_rate=_TTS_SAMPLE_RATE,
            duration_ms=None,
            error=None,
        )

    async def get_compliance_audit(self) -> ComplianceAuditData:
        await self.initialize()
        if self.compliance_filter is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        records = [
            ComplianceAuditRecord.model_validate(entry)
            for entry in reversed(self.compliance_filter.audit)
        ]
        viewer_count = self.viewer_memory.count() if self.viewer_memory is not None else 0
        return ComplianceAuditData(
            enabled=self.compliance_filter.enabled,
            total_records=len(records),
            records=records,
            metrics=ComplianceAuditMetrics(
                last_llm_ttft_ms=self.last_llm_ttft_ms,
                last_tts_ttfb_ms=self.last_tts_ttfb_ms,
                viewer_count=viewer_count,
            ),
        )

    def _session_compliance_hits(self) -> int:
        if self.compliance_filter is None:
            return 0
        if self.started_at_ms is None:
            return sum(
                int(entry.get("matched_count", 0))
                for entry in self.compliance_filter.audit
            )
        return sum(
            int(entry.get("matched_count", 0))
            for entry in self.compliance_filter.audit
            if int(entry.get("ts_ms", 0)) >= self.started_at_ms
        )

    def record_alert(
        self, level: AlertLevel, source: str, message: str
    ) -> dict[str, Any]:
        alert = AlertItem.model_validate(
            {
                "id": new_ulid("alt_"),
                "level": level,
                "source": source,
                "message": message,
                "ts_ms": timestamp_ms(),
            }
        ).model_dump(mode="json")
        self._alerts.append(alert)
        return alert

    def enqueue_handoff(
        self,
        *,
        user: str,
        platform: str,
        text: str,
        reason: str,
    ) -> dict[str, Any]:
        handoff = ManualHandoffItem.model_validate(
            {
                "id": new_ulid("hnd_"),
                "user": user,
                "platform": platform,
                "text": text,
                "reason": reason,
                "created_at_ms": timestamp_ms(),
            }
        ).model_dump(mode="json")
        self._handoffs.append(handoff)
        self._handoff_total += 1
        return handoff

    def _monitor_alerts(self) -> list[dict[str, Any]]:
        return [
            AlertItem.model_validate(alert).model_dump(mode="json")
            for alert in reversed(self._alerts)
        ]

    def get_monitor_status(self) -> dict[str, Any]:
        clients = getattr(self.stage_hub, "_clients", ()) if self.stage_hub is not None else ()
        config = self._runtime_config
        live_engine = config.get("live_engine", {})
        if not isinstance(live_engine, Mapping):
            live_engine = {}
        uptime_sec = max(0, int(time.monotonic() - self.started_at))
        status = MonitorStatusData.model_validate(
            {
                "session_active": self.session_active,
                "mode": self.mode,
                "uptime_sec": uptime_sec,
                "stage_clients": sum(getattr(client, "role", None) == "stage" for client in clients),
                "console_clients": sum(getattr(client, "role", None) == "console" for client in clients),
                "danmaku_connected": bool(self.danmaku_hub and self.danmaku_hub.connected),
                "live_engine_enabled": bool(live_engine.get("enabled", False)),
                "live_engine_connected": bool(self.livetalking_client is not None and self.livetalking_client.active_sessionid is not None),
                "llm_ttft_ms": self.last_llm_ttft_ms,
                "tts_ttfb_ms": self.last_tts_ttfb_ms,
                "pending_handoffs": len(self._handoffs),
                "compliance_hits": self._session_compliance_hits(),
                "alerts": self._monitor_alerts(),
            }
        )
        return status.model_dump(mode="json")

    def clear_monitor_alerts(self) -> dict[str, int]:
        cleared_count = len(self._alerts)
        self._alerts.clear()
        return {"cleared": cleared_count}

    def list_handoffs(self) -> list[dict[str, Any]]:
        return [
            ManualHandoffItem.model_validate(item).model_dump(mode="json")
            for item in reversed(self._handoffs)
        ]

    def dismiss_handoff(self, handoff_id: str) -> dict[str, str]:
        for handoff in self._handoffs:
            if handoff["id"] == handoff_id:
                self._handoffs.remove(handoff)
                return {"deleted_id": handoff_id}
        raise KeyError(handoff_id)

    async def list_reviews(self) -> list[dict[str, Any]]:
        await self.initialize()
        return copy.deepcopy(self._reviews)

    async def generate_review_report(self) -> dict[str, Any]:
        await self.initialize()
        ended = timestamp_ms()
        started = self.started_at_ms or ended
        duration_sec = max(0, (ended - started) // 1000)
        if self.started_at_ms is None:
            alerts = self._monitor_alerts()[:50]
        else:
            alerts = [
                item
                for item in self._monitor_alerts()
                if started <= item["ts_ms"] <= ended
            ][:50]
        ecommerce = self.directors.get("ECOMMERCE")
        active_product = (
            getattr(ecommerce, "active_product", None)
            if self.mode == "ECOMMERCE"
            else None
        )
        top_products: list[str] = []
        candidates = ([active_product] if active_product else []) + [
            product for product in self._products if product.get("is_active")
        ]
        for product in candidates:
            name = str(product["name"])
            if name not in top_products:
                top_products.append(name)
        compliance_hits = self._session_compliance_hits()
        data = {
            "id": new_ulid("rev_"),
            "session_id": self.session_id,
            "mode": self.mode,
            "started_at_ms": started,
            "ended_at_ms": ended,
            "duration_sec": duration_sec,
            "total_danmaku": self._danmaku_stats["total_danmaku"],
            "total_joins": self._danmaku_stats["total_joins"],
            "welcomed_count": self._danmaku_stats["welcomed_count"],
            "replied_count": int(self._danmaku_stats.get("replied_count", 0)),
            "local_rule_hits": self._danmaku_stats["local_rule_hits"],
            "ai_reply_count": self._danmaku_stats["ai_reply_count"],
            "handoff_count": self._handoff_total,
            "compliance_hits": compliance_hits,
            "top_products": top_products,
            "alerts_summary": alerts,
            "next_actions": build_next_actions(
                handoff_count=self._handoff_total,
                compliance_hits=compliance_hits,
                local_rule_hits=self._danmaku_stats["local_rule_hits"],
                total_danmaku=self._danmaku_stats["total_danmaku"],
                alert_count=len(alerts),
            ),
        }
        report = ReviewReport.model_validate(data).model_dump(mode="json")
        async with self._data_lock:
            self._reviews.insert(0, report)
            self._reviews = self._reviews[:50]
            await self.reviews_store.save(self._reviews)
        return report

    async def export_review_markdown(self, report_id: str) -> dict[str, str]:
        await self.initialize()
        report = next((item for item in self._reviews if item["id"] == report_id), None)
        if report is None:
            raise KeyError(report_id)
        return {
            "report_id": report_id,
            "filename": f"personacast-review-{report_id}.md",
            "markdown": render_review_markdown(report),
        }

    async def delete_review(self, report_id: str) -> dict[str, Any]:
        await self.initialize()
        async with self._data_lock:
            reviews = [item for item in self._reviews if item["id"] != report_id]
            if len(reviews) == len(self._reviews):
                raise KeyError(report_id)
            self._reviews = reviews
            await self.reviews_store.save(self._reviews)
        return {"deleted_id": report_id}

    async def list_viewers(self, limit: int) -> ViewersData:
        await self.initialize()
        if self.viewer_memory is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        viewers = [
            ViewerProfile.model_validate(record)
            for record in self.viewer_memory.list_viewers(limit)
        ]
        return ViewersData(viewers=viewers, total=self.viewer_memory.count())

    async def delete_viewer(self, user: str) -> ViewerDeleteData:
        await self.initialize()
        if self.viewer_memory is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        return ViewerDeleteData(
            user=user,
            deleted=self.viewer_memory.delete_viewer(user),
        )

    async def seed_templates(self, kind: TemplateSeedKind) -> TemplateSeedData:
        async with self._seed_lock:
            return await self._seed_templates(kind)

    async def _seed_templates(self, seed_kind: TemplateSeedKind) -> TemplateSeedData:
        products_added = 0
        stories_added = 0
        products: list[Product] = []
        stories: list[Story] = []

        if seed_kind in {"ecommerce", "all"}:
            existing_products = await self.list_products()
            by_name = {item["name"]: item for item in existing_products}
            for seed in _SEED_PRODUCTS:
                product = by_name.get(seed["name"])
                if product is None:
                    product = await self.create_product(ProductCreateRequest.model_validate(seed))
                    products_added += 1
                    by_name[seed["name"]] = product
                products.append(Product.model_validate(product))

        if seed_kind in {"story", "all"}:
            existing_stories = await self.list_stories()
            story = next(
                (item for item in existing_stories if item["title"] == _SEED_STORY["title"]),
                None,
            )
            if story is None:
                story = await self.create_story(StoryCreateRequest.model_validate(_SEED_STORY))
                stories_added = 1
            stories.append(Story.model_validate(story))

        return TemplateSeedData(
            products_added=products_added,
            stories_added=stories_added,
            products=products,
            stories=stories,
        )

    async def start_session(self, mode: Mode | None = None) -> dict[str, Any]:
        async with self._session_lock:
            if self.session_active:
                raise RuntimeError("SESSION_ALREADY_ACTIVE")
            self._session_stopping = False
            await self.initialize()
            from backend.directors.ecommerce import EcommerceDirector
            from backend.directors.gaming import GamingDirector
            from backend.directors.story import StoryDirector
            from backend.directors.voice_chat import VoiceChatDirector

            await self.refresh_config()
            missing = self._missing_session_config(self._runtime_config)
            if missing:
                raise RuntimeError(f"CONFIG_INCOMPLETE:{','.join(missing)}")
            requested_mode = mode or self.mode
            if requested_mode not in self.directors:
                raise ValueError(f"INVALID_MODE:{requested_mode}")
            if self.tts_client is None:
                raise RuntimeError("UPSTREAM_UNAVAILABLE:tts_client_missing")
            previous_mode = self.mode
            previous_session_id = self.session_id
            previous_started_at_ms = self.started_at_ms
            previous_tts_connected = self._tts_connected
            previous_danmaku_stats = dict(self._danmaku_stats)
            previous_handoff_total = self._handoff_total
            previous_stage_clip = self.active_stage_clip
            director = self.directors[requested_mode]
            previous_director_state: dict[str, Any] = {"active": director.active}
            if isinstance(director, EcommerceDirector):
                previous_director_state.update({
                    "product_id": director.product_id,
                    "slot_index": director.slot_index,
                    "active_product": director.active_product,
                    "_idle_speaking": director._idle_speaking,
                    "_interrupted": director._interrupted,
                    "_resume_bridge_pending": director._resume_bridge_pending,
                    "_danmaku_generation": director._danmaku_generation,
                    "_recent_points": list(director._recent_points),
                })
            elif isinstance(director, GamingDirector):
                previous_director_state.update({
                    "low_vram_mode": director.low_vram_mode,
                    "cooldown_sec": director.cooldown_sec,
                    "frames": director.frames,
                })
            elif isinstance(director, StoryDirector):
                previous_director_state.update({
                    "story": director.story,
                    "chapter_index": director.chapter_index,
                    "beat_index": director.beat_index,
                    "votes": dict(director.votes),
                    "_voters": set(director._voters),
                    "vote_deadline": director.vote_deadline,
                    "winner_option_id": director.winner_option_id,
                    "_speaking": director._speaking,
                    "_danmaku_generation": director._danmaku_generation,
                    "_spoken_script_chapter_ids": set(
                        director._spoken_script_chapter_ids
                    ),
                })
            elif isinstance(director, VoiceChatDirector):
                previous_director_state.update({
                    "buffer": bytes(director.buffer),
                    "silence_chunks": director.silence_chunks,
                    "speech_started": director.speech_started,
                    "_ambient_rms": tuple(director._ambient_rms),
                    "vad_threshold": director.vad_threshold,
                    "last_activity_at": director.last_activity_at,
                    "last_viewer": director.last_viewer,
                    "_speaking": director._speaking,
                })
            self._tts_connected = True
            self.mode = requested_mode
            self.session_id = new_ulid("sess_")
            self.started_at_ms = timestamp_ms()
            for counter in self._danmaku_stats:
                self._danmaku_stats[counter] = 0
            self._handoff_total = 0
            try:
                await director.on_enter()
                await self.broadcast_snapshot()
                welcome_text = str(
                    self._runtime_config.get("persona", {}).get("welcome_text", "")
                )
                if welcome_text.strip() and self.audio_pipeline is not None:
                    self._welcome_task = self._create_task(
                        self._speak_welcome(welcome_text), "session-welcome"
                    )
                self.record_alert("info", "session", "直播场次已开启")
            except BaseException as error:
                rollback_errors: list[BaseException] = []
                cleanup_cancellation: asyncio.CancelledError | None = None

                async def cleanup_step(awaitable: Awaitable[Any]) -> None:
                    nonlocal cleanup_cancellation
                    cleanup_task = asyncio.ensure_future(awaitable)
                    while not cleanup_task.done():
                        try:
                            await asyncio.shield(cleanup_task)
                        except asyncio.CancelledError as cancellation:
                            if not cleanup_task.done() and cleanup_cancellation is None:
                                cleanup_cancellation = cancellation
                    try:
                        cleanup_task.result()
                    except asyncio.CancelledError as cancellation:
                        if cleanup_cancellation is None:
                            cleanup_cancellation = cancellation
                    except BaseException as rollback_error:
                        rollback_errors.append(rollback_error)

                async def gather_tasks(
                    tasks: tuple[asyncio.Task[Any], ...],
                    *,
                    label: str,
                ) -> None:
                    if not tasks:
                        return
                    results = await asyncio.gather(*tasks, return_exceptions=True)
                    failures = [
                        result
                        for result in results
                        if isinstance(result, BaseException)
                        and not isinstance(result, asyncio.CancelledError)
                    ]
                    if failures:
                        raise BaseExceptionGroup(label, failures)

                self._session_stopping = True
                active_utterance_id = (
                    self.audio_pipeline.active_utterance_id
                    if self.audio_pipeline is not None
                    else None
                )
                takeover_tasks: tuple[asyncio.Task[Any], ...] = ()

                async def reset_operator_takeover() -> None:
                    nonlocal takeover_tasks
                    async with self._takeover_lock:
                        self._takeover_generation += 1
                        takeover_tasks = tuple(self._operator_speak_tasks)
                        for task in takeover_tasks:
                            task.cancel()
                        self.operator_takeover_state = OperatorTakeover(
                            active=False,
                            action="none",
                            since_ms=None,
                        )

                try:
                    await cleanup_step(reset_operator_takeover())
                    session_operation_tasks = tuple(self._session_operations)
                    for task in session_operation_tasks:
                        task.cancel()
                    await cleanup_step(
                        gather_tasks(takeover_tasks, label="Operator takeover rollback failed")
                    )
                    self._operator_speak_tasks.difference_update(takeover_tasks)
                    await cleanup_step(
                        gather_tasks(
                            session_operation_tasks,
                            label="Session operation rollback failed",
                        )
                    )
                    self._session_operations.difference_update(session_operation_tasks)

                    if self.audio_pipeline is not None:
                        await cleanup_step(
                            self.audio_pipeline.interrupt(
                                reason="session_stop",
                                utterance_id=active_utterance_id,
                            )
                        )
                        if self.audio_pipeline.active_utterance_id is not None:
                            await cleanup_step(self.audio_pipeline._wait_for_active_done())
                    await cleanup_step(self._cancel_welcome_task())
                    if director is not None:
                        await cleanup_step(director.on_exit())
                    if self.audio_pipeline is not None:
                        if self.audio_pipeline.active_utterance_id is not None:
                            await cleanup_step(
                                self.audio_pipeline.interrupt(
                                    reason="session_stop",
                                    utterance_id=self.audio_pipeline.active_utterance_id,
                                )
                            )
                            await cleanup_step(self.audio_pipeline._wait_for_active_done())
                        background_tasks = tuple(self.audio_pipeline._background_tasks)
                        await cleanup_step(
                            gather_tasks(
                                background_tasks,
                                label="Audio pipeline rollback failed",
                            )
                        )
                    if self.active_stage_clip != previous_stage_clip:
                        await cleanup_step(self.set_active_stage_clip(previous_stage_clip))

                except BaseException as rollback_error:
                    rollback_errors.append(rollback_error)
                finally:
                    try:
                        if isinstance(director, EcommerceDirector):
                            director.active = previous_director_state["active"]
                            director.product_id = previous_director_state["product_id"]
                            director.slot_index = previous_director_state["slot_index"]
                            director.active_product = previous_director_state["active_product"]
                            director._idle_speaking = previous_director_state["_idle_speaking"]
                            director._interrupted = previous_director_state["_interrupted"]
                            director._resume_bridge_pending = previous_director_state[
                                "_resume_bridge_pending"
                            ]
                            director._danmaku_generation = previous_director_state[
                                "_danmaku_generation"
                            ]
                            director._recent_points = list(
                                previous_director_state["_recent_points"]
                            )
                        elif isinstance(director, GamingDirector):
                            director.active = previous_director_state["active"]
                            director.low_vram_mode = previous_director_state[
                                "low_vram_mode"
                            ]
                            director.cooldown_sec = previous_director_state[
                                "cooldown_sec"
                            ]
                            director.frames = previous_director_state["frames"]
                        elif isinstance(director, StoryDirector):
                            director.active = previous_director_state["active"]
                            director.story = previous_director_state["story"]
                            director.chapter_index = previous_director_state["chapter_index"]
                            director.beat_index = previous_director_state["beat_index"]
                            director.votes = dict(previous_director_state["votes"])
                            director._voters = set(previous_director_state["_voters"])
                            director.vote_deadline = previous_director_state["vote_deadline"]
                            director.winner_option_id = previous_director_state[
                                "winner_option_id"
                            ]
                            director._speaking = previous_director_state["_speaking"]
                            director._danmaku_generation = previous_director_state[
                                "_danmaku_generation"
                            ]
                            director._spoken_script_chapter_ids = set(
                                previous_director_state["_spoken_script_chapter_ids"]
                            )
                        elif isinstance(director, VoiceChatDirector):
                            director.active = previous_director_state["active"]
                            director.buffer = bytearray(previous_director_state["buffer"])
                            director.silence_chunks = previous_director_state[
                                "silence_chunks"
                            ]
                            director.speech_started = previous_director_state[
                                "speech_started"
                            ]
                            director._ambient_rms = deque(
                                previous_director_state["_ambient_rms"],
                                maxlen=director._ambient_rms.maxlen,
                            )
                            director.vad_threshold = previous_director_state[
                                "vad_threshold"
                            ]
                            director.last_activity_at = previous_director_state[
                                "last_activity_at"
                            ]
                            director.last_viewer = previous_director_state["last_viewer"]
                            director._speaking = previous_director_state["_speaking"]
                        else:
                            director.active = previous_director_state["active"]

                        self.mode = previous_mode
                        self.session_id = previous_session_id
                        self.started_at_ms = previous_started_at_ms
                        self._tts_connected = previous_tts_connected
                        self._danmaku_stats = previous_danmaku_stats
                        self._handoff_total = previous_handoff_total
                    except BaseException as rollback_error:
                        rollback_errors.append(rollback_error)
                    finally:
                        self._session_stopping = False
                    await cleanup_step(self.broadcast_snapshot())
                if cleanup_cancellation is not None:
                    rollback_errors.append(cleanup_cancellation)
                if rollback_errors:
                    raise BaseExceptionGroup(
                        "Session startup rollback failed",
                        [error, *rollback_errors],
                    ) from error
                raise
            return {
                "session_id": self.session_id,
                "mode": self.mode,
                "started_at_ms": self.started_at_ms,
                "tts_connected": self._tts_connected,
                "llm_configured": True,
            }

    async def stop_session(self) -> dict[str, Any]:
        async with self._session_lock:
            self.clear_conversation_history()
            cleanup_errors: list[Exception] = []
            cancellation_error: asyncio.CancelledError | None = None

            async def cleanup_step(awaitable: Awaitable[Any]) -> None:
                nonlocal cancellation_error
                cleanup_task = asyncio.ensure_future(awaitable)
                while not cleanup_task.done():
                    try:
                        await asyncio.shield(cleanup_task)
                    except asyncio.CancelledError as error:
                        if cleanup_task.done():
                            break
                        if cancellation_error is None:
                            cancellation_error = error
                try:
                    cleanup_task.result()
                except asyncio.CancelledError as error:
                    if cancellation_error is None:
                        cancellation_error = error
                except Exception as error:
                    cleanup_errors.append(error)

            takeover_tasks: tuple[asyncio.Task[Any], ...] = ()

            async def reset_operator_takeover(
                *, invalidate_generation: bool
            ) -> None:
                nonlocal takeover_tasks
                try:
                    async with self._takeover_lock:
                        if invalidate_generation:
                            self._takeover_generation += 1
                            takeover_tasks = tuple(self._operator_speak_tasks)
                            for task in takeover_tasks:
                                task.cancel()
                        self.operator_takeover_state = OperatorTakeover(
                            active=False,
                            action="none",
                            since_ms=None,
                        )
                except asyncio.CancelledError:
                    async with self._takeover_lock:
                        if invalidate_generation:
                            self._takeover_generation += 1
                            takeover_tasks = tuple(self._operator_speak_tasks)
                            for task in takeover_tasks:
                                task.cancel()
                        self.operator_takeover_state = OperatorTakeover(
                            active=False,
                            action="none",
                            since_ms=None,
                        )
                    raise

            if not self.session_active:
                await cleanup_step(
                    reset_operator_takeover(invalidate_generation=True)
                )
                if takeover_tasks:
                    await cleanup_step(
                        asyncio.gather(*takeover_tasks, return_exceptions=True)
                    )
                    self._operator_speak_tasks.difference_update(takeover_tasks)
                await cleanup_step(self.stop_stage_clip())
                await cleanup_step(self.broadcast_snapshot())
                if cancellation_error is not None:
                    raise cancellation_error
                if cleanup_errors:
                    raise RuntimeError("SESSION_STOP_CLEANUP_FAILED") from ExceptionGroup(
                        "Idle session stop failures", cleanup_errors
                    )
                return {"session_id": None, "stopped": False, "stopped_at_ms": None}
            session_id = self.session_id
            director = self.current_director
            active_utterance_id = (
                self.audio_pipeline.active_utterance_id
                if self.audio_pipeline is not None
                else None
            )
            review_error: Exception | None = None
            self._session_stopping = True
            session_operation_tasks = tuple(self._session_operations)
            for task in session_operation_tasks:
                task.cancel()
            try:
                await cleanup_step(
                    reset_operator_takeover(invalidate_generation=True)
                )
                if self.audio_pipeline is not None:
                    await cleanup_step(
                        self.audio_pipeline.interrupt(
                            reason="session_stop",
                            utterance_id=active_utterance_id,
                        )
                    )
                if session_operation_tasks:
                    await cleanup_step(
                        asyncio.gather(
                            *session_operation_tasks,
                            return_exceptions=True,
                        )
                    )
                    self._session_operations.difference_update(
                        session_operation_tasks
                    )
                if takeover_tasks:
                    await cleanup_step(
                        asyncio.gather(*takeover_tasks, return_exceptions=True)
                    )
                    self._operator_speak_tasks.difference_update(takeover_tasks)
                await cleanup_step(self._cancel_welcome_task())
                if self.audio_pipeline is not None:
                    if self.audio_pipeline.active_utterance_id is not None:
                        await cleanup_step(
                            self.audio_pipeline._wait_for_active_done()
                        )
                    background_tasks = tuple(self.audio_pipeline._background_tasks)
                    if background_tasks:
                        await cleanup_step(
                            asyncio.gather(
                                *background_tasks,
                                return_exceptions=True,
                            )
                        )
                if director is not None:
                    await cleanup_step(director.on_exit())
                await cleanup_step(self.stop_stage_clip())
                try:
                    await self.generate_review_report()
                except asyncio.CancelledError as error:
                    if cancellation_error is None:
                        cancellation_error = error
                except Exception as error:
                    review_error = error
                    self.record_alert("warning", "session", "直播场次已结束，复盘报告生成失败")
                else:
                    self.record_alert("info", "session", "直播场次已结束并自动生成复盘报告")
            finally:
                self._tts_connected = False
                self.session_id = None
                self.started_at_ms = None
                if director is not None:
                    director.active = False
                try:
                    await cleanup_step(
                        reset_operator_takeover(invalidate_generation=False)
                    )
                    await cleanup_step(self.broadcast_snapshot())
                finally:
                    self._session_stopping = False
            if cancellation_error is not None:
                raise cancellation_error
            if cleanup_errors:
                raise RuntimeError("SESSION_STOP_CLEANUP_FAILED") from ExceptionGroup(
                    "Session stop failures", cleanup_errors
                )
            if review_error is not None:
                raise RuntimeError("REVIEW_GENERATION_FAILED") from review_error
            return {"session_id": session_id, "stopped": True, "stopped_at_ms": timestamp_ms()}

    async def _speak_welcome(self, welcome_text: str) -> None:
        if self.audio_pipeline is None:
            return
        try:
            await self.audio_pipeline.speak_direct(
                welcome_text,
                emotion="happy",
                motion="wave",
                ui="none",
            )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            self.record_upstream_error(error)

    async def _cancel_welcome_task(self) -> None:
        task = self._welcome_task
        self._welcome_task = None
        if task is None:
            return
        if not task.done():
            task.cancel()
        results = await asyncio.gather(task, return_exceptions=True)
        for result in results:
            if isinstance(result, BaseException) and not isinstance(
                result, asyncio.CancelledError
            ):
                raise result

    async def switch_mode(self, mode: Mode) -> dict[str, Any]:
        await self.initialize()
        if mode == self.mode:
            return {"mode": mode}
        await self._cancel_welcome_task()
        if self.stage_hub is not None:
            await self.stop_stage_clip()
        if self.session_active and self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason="mode_switch")
        if self.current_director is not None:
            await self.current_director.on_exit()
        self.mode = mode
        if self.session_active and self.current_director is not None:
            await self.current_director.on_enter()
        await self.broadcast_snapshot()
        return {"mode": mode}

    async def update_avatar(self, avatar: AvatarState) -> AvatarState:
        if avatar.real_driver is not None:
            if self.hardware_detector is None or self.real_avatar_engine is None:
                raise RuntimeError("SERVICE_UNAVAILABLE")
            profile = self.hardware_detector.profile()
            if avatar.real_driver not in profile.available_drivers:
                raise RuntimeError("AVATAR_DRIVER_UNAVAILABLE")
        if avatar.asset_id is not None:
            if self.asset_store is None or self.asset_store.get_asset(avatar.asset_id) is None:
                raise KeyError(avatar.asset_id)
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
            await self.avatar_store.save(avatar.model_dump(mode="json"))
            self.avatar = avatar
        await self.broadcast_snapshot()
        return self.avatar

    async def list_knowledge(self) -> list[dict[str, Any]]:
        await self.initialize()
        async with self._data_lock:
            return copy.deepcopy(self._knowledge)

    async def create_knowledge(
        self,
        payload: KnowledgeCreateRequest,
    ) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        now = timestamp_ms()
        data.update(
            {
                "id": new_ulid("knw_"),
                "created_at_ms": now,
                "updated_at_ms": now,
            }
        )
        entry = KnowledgeEntry.model_validate(data).model_dump(mode="json")
        async with self._data_lock:
            updated = [*self._knowledge, entry]
            await self.knowledge_store.write(updated)
            self._knowledge = updated
        return copy.deepcopy(entry)

    async def update_knowledge(
        self,
        entry_id: str,
        payload: KnowledgeUpdateRequest,
    ) -> dict[str, Any]:
        await self.initialize()
        updates = payload.model_dump(
            mode="json",
            exclude_unset=True,
            exclude_none=True,
        )
        async with self._data_lock:
            for index, existing in enumerate(self._knowledge):
                if existing["id"] != entry_id:
                    continue
                entry = KnowledgeEntry.model_validate(
                    {
                        **existing,
                        **updates,
                        "updated_at_ms": timestamp_ms(),
                    }
                ).model_dump(mode="json")
                updated = list(self._knowledge)
                updated[index] = entry
                await self.knowledge_store.write(updated)
                self._knowledge = updated
                return copy.deepcopy(entry)
        raise KeyError(entry_id)

    async def delete_knowledge(self, entry_id: str) -> dict[str, Any]:
        await self.initialize()
        async with self._data_lock:
            updated = [
                entry for entry in self._knowledge if entry["id"] != entry_id
            ]
            if len(updated) == len(self._knowledge):
                raise KeyError(entry_id)
            await self.knowledge_store.write(updated)
            self._knowledge = updated
        return {"deleted": True, "id": entry_id}

    async def seed_knowledge(self) -> dict[str, Any]:
        await self.initialize()
        async with self._seed_lock:
            async with self._data_lock:
                existing_titles = {
                    entry["title"] for entry in self._knowledge
                }
                added_entries: list[dict[str, Any]] = []
                now = timestamp_ms()
                for seed in SEED_KNOWLEDGE_ENTRIES:
                    if seed["title"] in existing_titles:
                        continue
                    data = model_data(KnowledgeCreateRequest.model_validate(seed))
                    data.update(
                        {
                            "id": new_ulid("knw_"),
                            "created_at_ms": now,
                            "updated_at_ms": now,
                        }
                    )
                    added_entries.append(
                        KnowledgeEntry.model_validate(data).model_dump(mode="json")
                    )
                    existing_titles.add(seed["title"])
                if added_entries:
                    updated = [*self._knowledge, *added_entries]
                    await self.knowledge_store.write(updated)
                    self._knowledge = updated
                entries = copy.deepcopy(self._knowledge)
        return {
            "added": len(added_entries),
            "total": len(entries),
            "entries": entries,
        }

    def retrieve_knowledge_prompt(self, query: str, *, limit: int = 3) -> str:
        entries = retrieve_knowledge(self._knowledge, query, limit=limit)
        return format_knowledge_prompt(entries)

    async def list_products(self) -> list[dict[str, Any]]:
        await self.initialize()
        return [dict(item) for item in sorted(self._products, key=lambda item: (item["slot_index"], item["id"]))]

    async def select_product(self, product_id: str) -> ProductSelectData:
        await self.initialize()
        async with self._data_lock:
            selected_product = next(
                (dict(item) for item in self._products if item["id"] == product_id),
                None,
            )
        if selected_product is None:
            raise KeyError(product_id)

        from backend.directors.ecommerce import EcommerceDirector

        director = self.directors.get("ECOMMERCE")
        if not isinstance(director, EcommerceDirector):
            raise RuntimeError("SERVICE_UNAVAILABLE")
        selected_product = await director.select_product(product_id)
        return ProductSelectData(
            product=Product.model_validate(selected_product),
            active_product_id=product_id,
            current_slot_index=0,
        )

    async def create_product(self, payload: ProductCreateRequest) -> dict[str, Any]:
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
        await self.broadcast_products()
        return product

    async def update_product(self, product_id: str, payload: ProductUpdateRequest) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        async with self._data_lock:
            existing = next((item for item in self._products if item["id"] == product_id), None)
            if existing is None:
                raise KeyError(product_id)
            for field in ("showcase_video_url", "usage_video_url"):
                if data[field] is None:
                    data[field] = existing.get(field, "")
            if data.get("stock") is None and existing.get("stock") is not None:
                data["stock"] = existing["stock"]
            data = Product.model_validate({**data, "id": product_id}).model_dump(mode="json")
            if any(item["id"] != product_id and item["slot_index"] == data["slot_index"] for item in self._products):
                raise RuntimeError("SLOT_CONFLICT")
            for index, item in enumerate(self._products):
                if item["id"] == product_id:
                    self._products[index] = data
                    break
            from backend.directors.ecommerce import EcommerceDirector

            director = self.directors.get("ECOMMERCE")
            if (
                isinstance(director, EcommerceDirector)
                and director.active_product is not None
                and director.active_product.get("id") == product_id
            ):
                director.active_product = data
                director.slot_index = min(
                    director.slot_index,
                    max(len(data["selling_points"]) - 1, 0),
                )
            await self.products_store.write(self._products)
        await self.broadcast_products()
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
        await self.broadcast_products()

    async def list_talents(self) -> list[dict[str, Any]]:
        await self.initialize()
        async with self._data_lock:
            return [dict(item) for item in self._talents]

    async def create_talent(self, payload: TalentCreateRequest) -> dict[str, Any]:
        await self.initialize()
        data = model_data(payload)
        now = timestamp_ms()
        data.update({"id": new_ulid("tal_"), "created_at_ms": now, "updated_at_ms": now})
        talent = TalentClip.model_validate(data).model_dump(mode="json")
        async with self._data_lock:
            updated = [*self._talents, talent]
            await self.talents_store.write(updated)
            self._talents = updated
        return talent

    async def update_talent(self, talent_id: str, payload: TalentUpdateRequest) -> dict[str, Any]:
        await self.initialize()
        updates = payload.model_dump(
            mode="json",
            exclude_unset=True,
            exclude_none=True,
        )
        if payload.duration_sec is None and "duration_sec" in payload.model_fields_set:
            updates["duration_sec"] = None
        if (
            payload.livetalking_audiotype is None
            and "livetalking_audiotype" in payload.model_fields_set
        ):
            updates["livetalking_audiotype"] = None
        async with self._data_lock:
            for index, existing in enumerate(self._talents):
                if existing["id"] != talent_id:
                    continue
                data = {
                    **existing,
                    **updates,
                    "updated_at_ms": timestamp_ms(),
                }
                talent = TalentClip.model_validate(data).model_dump(mode="json")
                updated = list(self._talents)
                updated[index] = talent
                await self.talents_store.write(updated)
                self._talents = updated
                return talent
        raise KeyError(talent_id)

    async def delete_talent(self, talent_id: str) -> dict[str, Any]:
        await self.initialize()
        async with self._data_lock:
            updated = [item for item in self._talents if item["id"] != talent_id]
            if len(updated) == len(self._talents):
                raise KeyError(talent_id)
            await self.talents_store.write(updated)
            self._talents = updated
        return {"deleted_id": talent_id}

    async def perform_talent(self, talent_id: str) -> dict[str, Any]:
        talent = next(
            (item for item in await self.list_talents() if item["id"] == talent_id),
            None,
        )
        if talent is None:
            raise KeyError(talent_id)
        if self.stage_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")

        if (
            self._live_engine_settings().get("enabled") is True
            and self.livetalking_client.active_sessionid is not None
            and talent.get("livetalking_audiotype") is not None
        ):
            applied = await self.livetalking_client.set_action(
                self._live_engine_base_url(),
                int(talent["livetalking_audiotype"]),
                reinit=True,
            )
            if applied:
                clip = StageClipPayload(
                    active=False,
                    clip_id=talent["id"],
                    title=talent["name"],
                    category=talent["category"],
                    video_url=None,
                    bgm_url=talent.get("bgm_url"),
                    loop=False,
                    duration_sec=talent.get("duration_sec"),
                )
                payload = clip.model_dump(mode="json")
                await self.set_active_stage_clip(clip)
                return payload

            if not str(talent.get("video_url") or "").strip():
                raise RuntimeError(
                    "UPSTREAM_UNAVAILABLE:LiveTalking GPU 动作执行失败，请检查 GPU 实时引擎状态后重试"
                )

        if not str(talent.get("video_url") or "").strip():
            raise RuntimeError(
                "SERVICE_UNAVAILABLE:该才艺仅绑定了 LiveTalking GPU 动作，请先开启并连接 GPU 实时引擎"
            )

        clip = StageClipPayload.model_validate(
            {
                "active": True,
                "clip_id": talent["id"],
                "title": talent["name"],
                "category": talent["category"],
                "video_url": talent["video_url"],
                "bgm_url": talent["bgm_url"],
                "loop": talent["category"] in {"idle", "talk"},
                "duration_sec": talent.get("duration_sec"),
            }
        )
        payload = clip.model_dump(mode="json")
        await self.set_active_stage_clip(clip)
        return payload

    async def perform_ad_hoc_clip(self, payload: TalentPerformRequest) -> dict[str, Any]:
        if payload.video_url is None:
            raise ValueError("INVALID_ARGUMENT")
        clip = StageClipPayload.model_validate(
            {
                "active": True,
                "clip_id": None,
                "title": payload.title or "舞台片段预览",
                "category": payload.category,
                "video_url": payload.video_url,
                "bgm_url": payload.bgm_url,
                "loop": payload.loop,
                "duration_sec": payload.duration_sec,
            }
        )
        clip_data = clip.model_dump(mode="json")
        await self.set_active_stage_clip(clip)
        return clip_data

    async def broadcast_product_demo_clip(
        self,
        product: Mapping[str, Any],
        kind: Literal["showcase", "usage"],
    ) -> dict[str, Any] | None:
        video_url = product.get("usage_video_url" if kind == "usage" else "showcase_video_url")
        if not video_url:
            return None
        title = f"实测使用 · {product['name']}" if kind == "usage" else f"展示商品 · {product['name']}"
        clip = StageClipPayload.model_validate(
            {
                "active": True,
                "clip_id": f"product:{product.get('id', '')}:{kind}",
                "title": title,
                "category": kind,
                "video_url": video_url,
                "bgm_url": "",
                "loop": True,
                "duration_sec": None,
            }
        )
        payload = clip.model_dump(mode="json")
        await self.set_active_stage_clip(clip)
        return payload

    async def set_active_stage_clip(
        self,
        clip: StageClipPayload | None,
    ) -> None:
        payload = clip if clip is not None else StageClipPayload(active=False)
        if payload.active and self.stage_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        self.active_stage_clip = payload if payload.active else None
        if self.stage_hub is None:
            return
        await self.stage_hub.broadcast_stage_clip(payload.model_dump(mode="json"))

    async def stop_stage_clip(self) -> dict[str, Any]:
        payload = StageClipPayload(active=False).model_dump(mode="json")
        errors: list[Exception] = []
        cancellation_error: asyncio.CancelledError | None = None
        try:
            await self.set_active_stage_clip(None)
        except asyncio.CancelledError as error:
            cancellation_error = error
        except Exception as error:
            errors.append(error)
        if (
            self._live_engine_settings().get("enabled") is True
            and self.livetalking_client.active_sessionid is not None
            and self.livetalking_client.current_audiotype != 0
        ):
            try:
                await self.livetalking_client.set_action(
                    self._live_engine_base_url(),
                    0,
                    reinit=False,
                )
            except asyncio.CancelledError as error:
                if cancellation_error is None:
                    cancellation_error = error
            except Exception as error:
                errors.append(error)
        if cancellation_error is not None:
            raise cancellation_error
        if errors:
            raise ExceptionGroup("Stage clip stop failed", errors)
        return payload

    async def pick_enabled_talent(self, category: TalentCategory) -> dict[str, Any] | None:
        talents = await self.list_talents()
        matches = [
            talent
            for talent in talents
            if talent["enabled"] and talent["category"] == category
        ]
        return random.choice(matches) if matches else None

    async def match_talent_for_danmaku(
        self,
        event: Mapping[str, Any],
    ) -> dict[str, Any] | None:
        talents = await self.list_talents()
        eligible_categories = {"dance", "gesture", "showcase", "usage"}
        enabled = [
            talent
            for talent in talents
            if talent["enabled"] and talent["category"] in eligible_categories
        ]
        event_type = event.get("event_type")
        if event_type in {"gift", "superchat"}:
            raw_gift_value = event.get("gift_value")
            gift_value = (
                float(raw_gift_value)
                if isinstance(raw_gift_value, (int, float)) and not isinstance(raw_gift_value, bool)
                else 0.0
            )
            gift_matches = [
                talent
                for talent in enabled
                if talent["trigger_on_gift"]
                and gift_value >= talent["min_gift_value"]
            ]
            if gift_matches:
                return random.choice(gift_matches)

        text = str(event.get("text") or "").strip().lower()
        if text:
            keyword_matches = [
                talent
                for talent in enabled
                if any(
                    keyword and keyword in text
                    for keyword in (
                        str(raw_keyword).strip().lower()
                        for raw_keyword in talent["trigger_keywords"]
                    )
                )
            ]
            if keyword_matches:
                return random.choice(keyword_matches)
        return None

    async def list_stories(self) -> list[dict[str, Any]]:
        await self.initialize()
        return sorted((dict(item) for item in self._stories), key=lambda item: item["updated_at_ms"], reverse=True)

    async def create_story(self, payload: StoryCreateRequest) -> dict[str, Any]:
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
        await self.broadcast_snapshot()
        return story

    async def update_story(self, story_id: str, payload: StoryUpdateRequest) -> dict[str, Any]:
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
        await self.broadcast_snapshot()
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
        await self.broadcast_snapshot()

    async def vote_story(self, request: StoryVoteRequest, story_id: str | None = None) -> dict[str, Any]:
        await self.initialize()
        from backend.directors.story import StoryDirector

        director = self.directors.get("STORY")
        if not isinstance(director, StoryDirector):
            raise RuntimeError("SERVICE_UNAVAILABLE")
        return await director.accept_vote(request, story_id=story_id)

    async def inject_danmaku(self, payload: DanmakuInjectRequest) -> dict[str, Any]:
        await self.initialize()
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        result = await self.danmaku_hub.inject(model_data(payload))
        return DanmakuInjectData.model_validate(result).model_dump(mode="json")

    async def ingest_webhook_danmaku(
        self,
        platform: DanmakuPlatform,
        payload: DanmakuWebhookEvent | DanmakuWebhookBatchRequest,
    ) -> DanmakuWebhookData:
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        events = payload.events if isinstance(payload, DanmakuWebhookBatchRequest) else [payload]
        accepted = 0
        dropped = 0
        danmaku_ids: list[str] = []
        for event in events:
            result = await self.danmaku_hub.ingest_external_event(
                event.model_dump(mode="python", exclude_none=True),
                platform=platform,
            )
            danmaku_ids.append(result["event"]["id"])
            if result["dropped"]:
                dropped += 1
            else:
                accepted += 1
        return DanmakuWebhookData(
            platform=platform,
            accepted=accepted,
            dropped=dropped,
            danmaku_ids=danmaku_ids,
        )

    async def push_danmaku(self, event: Mapping[str, Any]) -> None:
        if self._session_stopping:
            return
        session_id = self.session_id
        if session_id is None:
            await self._process_danmaku(event, session_id=None)
            return
        await self._run_session_operation(
            lambda: self._process_danmaku(event, session_id=session_id),
            session_id=session_id,
        )

    async def _process_danmaku(
        self,
        event: Mapping[str, Any],
        *,
        session_id: str | None,
    ) -> None:
        await self.initialize()
        if (
            self._session_stopping
            or (session_id is None and self.session_id is not None)
            or (
                session_id is not None
                and not self._session_operation_is_current(session_id)
            )
        ):
            return

        def session_is_current() -> bool:
            return (
                session_id is not None
                and self._session_operation_is_current(session_id)
            )

        payload = dict(event)
        event_type = str(payload.get("event_type", "chat"))
        user = str(payload.get("user") or "").strip()
        text = str(payload.get("text") or "").strip()
        moderator = self._runtime_config.get("live_moderator", {})
        if not isinstance(moderator, Mapping):
            moderator = {}

        blocked_users = moderator.get("blocked_users", [])
        blocked_user_names: set[str] = set()
        if isinstance(blocked_users, list):
            blocked_user_names = {
                item.strip().casefold()
                for item in blocked_users
                if isinstance(item, str) and item.strip()
            }
        blocked_keywords = moderator.get("blocked_keywords", [])
        blocked_text = text.casefold()
        is_blocked = user.casefold() in blocked_user_names or (
            isinstance(blocked_keywords, list)
            and any(
                isinstance(keyword, str)
                and keyword.strip()
                and keyword.strip().casefold() in blocked_text
                for keyword in blocked_keywords
            )
        )

        if event_type == "join":
            self._danmaku_stats["total_joins"] += 1
        elif event_type in {"chat", "order", "gift", "superchat", "like"}:
            self._danmaku_stats["total_danmaku"] += 1

        if is_blocked:
            payload["dropped"] = True
            payload["drop_reason"] = "blocked"
            if self.danmaku_hub is not None:
                await self.danmaku_hub._broadcast(payload)
            return

        if not payload.get("dropped", False) and self.viewer_memory is not None:
            self.viewer_memory.record_interaction(
                user,
                str(payload.get("platform", "")),
                text,
                str(payload.get("event_type", "chat")),
                payload.get("gift_name"),
                payload.get("gift_value"),
            )
        if self.operator_takeover_state.active:
            return
        if session_is_current():
            if event_type in {"chat", "gift"}:
                text_lower = text.casefold()
                rules = self._runtime_config.get("danmaku_rules", [])
                matched_rule: Mapping[str, Any] | None = None
                if isinstance(rules, list):
                    for rule in rules:
                        if not isinstance(rule, Mapping) or not rule.get("enabled", True):
                            continue
                        keywords = rule.get("keywords", [])
                        if not isinstance(keywords, list):
                            continue
                        if any(
                            isinstance(keyword, str)
                            and keyword.strip()
                            and keyword.lower() in text_lower
                            for keyword in keywords
                        ):
                            matched_rule = rule
                            break

                if matched_rule is not None:
                    self._danmaku_stats["local_rule_hits"] += 1
                    self._danmaku_stats["replied_count"] += 1
                    talent_id = str(matched_rule.get("talent_id") or "").strip()
                    if talent_id:
                        try:
                            await self.perform_talent(talent_id)
                        except KeyError:
                            LOGGER.warning(
                                "Danmaku rule references a missing talent ID: %s",
                                talent_id,
                            )
                    if session_is_current() and self.audio_pipeline is not None:
                        await self.audio_pipeline.speak_direct(
                            str(matched_rule["reply_text"]),
                            preempt=False,
                        )
                    return

            if event_type == "join":
                if not bool(moderator.get("welcome_enabled", False)):
                    return
                now = time.monotonic()
                cooldown_sec = int(moderator.get("welcome_cooldown_sec", 20))
                if now - self._last_welcome_monotonic < cooldown_sec:
                    return
                welcome_templates = moderator.get("welcome_templates", [])
                templates: list[str] = []
                if isinstance(welcome_templates, list):
                    templates = [
                        template.strip()
                        for template in welcome_templates
                        if isinstance(template, str) and template.strip()
                    ]
                if not templates:
                    templates = [
                        "欢迎{user}来到直播间，想看哪款直接扣在公屏上哦！"
                    ]
                display_user = user or "家人"
                welcome_text = random.choice(templates).replace(
                    "{user}",
                    display_user,
                )
                self._last_welcome_monotonic = now
                if session_is_current() and self.audio_pipeline is not None:
                    await self.audio_pipeline.speak_direct(
                        welcome_text,
                        emotion="happy",
                        motion="wave",
                        preempt=False,
                    )
                    self._danmaku_stats["welcomed_count"] += 1
                return

            matched_talent = await self.match_talent_for_danmaku(payload)
            if not session_is_current():
                return
            if matched_talent is not None:
                await self.perform_talent(matched_talent["id"])
                if not session_is_current():
                    return

            if event_type == "gift":
                gift_value = float(payload.get("gift_value") or 0)
                gift_min_value = float(moderator.get("gift_min_value") or 0)
                if (
                    moderator.get("gift_thanks_enabled", True)
                    and gift_value >= gift_min_value
                ):
                    gift_templates = moderator.get("gift_templates", [])
                    templates: list[str] = []
                    if isinstance(gift_templates, list):
                        templates = [
                            template.strip()
                            for template in gift_templates
                            if isinstance(template, str) and template.strip()
                        ]
                    if not templates:
                        templates = [
                            "超级感谢{user}送出的{gift}，祝老板发大财！"
                        ]
                    display_user = user or "家人"
                    gift_name = str(payload.get("gift_name") or "").strip()
                    gift_text = random.choice(templates).replace(
                        "{user}",
                        display_user,
                    ).replace(
                        "{gift}",
                        gift_name or "心意礼物",
                    )
                    self._danmaku_stats["replied_count"] += 1
                    if session_is_current() and self.audio_pipeline is not None:
                        await self.audio_pipeline.speak_direct(
                            gift_text,
                            emotion="excited",
                            motion="cheer",
                            preempt=False,
                        )
                    return

        if event_type == "chat":
            ai_budget = int(self._runtime_config.get("danmaku_ai_budget", 0))
            if (
                ai_budget > 0
                and self._danmaku_stats["ai_reply_count"] >= ai_budget
            ):
                LOGGER.info(
                    "Skipping danmaku LLM reply because the configured AI budget is exhausted"
                )
                self.enqueue_handoff(
                    user=user or "未知观众",
                    platform=str(payload.get("platform") or "unknown"),
                    text=text or "弹幕未提供文本",
                    reason="AI 回复预算已达上限，请人工接管或转存知识库",
                )
                self.record_alert(
                    "warning",
                    "danmaku",
                    "AI 回复预算已达上限，弹幕已转入人工接管队列",
                )
                return

        if session_is_current() and self.current_director is not None:
            token = self._danmaku_reply_context.set(True)
            try:
                await self.current_director.on_danmaku(payload)
            finally:
                self._danmaku_reply_context.reset(token)

    def get_danmaku_stats(self) -> dict[str, int]:
        stats = {
            **self._danmaku_stats,
            "ai_budget": int(self._runtime_config.get("danmaku_ai_budget", 0)),
        }
        return DanmakuStatsData.model_validate(stats).model_dump(mode="json")

    def reset_danmaku_stats(self) -> dict[str, int]:
        for counter in self._danmaku_stats:
            self._danmaku_stats[counter] = 0
        return self.get_danmaku_stats()

    def record_llm_ttft(self, ms: int) -> None:
        self.last_llm_ttft_ms = ms
        if self._danmaku_reply_context.get():
            self._danmaku_stats["ai_reply_count"] += 1
            self._danmaku_stats["replied_count"] += 1

    def record_tts_ttfb(self, ms: int) -> None:
        self.last_tts_ttfb_ms = ms

    async def connect_danmaku(self, payload: DanmakuConnectRequest) -> dict[str, Any]:
        await self.initialize()
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        try:
            connection = await self.danmaku_hub.connect(
                platform=payload.platform,
                room_id=payload.room_id,
                cookie=payload.cookie,
                bridge_ws_url=payload.bridge_ws_url,
            )
            await self.broadcast_snapshot()
            return connection
        except RuntimeError:
            raise
        except Exception as error:
            self.record_upstream_error(error)
            raise RuntimeError("PLATFORM_CONNECT_FAILED") from error

    async def disconnect_danmaku(
        self, platform: DanmakuPlatform, room_id: str | None = None
    ) -> bool:
        await self.initialize()
        if self.danmaku_hub is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        disconnected = await self.danmaku_hub.disconnect(platform, room_id)
        if disconnected:
            await self.broadcast_snapshot()
        return disconnected

    async def list_danmaku_platforms(self) -> DanmakuPlatformsData:
        await self.initialize()
        connections = self.danmaku_hub.connections if self.danmaku_hub is not None else {}
        platforms = build_platform_metadata_list(connections)
        return DanmakuPlatformsData(
            platforms=platforms,
            active_count=sum(1 for platform in platforms if platform.connected),
        )

    async def get_danmaku_bridge_script(
        self, platform: DanmakuPlatform
    ) -> DanmakuBridgeScriptData:
        await self.initialize()
        return DanmakuBridgeScriptData.model_validate(
            generate_bridge_script(platform)
        )

    async def update_screen_config(
        self, payload: ScreenCaptureConfigUpdate
    ) -> dict[str, Any]:
        next_config = ScreenCaptureConfig.model_validate(model_data(payload))
        if self.screen_capture is None or self.config_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        previous_config = self.screen_config
        next_config_data = next_config.model_dump(mode="json")
        previous_config_data = previous_config.model_dump(mode="json")
        try:
            result = await self.screen_capture.configure(next_config_data)
        except BaseException as error:
            try:
                await self.screen_capture.configure(previous_config_data)
            except BaseException as restore_error:
                raise BaseExceptionGroup(
                    "Screen capture configuration and rollback failed",
                    [error, restore_error],
                ) from error
            raise
        try:
            await self.config_store.update_config({"screen_capture": next_config_data})
        except BaseException as error:
            restore_errors: list[BaseException] = []
            try:
                await self.config_store.update_config(
                    {"screen_capture": previous_config_data}
                )
            except BaseException as restore_error:
                restore_errors.append(restore_error)
            try:
                await self.screen_capture.configure(previous_config_data)
            except BaseException as restore_error:
                restore_errors.append(restore_error)
            if restore_errors:
                raise BaseExceptionGroup(
                    "Screen capture configuration update and rollback failed",
                    [error, *restore_errors],
                ) from error
            raise
        self.screen_config = next_config
        self._runtime_config["screen_capture"] = next_config_data
        await self.broadcast_snapshot()
        return result

    async def upload_asset(self, category: AssetCategory, file: UploadFile) -> dict[str, Any]:
        if self.asset_store is None:
            raise RuntimeError("SERVICE_UNAVAILABLE")
        asset = await self.asset_store.save_upload(file, category, file.filename)
        return {
            "asset_id": asset["asset_id"],
            "category": asset["category"],
            "filename": asset["filename"],
            "url": asset["url"],
            "size_bytes": asset["size_bytes"],
        }

    async def operator_takeover(
        self, payload: OperatorTakeoverRequest
    ) -> dict[str, Any]:
        if not self.session_active:
            raise RuntimeError("SESSION_NOT_ACTIVE")
        data = model_data(payload)
        action = data["action"]
        now = timestamp_ms()
        operation_generation = 0
        should_interrupt = action in {"speak_text", "mic_start"} and bool(
            data.get("interrupt", True)
        )
        active_utterance_id: str | None = None
        release_generation: int | None = None
        release_tasks: tuple[asyncio.Task[Any], ...] = ()
        async with self._takeover_lock:
            if not self.session_active:
                raise RuntimeError("SESSION_NOT_ACTIVE")
            if action == "release":
                if (
                    self.operator_takeover_state.active
                    and self.operator_takeover_state.action == "speak_text"
                    and self.audio_pipeline is not None
                ):
                    active_utterance_id = self.audio_pipeline.active_utterance_id
                self._takeover_generation += 1
                release_generation = self._takeover_generation
                release_tasks = tuple(self._operator_speak_tasks)
                for task in release_tasks:
                    task.cancel()
                self.operator_takeover_state = OperatorTakeover(
                    active=False,
                    action="none",
                    since_ms=None,
                )
            else:
                self._takeover_generation += 1
                operation_generation = self._takeover_generation
                if action == "mic_stop":
                    self.operator_takeover_state = OperatorTakeover(
                        active=True,
                        action="none",
                        since_ms=now,
                    )
                elif action == "mic_start":
                    self.operator_takeover_state = OperatorTakeover(
                        active=True,
                        action="none" if should_interrupt else "mic",
                        since_ms=now,
                    )
                elif action == "speak_text":
                    self.operator_takeover_state = OperatorTakeover(
                        active=True,
                        action="none" if should_interrupt else "speak_text",
                        since_ms=now,
                    )
        utterance_id: str | None = None
        if action == "release":
            if release_tasks:
                await asyncio.gather(*release_tasks, return_exceptions=True)
                self._operator_speak_tasks.difference_update(release_tasks)
            should_interrupt = False
            async with self._takeover_lock:
                should_interrupt = (
                    release_generation == self._takeover_generation
                    and not self.operator_takeover_state.active
                )
            if (
                should_interrupt
                and active_utterance_id is not None
                and self.audio_pipeline is not None
                and self.audio_pipeline.active_utterance_id
                in (None, active_utterance_id)
            ):
                await self.audio_pipeline.interrupt(
                    reason="operator_takeover",
                    utterance_id=active_utterance_id,
                )
        elif action in {"mic_start", "speak_text"}:
            try:
                if should_interrupt:
                    if self.stage_hub is not None:
                        await self.stop_stage_clip()
                    if (
                        self.audio_pipeline is not None
                        and self.session_active
                        and operation_generation == self._takeover_generation
                    ):
                        await self.audio_pipeline.interrupt(reason="operator_takeover")
                async with self._takeover_lock:
                    is_current_operation = (
                        self.session_active
                        and operation_generation == self._takeover_generation
                    )
                    if is_current_operation and action == "mic_start":
                        self.operator_takeover_state = OperatorTakeover(
                            active=True,
                            action="mic",
                            since_ms=now,
                        )
                    elif is_current_operation and action == "speak_text":
                        self.operator_takeover_state = OperatorTakeover(
                            active=True,
                            action="speak_text",
                            since_ms=now,
                        )
                        current_task = asyncio.current_task()
                        if current_task is not None:
                            self._operator_speak_tasks.add(current_task)
            except BaseException:
                async with self._takeover_lock:
                    if (
                        self.session_active
                        and operation_generation == self._takeover_generation
                    ):
                        self.operator_takeover_state = OperatorTakeover(
                            active=False,
                            action="none",
                            since_ms=None,
                        )
                raise
            if not is_current_operation:
                await self.broadcast_snapshot()
                return {
                    "operator_takeover": self.operator_takeover_state.model_dump(
                        mode="json"
                    ),
                    "utterance_id": None,
                }
        if action == "speak_text":
            try:
                utterance_id = await self._operator_speak(
                    data, operation_generation=operation_generation
                )
            except asyncio.CancelledError:
                raise
            except RuntimeError as error:
                if str(error).partition(":")[0] not in {
                    "SERVICE_UNAVAILABLE",
                    "SESSION_NOT_ACTIVE",
                    "OPERATOR_TAKEOVER_SUPERSEDED",
                }:
                    self.record_upstream_error(error)
                    raise RuntimeError(
                        "UPSTREAM_UNAVAILABLE:火山语音合成失败，请检查语音资源授权、"
                        "账户额度与网络后重试"
                    ) from error
                raise
            except Exception as error:
                self.record_upstream_error(error)
                raise RuntimeError(
                    "UPSTREAM_UNAVAILABLE:火山语音合成失败，请检查语音资源授权、"
                    "账户额度与网络后重试"
                ) from error
            finally:
                current_task = asyncio.current_task()
                async with self._takeover_lock:
                    if current_task is not None:
                        self._operator_speak_tasks.discard(current_task)
                    if (
                        operation_generation == self._takeover_generation
                        and self.session_active
                        and self.operator_takeover_state.active
                        and self.operator_takeover_state.action == "speak_text"
                    ):
                        self.operator_takeover_state = OperatorTakeover(
                            active=True, action="none", since_ms=now
                        )
                if self.session_active:
                    await self.broadcast_snapshot()
        else:
            await self.broadcast_snapshot()
        return {
            "operator_takeover": self.operator_takeover_state.model_dump(mode="json"),
            "utterance_id": utterance_id,
        }

    async def _operator_speak(
        self, payload: Mapping[str, Any], *, operation_generation: int
    ) -> str | None:
        if not self.session_active:
            raise RuntimeError("SESSION_NOT_ACTIVE")
        if operation_generation != self._takeover_generation:
            raise RuntimeError("OPERATOR_TAKEOVER_SUPERSEDED")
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
        if self.session_active and self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason=reason)

    async def operator_interrupt(
        self,
        payload: OperatorInterruptRequest | ManualInterruptPayload,
        *,
        require_session: bool = False,
    ) -> dict[str, Any]:
        if require_session and not self.session_active:
            raise RuntimeError("SESSION_NOT_ACTIVE")
        interrupted_id = self.audio_pipeline.active_utterance_id if self.audio_pipeline is not None else None
        if self.audio_pipeline is not None:
            await self.audio_pipeline.interrupt(reason="operator_manual")
        if self.stage_hub is not None:
            await self.stop_stage_clip()
        return {"interrupted_utterance_id": interrupted_id, "clear_audio_queue": True}

    async def push_screen_frame(self, frame: Mapping[str, Any]) -> None:
        session_id = self.session_id
        if session_id is None or not self._session_operation_is_current(session_id):
            return
        await self._run_session_operation(
            lambda: self._push_screen_frame(frame, session_id),
            session_id=session_id,
        )

    async def _push_screen_frame(
        self, frame: Mapping[str, Any], session_id: str
    ) -> None:
        if not self._session_operation_is_current(session_id):
            return
        if self.screen_capture is None:
            return
        if self.screen_config.capture_source == "backend_mss":
            director = self.directors.get("GAMING") if self.mode == "GAMING" else None
            if director is not None:
                await director.on_screen_frame(frame)
            return
        normalized = await self.screen_capture.ingest_electron_frame(frame)
        if (
            normalized is not None
            and self._session_operation_is_current(session_id)
            and self.current_director is not None
        ):
            await self.current_director.on_screen_frame(normalized)

    async def push_voice_pcm(
        self,
        pcm: bytes,
        source: VoiceInputSource,
        is_speech_end: bool = False,
    ) -> None:
        session_id = self.session_id
        if session_id is None or not self._session_operation_is_current(session_id):
            return
        await self._run_session_operation(
            lambda: self._push_voice_pcm(
                pcm,
                source=source,
                is_speech_end=is_speech_end,
                session_id=session_id,
            ),
            session_id=session_id,
        )

    async def _push_voice_pcm(
        self,
        pcm: bytes,
        *,
        source: VoiceInputSource,
        is_speech_end: bool,
        session_id: str,
    ) -> None:
        if not self._session_operation_is_current(session_id):
            return
        if source == "operator_mic":
            if (
                self.mode != "VOICE_CHAT"
                or not self.operator_takeover_state.active
                or self.operator_takeover_state.action != "mic"
            ):
                return
            director = self.directors.get("VOICE_CHAT")
        elif source == "viewer_mic":
            if self.operator_takeover_state.active or self.mode != "VOICE_CHAT":
                return
            director = self.current_director
        else:
            director = None
        if director is None:
            return
        if not self._session_operation_is_current(session_id):
            return
        await director.on_voice_pcm(pcm, source=source, is_speech_end=is_speech_end)

    async def handle_client_message(self, role: str, envelope: WebSocketClientMessage) -> None:
        if isinstance(envelope, WebSocketScreenFrameMessage):
            await self.push_screen_frame(envelope.payload.model_dump(mode="json"))
        elif isinstance(envelope, WebSocketVoiceInputPcmMessage):
            import base64

            await self.push_voice_pcm(
                base64.b64decode(envelope.payload.pcm_b64),
                source=envelope.payload.source,
                is_speech_end=envelope.payload.is_speech_end,
            )
        elif isinstance(envelope, WebSocketManualInterruptMessage):
            await self.operator_interrupt(envelope.payload)

    async def snapshot(self) -> dict[str, Any]:
        await self.initialize()
        from backend.directors.ecommerce import EcommerceDirector
        from backend.directors.story import StoryDirector

        ecommerce_director = self.directors.get("ECOMMERCE")
        if self.mode == "ECOMMERCE" and isinstance(ecommerce_director, EcommerceDirector):
            active_product = ecommerce_director.active_product
            current_slot_index = ecommerce_director.slot_index if active_product is not None else 0
        else:
            active_product = None
            current_slot_index = 0
        story_director = self.directors.get("STORY")
        story_state = (
            story_director.story_state if isinstance(story_director, StoryDirector) else None
        )
        payload = {
            "session_active": self.session_active,
            "started_at_ms": self.started_at_ms,
            "mode": self.mode,
            "avatar": self.avatar.model_dump(mode="json"),
            "active_product": active_product,
            "current_slot_index": current_slot_index,
            "active_stage_clip": (
                self.active_stage_clip.model_dump(mode="json")
                if self.active_stage_clip is not None
                else None
            ),
            "story_state": story_state,
            "danmaku_connected": bool(self.danmaku_hub and self.danmaku_hub.connected),
            "screen_capture_config": self.screen_config.model_dump(mode="json"),
            "hardware": self.hardware_detector.profile().model_dump(mode="json", by_alias=True),
            "operator_takeover": self.operator_takeover_state.model_dump(mode="json"),
        }
        return StateSnapshotPayload.model_validate(payload).model_dump(mode="json", by_alias=True)

    async def broadcast_snapshot(self) -> None:
        if self.stage_hub is not None:
            await self.stage_hub.broadcast_state_snapshot(await self.snapshot())

    async def broadcast_products(self) -> None:
        products = [Product.model_validate(item).model_dump(mode="json") for item in await self.list_products()]
        from backend.directors.ecommerce import EcommerceDirector

        director = self.directors.get("ECOMMERCE")
        ecommerce = director if isinstance(director, EcommerceDirector) else None
        active = (
            ecommerce.active_product
            if self.mode == "ECOMMERCE" and ecommerce is not None
            else None
        )
        active_id = active.get("id") if active else None
        slot = int(ecommerce.slot_index) if active is not None else 0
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

    def is_llm_configured(self, config: Mapping[str, Any] | None = None) -> bool:
        current = config or self._runtime_config
        llm = current.get("llm", {})
        base_url = str(llm.get("base_url") or "")
        required_fields = ("base_url", "model")
        if not is_local_llm_base_url(base_url):
            required_fields = (*required_fields, "api_key")
        return all(llm.get(key) for key in required_fields)

    @staticmethod
    def _missing_session_config(config: Mapping[str, Any]) -> list[str]:
        missing: list[str] = []
        llm = config.get("llm", {})
        llm_base_url = str(llm.get("base_url") or "")
        llm_fields = ("base_url", "model")
        if not is_local_llm_base_url(llm_base_url):
            llm_fields = (*llm_fields, "api_key")
        for section, fields in (("llm", llm_fields), ("tts", ("app_id", "access_token", "resource_id", "voice_type"))):
            values = config.get(section, {})
            missing.extend(f"{section}.{field}" for field in fields if not values.get(field))
        return missing

    def record_upstream_error(self, error: Exception) -> None:
        self.last_upstream_error_at = time.monotonic()
        self.last_upstream_error = type(error).__name__
        self.record_alert("critical", "upstream", "上游服务请求失败，请检查连接与服务状态")
        LOGGER.warning("Upstream operation failed: %s", type(error).__name__, exc_info=error)

    async def _wait_for_shutdown(self, timeout: float) -> bool:
        try:
            await asyncio.wait_for(self._shutdown_event.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            return False
        return True

    async def _idle_loop(self) -> None:
        while self._running:
            if await self._wait_for_shutdown(1.0):
                continue
            if (
                self.session_active
                and not self.operator_takeover_state.active
                and self.current_director is not None
                and (self._welcome_task is None or self._welcome_task.done())
            ):
                session_id = self.session_id
                if session_id is None:
                    continue
                try:
                    await self._run_session_operation(
                        lambda: self._tick_director_idle(session_id),
                        session_id=session_id,
                    )
                except Exception as error:
                    self.record_upstream_error(error)

    async def _tick_director_idle(self, session_id: str) -> None:
        if (
            not self._session_operation_is_current(session_id)
            or self.operator_takeover_state.active
            or (self._welcome_task is not None and not self._welcome_task.done())
        ):
            return
        director = self.current_director
        if director is not None:
            await director.tick_idle()

    async def _danmaku_loop(self) -> None:
        while self._running:
            try:
                event = await self.danmaku_hub.get_next(timeout=1.0)
                if event is not None:
                    await self.push_danmaku(event)
            except asyncio.TimeoutError:
                continue
            except Exception as error:
                self.record_upstream_error(error)
                await asyncio.sleep(0.25)

    async def _telemetry_loop(self) -> None:
        while self._running:
            if await self._wait_for_shutdown(5.0):
                continue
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
                    "active_real_driver": self.real_avatar_engine.active_driver,
                    "llm_ttft_ms": self.last_llm_ttft_ms,
                    "tts_latency_ms": self.last_tts_ttfb_ms,
                }
                if self.stage_hub is not None:
                    await self.stage_hub.broadcast_hardware_telemetry(payload)
            except Exception as error:
                self.record_upstream_error(error)

