from __future__ import annotations

import base64
import binascii
import math
from collections.abc import Mapping
from decimal import Decimal
from typing import Any, Annotated, Generic, Literal, Self, TypeAlias, TypeVar
from urllib.parse import urlsplit

from backend import CONTRACT_VERSION
from pydantic import (
    AliasChoices,
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    computed_field,
    model_validator,
)
from typing_extensions import TypeAliasType


class StrictSchema(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        validate_assignment=True,
    )


def _normalize_string_list(value: object) -> object:
    if not isinstance(value, list):
        return value
    normalized: list[Any] = []
    for item in value:
        if isinstance(item, str):
            item = item.strip()
            if not item:
                continue
        normalized.append(item)
    return normalized


Mode = Literal["ECOMMERCE", "GAMING", "STORY", "VOICE_CHAT"]
BroadcastAppId = Literal[
    "douyin_companion",
    "obs_studio",
    "kuaishou_companion",
    "wechat_channels",
    "taobao_live",
    "bilibili_livehime",
]
StageLayout = Literal["landscape", "portrait"]
StageBackgroundPreset = Literal[
    "none",
    "studio_warm",
    "moonlight_sea",
    "cyber_neon",
    "cozy_radio",
    "custom",
]
StageParticleEffect = Literal["none", "starlight", "warm_dust"]
Emotion = Literal[
    "neutral",
    "happy",
    "excited",
    "surprised",
    "sad",
    "angry",
    "thinking",
    "whisper",
]
Motion = Literal[
    "idle",
    "talk",
    "wave",
    "point_card",
    "nod",
    "cheer",
    "shocked",
    "listen",
]
UI = Literal[
    "none",
    "highlight_price",
    "show_coupon",
    "flash_alert",
    "vote_start",
    "vote_end",
]
AvatarType = Literal["vrm", "live2d", "real_human"]
TalentCategory = Literal["dance", "showcase", "usage", "gesture", "idle", "talk"]
KnowledgeCategory = Literal["product", "shipping", "aftersale", "promo", "general"]
VideoStateName = Literal[
    "idle",
    "talk",
    "wave",
    "point_card",
    "nod",
    "cheer",
    "shocked",
    "listen",
]
RealDriver = Literal[
    "realtime-video-canvas",
    "musetalk-mlx",
    "onnx-coreml",
    "musetalk-cuda",
    "ditto-cuda",
    "onnx-directml",
]
HardwarePlatform = Literal["macos", "windows", "linux", "unknown"]
HardwareArch = Literal["arm64", "x64", "other"]
GpuVendor = Literal["apple", "nvidia", "amd", "intel", "none"]
Accelerator = Literal["metal", "mlx", "coreml", "cuda", "directml", "webgl2"]
CaptureSource = Literal["electron_desktop", "backend_mss"]
DanmakuPlatform = Literal[
    "taobao",
    "douyin",
    "kuaishou",
    "wechat_channels",
    "jd",
    "xiaohongshu",
    "pinduoduo",
    "bilibili",
    "mock",
]
DanmakuEventType = Literal[
    "chat",
    "gift",
    "superchat",
    "join",
    "order",
    "like",
]
DanmakuPriority = Literal["P0", "P1", "P2"]
DanmakuDropReason = Literal[
    "ttl_expired",
    "p2_aggregated",
    "p2_queue_full",
    "queue_full",
    "duplicate",
    "blocked",
]
PlatformCategory = Literal["ecommerce", "live", "debug"]
PlatformLayout = Literal["portrait", "landscape"]
PlatformComplianceLevel = Literal[
    "friendly",
    "moderate",
    "strict",
    "restricted",
]
OperatorTakeoverStateAction = Literal["none", "speak_text", "mic"]
OperatorTakeoverAction = Literal["speak_text", "mic_start", "mic_stop", "release"]
VoteSource = Literal["danmaku", "console", "api"]
AssetCategory = Literal[
    "vrm",
    "live2d",
    "real_video",
    "real_image",
    "product_image",
    "bgm",
    "background",
]
ApiErrorCode = Literal[
    "INVALID_ARGUMENT",
    "SCREEN_PERMISSION_DENIED",
    "NOT_FOUND",
    "METHOD_NOT_ALLOWED",
    "SESSION_ALREADY_ACTIVE",
    "SESSION_NOT_ACTIVE",
    "CONFIG_INCOMPLETE",
    "AVATAR_DRIVER_UNAVAILABLE",
    "DANMAKU_ALREADY_CONNECTED",
    "SLOT_CONFLICT",
    "DUPLICATE_ID",
    "VOTE_CLOSED",
    "DUPLICATE_VOTE",
    "STORY_NOT_ACTIVE",
    "PAYLOAD_TOO_LARGE",
    "UNSUPPORTED_MEDIA_TYPE",
    "INTERNAL_ERROR",
    "UPSTREAM_AUTH_FAILED",
    "UPSTREAM_UNAVAILABLE",
    "PLATFORM_CONNECT_FAILED",
    "OBS_AUTH_FAILED",
    "OBS_CONNECT_FAILED",
    "OBS_SCENE_CONFLICT",
    "SERVICE_UNAVAILABLE",
]
WebSocketRole = Literal["stage", "console"]
ClientRole: TypeAlias = WebSocketRole
Speaker = Literal["avatar", "operator", "user"]
Viseme = Literal["sil", "aa", "ee", "ih", "oh", "ou"]
FrameMime = Literal["image/jpeg", "image/webp"]
VoiceInputSource = Literal["viewer_mic", "operator_mic"]
InterruptReason = Literal[
    "user_barge_in",
    "operator_takeover",
    "operator_manual",
    "mode_switch",
    "avatar_switch",
    "session_stop",
    "danmaku_p0",
    "driver_fallback",
    "llm_error",
    "tts_error",
]
FillerMotion = Literal["shocked", "listen", "nod"]
ContractVersion = Literal[CONTRACT_VERSION]
HealthStatus = Literal["ok", "degraded"]
FlashAlertLevel = Literal["info", "warning", "critical"]
PersonaLanguage = Literal["zh-CN"]
ObsFps = Literal[30, 60]
TtsSampleRate = Literal[24000]
VoiceInputSampleRate = Literal[16000]
AudioChannelCount = Literal[1]
WebSocketServerMessageType = Literal[
    "state_snapshot",
    "ctrl_event",
    "subtitle_delta",
    "audio_chunk",
    "interrupt",
    "danmaku_event",
    "product_update",
    "story_vote_update",
    "hardware_telemetry",
    "real_frame",
    "stage_clip",
    "pong",
]
WebSocketClientMessageType = Literal[
    "ping",
    "client_ready",
    "voice_input_pcm",
    "manual_interrupt",
    "screen_frame",
]

TimestampMs = Annotated[int, Field(ge=0)]
ByteCount = Annotated[int, Field(ge=0)]

Ulid = r"[0-9A-HJKMNP-TV-Z]{26}"
SessionId = Annotated[
    str,
    StringConstraints(pattern=rf"^sess_{Ulid}$"),
]
UtteranceId = Annotated[
    str,
    StringConstraints(pattern=rf"^utt_{Ulid}$"),
]
AssetId = Annotated[
    str,
    StringConstraints(pattern=rf"^asset_{Ulid}$"),
]
ProductId = Annotated[
    str,
    StringConstraints(pattern=rf"^prod_{Ulid}$"),
]
StoryId = Annotated[
    str,
    StringConstraints(pattern=rf"^story_{Ulid}$"),
]
DanmakuId = Annotated[
    str,
    StringConstraints(pattern=rf"^dm_{Ulid}$"),
]
ChapterId = Annotated[
    str,
    StringConstraints(pattern=r"^ch_[0-9a-f]{8}$"),
]
BeatId = Annotated[
    str,
    StringConstraints(pattern=r"^beat_[0-9a-f]{8}$"),
]
OptionId = Annotated[
    str,
    StringConstraints(pattern=r"^opt_[0-9a-f]{8}$"),
]
ChapterReference = Annotated[
    str,
    StringConstraints(pattern=r"^(?:ch_[0-9a-f]{8})?$"),
]
SemanticVersion = Annotated[
    str,
    StringConstraints(
        pattern=(
            r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
            r"(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$"
        )
    ),
]


