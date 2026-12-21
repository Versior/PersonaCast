from __future__ import annotations

import asyncio
import base64
import io
import logging
import sys
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

try:
    import mss  # type: ignore
except ImportError:  # pragma: no cover
    mss = None
try:
    from PIL import Image  # type: ignore
except ImportError:  # pragma: no cover
    Image = None

LOGGER = logging.getLogger(__name__)


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


@dataclass
class ScreenFrame:
    mime: str
    frame_b64: str
    width: int
    height: int
    diff_score: float
    captured_at_ms: int
    metadata: dict[str, Any]


class ScreenPermissionDeniedError(RuntimeError):
    """Raised when macOS denies screen recording access to backend capture."""


class ScreenCaptureService:
    def __init__(
        self,
        config: Mapping[str, Any] | None = None,
        frame_callback: Callable[[dict[str, Any]], Awaitable[None] | None] | None = None,
    ) -> None:
        self.config: dict[str, Any] = {
            "enabled": False,
            "fps": 0.5,
            "diff_threshold": 0.08,
            "monitor_index": 0,
            "capture_source": "electron_desktop",
            "max_width": 960,
        }
        if config:
            self.config.update({key: value for key, value in config.items() if key in self.config})
        self._low_vram_mode = bool(config and config.get("low_vram_mode", False))
        self.frame_callback = frame_callback
        self._latest: dict[str, Any] | None = None
        self._previous_luma: bytes | None = None
        self._capture_task: asyncio.Task[None] | None = None
        self._running = False
        self._last_emit = 0.0
        self._lock = asyncio.Lock()

    @property
    def running(self) -> bool:
        return self._running

    def set_source(self, source: str) -> None:
        if source not in {"electron_desktop", "backend_mss"}:
            raise ValueError("invalid capture source")
        self.config["capture_source"] = source

    async def configure(self, config: Mapping[str, Any]) -> dict[str, Any]:
        previous_source = self.config.get("capture_source")
        if "low_vram_mode" in config:
            self._low_vram_mode = bool(config["low_vram_mode"])
        self.config.update({key: value for key, value in config.items() if key in self.config})
        if previous_source != self.config.get("capture_source") and self._running:
            await self.stop()
            if self.config.get("enabled"):
                await self.start()
        if self.config.get("enabled") and not self._running:
            await self.start()
        elif not self.config.get("enabled") and self._running:
            await self.stop()
        return dict(self.config)

    async def set_config(self, config: Mapping[str, Any]) -> dict[str, Any]:
        return await self.configure(config)

    def set_low_vram_mode(self, enabled: bool) -> None:
        self._low_vram_mode = enabled

    async def start(self) -> None:
        if self._running:
            return
        if self.config.get("capture_source") == "backend_mss" and (mss is None or Image is None):
            raise RuntimeError("backend_mss_requires_mss_and_pillow")
        if self.config.get("capture_source") == "backend_mss":
            self._check_backend_permission()
        self._running = True
        if self.config.get("capture_source") == "backend_mss":
            self._capture_task = asyncio.create_task(self._capture_loop())
            self._capture_task.add_done_callback(self._capture_task_done)

    def _capture_task_done(self, task: asyncio.Task[None]) -> None:
        if task.cancelled():
            return
        error = task.exception()
        if error is not None:
            self._running = False
            LOGGER.error(
                "backend screen capture task failed",
                exc_info=(type(error), error, error.__traceback__),
            )

    async def stop(self) -> None:
        self._running = False
        task = self._capture_task
        self._capture_task = None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def close(self) -> None:
        await self.stop()

    def get_latest_frame(self) -> dict[str, Any] | None:
        return dict(self._latest) if self._latest is not None else None

    async def ingest_electron_frame(self, payload: Mapping[str, Any]) -> dict[str, Any] | None:
        if not self.config.get("enabled") or self.config.get("capture_source") != "electron_desktop":
            return None
        frame_b64 = payload.get("frame_b64")
        mime = payload.get("mime")
        if mime not in {"image/jpeg", "image/webp"}:
            return None
        if not isinstance(frame_b64, str) or len(frame_b64) > 2 * 1024 * 1024:
            return None
        try:
            raw = base64.b64decode(frame_b64, validate=True)
        except (ValueError, TypeError):
            return None
        if len(raw) > 2 * 1024 * 1024:
            return None
        image = self._decode_image(raw)
        if image is None:
            return None
        image, width, height = self._resize(image)
        raw = self._encode_jpeg(image)
        if len(raw) > 2 * 1024 * 1024 or ((len(raw) + 2) // 3) * 4 > 2 * 1024 * 1024:
            return None
        frame_b64 = base64.b64encode(raw).decode("ascii")
        if width < 2 or height < 2:
            return None
        captured_at_ms = int(payload.get("captured_at_ms") or _now_ms())
        if abs(_now_ms() - captured_at_ms) > 5000:
            return None
        now = time.monotonic()
        fps = float(self.config.get("fps", 0.5))
        if self._low_vram_mode:
            fps = min(fps, 0.25)
        interval = 1.0 / max(0.1, fps)
        if now - self._last_emit < interval:
            return None
        self._last_emit = now
        diff_score = self._compute_diff(image)
        frame = {
            "mime": "image/jpeg",
            "frame_b64": frame_b64,
            "width": width,
            "height": height,
            "diff_score": max(0.0, min(1.0, diff_score)),
            "captured_at_ms": captured_at_ms,
        }
        async with self._lock:
            self._latest = frame
        await self._notify(frame)
        return frame

    async def push_frame(self, payload: Mapping[str, Any]) -> dict[str, Any] | None:
        return await self.ingest_electron_frame(payload)

    async def _capture_loop(self) -> None:
        if mss is None or Image is None:
            LOGGER.warning("mss/Pillow unavailable, backend capture disabled")
            return
        try:
            with mss.mss() as grabber:
                while self._running and self.config.get("capture_source") == "backend_mss":
                    monitor_index = int(self.config.get("monitor_index", 0)) + 1
                    monitors = grabber.monitors
                    if monitor_index >= len(monitors):
                        monitor_index = 1
                    monitor = monitors[monitor_index]
                    screenshot = grabber.grab(monitor)
                    image = Image.frombytes("RGB", screenshot.size, screenshot.rgb)
                    image, width, height = self._resize(image)
                    encoded = self._encode_jpeg(image)
                    now_ms = _now_ms()
                    frame = {
                        "mime": "image/jpeg",
                        "frame_b64": base64.b64encode(encoded).decode("ascii"),
                        "width": width,
                        "height": height,
                        "diff_score": self._compute_diff(image),
                        "captured_at_ms": now_ms,
                    }
                    async with self._lock:
                        self._latest = frame
                    await self._notify(frame)
                    fps = float(self.config.get("fps", 0.5))
                    if self._low_vram_mode:
                        fps = min(fps, 0.25)
                    await asyncio.sleep(1.0 / max(0.1, fps))
        except asyncio.CancelledError:
            raise
        except (PermissionError, OSError) as exc:
            self._running = False
            if sys.platform == "darwin" and self._is_permission_error(exc):
                raise ScreenPermissionDeniedError("macOS screen recording permission was denied") from exc
            raise

    def _check_backend_permission(self) -> None:
        if mss is None:
            return
        try:
            with mss.mss() as grabber:
                monitors = grabber.monitors
                monitor_index = int(self.config.get("monitor_index", 0)) + 1
                if monitor_index >= len(monitors):
                    monitor_index = 1
                grabber.grab(monitors[monitor_index])
        except (PermissionError, OSError) as exc:
            if sys.platform == "darwin" and self._is_permission_error(exc):
                raise ScreenPermissionDeniedError("macOS screen recording permission was denied") from exc
            raise
        except Exception:
            if sys.platform == "darwin":
                raise ScreenPermissionDeniedError("macOS screen recording permission was denied")
            LOGGER.exception("screen capture loop failed")

    @staticmethod
    def _is_permission_error(error: OSError) -> bool:
        message = str(error).lower()
        return any(term in message for term in ("permission", "not authorized", "access denied", "screen recording"))

    def _decode_image(self, raw: bytes) -> Any | None:
        if Image is None:
            return None
        try:
            image = Image.open(io.BytesIO(raw)).convert("RGB")
            return image
        except Exception:
            return None

    def _resize(self, image: Any) -> tuple[Any, int, int]:
        max_width = max(2, int(self.config.get("max_width", 960)))
        if self._low_vram_mode:
            max_width = min(max_width, 640)
        width, height = image.size
        if width > max_width:
            target_height = max(2, int(height * max_width / width))
            target_height -= target_height % 2
            image = image.resize((max_width, target_height), getattr(Image, "Resampling", Image).LANCZOS)
            width, height = image.size
        if height % 2:
            height -= 1
            image = image.crop((0, 0, width, height))
        return image, width, height

    def _encode_jpeg(self, image: Any) -> bytes:
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=82, optimize=True)
        return output.getvalue()

    def _compute_diff(self, image: Any) -> float:
        if Image is None:
            return 0.0
        small = image.convert("L").resize((64, 64))
        values = bytes(small.tobytes())
        previous = self._previous_luma
        self._previous_luma = values
        if previous is None or len(previous) != len(values):
            return 1.0
        total = sum(abs(a - b) for a, b in zip(values, previous))
        return min(1.0, total / (len(values) * 255.0))

    async def _notify(self, frame: dict[str, Any]) -> None:
        if self.frame_callback is None:
            return
        result = self.frame_callback(dict(frame))
        if asyncio.iscoroutine(result):
            await result


ScreenCapture = ScreenCaptureService
