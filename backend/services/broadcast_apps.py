from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from uuid import uuid4

from backend.schemas import BroadcastAppId, DanmakuPlatform, Mode, StageLayout


@dataclass(frozen=True, slots=True)
class _BroadcastAppDefinition:
    id: BroadcastAppId
    name: str
    platform: DanmakuPlatform
    recommended_mode: Mode
    recommended_layout: StageLayout
    download_url: str
    capture_tip: str
    supports_obs_scene_export: bool = False
    macos_candidates: tuple[str, ...] = ()
    windows_candidates: tuple[tuple[str, str], ...] = ()


BROADCAST_APPS: tuple[_BroadcastAppDefinition, ...] = (
    _BroadcastAppDefinition(
        id="douyin_companion",
        name="抖音直播伴侣",
        platform="douyin",
        recommended_mode="ECOMMERCE",
        recommended_layout="portrait",
        download_url="https://streamingtool.douyin.com/",
        capture_tip="添加浏览器源或窗口采集，将舞台设为 1080×1920 并保留透明背景。",
        macos_candidates=(
            "/Applications/Douyin Webcast Mate.app",
            "~/Applications/Douyin Webcast Mate.app",
            "/Applications/抖音直播伴侣.app",
            "~/Applications/抖音直播伴侣.app",
        ),
        windows_candidates=(
            ("LOCALAPPDATA", "WebcastMate/webcast_mate.exe"),
            ("LOCALAPPDATA", "Bytedance/WebcastMate/webcast_mate.exe"),
            ("LOCALAPPDATA", "DouyinWebcastMate/webcast_mate.exe"),
            ("LOCALAPPDATA", "抖音直播伴侣/直播伴侣.exe"),
            ("ProgramFiles", "WebcastMate/webcast_mate.exe"),
            ("ProgramFiles", "DouyinWebcastMate/webcast_mate.exe"),
            ("ProgramFiles", "WebcastMate/直播伴侣.exe"),
            ("ProgramFiles(x86)", "WebcastMate/webcast_mate.exe"),
            ("ProgramFiles(x86)", "抖音直播伴侣/直播伴侣.exe"),
        ),
    ),
    _BroadcastAppDefinition(
        id="obs_studio",
        name="OBS Studio",
        platform="bilibili",
        recommended_mode="GAMING",
        recommended_layout="landscape",
        download_url="https://obsproject.com/",
        capture_tip=(
            "OBS WebSocket 配置的浏览器源分辨率不会改变 OBS 全局视频画布。"
            "竖屏直播请自行将 OBS 视频画布设为 1080×1920，否则画面可能裁切。"
        ),
        supports_obs_scene_export=True,
        macos_candidates=(
            "/Applications/OBS.app",
            "~/Applications/OBS.app",
        ),
        windows_candidates=(
            ("ProgramFiles", "obs-studio/bin/64bit/obs64.exe"),
            ("ProgramFiles(x86)", "obs-studio/bin/64bit/obs64.exe"),
            ("LOCALAPPDATA", "obs-studio/bin/64bit/obs64.exe"),
        ),
    ),
    _BroadcastAppDefinition(
        id="kuaishou_companion",
        name="快手直播伴侣",
        platform="kuaishou",
        recommended_mode="ECOMMERCE",
        recommended_layout="portrait",
        download_url="https://live.kuaishou.com/live-partner",
        capture_tip="添加浏览器源或窗口采集，使用 1080×1920 竖屏并保留透明背景。",
        macos_candidates=(
            "/Applications/KwaiLive.app",
            "~/Applications/KwaiLive.app",
            "/Applications/快手直播伴侣.app",
            "~/Applications/快手直播伴侣.app",
        ),
        windows_candidates=(
            ("LOCALAPPDATA", "KwaiLive/KwaiLive.exe"),
            ("LOCALAPPDATA", "KsLive/KsLive.exe"),
            ("LOCALAPPDATA", "快手直播伴侣/快手直播伴侣.exe"),
            ("ProgramFiles", "KwaiLive/KwaiLive.exe"),
            ("ProgramFiles", "KsLive/KsLive.exe"),
            ("ProgramFiles", "快手直播伴侣/快手直播伴侣.exe"),
            ("ProgramFiles(x86)", "KwaiLive/KwaiLive.exe"),
            ("ProgramFiles(x86)", "KsLive/KsLive.exe"),
            ("ProgramFiles(x86)", "快手直播伴侣/快手直播伴侣.exe"),
        ),
    ),
    _BroadcastAppDefinition(
        id="wechat_channels",
        name="微信视频号助手",
        platform="wechat_channels",
        recommended_mode="ECOMMERCE",
        recommended_layout="portrait",
        download_url="https://channels.weixin.qq.com/",
        capture_tip="打开透明舞台并通过窗口采集接入，画面使用 1080×1920 竖屏。",
        macos_candidates=(
            "/Applications/WeChat.app",
            "~/Applications/WeChat.app",
        ),
        windows_candidates=(
            ("ProgramFiles", "Tencent/WeChat/WeChat.exe"),
            ("ProgramFiles", "Tencent/Weixin/Weixin.exe"),
            ("ProgramFiles(x86)", "Tencent/WeChat/WeChat.exe"),
            ("ProgramFiles(x86)", "Tencent/Weixin/Weixin.exe"),
            ("LOCALAPPDATA", "Tencent/WeChat/WeChat.exe"),
            ("LOCALAPPDATA", "Tencent/Weixin/Weixin.exe"),
        ),
    ),
    _BroadcastAppDefinition(
        id="taobao_live",
        name="淘宝直播工作台",
        platform="taobao",
        recommended_mode="ECOMMERCE",
        recommended_layout="portrait",
        download_url="https://liveplatform.taobao.com/",
        capture_tip="在直播画面中添加舞台浏览器源或窗口采集，设置 1080×1920 竖屏。",
        macos_candidates=(
            "/Applications/TaobaoLive.app",
            "~/Applications/TaobaoLive.app",
            "/Applications/淘宝直播.app",
            "~/Applications/淘宝直播.app",
        ),
        windows_candidates=(
            ("LOCALAPPDATA", "TaobaoLive/TaobaoLive.exe"),
            ("LOCALAPPDATA", "淘宝直播/淘宝直播.exe"),
            ("LOCALAPPDATA", "TaobaoLiveAnchor/TaobaoLiveAnchor.exe"),
            ("ProgramFiles", "TaobaoLive/TaobaoLive.exe"),
            ("ProgramFiles", "淘宝直播/淘宝直播.exe"),
            ("ProgramFiles", "TaobaoLiveAnchor/TaobaoLiveAnchor.exe"),
            ("ProgramFiles(x86)", "TaobaoLive/TaobaoLive.exe"),
            ("ProgramFiles(x86)", "淘宝直播/淘宝直播.exe"),
            ("ProgramFiles(x86)", "TaobaoLiveAnchor/TaobaoLiveAnchor.exe"),
        ),
    ),
    _BroadcastAppDefinition(
        id="bilibili_livehime",
        name="哔哩哔哩直播姬",
        platform="bilibili",
        recommended_mode="GAMING",
        recommended_layout="landscape",
        download_url="https://live.bilibili.com/liveHime",
        capture_tip="添加浏览器源或舞台窗口采集，使用 1920×1080 横屏画面。",
        macos_candidates=(
            "/Applications/bilibili-livehime.app",
            "~/Applications/bilibili-livehime.app",
            "/Applications/哔哩哔哩直播姬.app",
            "~/Applications/哔哩哔哩直播姬.app",
        ),
        windows_candidates=(
            ("LOCALAPPDATA", "livehime/livehime.exe"),
            ("LOCALAPPDATA", "bilibili/livehime/livehime.exe"),
            ("LOCALAPPDATA", "哔哩哔哩直播姬/livehime.exe"),
            ("ProgramFiles", "livehime/livehime.exe"),
            ("ProgramFiles", "bilibili/livehime/livehime.exe"),
            ("ProgramFiles", "哔哩哔哩直播姬/livehime.exe"),
            ("ProgramFiles(x86)", "livehime/livehime.exe"),
            ("ProgramFiles(x86)", "bilibili/livehime/livehime.exe"),
            ("ProgramFiles(x86)", "哔哩哔哩直播姬/livehime.exe"),
        ),
    ),
)