def _validate_money(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("金额必须是有限数值")
    if Decimal(str(value)).as_tuple().exponent < -2:
        raise ValueError("金额最多保留两位小数")
    return value


Money = Annotated[float, Field(ge=0), AfterValidator(_validate_money)]


def _validate_single_decimal(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("数值必须有限")
    if Decimal(str(value)).as_tuple().exponent < -1:
        raise ValueError("该字段最多保留一位小数")
    return value


SingleDecimal = Annotated[float, AfterValidator(_validate_single_decimal)]


def _validate_avatar_media_url(value: str) -> str:
    allowed_prefixes = (
        "http://127.0.0.1:8765/media/",
        "http://127.0.0.1:8765/demo/",
        "https://",
    )
    if not value.startswith(allowed_prefixes):
        raise ValueError(
            "URL 必须使用本地 media/demo 地址或 HTTPS 地址"
        )
    return value


def _validate_product_image_url(value: str) -> str:
    if value.startswith(
        ("http://127.0.0.1:8765/media/", "https://")
    ):
        return value
    raise ValueError("商品图片必须使用本地 media 地址或 HTTPS 地址")


def _validate_media_url_or_empty(value: str) -> str:
    if value == "":
        return value
    return _validate_avatar_media_url(value)


AvatarMediaUrl = Annotated[str, AfterValidator(_validate_avatar_media_url)]
AvatarMediaUrlOrEmpty = Annotated[
    str,
    AfterValidator(_validate_media_url_or_empty),
]
ProductImageUrl = Annotated[str, AfterValidator(_validate_product_image_url)]


def _validate_base64(value: str) -> str:
    if len(value) % 4 != 0:
        raise ValueError("Base64 必须使用标准填充")
    try:
        base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("必须是标准 Base64") from exc
    return value


Base64String = Annotated[str, AfterValidator(_validate_base64)]


class ApiErrorDetail(StrictSchema):
    code: ApiErrorCode
    message: Annotated[str, Field(min_length=1)]


ResponseT = TypeVar("ResponseT")


class ApiSuccess(StrictSchema, Generic[ResponseT]):
    ok: Literal[True] = True
    data: ResponseT


class ApiFailure(StrictSchema):
    ok: Literal[False] = False
    error: ApiErrorDetail


ApiResponse = TypeAliasType(
    "ApiResponse",
    Annotated[
        ApiSuccess[ResponseT] | ApiFailure,
        Field(discriminator="ok"),
    ],
    type_params=(ResponseT,),
)


def ok_response(data: ResponseT) -> ApiSuccess[ResponseT]:
    return ApiSuccess(data=data)


def error_response(
    code: ApiErrorCode,
    message: str,
) -> ApiFailure:
    return ApiFailure(error=ApiErrorDetail(code=code, message=message))


class HardwareModelsDetected(StrictSchema):
    musetalk_mlx: bool = Field(alias="musetalk-mlx")
    onnx_coreml: bool = Field(alias="onnx-coreml")
    musetalk_cuda: bool = Field(alias="musetalk-cuda")
    ditto_cuda: bool = Field(alias="ditto-cuda")
    onnx_directml: bool = Field(alias="onnx-directml")


ACCELERATOR_ORDER: tuple[Accelerator, ...] = (
    "webgl2",
    "metal",
    "mlx",
    "coreml",
    "cuda",
    "directml",
)
MUSETALK_MLX_DRIVER: RealDriver = "musetalk-mlx"
ONNX_COREML_DRIVER: RealDriver = "onnx-coreml"
MUSETALK_CUDA_DRIVER: RealDriver = "musetalk-cuda"
DITTO_CUDA_DRIVER: RealDriver = "ditto-cuda"
ONNX_DIRECTML_DRIVER: RealDriver = "onnx-directml"
REALTIME_DRIVER: RealDriver = "realtime-video-canvas"


def _expected_driver_order(
    platform: HardwarePlatform,
    arch: HardwareArch,
    gpu_vendor: GpuVendor,
) -> tuple[RealDriver, ...]:
    if platform == "macos" and arch == "arm64":
        return (
            MUSETALK_MLX_DRIVER,
            ONNX_COREML_DRIVER,
            REALTIME_DRIVER,
        )
    if platform == "windows" and arch == "x64" and gpu_vendor == "nvidia":
        return (
            MUSETALK_CUDA_DRIVER,
            DITTO_CUDA_DRIVER,
            ONNX_DIRECTML_DRIVER,
            REALTIME_DRIVER,
        )
    if platform == "windows" and arch == "x64":
        return (ONNX_DIRECTML_DRIVER, REALTIME_DRIVER)
    return (REALTIME_DRIVER,)


class HardwareProfile(StrictSchema):
    platform: HardwarePlatform
    arch: HardwareArch
    cpu_cores: Annotated[int, Field(ge=1)]
    ram_gb: Annotated[SingleDecimal, Field(ge=0.1)]
    gpu_vendor: GpuVendor
    gpu_name: Annotated[str, Field(min_length=1)]
    vram_gb: Annotated[float, Field(ge=0)]
    accelerators: list[Accelerator]
    recommended_driver: RealDriver
    available_drivers: list[RealDriver]
    models_detected: HardwareModelsDetected

    @model_validator(mode="after")
    def validate_hardware_relationships(self) -> Self:
        if len(self.accelerators) != len(set(self.accelerators)):
            raise ValueError("accelerators 不得重复")
        expected_accelerators = [
            item
            for item in ACCELERATOR_ORDER
            if item in self.accelerators
        ]
        if self.accelerators != expected_accelerators:
            raise ValueError("accelerators 必须按契约固定顺序排列")

        if len(self.available_drivers) != len(
            set(self.available_drivers)
        ):
            raise ValueError("available_drivers 不得重复")
        expected_drivers = [
            item
            for item in _expected_driver_order(
                self.platform,
                self.arch,
                self.gpu_vendor,
            )
            if item in self.available_drivers
        ]
        if REALTIME_DRIVER not in expected_drivers:
            raise ValueError("available_drivers 必须包含 realtime-video-canvas")
        if self.available_drivers != expected_drivers:
            raise ValueError("available_drivers 不符合平台固定优先级")
        if self.recommended_driver != expected_drivers[0]:
            raise ValueError("recommended_driver 必须取可用驱动最高优先级")

        detected = {
            MUSETALK_MLX_DRIVER: self.models_detected.musetalk_mlx,
            ONNX_COREML_DRIVER: self.models_detected.onnx_coreml,
            MUSETALK_CUDA_DRIVER: self.models_detected.musetalk_cuda,
            DITTO_CUDA_DRIVER: self.models_detected.ditto_cuda,
            ONNX_DIRECTML_DRIVER: self.models_detected.onnx_directml,
        }
        invalid_driver_conditions = (
            detected[MUSETALK_MLX_DRIVER]
            and MUSETALK_MLX_DRIVER in self.available_drivers
            and ("mlx" not in self.accelerators or self.ram_gb < 16),
            detected[ONNX_COREML_DRIVER]
            and ONNX_COREML_DRIVER in self.available_drivers
            and ("coreml" not in self.accelerators or self.ram_gb < 16),
            detected[MUSETALK_CUDA_DRIVER]
            and MUSETALK_CUDA_DRIVER in self.available_drivers
            and ("cuda" not in self.accelerators or self.vram_gb < 6),
            detected[DITTO_CUDA_DRIVER]
            and DITTO_CUDA_DRIVER in self.available_drivers
            and ("cuda" not in self.accelerators or self.vram_gb < 8),
            detected[ONNX_DIRECTML_DRIVER]
            and ONNX_DIRECTML_DRIVER in self.available_drivers
            and (
                "directml" not in self.accelerators
                or (self.vram_gb < 4 and self.ram_gb < 16)
            ),
        )
        if any(invalid_driver_conditions):
            raise ValueError("可用神经驱动不满足硬件与加速器条件")
        for driver in self.available_drivers:
            if driver != REALTIME_DRIVER and not detected[driver]:
                raise ValueError("可用神经驱动必须存在已探测权重")
        return self


class AvatarVideoStates(StrictSchema):
    idle: AvatarMediaUrl | None
    talk: AvatarMediaUrl | None
    wave: AvatarMediaUrl | None
    point_card: AvatarMediaUrl | None
    nod: AvatarMediaUrl | None
    cheer: AvatarMediaUrl | None
    shocked: AvatarMediaUrl | None
    listen: AvatarMediaUrl | None


class AvatarState(StrictSchema):
    avatar_type: AvatarType
    asset_id: AssetId | None
    model_url: AvatarMediaUrl | None
    real_driver: RealDriver | None
    video_states: AvatarVideoStates
    scale: Annotated[float, Field(ge=0.1, le=4.0)] = 1.0
    offset_x: Annotated[int, Field(ge=-1920, le=1920)] = 0
    offset_y: Annotated[int, Field(ge=-1080, le=1080)] = 0

    @model_validator(mode="after")
    def validate_avatar_relationships(self) -> Self:
        non_null_media = [
            value
            for value in (self.asset_id, self.model_url)
            if value is not None
        ]
        if self.avatar_type == "real_human":
            if len(non_null_media) != 1:
                raise ValueError(
                    "real_human 必须且只能提供 asset_id 或 model_url"
                )
            if self.real_driver is None:
                raise ValueError("real_human 必须提供 real_driver")
            has_image_model = (
                self.model_url is not None
                and urlsplit(self.model_url).path.lower().endswith(
                    (".png", ".jpg", ".jpeg", ".webp")
                )
            )
            if (
                self.real_driver == REALTIME_DRIVER
                and self.video_states.talk is None
                and self.asset_id is None
                and not has_image_model
            ):
                raise ValueError(
                    "realtime-video-canvas 缺少可用的真人媒体来源"
                )
        else:
            if self.real_driver is not None:
                raise ValueError("vrm/live2d 的 real_driver 必须为 null")
            if len(non_null_media) > 1:
                raise ValueError("asset_id 与 model_url 最多一个非空")

        if self.model_url is not None:
            model_path = urlsplit(self.model_url).path.lower()
            if self.avatar_type == "vrm" and not model_path.endswith(".vrm"):
                raise ValueError("vrm 的 model_url 必须以 .vrm 结尾")
            if (
                self.avatar_type == "live2d"
                and not model_path.endswith("model3.json")
            ):
                raise ValueError(
                    "live2d 的 model_url 必须以 model3.json 结尾"
                )
        return self


DEFAULT_AVATAR_STATE: dict[str, Any] = {
    "avatar_type": "real_human",
    "asset_id": None,
    "model_url": "http://127.0.0.1:8765/demo/real-ecommerce.webp",
    "real_driver": "realtime-video-canvas",
    "video_states": {
        "idle": None,
        "talk": None,
        "wave": None,
        "point_card": None,
        "nod": None,
        "cheer": None,
        "shocked": None,
        "listen": None,
    },
    "scale": 1.0,
    "offset_x": 0,
    "offset_y": 0,
}


AvatarConfig: TypeAlias = AvatarState


class ProductFields(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    price: Money
    original_price: Money
    coupon_text: Annotated[str, Field(max_length=64)]
    selling_points: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=80)]],
        Field(max_length=12),
    ]
    image_url: ProductImageUrl
    showcase_video_url: AvatarMediaUrlOrEmpty = ""
    usage_video_url: AvatarMediaUrlOrEmpty = ""
    is_active: bool
    slot_index: Annotated[int, Field(ge=0, le=99)]
    stock: Annotated[int, Field(ge=0)] | None = None


class Product(ProductFields):
    id: ProductId


class ProductCreateRequest(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    price: Money
    original_price: Money
    coupon_text: Annotated[str, Field(max_length=64)]
    selling_points: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=80)]],
        Field(max_length=12),
    ]
    image_url: ProductImageUrl
    showcase_video_url: AvatarMediaUrlOrEmpty = ""
    usage_video_url: AvatarMediaUrlOrEmpty = ""
    is_active: bool = True
    slot_index: Annotated[int, Field(ge=0, le=99)] | None = None
    stock: Annotated[int, Field(ge=0)] | None = None


