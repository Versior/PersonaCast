"""PersonaCast service package boundary."""

from __future__ import annotations

from importlib import import_module
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from backend.services.audio_pipeline import AudioPipeline
    from backend.services.asset_store import AssetStore
    from backend.services.compliance_filter import ComplianceFilter
    from backend.services.danmaku_hub import DanmakuHub
    from backend.services.hardware_detector import HardwareDetector
    from backend.services.real_avatar_engine import RealAvatarEngine
    from backend.services.screen_capture import ScreenCaptureService
    from backend.services.llm_client import LLMClient
    from backend.services.stage_hub import StageHub
    from backend.services.volcengine_tts import VolcengineTTS
    from backend.services.viewer_memory import ViewerMemory


_EXPORTS = {
    "VolcengineTTS": ("backend.services.volcengine_tts", "VolcengineTTS"),
    "LLMClient": ("backend.services.llm_client", "LLMClient"),
    "ComplianceFilter": (
        "backend.services.compliance_filter",
        "ComplianceFilter",
    ),
    "StageHub": ("backend.services.stage_hub", "StageHub"),
    "AudioPipeline": ("backend.services.audio_pipeline", "AudioPipeline"),
    "AssetStore": ("backend.services.asset_store", "AssetStore"),
    "DanmakuHub": ("backend.services.danmaku_hub", "DanmakuHub"),
    "HardwareDetector": ("backend.services.hardware_detector", "HardwareDetector"),
    "RealAvatarEngine": ("backend.services.real_avatar_engine", "RealAvatarEngine"),
    "ScreenCaptureService": ("backend.services.screen_capture", "ScreenCaptureService"),
    "ViewerMemory": ("backend.services.viewer_memory", "ViewerMemory"),
}

__all__ = list(_EXPORTS)


def __getattr__(name: str) -> object:
    target = _EXPORTS.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_name, attribute_name = target
    value = getattr(import_module(module_name), attribute_name)
    globals()[name] = value
    return value