_MACOS_AUDIO_KEYWORDS = (
    "blackhole",
    "loopback",
    "vb-cable",
    "vbcable",
    "soundflower",
    "background music",
)
_WINDOWS_AUDIO_PATHS: tuple[tuple[str, str, str], ...] = (
    ("ProgramFiles", "VB/CABLE/vbaudio_cable64_win7.sys", "VB-Cable"),
    ("ProgramFiles(x86)", "VB/CABLE/vbaudio_cable64_win7.sys", "VB-Cable"),
    ("ProgramFiles", "VB/CABLE", "VB-Cable"),
    ("ProgramFiles(x86)", "VB/CABLE", "VB-Cable"),
    ("ProgramFiles", "VB/Voicemeeter/Voicemeeter.exe", "Voicemeeter"),
    ("ProgramFiles(x86)", "VB/Voicemeeter/Voicemeeter.exe", "Voicemeeter"),
    ("LOCALAPPDATA", "VB/CABLE/vbaudio_cable64_win7.sys", "VB-Cable"),
    ("WINDIR", "System32/drivers/vbaudio_cable64_win7.sys", "VB-Cable"),
)
OBS_SCENE_NAME = "PersonaCast 直播间"
OBS_SOURCE_NAME = "PersonaCast 直播舞台"
OBS_TRANSPARENT_CSS = (
    "body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; "
    "overflow: hidden; }"
)