class ProductUpdateRequest(ProductFields):
    """Complete product replacement payload without the path ID."""

    showcase_video_url: AvatarMediaUrlOrEmpty | None = None
    usage_video_url: AvatarMediaUrlOrEmpty | None = None


class KnowledgeEntry(StrictSchema):
    id: Annotated[str, Field(min_length=1, max_length=64)]
    title: Annotated[str, Field(min_length=1, max_length=80)]
    category: KnowledgeCategory = "general"
    keywords: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=32)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(default_factory=list)
    content: Annotated[str, Field(min_length=1, max_length=1500)]
    enabled: bool = True
    created_at_ms: TimestampMs
    updated_at_ms: TimestampMs


class KnowledgeCreateRequest(StrictSchema):
    title: Annotated[str, Field(min_length=1, max_length=80)]
    category: KnowledgeCategory = "general"
    keywords: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=32)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(default_factory=list)
    content: Annotated[str, Field(min_length=1, max_length=1500)]
    enabled: bool = True


class KnowledgeUpdateRequest(StrictSchema):
    title: Annotated[str, Field(min_length=1, max_length=80)] | None = None
    category: KnowledgeCategory | None = None
    keywords: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=32)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None
    content: Annotated[str, Field(min_length=1, max_length=1500)] | None = None
    enabled: bool | None = None


class TalentClip(StrictSchema):
    id: str
    name: Annotated[str, Field(min_length=1, max_length=80)]
    category: TalentCategory
    video_url: AvatarMediaUrlOrEmpty = ""
    bgm_url: AvatarMediaUrlOrEmpty = ""
    duration_sec: Annotated[float, Field(ge=1, le=180)] | None = None
    livetalking_audiotype: Annotated[int, Field(ge=0, le=99)] | None = None
    trigger_keywords: list[Annotated[str, Field(min_length=1, max_length=32)]] = Field(default_factory=list)
    trigger_on_gift: bool = False
    min_gift_value: Annotated[float, Field(ge=0)] = 0
    enabled: bool = True
    created_at_ms: TimestampMs
    updated_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_media_source(self) -> Self:
        if not self.video_url.strip() and self.livetalking_audiotype is None:
            raise ValueError("本地视频地址与 LiveTalking 动作编号至少填写一项")
        return self


class TalentCreateRequest(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=80)]
    category: TalentCategory
    video_url: AvatarMediaUrlOrEmpty = ""
    bgm_url: AvatarMediaUrlOrEmpty = ""
    duration_sec: Annotated[float, Field(ge=1, le=180)] | None = None
    livetalking_audiotype: Annotated[int, Field(ge=0, le=99)] | None = None
    trigger_keywords: list[Annotated[str, Field(min_length=1, max_length=32)]] = Field(default_factory=list)
    trigger_on_gift: bool = False
    min_gift_value: Annotated[float, Field(ge=0)] = 0
    enabled: bool = True

    @model_validator(mode="after")
    def validate_media_source(self) -> Self:
        if not self.video_url.strip() and self.livetalking_audiotype is None:
            raise ValueError("本地视频地址与 LiveTalking 动作编号至少填写一项")
        return self


class TalentUpdateRequest(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=80)] | None = None
    category: TalentCategory | None = None
    video_url: AvatarMediaUrlOrEmpty | None = None
    bgm_url: AvatarMediaUrlOrEmpty | None = None
    duration_sec: Annotated[float, Field(ge=1, le=180)] | None = None
    livetalking_audiotype: Annotated[int, Field(ge=0, le=99)] | None = None
    trigger_keywords: list[Annotated[str, Field(min_length=1, max_length=32)]] | None = None
    trigger_on_gift: bool | None = None
    min_gift_value: Annotated[float, Field(ge=0)] | None = None
    enabled: bool | None = None


class TalentPerformRequest(StrictSchema):
    video_url: AvatarMediaUrl | None = None
    bgm_url: AvatarMediaUrlOrEmpty = ""
    title: Annotated[str, Field(max_length=80)] = ""
    category: TalentCategory = "showcase"
    loop: bool = False
    duration_sec: Annotated[float, Field(ge=1, le=180)] | None = None


class StageClipPayload(StrictSchema):
    clip_id: str | None = None
    active: bool
    title: str = ""
    category: TalentCategory | None = None
    video_url: AvatarMediaUrl | None = None
    bgm_url: AvatarMediaUrlOrEmpty = ""
    loop: bool = False
    duration_sec: float | None = None


class Beat(StrictSchema):
    beat_id: BeatId
    text: Annotated[str, Field(min_length=1, max_length=1000)]
    emotion: Emotion
    motion: Motion
    ui: UI
    pause_ms: Annotated[int, Field(ge=0, le=10000)] = 0


class VoteOption(StrictSchema):
    option_id: OptionId
    label: Annotated[str, Field(min_length=1, max_length=40)]
    next_chapter_id: ChapterReference


StoryNode: TypeAlias = Beat
StoryChoice: TypeAlias = VoteOption


class VoteConfig(StrictSchema):
    enabled: bool
    timer_sec: Annotated[int, Field(ge=5, le=120)]
    prompt: Annotated[str, Field(max_length=200)]
    options: list[VoteOption]

    @model_validator(mode="after")
    def validate_vote_options(self) -> Self:
        expected_minimum = 2 if self.enabled else 0
        expected_maximum = 4 if self.enabled else 0
        if not expected_minimum <= len(self.options) <= expected_maximum:
            if self.enabled:
                raise ValueError("启用投票时 options 必须为 2 到 4 项")
            raise ValueError("关闭投票时 options 必须为空")
        option_ids = [option.option_id for option in self.options]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("option_id 在本章节内必须唯一")
        return self


class Chapter(StrictSchema):
    chapter_id: ChapterId
    title: Annotated[str, Field(min_length=1, max_length=120)]
    script: Annotated[str, Field(max_length=20000)]
    beats: Annotated[list[Beat], Field(max_length=200)]
    bgm_url: AvatarMediaUrlOrEmpty
    bgm_ducking_db: Annotated[float, Field(ge=-40, le=0)] = -12
    vote: VoteConfig


def _validate_story_relationships(story: StoryContent) -> None:
    chapter_ids = [chapter.chapter_id for chapter in story.chapters]
    if len(chapter_ids) != len(set(chapter_ids)):
        raise ValueError("chapter_id 在故事内必须唯一")
    if story.entry_chapter_id not in chapter_ids:
        raise ValueError("entry_chapter_id 必须存在于 chapters")

    beat_ids: list[BeatId] = []
    known_chapter_ids = set(chapter_ids)
    for chapter in story.chapters:
        beat_ids.extend(beat.beat_id for beat in chapter.beats)
        if not chapter.script.strip() and not chapter.beats:
            raise ValueError(
                f"章节 {chapter.chapter_id} 的 script 与 beats 至少一个非空"
            )
        for option in chapter.vote.options:
            if (
                option.next_chapter_id
                and option.next_chapter_id not in known_chapter_ids
            ):
                raise ValueError(
                    f"选项 {option.option_id} 的 next_chapter_id 不存在"
                )
    if len(beat_ids) != len(set(beat_ids)):
        raise ValueError("beat_id 在故事内必须唯一")


class StoryContent(StrictSchema):
    title: Annotated[str, Field(min_length=1, max_length=120)]
    synopsis: Annotated[str, Field(max_length=500)]
    is_active: bool
    entry_chapter_id: ChapterId
    chapters: Annotated[
        list[Chapter],
        Field(min_length=1, max_length=50),
    ]

    @model_validator(mode="after")
    def validate_story_content(self) -> Self:
        _validate_story_relationships(self)
        return self


class StoryCreateRequest(StoryContent):
    is_active: bool = False


class StoryUpdateRequest(StoryContent):
    """Complete story replacement payload without server-owned fields."""


class Story(StoryContent):
    id: StoryId
    created_at_ms: TimestampMs
    updated_at_ms: TimestampMs


class ScreenCaptureConfig(StrictSchema):
    enabled: bool = False
    fps: Annotated[float, Field(ge=0.1, le=5.0)] = 0.5
    diff_threshold: Annotated[float, Field(ge=0.0, le=1.0)] = 0.08
    monitor_index: Annotated[int, Field(ge=0, le=15)] = 0
    capture_source: CaptureSource = "electron_desktop"
    max_width: Annotated[int, Field(ge=320, le=1920)] = 960


class ScreenCaptureConfigUpdate(StrictSchema):
    enabled: bool
    fps: Annotated[float, Field(ge=0.1, le=5.0)]
    diff_threshold: Annotated[float, Field(ge=0.0, le=1.0)]
    monitor_index: Annotated[int, Field(ge=0, le=15)]
    capture_source: CaptureSource
    max_width: Annotated[int, Field(ge=320, le=1920)]


class OperatorTakeover(StrictSchema):
    active: bool
    action: OperatorTakeoverStateAction
    since_ms: TimestampMs | None

    @model_validator(mode="after")
    def validate_takeover_state(self) -> Self:
        if self.active and self.since_ms is None:
            raise ValueError("接管激活时 since_ms 不得为空")
        if not self.active:
            if self.action != "none":
                raise ValueError("未接管时 action 必须为 none")
            if self.since_ms is not None:
                raise ValueError("未接管时 since_ms 必须为 null")
        return self


def _is_valid_llm_base_url(value: str) -> bool:
    if value == "":
        return True
    try:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").lower()
        parsed.port
    except ValueError:
        return False
    if not hostname:
        return False
    if parsed.scheme == "https":
        return True
    return parsed.scheme == "http" and hostname in {
        "127.0.0.1",
        "localhost",
        "::1",
    }


