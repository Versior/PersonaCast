from __future__ import annotations

import asyncio
import base64
import inspect
import logging
import time
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from backend.schemas import REALTIME_DRIVER, RealDriver
from backend.services.hardware_detector import HardwareDetector

LOGGER = logging.getLogger(__name__)
FrameEmitter = Callable[[Mapping[str, Any]], Awaitable[None] | None]


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


class RealAvatarEngine:
    """Lifecycle manager for realtime-video-canvas and local neural drivers."""

    def __init__(
        self,
        detector: HardwareDetector | None = None,
        stage_hub: Any | None = None,
        frame_emitter: FrameEmitter | None = None,
        state_snapshot_provider: Callable[[], Awaitable[Mapping[str, Any]] | Mapping[str, Any]] | None = None,
    ) -> None:
        self.detector = detector or HardwareDetector()
        self.stage_hub = stage_hub
        self._frame_emitter = frame_emitter
        self._state_snapshot_provider = state_snapshot_provider
        self._driver: RealDriver = REALTIME_DRIVER
        self._configured_driver: RealDriver = REALTIME_DRIVER
        self._running = False
        self._session: Any | None = None
        self._mlx_module: Any | None = None
        self._failure_count = 0
        self._frame_seq = 0
        self._last_error: str | None = None
        self._last_fallback: dict[str, Any] | None = None
        self._source: str | None = None
        self._lock = asyncio.Lock()

    @property
    def active_driver(self) -> RealDriver:
        return self._driver

    @property
    def is_running(self) -> bool:
        return self._running

    def set_frame_emitter(self, emitter: FrameEmitter | None) -> None:
        self._frame_emitter = emitter

    def configure(self, driver: RealDriver | None = None, *, source: str | None = None) -> dict[str, Any]:
        requested = driver or self._configured_driver
        profile = self._detector_profile()
        if requested not in profile.available_drivers:
            self._configured_driver = REALTIME_DRIVER
            self._source = source
            self._last_error = f"driver_unavailable:{requested}"
            self._driver = REALTIME_DRIVER
            self._schedule_fallback_notice(requested)
            return self.status(requested_driver=requested, fallback=True)
        self._configured_driver = requested
        self._source = source
        self._last_error = None
        return self.status()

    def select_driver(self, driver: RealDriver, *, allow_fallback: bool = True) -> dict[str, Any]:
        profile = self._detector_profile()
        if driver not in profile.available_drivers:
            if not allow_fallback:
                raise ValueError(f"driver_unavailable:{driver}")
            self._configured_driver = REALTIME_DRIVER
            self._driver = REALTIME_DRIVER
            self._last_error = f"driver_unavailable:{driver}"
            self._schedule_fallback_notice(driver)
            return self.status(requested_driver=driver, fallback=True)
        self._configured_driver = driver
        self._driver = driver
        self._last_error = None
        return self.status()

    def start(self, driver: RealDriver | None = None) -> dict[str, Any]:
        requested = driver or self._configured_driver
        if requested not in self._detector_profile().available_drivers:
            self._failure_count += 1
            self._driver = REALTIME_DRIVER
            self._configured_driver = REALTIME_DRIVER
            self._last_error = f"driver_unavailable:{requested}"
            self._schedule_fallback_notice(requested)
            return self.status(requested_driver=requested, fallback=True)
        try:
            self._initialize_driver(requested)
        except Exception as exc:  # optional runtimes are allowed to fail safely
            self._failure_count += 1
            self._last_error = f"initialization_failed:{type(exc).__name__}"
            LOGGER.warning("Avatar driver %s failed to initialize", requested, exc_info=True)
            if self._failure_count >= 2:
                self._driver = REALTIME_DRIVER
                self._configured_driver = REALTIME_DRIVER
                self._schedule_fallback_notice(requested)
                return self.status(requested_driver=requested, fallback=True)
            self._running = False
            return self.status(requested_driver=requested, fallback=False)
        self._driver = requested
        self._configured_driver = requested
        self._running = True
        self._failure_count = 0
        self._last_error = None
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._close_session()
        self._running = False
        self._frame_seq = 0
        return self.status()

    async def close(self) -> None:
        async with self._lock:
            self.stop()

    async def astart(self, driver: RealDriver | None = None) -> dict[str, Any]:
        async with self._lock:
            return self.start(driver)

    async def astop(self) -> dict[str, Any]:
        async with self._lock:
            return self.stop()

    def status(self, *, requested_driver: RealDriver | None = None, fallback: bool = False) -> dict[str, Any]:
        return {
            "active_driver": self._driver,
            "requested_driver": requested_driver or self._configured_driver,
            "running": self._running,
            "fallback": fallback,
            "available_drivers": list(self._detector_profile().available_drivers),
            "source": self._source,
            "frame_seq": self._frame_seq,
            "last_error": self._last_error,
            "last_fallback": self._last_fallback,
        }

    def _initialize_driver(self, driver: RealDriver) -> None:
        self._close_session()
        if driver == REALTIME_DRIVER:
            return
        model_path = self.detector.model_path(driver)
        if model_path is None:
            raise RuntimeError("model_manifest_unavailable")
        if driver == "musetalk-mlx":
            import mlx  # type: ignore[import-not-found]

            self._mlx_module = mlx
            return
        import onnxruntime  # type: ignore[import-not-found]

        providers: list[str] = []
        if driver in {"musetalk-cuda", "ditto-cuda"}:
            providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
        elif driver == "onnx-coreml":
            providers = ["CoreMLExecutionProvider", "CPUExecutionProvider"]
        elif driver == "onnx-directml":
            providers = ["DmlExecutionProvider", "CPUExecutionProvider"]
        available = set(onnxruntime.get_available_providers())
        selected = [provider for provider in providers if provider in available]
        if not selected:
            raise RuntimeError("onnx_provider_unavailable")
        self._session = onnxruntime.InferenceSession(str(model_path), providers=selected)

    def _detector_profile(self) -> Any:
        profile_method = getattr(self.detector, "profile", None)
        if callable(profile_method):
            return profile_method()
        getter = getattr(self.detector, "get_profile", None)
        if callable(getter):
            return getter()
        raise RuntimeError("hardware_detector_profile_unavailable")

    def _close_session(self) -> None:
        self._session = None
        self._mlx_module = None

    def _schedule_fallback_notice(self, requested: RealDriver) -> None:
        self._last_fallback = {"from_driver": requested, "to_driver": REALTIME_DRIVER, "at_ms": _now_ms()}
        if self.stage_hub is None or not hasattr(self.stage_hub, "broadcast_interrupt"):
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            LOGGER.debug("No event loop is available for avatar fallback broadcast")
            return
        loop.create_task(self._broadcast_fallback())

    async def _broadcast_fallback(self) -> None:
        interrupt = {
            "utterance_id": None,
            "reason": "driver_fallback",
            "clear_audio_queue": True,
            "filler_motion": "listen",
        }
        try:
            await self.stage_hub.broadcast_interrupt(interrupt)
            if self._state_snapshot_provider is not None:
                snapshot = self._state_snapshot_provider()
                if inspect.isawaitable(snapshot):
                    snapshot = await snapshot
                await self.stage_hub.broadcast_state_snapshot(dict(snapshot))
        except Exception:
            LOGGER.debug("Unable to broadcast avatar driver fallback", exc_info=True)

    async def render_frame_from_audio(
        self,
        pcm: bytes,
        utterance_id: str,
        seq: int,
        sample_rate: int,
        final: bool,
    ) -> dict[str, Any] | None:
        if not self._running:
            return None
        self._frame_seq = max(self._frame_seq + 1, seq + 1)
        if self._driver == REALTIME_DRIVER:
            return None
        frame = await self._render_neural_frame(pcm, sample_rate)
        if frame is None:
            return None
        frame_metadata = self._frame_metadata(frame)
        if frame_metadata is None:
            self._record_render_failure("invalid_frame")
            return None
        width, height = frame_metadata
        payload = {
            "utterance_id": utterance_id,
            "frame_seq": self._frame_seq,
            "mime": "image/jpeg",
            "frame_b64": base64.b64encode(frame).decode("ascii"),
            "width": width,
            "height": height,
            "pts_ms": _now_ms(),
        }
        if self._frame_emitter is not None:
            result = self._frame_emitter(payload)
            if inspect.isawaitable(result):
                await result
        elif self.stage_hub is not None and hasattr(self.stage_hub, "broadcast_real_frame"):
            result = self.stage_hub.broadcast_real_frame(payload)
            if inspect.isawaitable(result):
                await result
        return payload

    @staticmethod
    def _frame_metadata(frame: bytes) -> tuple[int, int] | None:
        if len(frame) < 4 or frame[:2] != b"\xff\xd8":
            return None
        offset = 2
        while offset + 4 <= len(frame):
            if frame[offset] != 0xFF:
                offset += 1
                continue
            marker = frame[offset + 1]
            offset += 2
            if marker in {0xD8, 0xD9} or 0xD0 <= marker <= 0xD7:
                continue
            if offset + 2 > len(frame):
                return None
            segment_length = int.from_bytes(frame[offset : offset + 2], "big")
            if segment_length < 2 or offset + segment_length > len(frame):
                return None
            if marker in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                if segment_length < 7:
                    return None
                height = int.from_bytes(frame[offset + 3 : offset + 5], "big")
                width = int.from_bytes(frame[offset + 5 : offset + 7], "big")
                if 2 <= width <= 1920 and 2 <= height <= 1080 and width % 2 == 0 and height % 2 == 0:
                    return width, height
                return None
            offset += segment_length
        return None

    def _record_render_failure(self, reason: str) -> None:
        self._failure_count += 1
        self._last_error = reason
        if self._failure_count >= 2 and self._driver != REALTIME_DRIVER:
            requested = self._driver
            self._close_session()
            self._driver = REALTIME_DRIVER
            self._configured_driver = REALTIME_DRIVER
            self._running = True
            self._schedule_fallback_notice(requested)

    async def _render_neural_frame(self, pcm: bytes, sample_rate: int) -> bytes | None:
        del pcm, sample_rate
        # The manifest contract describes files but not tensor input/output
        # names. A model-specific adapter can be added without guessing them.
        return None

    async def audio_hook(self, pcm: bytes, utterance_id: str, seq: int, sample_rate: int, final: bool) -> None:
        await self.render_frame_from_audio(pcm, utterance_id, seq, sample_rate, final)


__all__ = ["RealAvatarEngine"]