def layout_dimensions(layout: StageLayout) -> tuple[int, int]:
    if layout == "portrait":
        return 1080, 1920
    return 1920, 1080


def build_stage_url(
    layout: StageLayout,
    base_url: str = "http://127.0.0.1:8765",
) -> str:
    clean_base = base_url.rstrip("/")
    if layout == "portrait":
        return f"{clean_base}/stage?layout=portrait&transparent=1&ai_badge=1"
    return f"{clean_base}/stage?transparent=1&ai_badge=1"


def build_obs_browser_source_settings(
    layout: StageLayout,
    stage_url: str,
) -> dict[str, Any]:
    width, height = layout_dimensions(layout)
    return {
        "url": stage_url,
        "width": width,
        "height": height,
        "fps": 60,
        "fps_custom": True,
        "reroute_audio": True,
        "shutdown": False,
        "restart_when_active": False,
        "css": OBS_TRANSPARENT_CSS,
    }


def _candidate_paths(entry: _BroadcastAppDefinition) -> tuple[Path, ...]:
    if sys.platform == "darwin":
        return tuple(Path(candidate).expanduser() for candidate in entry.macos_candidates)
    if sys.platform == "win32":
        paths: list[Path] = []
        for environment_name, relative_path in entry.windows_candidates:
            root = os.environ.get(environment_name)
            if root:
                paths.append(Path(root).joinpath(*relative_path.split("/")))
        return tuple(paths)
    return ()


def _resolve_installed_path(entry: _BroadcastAppDefinition) -> Path | None:
    return next(
        (candidate for candidate in _candidate_paths(entry) if candidate.exists()),
        None,
    )


def _matching_macos_audio_device() -> str | None:
    hal_directories = (
        Path("/Library/Audio/Plug-Ins/HAL"),
        Path("~/Library/Audio/Plug-Ins/HAL").expanduser(),
    )
    for directory in hal_directories:
        if not directory.exists():
            continue
        try:
            entries = sorted(directory.iterdir(), key=lambda item: item.name.casefold())
        except OSError:
            continue
        for entry in entries:
            if not any(keyword in entry.name.casefold() for keyword in _MACOS_AUDIO_KEYWORDS):
                continue
            device_name = entry.name
            if device_name.casefold().endswith(".driver"):
                device_name = device_name[:-len(".driver")]
            return device_name
    return None


def _windows_audio_device_from_registry() -> str | None:
    try:
        import winreg
    except ImportError:
        return None

    render_key_path = (
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render"
    )
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, render_key_path) as render_key:
            device_index = 0
            while True:
                try:
                    endpoint_id = winreg.EnumKey(render_key, device_index)
                except OSError:
                    break
                device_index += 1
                try:
                    with winreg.OpenKey(render_key, endpoint_id) as endpoint_key:
                        with winreg.OpenKey(endpoint_key, "Properties") as properties:
                            value_index = 0
                            while True:
                                try:
                                    value_name, value, _ = winreg.EnumValue(
                                        properties,
                                        value_index,
                                    )
                                except OSError:
                                    break
                                value_index += 1
                                text = f"{value_name} {value}".casefold()
                                if any(
                                    marker in text
                                    for marker in (
                                        "vb-cable",
                                        "vbcable",
                                        "virtual cable",
                                        "cable input",
                                        "cable output",
                                        "voicemeeter",
                                    )
                                ):
                                    if isinstance(value, str) and value.strip():
                                        return value.strip()
                                    return str(value_name)
                except OSError:
                    continue
    except OSError:
        return None
    return None


def _matching_windows_audio_device() -> str | None:
    for environment_name, relative_path, device_name in _WINDOWS_AUDIO_PATHS:
        root = os.environ.get(environment_name)
        if not root:
            continue
        path = Path(root).joinpath(*relative_path.split("/"))
        if path.exists():
            return device_name
    return _windows_audio_device_from_registry()


def detect_virtual_audio() -> tuple[bool, str | None]:
    if sys.platform == "darwin":
        device_name = _matching_macos_audio_device()
        return device_name is not None, device_name
    if sys.platform == "win32":
        device_name = _matching_windows_audio_device()
        return device_name is not None, device_name
    return False, None