class LLMConfig(StrictSchema):
    base_url: Annotated[str, Field(max_length=500)] = ""
    model: Annotated[str, Field(max_length=120)] = ""
    api_key: Annotated[str, Field(max_length=512)] = ""
    temperature: Annotated[float, Field(ge=0.0, le=2.0)] = 0.7
    max_tokens: Annotated[int, Field(ge=1, le=8192)] = 1024
    timeout_sec: Annotated[int, Field(ge=5, le=120)] = 30

    @model_validator(mode="after")
    def validate_base_url(self) -> Self:
        if not _is_valid_llm_base_url(self.base_url):
            raise ValueError("llm.base_url 必须为空、HTTPS 或本机回环地址")
        return self


class TTSConfig(StrictSchema):
    app_id: Annotated[str, Field(max_length=64)] = ""
    access_token: Annotated[str, Field(max_length=512)] = ""
    resource_id: Annotated[str, Field(max_length=120)] = ""
    voice_type: Annotated[str, Field(max_length=120)] = ""
    cluster: Annotated[str, Field(max_length=64)] = ""
    sample_rate: TtsSampleRate = 24000
    speed_ratio: Annotated[float, Field(ge=0.5, le=2.0)] = 1.0
    loudness_ratio: Annotated[float, Field(ge=0.5, le=2.0)] = 1.0


class PersonaConfig(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=40)] = "PersonaCast"
    system_prompt: Annotated[
        str,
        Field(min_length=1, max_length=8000),
    ] = "你是一位专业、亲切、反应迅速的中文直播数字人。"
    welcome_text: Annotated[str, Field(max_length=500)] = (
        "家人们晚上好，欢迎来到直播间！"
    )
    language: PersonaLanguage = "zh-CN"


class OBSConfig(StrictSchema):
    transparent: bool = True
    width: Annotated[int, Field(ge=640, le=3840)] = 1920
    height: Annotated[int, Field(ge=360, le=2160)] = 1080
    fps: ObsFps = 60

    @model_validator(mode="before")
    @classmethod
    def ignore_readonly_stage_url(cls, data: object) -> object:
        if isinstance(data, Mapping) and "stage_url" in data:
            values = dict(data)
            values.pop("stage_url")
            return values
        return data

    @computed_field(return_type=str)
    @property
    def stage_url(self) -> str:
        suffix = "?transparent=1" if self.transparent else ""
        return f"http://127.0.0.1:8765/stage{suffix}"


class StageDecorConfig(StrictSchema):
    background_preset: StageBackgroundPreset = "studio_warm"
    background_url: AvatarMediaUrlOrEmpty = ""
    particle_effect: StageParticleEffect = "starlight"
    banner_enabled: bool = False
    banner_title: Annotated[str, Field(max_length=60)] = ""
    banner_subtitle: Annotated[str, Field(max_length=100)] = ""
    vignette_glow: bool = True


class StageDecorConfigPatch(StrictSchema):
    background_preset: StageBackgroundPreset | None = None
    background_url: AvatarMediaUrlOrEmpty | None = None
    particle_effect: StageParticleEffect | None = None
    banner_enabled: bool | None = None
    banner_title: Annotated[str, Field(max_length=60)] | None = None
    banner_subtitle: Annotated[str, Field(max_length=100)] | None = None
    vignette_glow: bool | None = None


class LiveEngineConfig(StrictSchema):
    enabled: bool = False
    provider: Literal["livetalking"] = "livetalking"
    base_url: Annotated[str, Field(max_length=500)] = "http://127.0.0.1:8010"
    push_audio: bool = True


class LiveEngineConfigPatch(StrictSchema):
    enabled: bool | None = None
    provider: Literal["livetalking"] | None = None
    base_url: Annotated[str, Field(max_length=500)] | None = None
    push_audio: bool | None = None


class AudioConfig(StrictSchema):
    output_device: Annotated[str, Field(min_length=1, max_length=200)] = (
        "default"
    )
    input_device: Annotated[str, Field(min_length=1, max_length=200)] = (
        "default"
    )
    monitor_gain_db: Annotated[float, Field(ge=-60, le=12)] = 0
    bgm_gain_db: Annotated[float, Field(ge=-60, le=0)] = -12


class DanmakuQuickRule(StrictSchema):
    id: Annotated[str, Field(min_length=1, max_length=64)]
    keywords: list[Annotated[str, Field(min_length=1, max_length=32)]] = Field(
        default_factory=list
    )
    reply_text: Annotated[str, Field(min_length=1, max_length=300)]
    talent_id: Annotated[str, Field(max_length=64)] | None = None
    enabled: bool = True


class LiveModeratorConfig(StrictSchema):
    welcome_enabled: bool = False
    welcome_cooldown_sec: Annotated[int, Field(ge=5, le=300)] = 20
    welcome_templates: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=120)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(
        default_factory=lambda: [
            "欢迎{user}来到直播间，想看哪款直接扣在公屏上哦！",
            "哈喽{user}，欢迎新来的朋友，点个关注不迷路！",
        ]
    )
    gift_thanks_enabled: bool = True
    gift_min_value: Annotated[float, Field(ge=0, le=100000)] = 0
    gift_templates: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=120)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(
        default_factory=lambda: [
            "超级感谢{user}送出的{gift}，祝老板发大财！",
            "谢谢{user}的{gift}支持，爱你哟！",
        ]
    )
    blocked_keywords: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=40)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(default_factory=list)
    blocked_users: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=64)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(default_factory=list)


class LiveModeratorConfigPatch(StrictSchema):
    welcome_enabled: bool | None = None
    welcome_cooldown_sec: Annotated[int, Field(ge=5, le=300)] | None = None
    welcome_templates: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=120)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None
    gift_thanks_enabled: bool | None = None
    gift_min_value: Annotated[float, Field(ge=0, le=100000)] | None = None
    gift_templates: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=120)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None
    blocked_keywords: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=40)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None
    blocked_users: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=64)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None


class Config(StrictSchema):
    llm: LLMConfig = Field(default_factory=LLMConfig)
    tts: TTSConfig = Field(default_factory=TTSConfig)
    persona: PersonaConfig = Field(default_factory=PersonaConfig)
    compliance_filter_enabled: bool = True
    obs: OBSConfig = Field(default_factory=OBSConfig)
    audio: AudioConfig = Field(default_factory=AudioConfig)
    stage_decor: StageDecorConfig = Field(default_factory=StageDecorConfig)
    live_engine: LiveEngineConfig = Field(default_factory=LiveEngineConfig)
    danmaku_rules: list[DanmakuQuickRule] = Field(default_factory=list)
    danmaku_ai_budget: Annotated[int, Field(ge=0, le=10000)] = 0
    live_moderator: LiveModeratorConfig = Field(default_factory=LiveModeratorConfig)
    custom_banned_words: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=40)]],
        BeforeValidator(_normalize_string_list),
    ] = Field(default_factory=list)


class LLMConfigPatch(StrictSchema):
    base_url: Annotated[str, Field(max_length=500)] | None = None
    model: Annotated[str, Field(max_length=120)] | None = None
    api_key: Annotated[str, Field(max_length=512)] | None = None
    temperature: Annotated[float, Field(ge=0.0, le=2.0)] | None = None
    max_tokens: Annotated[int, Field(ge=1, le=8192)] | None = None
    timeout_sec: Annotated[int, Field(ge=5, le=120)] | None = None

    @model_validator(mode="after")
    def validate_base_url(self) -> Self:
        if self.base_url is not None and not _is_valid_llm_base_url(self.base_url):
            raise ValueError("llm.base_url 必须为空、HTTPS 或本机回环地址")
        return self


class TTSConfigPatch(StrictSchema):
    app_id: Annotated[str, Field(max_length=64)] | None = None
    access_token: Annotated[str, Field(max_length=512)] | None = None
    resource_id: Annotated[str, Field(max_length=120)] | None = None
    voice_type: Annotated[str, Field(max_length=120)] | None = None
    cluster: Annotated[str, Field(max_length=64)] | None = None
    sample_rate: TtsSampleRate | None = None
    speed_ratio: Annotated[float, Field(ge=0.5, le=2.0)] | None = None
    loudness_ratio: Annotated[float, Field(ge=0.5, le=2.0)] | None = None


class PersonaConfigPatch(StrictSchema):
    name: Annotated[str, Field(min_length=1, max_length=40)] | None = None
    system_prompt: Annotated[
        str,
        Field(min_length=1, max_length=8000),
    ] | None = None
    welcome_text: Annotated[str, Field(max_length=500)] | None = None
    language: PersonaLanguage | None = None


class OBSConfigPatch(StrictSchema):
    stage_url: str | None = None
    transparent: bool | None = None
    width: Annotated[int, Field(ge=640, le=3840)] | None = None
    height: Annotated[int, Field(ge=360, le=2160)] | None = None
    fps: ObsFps | None = None


class AudioConfigPatch(StrictSchema):
    output_device: Annotated[str, Field(min_length=1, max_length=200)] | None = (
        None
    )
    input_device: Annotated[str, Field(min_length=1, max_length=200)] | None = (
        None
    )
    monitor_gain_db: Annotated[float, Field(ge=-60, le=12)] | None = None
    bgm_gain_db: Annotated[float, Field(ge=-60, le=0)] | None = None


class ConfigPatch(StrictSchema):
    llm: LLMConfigPatch | None = None
    tts: TTSConfigPatch | None = None
    persona: PersonaConfigPatch | None = None
    compliance_filter_enabled: bool | None = None
    obs: OBSConfigPatch | None = None
    audio: AudioConfigPatch | None = None
    stage_decor: StageDecorConfigPatch | None = None
    live_engine: LiveEngineConfigPatch | None = None
    danmaku_rules: list[DanmakuQuickRule] | None = None
    danmaku_ai_budget: Annotated[int, Field(ge=0, le=10000)] | None = None
    live_moderator: LiveModeratorConfigPatch | None = None
    custom_banned_words: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=40)]],
        BeforeValidator(_normalize_string_list),
    ] | None = None


class HealthData(StrictSchema):
    status: HealthStatus
    version: SemanticVersion
    contract_version: ContractVersion = CONTRACT_VERSION
    uptime_sec: Annotated[int, Field(ge=0)]
    session_active: bool
    ws_clients: Annotated[int, Field(ge=0)]
    tts_connected: bool
    llm_configured: bool


class HardwareRefreshQuery(StrictSchema):
    refresh: Literal[1] | None = None