def build_audio_tip(
    virtual_audio_detected: bool,
    virtual_audio_device: str | None,
) -> str:
    if virtual_audio_detected:
        device_name = virtual_audio_device or "虚拟声卡"
        if sys.platform == "darwin":
            return (
                f"已检测到 {device_name}。将直播软件音频输出路由到该设备，"
                "并在 OBS 中选择对应音频输入，确认音量电平正常。"
            )
        if sys.platform == "win32" and "voicemeeter" not in device_name.casefold():
            return (
                f"已检测到 {device_name}。将直播软件播放设备设为 CABLE Input，"
                "并在 OBS 音频输入中选择 CABLE Output。"
            )
        return (
            f"已检测到 {device_name}。将直播软件音频输出路由到该设备，"
            "并在 OBS 中添加对应音频输入。"
        )

    if sys.platform == "darwin":
        return (
            "未检测到虚拟声卡。可在 OBS 浏览器源启用音频控制；"
            "需要采集其他应用声音时，可使用 BlackHole 配置系统音频回环。"
        )
    if sys.platform == "win32":
        return (
            "未检测到 VB-Cable。可先启用 OBS 浏览器源音频；"
            "需要采集其他应用声音时，可使用 VB-Cable 连接播放输出与采集输入。"
        )
    return "在 OBS 浏览器源启用音频采集，并检查直播软件的音频输入与监听电平。"


def scan_broadcast_apps(
    base_url: str = "http://127.0.0.1:8765",
) -> dict[str, Any]:
    apps: list[dict[str, Any]] = []
    for entry in BROADCAST_APPS:
        width, height = layout_dimensions(entry.recommended_layout)
        executable_path = _resolve_installed_path(entry)
        apps.append(
            {
                "id": entry.id,
                "name": entry.name,
                "platform": entry.platform,
                "installed": executable_path is not None,
                "executable_path": str(executable_path) if executable_path else None,
                "recommended_mode": entry.recommended_mode,
                "recommended_layout": entry.recommended_layout,
                "width": width,
                "height": height,
                "stage_url": build_stage_url(entry.recommended_layout, base_url),
                "download_url": entry.download_url,
                "capture_tip": entry.capture_tip,
                "supports_obs_scene_export": entry.supports_obs_scene_export,
            }
        )
    apps.sort(key=lambda app: not app["installed"])
    virtual_audio_detected, virtual_audio_device = detect_virtual_audio()
    return {
        "apps": apps,
        "virtual_audio_detected": virtual_audio_detected,
        "virtual_audio_device": virtual_audio_device,
        "recommended_audio_tip": build_audio_tip(
            virtual_audio_detected,
            virtual_audio_device,
        ),
    }


def build_first_time_steps(
    app_id: BroadcastAppId,
    layout: StageLayout,
    stage_url: str,
    virtual_audio_device: str | None,
) -> list[str]:
    width, height = layout_dimensions(layout)
    resolution = f"{width}×{height}"
    audio_tip = build_audio_tip(
        virtual_audio_device is not None,
        virtual_audio_device,
    )
    app_steps: dict[BroadcastAppId, tuple[str, str]] = {
        "douyin_companion": (
            "在抖音直播伴侣中选择竖屏直播布局。",
            "添加浏览器源或窗口采集，并保留舞台透明背景。",
        ),
        "obs_studio": (
            "OBS WebSocket 连接成功后会自动配置 PersonaCast 场景与浏览器源。",
            "OBS WebSocket 接通后，在预览中确认舞台画面正常。",
        ),
        "kuaishou_companion": (
            "在快手直播伴侣中打开竖屏直播画面设置。",
            "添加舞台浏览器源或选择 PersonaCast 舞台窗口采集。",
        ),
        "wechat_channels": (
            "在微信视频号助手中进入直播画面设置。",
            "在浏览器中打开舞台后，将该窗口添加到直播画面采集。",
        ),
        "taobao_live": (
            "在淘宝直播工作台中进入直播画面或素材设置。",
            "添加舞台浏览器源或选择已打开的 PersonaCast 舞台窗口。",
        ),
        "bilibili_livehime": (
            "在哔哩哔哩直播姬中选择横屏直播布局。",
            "添加舞台浏览器源或选择 PersonaCast 舞台窗口采集。",
        ),
    }
    app_step, capture_step = app_steps[app_id]
    canvas_step = f"将画布分辨率设置为 {resolution}。"
    if app_id == "obs_studio" and layout == "portrait":
        canvas_step = (
            "请自行将 OBS 全局视频画布设为 1080×1920。WebSocket 设置的浏览器源分辨率"
            "不会修改 OBS 全局画布，否则竖屏画面可能裁切。"
        )
    elif app_id == "obs_studio":
        canvas_step = (
            f"请确认 OBS 全局视频画布为 {resolution}。WebSocket 设置的浏览器源分辨率"
            "不会修改 OBS 全局画布。"
        )
    return [
        app_step,
        canvas_step,
        f"舞台地址填写 {stage_url}。{capture_step}",
        f"音频采集建议：{audio_tip}",
    ]