class HardwareData(StrictSchema):
    hardware: HardwareProfile


class BroadcastAppInfo(StrictSchema):
    id: BroadcastAppId
    name: str
    platform: DanmakuPlatform
    installed: bool
    executable_path: str | None = None
    recommended_mode: Mode
    recommended_layout: StageLayout
    width: int
    height: int
    stage_url: str
    download_url: str
    capture_tip: str
    supports_obs_scene_export: bool = False


class BroadcastAppsData(StrictSchema):
    apps: list[BroadcastAppInfo]
    virtual_audio_detected: bool
    virtual_audio_device: str | None = None
    recommended_audio_tip: str


BroadcastAppsResponse: TypeAlias = ApiResponse[BroadcastAppsData]


class BroadcastPrepareRequest(StrictSchema):
    app_id: BroadcastAppId
    layout: StageLayout | None = None
    mode: Mode | None = None
    start_session: bool = True
    launch_app: bool = True


class BroadcastPrepareData(StrictSchema):
    app: BroadcastAppInfo
    layout: StageLayout
    stage_url: str
    session_started: bool
    session_active: bool
    app_launched: bool
    launch_note: str
    audio_tip: str
    first_time_steps: list[str]


BroadcastPrepareResponse: TypeAlias = ApiResponse[BroadcastPrepareData]


class BroadcastObsConnectRequest(StrictSchema):
    layout: StageLayout
    port: int = Field(default=4455, ge=1, le=65535, strict=True)
    password: str | None = Field(default=None, max_length=256, strict=True)


class BroadcastObsConnectData(StrictSchema):
    layout: StageLayout
    stage_url: str
    scene_name: str
    source_name: str
    program_scene_selected: bool


BroadcastObsConnectResponse: TypeAlias = ApiResponse[BroadcastObsConnectData]


class ConfigData(StrictSchema):
    config: Config


HealthResponse: TypeAlias = ApiResponse[HealthData]
HardwareResponse: TypeAlias = ApiResponse[HardwareData]
ConfigResponse: TypeAlias = ApiResponse[ConfigData]
ConfigUpdateRequest: TypeAlias = ConfigPatch
ConfigUpdateResponse: TypeAlias = ApiResponse[ConfigData]


ConfigTestTarget = Literal["llm", "tts", "all"]
TemplateSeedKind = Literal["ecommerce", "story", "all"]


class ConfigTestRequest(StrictSchema):
    target: ConfigTestTarget = "all"
    sample_text: Annotated[str, Field(min_length=1, max_length=500)] = (
        "你好，我是 PersonaCast，语音和模型链路已经就绪啦！"
    )
    llm: LLMConfigPatch | None = None
    tts: TTSConfigPatch | None = None


class ConfigModelsRequest(StrictSchema):
    base_url: Annotated[str, Field(max_length=500)] | None = None
    api_key: Annotated[str, Field(max_length=512)] | None = None

    @model_validator(mode="after")
    def validate_base_url(self) -> Self:
        if self.base_url is not None and not _is_valid_llm_base_url(self.base_url):
            raise ValueError("llm.base_url 必须为空、HTTPS 或本机回环地址")
        return self


class ConfigModelsData(StrictSchema):
    base_url: str
    models: list[str]
    count: Annotated[int, Field(ge=0)]


ConfigModelsResponse: TypeAlias = ApiResponse[ConfigModelsData]


class ConfigTestLLMData(StrictSchema):
    tested: bool
    ok: bool
    ttft_ms: Annotated[int, Field(ge=0)] | None
    preview: Annotated[str, Field(max_length=2000)] | None
    error: Annotated[str, Field(max_length=200)] | None


class ConfigTestTTSData(StrictSchema):
    tested: bool
    ok: bool
    ttfb_ms: Annotated[int, Field(ge=0)] | None
    sample_pcm_b64: Base64String | None
    sample_rate: TtsSampleRate = 24000
    duration_ms: Annotated[int, Field(ge=0)] | None
    error: Annotated[str, Field(max_length=200)] | None


class ConfigTestData(StrictSchema):
    llm: ConfigTestLLMData
    tts: ConfigTestTTSData


ConfigTestResponse: TypeAlias = ApiResponse[ConfigTestData]


class TTSVoiceOption(StrictSchema):
    label: str
    voice_type: str


class TTSResourceProbeItem(StrictSchema):
    resource_id: str
    label: str
    granted: bool
    reason: str | None = None
    recommended_voices: list[TTSVoiceOption] = Field(default_factory=list)


class ConfigTTSProbeRequest(StrictSchema):
    app_id: Annotated[str, Field(max_length=64)] | None = None
    access_token: Annotated[str, Field(max_length=512)] | None = None


class ConfigTTSProbeData(StrictSchema):
    granted: list[TTSResourceProbeItem]
    denied: list[TTSResourceProbeItem]
    suggested_resource_id: str | None = None
    suggested_voice_type: str | None = None


class LiveEngineProbeRequest(StrictSchema):
    base_url: Annotated[str, Field(max_length=500)] | None = None


class LiveEngineProbeData(StrictSchema):
    reachable: bool
    base_url: str
    latency_ms: int | None = None
    message: str


class LiveEngineOfferRequest(StrictSchema):
    sdp: str
    type: Literal["offer"] = "offer"
    base_url: Annotated[str, Field(max_length=500)] | None = None


class LiveEngineOfferData(StrictSchema):
    sdp: str
    type: str
    sessionid: int


class LiveEngineStatusData(StrictSchema):
    enabled: bool
    base_url: str
    push_audio: bool
    active_sessionid: int | None = None
    current_audiotype: Annotated[int, Field(ge=0, le=99)] = 0
    speaking: bool = False


class LiveEngineActionRequest(StrictSchema):
    audiotype: Annotated[int, Field(ge=0, le=99)]
    reinit: bool = True


class LiveEngineActionData(StrictSchema):
    applied: bool
    audiotype: Annotated[int, Field(ge=0, le=99)]
    sessionid: int | None = None
    message: str


ConfigTTSProbeResponse: TypeAlias = ApiResponse[ConfigTTSProbeData]


class ComplianceAuditRecord(StrictSchema):
    ts_ms: TimestampMs
    original_masked: str
    replaced: str
    matched_count: Annotated[int, Field(ge=0)]


class ComplianceAuditMetrics(StrictSchema):
    last_llm_ttft_ms: Annotated[int, Field(ge=0)] | None
    last_tts_ttfb_ms: Annotated[int, Field(ge=0)] | None
    viewer_count: Annotated[int, Field(ge=0)]


class ComplianceAuditData(StrictSchema):
    enabled: bool
    total_records: Annotated[int, Field(ge=0)]
    records: list[ComplianceAuditRecord]
    metrics: ComplianceAuditMetrics


AlertLevel = Literal["info", "warning", "critical"]


class AlertItem(StrictSchema):
    id: Annotated[str, Field(min_length=1, max_length=64)]
    level: AlertLevel
    source: Annotated[str, Field(min_length=1, max_length=40)]
    message: Annotated[str, Field(min_length=1, max_length=300)]
    ts_ms: TimestampMs


class ManualHandoffItem(StrictSchema):
    id: Annotated[str, Field(min_length=1, max_length=64)]
    user: Annotated[str, Field(min_length=1, max_length=128)]
    platform: Annotated[str, Field(min_length=1, max_length=32)]
    text: Annotated[str, Field(min_length=1, max_length=500)]
    reason: Annotated[str, Field(min_length=1, max_length=160)]
    created_at_ms: TimestampMs


class MonitorStatusData(StrictSchema):
    session_active: bool
    mode: Mode
    uptime_sec: Annotated[int, Field(ge=0)]
    stage_clients: Annotated[int, Field(ge=0)]
    console_clients: Annotated[int, Field(ge=0)]
    danmaku_connected: bool
    live_engine_enabled: bool
    live_engine_connected: bool
    llm_ttft_ms: Annotated[int, Field(ge=0)] | None = None
    tts_ttfb_ms: Annotated[int, Field(ge=0)] | None = None
    pending_handoffs: Annotated[int, Field(ge=0)]
    compliance_hits: Annotated[int, Field(ge=0)]
    alerts: list[AlertItem] = Field(default_factory=list)


class ReviewReport(StrictSchema):
    id: Annotated[str, Field(min_length=1, max_length=64)]
    session_id: str | None = None
    mode: Mode
    started_at_ms: TimestampMs
    ended_at_ms: TimestampMs
    duration_sec: Annotated[int, Field(ge=0)]
    total_danmaku: Annotated[int, Field(ge=0)]
    total_joins: Annotated[int, Field(ge=0)]
    welcomed_count: Annotated[int, Field(ge=0)]
    replied_count: Annotated[int, Field(ge=0)] = 0
    local_rule_hits: Annotated[int, Field(ge=0)]
    ai_reply_count: Annotated[int, Field(ge=0)]
    handoff_count: Annotated[int, Field(ge=0)]
    compliance_hits: Annotated[int, Field(ge=0)]
    top_products: list[str] = Field(default_factory=list)
    alerts_summary: list[AlertItem] = Field(default_factory=list)
    next_actions: list[str] = Field(default_factory=list)


ComplianceAuditResponse: TypeAlias = ApiResponse[ComplianceAuditData]


class TemplateSeedRequest(StrictSchema):
    kind: TemplateSeedKind = "all"


class TemplateSeedData(StrictSchema):
    products_added: Annotated[int, Field(ge=0)]
    stories_added: Annotated[int, Field(ge=0)]
    products: list[Product]
    stories: list[Story]


TemplateSeedResponse: TypeAlias = ApiResponse[TemplateSeedData]


class ViewerProfile(StrictSchema):
    user: Annotated[str, Field(min_length=1, max_length=128)]
    platform: Annotated[str, Field(min_length=1, max_length=32)]
    interactions: Annotated[int, Field(ge=0)]
    gift_count: Annotated[int, Field(ge=0)]
    total_gift_value: Annotated[float, Field(ge=0)]
    recent_messages: list[Annotated[str, Field(max_length=500)]] = Field(
        max_length=5
    )
    tags: list[Annotated[str, Field(min_length=1, max_length=64)]]
    first_seen_ms: TimestampMs
    last_seen_ms: TimestampMs