def launch_broadcast_app(app_info: Mapping[str, Any]) -> tuple[bool, str]:
    app_id = app_info.get("id")
    entry = next((candidate for candidate in BROADCAST_APPS if candidate.id == app_id), None)
    if entry is None:
        return False, "不支持自动拉起该直播软件"
    if sys.platform not in {"darwin", "win32"}:
        return False, f"当前操作系统不支持自动拉起 {entry.name}，请手动打开并添加舞台链接"

    executable_path = _resolve_installed_path(entry)
    if executable_path is None:
        return False, f"本机未检测到 {entry.name}，请先安装后再一键拉起"

    try:
        if sys.platform == "darwin":
            subprocess.Popen(
                ["open", "-a", str(executable_path)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        else:
            subprocess.Popen(
                [str(executable_path)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=(
                    getattr(subprocess, "DETACHED_PROCESS", 0)
                    | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                ),
            )
    except OSError as exc:
        return False, f"拉起 {entry.name} 失败：{exc.strerror or type(exc).__name__}"
    return True, f"已自动拉起 {entry.name}"


def build_obs_scene_collection(
    layout: StageLayout,
    stage_url: str,
) -> dict[str, Any]:
    width, height = layout_dimensions(layout)
    browser_source_uuid = str(uuid4())
    scene_uuid = str(uuid4())
    browser_source_name = OBS_SOURCE_NAME
    scene_name = OBS_SCENE_NAME

    browser_source = {
        "prev_ver": 536870916,
        "name": browser_source_name,
        "uuid": browser_source_uuid,
        "id": "browser_source",
        "versioned_id": "browser_source",
        "settings": build_obs_browser_source_settings(layout, stage_url),
        "mixers": 255,
        "sync": 0,
        "flags": 0,
        "volume": 1.0,
        "balance": 0.5,
        "enabled": True,
        "muted": False,
        "monitoring_type": 0,
        "private_settings": {},
    }
    scene_source = {
        "prev_ver": 536870916,
        "name": scene_name,
        "uuid": scene_uuid,
        "id": "scene",
        "versioned_id": "scene",
        "settings": {
            "id_counter": 1,
            "custom_size": True,
            "items": [
                {
                    "name": browser_source_name,
                    "source_uuid": browser_source_uuid,
                    "visible": True,
                    "locked": False,
                    "rot": 0.0,
                    "pos": {"x": 0.0, "y": 0.0},
                    "scale": {"x": 1.0, "y": 1.0},
                    "align": 0,
                    "bounds_type": "OBS_BOUNDS_NONE",
                    "bounds_align": 0,
                    "bounds": {"x": 0.0, "y": 0.0},
                    "crop_left": 0,
                    "crop_top": 0,
                    "crop_right": 0,
                    "crop_bottom": 0,
                    "id": 1,
                    "group_item_backup": False,
                    "scale_filter": "disable",
                    "blend_method": "default",
                    "blend_type": "normal",
                    "show_transition": {"name": "Fade", "duration": 300},
                    "hide_transition": {"name": "Fade", "duration": 300},
                    "private_settings": {},
                }
            ],
            "cx": width,
            "cy": height,
        },
        "mixers": 255,
        "sync": 0,
        "flags": 0,
        "volume": 1.0,
        "balance": 0.5,
        "enabled": True,
        "muted": False,
        "monitoring_type": 0,
        "private_settings": {},
    }
    return {
        "version": 2,
        "name": "PersonaCast",
        "current_scene": scene_name,
        "current_program_scene": scene_name,
        "scene_order": [{"name": scene_name}],
        "sources": [browser_source, scene_source],
        "desktop-audio": {"enabled": False, "device_id": "default"},
        "current_transition": "Fade",
        "transition_duration": 300,
        "transitions": [
            {
                "name": "Fade",
                "id": "fade_transition",
                "versioned_id": "fade_transition",
                "settings": {},
            }
        ],
        "preview_locked": False,
        "scaling_enabled": False,
        "scaling_level": 1.0,
        "virtual-camera": {},
    }