class ViewersData(StrictSchema):
    viewers: list[ViewerProfile]
    total: Annotated[int, Field(ge=0)]


class ViewerDeleteData(StrictSchema):
    user: Annotated[str, Field(min_length=1, max_length=128)]
    deleted: bool


ViewersResponse: TypeAlias = ApiResponse[ViewersData]
ViewerDeleteResponse: TypeAlias = ApiResponse[ViewerDeleteData]


class SessionStartRequest(StrictSchema):
    mode: Mode | None = None


class SessionChatRequest(StrictSchema):
    text: Annotated[str, Field(min_length=1, max_length=500)]
    user: Annotated[str, Field(min_length=1, max_length=64)] = "主播测试"
    interrupt: bool = True


class SessionStartData(StrictSchema):
    session_id: SessionId
    mode: Mode
    started_at_ms: TimestampMs
    tts_connected: bool
    llm_configured: bool


class SessionStopRequest(StrictSchema):
    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        validate_assignment=True,
    )


class SessionStopData(StrictSchema):
    session_id: SessionId | None
    stopped: bool
    stopped_at_ms: TimestampMs | None

    @model_validator(mode="after")
    def validate_stop_state(self) -> Self:
        values_present = (
            self.session_id is not None,
            self.stopped,
            self.stopped_at_ms is not None,
        )
        if len(set(values_present)) != 1:
            raise ValueError(
                "session_id、stopped、stopped_at_ms 必须同时有值或同时为空"
            )
        return self


class SessionChatData(StrictSchema):
    mode: Mode
    user_text: str
    spoken_text: str
    history_turns: Annotated[int, Field(ge=0)]


class SessionHistoryMessage(StrictSchema):
    role: Literal["user", "assistant"]
    content: str


class SessionHistoryData(StrictSchema):
    mode: Mode
    max_turns: Annotated[int, Field(ge=1)]
    messages: list[SessionHistoryMessage]


class SessionHistoryClearData(StrictSchema):
    mode: Mode | None
    cleared_count: Annotated[int, Field(ge=0)]


class ModeUpdateRequest(StrictSchema):
    mode: Mode


class ModeUpdateData(StrictSchema):
    mode: Mode


class AvatarData(StrictSchema):
    avatar: AvatarState


class ProductListData(StrictSchema):
    products: list[Product]

    @model_validator(mode="after")
    def validate_sort_order(self) -> Self:
        expected = sorted(
            self.products,
            key=lambda product: (product.slot_index, product.id),
        )
        if self.products != expected:
            raise ValueError("products 必须按 slot_index、id 升序排列")
        return self


class ProductData(StrictSchema):
    product: Product


class ProductSelectData(StrictSchema):
    product: Product
    active_product_id: ProductId
    current_slot_index: Annotated[int, Field(ge=0)]


class ProductDeleteData(StrictSchema):
    deleted_id: ProductId


SessionStartResponse: TypeAlias = ApiResponse[SessionStartData]
SessionStopResponse: TypeAlias = ApiResponse[SessionStopData]
SessionChatResponse: TypeAlias = ApiResponse[SessionChatData]
SessionHistoryResponse: TypeAlias = ApiResponse[SessionHistoryData]
SessionHistoryClearResponse: TypeAlias = ApiResponse[SessionHistoryClearData]
ModeUpdateResponse: TypeAlias = ApiResponse[ModeUpdateData]
AvatarUpdateRequest: TypeAlias = AvatarState
AvatarUpdateResponse: TypeAlias = ApiResponse[AvatarData]
ProductListResponse: TypeAlias = ApiResponse[ProductListData]
ProductCreateResponse: TypeAlias = ApiResponse[ProductData]
ProductUpdateResponse: TypeAlias = ApiResponse[ProductData]
ProductSelectResponse: TypeAlias = ApiResponse[ProductSelectData]
ProductDeleteResponse: TypeAlias = ApiResponse[ProductDeleteData]


class StoryListData(StrictSchema):
    stories: list[Story]

    @model_validator(mode="after")
    def validate_sort_order(self) -> Self:
        timestamps = [story.updated_at_ms for story in self.stories]
        if timestamps != sorted(timestamps, reverse=True):
            raise ValueError("stories 必须按 updated_at_ms 降序排列")
        return self


class StoryData(StrictSchema):
    story: Story


class StoryDeleteData(StrictSchema):
    deleted_id: StoryId


class StoryVoteRequest(StrictSchema):
    option_id: OptionId
    voter_id: Annotated[str, Field(min_length=1, max_length=64)] | None = None
    source: VoteSource = "api"


class StoryVoteCount(StrictSchema):
    option_id: OptionId
    votes: Annotated[int, Field(ge=0)]


class StoryVoteData(StrictSchema):
    story_id: StoryId
    chapter_id: ChapterId
    option_id: OptionId
    accepted: bool
    votes: Annotated[
        list[StoryVoteCount],
        Field(min_length=2, max_length=4),
    ]
    remaining_sec: Annotated[int, Field(ge=0)]

    @model_validator(mode="after")
    def validate_vote_counts(self) -> Self:
        option_ids = [item.option_id for item in self.votes]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("投票票数项 ID 不得重复")
        if self.option_id not in option_ids:
            raise ValueError("option_id 必须存在于 votes")
        return self


StoryListResponse: TypeAlias = ApiResponse[StoryListData]
StoryCreateResponse: TypeAlias = ApiResponse[StoryData]
StoryUpdateResponse: TypeAlias = ApiResponse[StoryData]
StoryDeleteResponse: TypeAlias = ApiResponse[StoryDeleteData]
StoryVoteResponse: TypeAlias = ApiResponse[StoryVoteData]


class DanmakuInjectRequest(StrictSchema):
    platform: DanmakuPlatform = "mock"
    user: Annotated[str, Field(min_length=1, max_length=64)]
    text: Annotated[str, Field(min_length=1, max_length=500)]
    event_type: DanmakuEventType
    priority: DanmakuPriority = "P1"
    gift_name: Annotated[str, Field(max_length=64)] | None = None
    gift_value: Annotated[float, Field(ge=0)] | None = None
    product_name: Annotated[str, Field(max_length=120)] | None = None

    @model_validator(mode="before")
    @classmethod
    def apply_default_priority(cls, data: object) -> object:
        if not isinstance(data, Mapping) or "priority" in data:
            return data
        values = dict(data)
        event_type = values.get("event_type")
        if event_type in {"gift", "superchat", "order"}:
            values["priority"] = "P0"
        elif event_type in {"join", "like"}:
            values["priority"] = "P2"
        else:
            values["priority"] = "P1"
        return values


class DanmakuWebhookEvent(StrictSchema):
    user: Annotated[
        str,
        Field(
            min_length=1,
            max_length=64,
            validation_alias=AliasChoices("user", "nickname"),
        ),
    ]
    text: Annotated[
        str,
        Field(
            min_length=1,
            max_length=500,
            validation_alias=AliasChoices("text", "content", "comment"),
        ),
    ]
    event_type: DanmakuEventType = Field(
        default="chat",
        validation_alias=AliasChoices("event_type", "type"),
    )
    priority: DanmakuPriority | None = None
    gift_name: Annotated[str, Field(max_length=64)] | None = None
    gift_value: Annotated[float, Field(ge=0)] | None = None
    product_name: Annotated[str, Field(max_length=120)] | None = None
    room_id: Annotated[str, Field(max_length=64)] | None = None


class DanmakuWebhookBatchRequest(StrictSchema):
    events: Annotated[list[DanmakuWebhookEvent], Field(max_length=50)]


class DanmakuWebhookData(StrictSchema):
    platform: DanmakuPlatform
    accepted: Annotated[int, Field(ge=0)]
    dropped: Annotated[int, Field(ge=0)]
    danmaku_ids: list[DanmakuId]

    @model_validator(mode="after")
    def validate_result_counts(self) -> Self:
        if self.accepted + self.dropped != len(self.danmaku_ids):
            raise ValueError("accepted 与 dropped 必须等于 danmaku_ids 长度")
        return self


DanmakuWebhookResponse: TypeAlias = ApiResponse[DanmakuWebhookData]


class DanmakuInjectData(StrictSchema):
    danmaku_id: DanmakuId
    priority: DanmakuPriority
    queued: bool
    dropped: bool
    drop_reason: DanmakuDropReason | None

    @model_validator(mode="after")
    def validate_queue_state(self) -> Self:
        if self.queued == self.dropped:
            raise ValueError("queued 与 dropped 必须一真一假")
        if self.dropped and self.drop_reason is None:
            raise ValueError("dropped=true 时必须提供 drop_reason")
        if not self.dropped and self.drop_reason is not None:
            raise ValueError("dropped=false 时 drop_reason 必须为 null")
        return self


class DanmakuStatsData(StrictSchema):
    total_danmaku: int
    total_joins: int
    welcomed_count: int
    replied_count: int
    local_rule_hits: int
    ai_reply_count: int
    ai_budget: int


DanmakuInjectResponse: TypeAlias = ApiResponse[DanmakuInjectData]


class OperatorTakeoverRequest(StrictSchema):
    action: OperatorTakeoverAction
    text: Annotated[str, Field(min_length=1, max_length=1000)] | None = None
    emotion: Emotion | None = None
    motion: Motion | None = None
    ui: UI | None = None
    interrupt: bool | None = None

    @model_validator(mode="before")
    @classmethod
    def apply_speak_text_defaults(cls, data: object) -> object:
        if not isinstance(data, Mapping):
            return data
        values = dict(data)
        if values.get("action") == "speak_text":
            values.setdefault("emotion", "neutral")
            values.setdefault("motion", "talk")
            values.setdefault("ui", "none")
        if (
            values.get("action") in {"speak_text", "mic_start"}
            and "interrupt" not in values
        ):
            values["interrupt"] = True
        return values

    @model_validator(mode="after")
    def validate_action_fields(self) -> Self:
        if self.action == "speak_text":
            if self.text is None:
                raise ValueError("speak_text 必须提供 text")
        elif self.text is not None:
            raise ValueError("非 speak_text 动作的 text 必须省略或为 null")

        if self.action != "speak_text" and any(
            value is not None
            for value in (self.emotion, self.motion, self.ui)
        ):
            raise ValueError(
                "非 speak_text 动作的 emotion、motion、ui 必须省略或为 null"
            )

        if self.action in {"speak_text", "mic_start"}:
            if self.interrupt is None:
                raise ValueError(
                    "speak_text 与 mic_start 的 interrupt 必须为布尔值"
                )
        elif self.interrupt is not None:
            raise ValueError(
                "mic_stop 与 release 不得提供 interrupt"
            )
        return self


class OperatorTakeoverData(StrictSchema):
    operator_takeover: OperatorTakeover
    utterance_id: UtteranceId | None

    @model_validator(mode="after")
    def validate_utterance_id(self) -> Self:
        if (
            self.operator_takeover.action == "speak_text"
            and self.utterance_id is None
        ):
            raise ValueError("speak_text 响应必须包含 utterance_id")
        if (
            self.operator_takeover.action != "speak_text"
            and self.utterance_id is not None
        ):
            raise ValueError("非 speak_text 响应不得包含 utterance_id")
        return self


OperatorTakeoverResponse: TypeAlias = ApiResponse[OperatorTakeoverData]


class OperatorInterruptRequest(StrictSchema):
    reason: Annotated[str, Field(min_length=1, max_length=120)] = (
        "operator_manual"
    )
    play_filler: bool = True


class OperatorInterruptData(StrictSchema):
    interrupted_utterance_id: UtteranceId | None
    clear_audio_queue: bool


OperatorInterruptResponse: TypeAlias = ApiResponse[OperatorInterruptData]


class DanmakuConnectRequest(StrictSchema):
    platform: DanmakuPlatform
    room_id: Annotated[str, Field(min_length=1, max_length=64)]
    cookie: Annotated[str, Field(max_length=8192)] | None = None
    bridge_ws_url: Annotated[str, Field(max_length=512)] | None = None

    @model_validator(mode="after")
    def normalize_bridge_ws_url(self) -> Self:
        if self.bridge_ws_url is None:
            return self
        value = self.bridge_ws_url.strip()
        if not value:
            object.__setattr__(self, "bridge_ws_url", None)
            return self
        if any(character.isspace() for character in value):
            raise ValueError("bridge_ws_url 不得包含空白字符")
        try:
            parsed = urlsplit(value)
            _ = parsed.port
        except ValueError as exc:
            raise ValueError(
                "bridge_ws_url 必须是有效的 WebSocket 地址"
            ) from exc
        if parsed.scheme not in {"ws", "wss"} or not parsed.hostname:
            raise ValueError(
                "bridge_ws_url 必须使用 ws:// 或 wss:// 并包含主机名"
            )
        object.__setattr__(self, "bridge_ws_url", value)
        return self


class DanmakuConnection(StrictSchema):
    platform: DanmakuPlatform
    room_id: Annotated[str, Field(min_length=1, max_length=64)]
    connected: bool
    connected_at_ms: TimestampMs


class DanmakuConnectData(StrictSchema):
    connection: DanmakuConnection


class DanmakuDisconnectQuery(StrictSchema):
    platform: DanmakuPlatform
    room_id: Annotated[str, Field(min_length=1, max_length=64)] | None = None


class DanmakuDisconnectData(StrictSchema):
    platform: DanmakuPlatform
    room_id: Annotated[str, Field(min_length=1, max_length=64)] | None
    disconnected: bool


DanmakuConnectResponse: TypeAlias = ApiResponse[DanmakuConnectData]
DanmakuDisconnectResponse: TypeAlias = ApiResponse[DanmakuDisconnectData]


class PlatformMetadata(StrictSchema):
    platform: DanmakuPlatform
    display_name: str
    category: PlatformCategory
    recommended_layout: PlatformLayout
    resolution: str
    stream_method: str
    compliance_level: PlatformComplianceLevel
    compliance_note: str
    ai_badge_recommended: bool
    supports_native_ws: bool
    supports_bridge_ws: bool
    supports_browser_bridge: bool
    console_url: str
    webhook_url: str
    connected: bool
    connection_state: str | None
    room_id: str | None
    adapter: str | None
    bridge_ws_url: str | None
    reconnect_count: Annotated[int, Field(ge=0)]
    last_error: str | None


class DanmakuPlatformsData(StrictSchema):
    platforms: list[PlatformMetadata]
    active_count: Annotated[int, Field(ge=0)]


class DanmakuBridgeScriptData(StrictSchema):
    platform: DanmakuPlatform
    display_name: str
    filename: str
    console_url: str
    webhook_url: str
    script: str


DanmakuPlatformsResponse: TypeAlias = ApiResponse[DanmakuPlatformsData]
DanmakuBridgeScriptResponse: TypeAlias = ApiResponse[DanmakuBridgeScriptData]


class ScreenCaptureConfigData(StrictSchema):
    screen_capture_config: ScreenCaptureConfig


ScreenCaptureConfigUpdateResponse: TypeAlias = ApiResponse[
    ScreenCaptureConfigData
]


class AssetUploadForm(StrictSchema):
    file: bytes
    category: AssetCategory


class AssetUploadData(StrictSchema):
    asset_id: AssetId
    category: AssetCategory
    filename: Annotated[str, Field(min_length=1)]
    url: AvatarMediaUrl
    size_bytes: ByteCount


AssetUploadResponse: TypeAlias = ApiResponse[AssetUploadData]


class StoryVoteOptionState(StrictSchema):
    id: OptionId
    label: Annotated[str, Field(min_length=1, max_length=40)]
    votes: Annotated[int, Field(ge=0)]


class StoryState(StrictSchema):
    story_id: StoryId
    chapter_id: ChapterId
    voting_active: bool
    remaining_sec: Annotated[int, Field(ge=0)]
    options: list[StoryVoteOptionState]
    winner_option_id: OptionId | None

    @model_validator(mode="after")
    def validate_vote_state(self) -> Self:
        if not self.voting_active and self.remaining_sec != 0:
            raise ValueError("投票关闭时 remaining_sec 必须为 0")
        option_ids = [option.id for option in self.options]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("投票选项 ID 不得重复")
        if (
            self.winner_option_id is not None
            and self.winner_option_id not in option_ids
        ):
            raise ValueError("winner_option_id 必须存在于 options")
        if self.voting_active and self.winner_option_id is not None:
            raise ValueError("投票结束前 winner_option_id 必须为 null")
        return self


class StateSnapshotPayload(StrictSchema):
    session_active: bool
    started_at_ms: TimestampMs | None
    mode: Mode
    avatar: AvatarState
    active_product: Product | None
    current_slot_index: Annotated[int, Field(ge=0)]
    active_stage_clip: StageClipPayload | None
    story_state: StoryState | None
    danmaku_connected: bool
    screen_capture_config: ScreenCaptureConfig
    hardware: HardwareProfile
    operator_takeover: OperatorTakeover


class HighlightPriceUIData(StrictSchema):
    product_id: ProductId
    price: Money
    original_price: Money
    coupon_text: Annotated[str, Field(max_length=64)]


class ShowCouponUIData(StrictSchema):
    coupon_text: Annotated[str, Field(max_length=64)]


class FlashAlertUIData(StrictSchema):
    text: Annotated[str, Field(min_length=1)]
    level: FlashAlertLevel


class VoteStartOptionUIData(StrictSchema):
    id: OptionId
    label: Annotated[str, Field(min_length=1, max_length=40)]


class VoteStartUIData(StrictSchema):
    story_id: StoryId
    chapter_id: ChapterId
    timer_sec: Annotated[int, Field(ge=5, le=120)]
    options: Annotated[
        list[VoteStartOptionUIData],
        Field(min_length=2, max_length=4),
    ]

    @model_validator(mode="after")
    def validate_option_ids(self) -> Self:
        option_ids = [option.id for option in self.options]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("投票选项 ID 不得重复")
        return self


class VoteEndCountUIData(StrictSchema):
    id: OptionId
    votes: Annotated[int, Field(ge=0)]


class VoteEndUIData(StrictSchema):
    story_id: StoryId
    chapter_id: ChapterId
    winner_option_id: OptionId
    votes: list[VoteEndCountUIData]

    @model_validator(mode="after")
    def validate_vote_counts(self) -> Self:
        option_ids = [item.id for item in self.votes]
        if len(option_ids) != len(set(option_ids)):
            raise ValueError("投票票数项 ID 不得重复")
        if self.winner_option_id not in option_ids:
            raise ValueError("winner_option_id 必须存在于 votes")
        return self


UIData: TypeAlias = (
    HighlightPriceUIData
    | ShowCouponUIData
    | FlashAlertUIData
    | VoteStartUIData
    | VoteEndUIData
)


class CtrlEventPayload(StrictSchema):
    utterance_id: UtteranceId
    emotion: Emotion
    motion: Motion
    ui: UI
    ui_data: UIData | None = None

    @model_validator(mode="after")
    def validate_ui_data(self) -> Self:
        expected_type: type[StrictSchema] | None = {
            "highlight_price": HighlightPriceUIData,
            "show_coupon": ShowCouponUIData,
            "flash_alert": FlashAlertUIData,
            "vote_start": VoteStartUIData,
            "vote_end": VoteEndUIData,
        }.get(self.ui)
        if expected_type is None:
            if self.ui_data is not None:
                raise ValueError("ui=none 时 ui_data 必须省略")
        elif not isinstance(self.ui_data, expected_type):
            raise ValueError("ui_data 与 ui 不匹配")
        return self


class SubtitleDeltaPayload(StrictSchema):
    utterance_id: UtteranceId
    seq: Annotated[int, Field(ge=1)]
    text_delta: str
    full_text: str
    is_final: bool
    speaker: Speaker


class WordTimestamp(StrictSchema):
    word: Annotated[str, Field(min_length=1)]
    start_ms: Annotated[int, Field(ge=0)]
    end_ms: Annotated[int, Field(ge=0)]

    @model_validator(mode="after")
    def validate_time_range(self) -> Self:
        if self.end_ms < self.start_ms:
            raise ValueError("end_ms 不得小于 start_ms")
        return self


class AudioChunkPayload(StrictSchema):
    utterance_id: UtteranceId
    seq: Annotated[int, Field(ge=0)]
    pcm_b64: Annotated[Base64String, Field(max_length=2560)]
    sample_rate: TtsSampleRate
    channels: AudioChannelCount
    timestamps: list[WordTimestamp]
    rms: Annotated[float, Field(ge=0.0, le=1.0)]
    viseme: Viseme
    is_final: bool

    @model_validator(mode="after")
    def validate_pcm(self) -> Self:
        decoded = base64.b64decode(self.pcm_b64, validate=True)
        if not decoded or len(decoded) % 2 != 0:
            raise ValueError("PCM 必须非空且字节长度偶数")
        if len(decoded) > 1920:
            raise ValueError("音频块不得超过 40ms")
        return self


class InterruptPayload(StrictSchema):
    utterance_id: UtteranceId | None
    reason: InterruptReason
    clear_audio_queue: Literal[True]
    filler_motion: FillerMotion


class DanmakuEventPayload(StrictSchema):
    id: DanmakuId
    platform: DanmakuPlatform
    user: Annotated[str, Field(min_length=1, max_length=64)]
    text: Annotated[str, Field(min_length=1, max_length=500)]
    event_type: DanmakuEventType
    priority: DanmakuPriority
    product_name: Annotated[str, Field(max_length=120)] | None = None
    gift_name: Annotated[str, Field(max_length=80)] | None = None
    gift_value: Annotated[float, Field(ge=0)] | None = None
    dropped: bool
    drop_reason: DanmakuDropReason | None
    created_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_drop_state(self) -> Self:
        if self.dropped and self.drop_reason is None:
            raise ValueError("dropped=true 时必须提供 drop_reason")
        if not self.dropped and self.drop_reason is not None:
            raise ValueError("dropped=false 时 drop_reason 必须为 null")
        return self


class ProductUpdatePayload(StrictSchema):
    products: list[Product]
    active_product_id: ProductId | None
    current_slot_index: Annotated[int, Field(ge=0, le=99)]
    highlight_price: bool
    show_coupon: bool

    @model_validator(mode="after")
    def validate_product_relationships(self) -> Self:
        ids = [product.id for product in self.products]
        slots = [product.slot_index for product in self.products]
        if len(ids) != len(set(ids)):
            raise ValueError("商品 ID 不得重复")
        if len(slots) != len(set(slots)):
            raise ValueError("slot_index 必须全局唯一")
        expected = sorted(
            self.products,
            key=lambda product: (product.slot_index, product.id),
        )
        if self.products != expected:
            raise ValueError("products 必须按 slot_index、id 升序排列")
        if self.active_product_id is not None:
            if self.active_product_id not in ids:
                raise ValueError("active_product_id 必须存在于 products")
        elif self.products and self.current_slot_index >= len(self.products):
            raise ValueError("current_slot_index 超出商品游标范围")
        return self


class StoryVoteUpdatePayload(StoryState):
    """WebSocket story vote state payload."""


def _optional_percentage(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("百分比必须是有限数值")
    return value


OptionalPercentage = Annotated[
    float,
    Field(ge=0.0, le=100.0),
    AfterValidator(_optional_percentage),
]


class HardwareTelemetryPayload(StrictSchema):
    cpu_percent: Annotated[float, Field(ge=0.0, le=100.0)]
    ram_percent: Annotated[float, Field(ge=0.0, le=100.0)]
    gpu_util_percent: OptionalPercentage | None = None
    vram_used_mb: Annotated[int, Field(ge=0)] | None = None
    active_real_driver: RealDriver
    tts_latency_ms: Annotated[int, Field(ge=0)] | None = None
    llm_ttft_ms: Annotated[int, Field(ge=0)] | None = None
    stage_fps: Annotated[float, Field(ge=0)] | None = None


def _validate_even_dimension(value: int, field_name: str) -> None:
    if value % 2 != 0:
        raise ValueError(f"{field_name} 必须为偶数")


class RealFramePayload(StrictSchema):
    utterance_id: UtteranceId
    frame_seq: Annotated[int, Field(ge=1)]
    mime: FrameMime
    frame_b64: Annotated[
        Base64String,
        Field(min_length=1, max_length=2 * 1024 * 1024),
    ]
    width: Annotated[int, Field(ge=2, le=1920)]
    height: Annotated[int, Field(ge=2, le=1080)]
    pts_ms: Annotated[int, Field(ge=0)]

    @model_validator(mode="after")
    def validate_geometry(self) -> Self:
        _validate_even_dimension(self.width, "width")
        _validate_even_dimension(self.height, "height")
        return self


class PongPayload(StrictSchema):
    client_ts: int
    server_ts: TimestampMs


class StateSnapshotMessage(StrictSchema):
    type: Literal["state_snapshot"]
    ts: TimestampMs
    payload: StateSnapshotPayload


class CtrlEventMessage(StrictSchema):
    type: Literal["ctrl_event"]
    ts: TimestampMs
    payload: CtrlEventPayload


class SubtitleDeltaMessage(StrictSchema):
    type: Literal["subtitle_delta"]
    ts: TimestampMs
    payload: SubtitleDeltaPayload


class AudioChunkMessage(StrictSchema):
    type: Literal["audio_chunk"]
    ts: TimestampMs
    payload: AudioChunkPayload


class InterruptMessage(StrictSchema):
    type: Literal["interrupt"]
    ts: TimestampMs
    payload: InterruptPayload


class DanmakuEventMessage(StrictSchema):
    type: Literal["danmaku_event"]
    ts: TimestampMs
    payload: DanmakuEventPayload


class ProductUpdateMessage(StrictSchema):
    type: Literal["product_update"]
    ts: TimestampMs
    payload: ProductUpdatePayload


class StoryVoteUpdateMessage(StrictSchema):
    type: Literal["story_vote_update"]
    ts: TimestampMs
    payload: StoryVoteUpdatePayload


class HardwareTelemetryMessage(StrictSchema):
    type: Literal["hardware_telemetry"]
    ts: TimestampMs
    payload: HardwareTelemetryPayload


class RealFrameMessage(StrictSchema):
    type: Literal["real_frame"]
    ts: TimestampMs
    payload: RealFramePayload


class StageClipEvent(StrictSchema):
    type: Literal["stage_clip"] = "stage_clip"
    ts: TimestampMs
    payload: StageClipPayload


class PongMessage(StrictSchema):
    type: Literal["pong"]
    ts: TimestampMs
    payload: PongPayload

    @model_validator(mode="after")
    def validate_server_timestamp(self) -> Self:
        if self.payload.server_ts != self.ts:
            raise ValueError("server_ts 必须与顶层 ts 相同")
        return self


class PingPayload(StrictSchema):
    client_ts: int


class RendererCapabilities(StrictSchema):
    webgl2: bool
    audio_context: bool


class ClientReadyPayload(StrictSchema):
    role: WebSocketRole
    transparent: bool
    renderer_capabilities: RendererCapabilities


class VoiceInputPcmPayload(StrictSchema):
    pcm_b64: Annotated[
        Base64String,
        Field(min_length=856, max_length=4268),
    ]
    sample_rate: VoiceInputSampleRate
    is_speech_end: bool
    source: VoiceInputSource

    @model_validator(mode="after")
    def validate_pcm_duration(self) -> Self:
        decoded = base64.b64decode(self.pcm_b64, validate=True)
        if not decoded or len(decoded) % 2 != 0:
            raise ValueError("PCM 必须非空且字节长度偶数")
        duration_ms = len(decoded) / 2 / self.sample_rate * 1000
        if not 20 <= duration_ms <= 100:
            raise ValueError("语音单块时长必须为 20ms 到 100ms")
        return self


class ManualInterruptPayload(StrictSchema):
    reason: Annotated[str, Field(min_length=1, max_length=120)]
    play_filler: bool


class ScreenFramePayload(StrictSchema):
    mime: FrameMime
    frame_b64: Annotated[
        Base64String,
        Field(min_length=1, max_length=2 * 1024 * 1024),
    ]
    width: Annotated[int, Field(ge=2, le=1920)]
    height: Annotated[int, Field(ge=2, le=1080)]
    diff_score: Annotated[float, Field(ge=0.0, le=1.0)]
    captured_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_geometry(self) -> Self:
        _validate_even_dimension(self.width, "width")
        _validate_even_dimension(self.height, "height")
        return self


class WebSocketPingMessage(StrictSchema):
    type: Literal["ping"]
    ts: TimestampMs
    payload: PingPayload


class WebSocketClientReadyMessage(StrictSchema):
    type: Literal["client_ready"]
    ts: TimestampMs
    payload: ClientReadyPayload


class WebSocketVoiceInputPcmMessage(StrictSchema):
    type: Literal["voice_input_pcm"]
    ts: TimestampMs
    payload: VoiceInputPcmPayload


class WebSocketManualInterruptMessage(StrictSchema):
    type: Literal["manual_interrupt"]
    ts: TimestampMs
    payload: ManualInterruptPayload


class WebSocketScreenFrameMessage(StrictSchema):
    type: Literal["screen_frame"]
    ts: TimestampMs
    payload: ScreenFramePayload


WebSocketServerMessage: TypeAlias = Annotated[
    StateSnapshotMessage
    | CtrlEventMessage
    | SubtitleDeltaMessage
    | AudioChunkMessage
    | InterruptMessage
    | DanmakuEventMessage
    | ProductUpdateMessage
    | StoryVoteUpdateMessage
    | HardwareTelemetryMessage
    | RealFrameMessage
    | StageClipEvent
    | PongMessage,
    Field(discriminator="type"),
]

WebSocketClientMessage: TypeAlias = Annotated[
    WebSocketPingMessage
    | WebSocketClientReadyMessage
    | WebSocketVoiceInputPcmMessage
    | WebSocketManualInterruptMessage
    | WebSocketScreenFrameMessage,
    Field(discriminator="type"),
]
