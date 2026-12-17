from __future__ import annotations

import asyncio
import base64
import inspect
import logging
import sys
import time
from pathlib import Path
from collections.abc import Awaitable, Callable, Mapping
from typing import Any
from urllib.parse import unquote, urlsplit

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
        asset_store: Any | None = None,
    ) -> None:
        self.detector = detector or HardwareDetector()
        self.stage_hub = stage_hub
        self._frame_emitter = frame_emitter
        self._state_snapshot_provider = state_snapshot_provider
        self._asset_store = asset_store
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
        if self._driver != REALTIME_DRIVER:
            requested = self._driver
            self._close_session()
            self._driver = REALTIME_DRIVER
            self._configured_driver = REALTIME_DRIVER
            self._running = True
            self._schedule_fallback_notice(requested)

    async def _render_neural_frame(self, pcm: bytes, sample_rate: int) -> bytes | None:
        if self._session is None or not pcm or sample_rate <= 0:
            self._record_render_failure("neural_input_unavailable")
            return None
        try:
            return await asyncio.to_thread(self._run_onnx_inference, pcm, sample_rate)
        except Exception as exc:
            LOGGER.warning("Avatar neural inference failed", exc_info=True)
            self._record_render_failure(f"inference_failed:{type(exc).__name__}")
            return None

    def _run_onnx_inference(self, pcm: bytes, sample_rate: int) -> bytes:
        import numpy as np  # type: ignore[import-not-found]
        from PIL import Image  # type: ignore[import-not-found]

        session = self._session
        if session is None:
            raise RuntimeError("onnx_session_unavailable")
        image_path = self._source_path()
        if image_path is None:
            raise FileNotFoundError("portrait_source_unavailable")
        image = Image.open(image_path).convert("RGB")
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        audio_features = self._audio_features(np, audio)
        image_range = self._image_normalization(session)
        feeds: dict[str, Any] = {}
        for item in session.get_inputs():
            name = str(item.name)
            lowered_name = name.casefold()
            if "sample_rate" in lowered_name or "samplerate" in lowered_name:
                feeds[name] = self._sample_rate_input(np, sample_rate, item.shape, item.type)
            elif self._is_image_input(name, item.shape):
                feeds[name] = self._image_input(np, image, item.shape, item.type, image_range)
            elif self._is_audio_input(name, item.shape) or len(tuple(item.shape or ())) <= 3:
                feeds[name] = self._audio_input(np, audio_features, item.shape)
            else:
                raise ValueError(f"unsupported_input:{name}")
        if not feeds:
            raise ValueError("onnx_model_has_no_inputs")
        output_metadata = session.get_outputs()
        outputs = session.run([item.name for item in output_metadata], feeds)
        for metadata, output in zip(output_metadata, outputs):
            if not self._output_shape_matches(metadata.shape, output.shape):
                continue
            frame = self._image_output(np, Image, output, metadata.shape)
            if frame is not None:
                return frame
        raise ValueError("onnx_model_has_no_image_output")

    def _source_path(self) -> Path | None:
        if not self._source:
            return self._demo_portrait_path()
        source_parts = urlsplit(self._source)
        # Windows drive prefixes are parsed as single-letter URL schemes.
        is_url = bool(source_parts.netloc or len(source_parts.scheme) > 1)
        path_parts = unquote(source_parts.path).strip("/").split("/")
        if (not source_parts.scheme or is_url) and len(path_parts) == 2 and path_parts[0] == "demo":
            return self._demo_portrait_path(path_parts[1])
        if self._asset_store is not None:
            resolver = getattr(self._asset_store, "resolve_path", None)
            if callable(resolver):
                resolved = resolver(self._source)
                if resolved is not None:
                    path = Path(resolved)
                    if path.is_file():
                        return path
        if is_url:
            return None
        source_path = Path(self._source).expanduser()
        return source_path if source_path.is_file() else None

    @staticmethod
    def _demo_portrait_path(filename: str = "real-ecommerce.webp") -> Path | None:
        if filename not in {"real-ecommerce.webp", "portrait.webp", "real-story.webp", "real-male.webp"}:
            return None
        bundle_root = getattr(sys, "_MEIPASS", None)
        candidates = []
        if isinstance(bundle_root, str):
            candidates.append(Path(bundle_root) / "static" / "demo" / filename)
        repository_root = Path(__file__).resolve().parents[2]
        candidates.extend((
            Path(__file__).resolve().parent.parent / "static" / "demo" / filename,
            repository_root / "stage-web" / "public" / "demo" / filename,
        ))
        path = next((candidate for candidate in candidates if candidate.is_file()), None)
        if path is None and filename == "real-ecommerce.webp":
            return RealAvatarEngine._demo_portrait_path("portrait.webp")
        return path

    @staticmethod
    def _audio_features(np: Any, audio: Any) -> Any:
        frame_size = 1024
        hop_size = 512
        if len(audio) == 0:
            raise ValueError("empty_audio_features")
        frame_count = max(1, (len(audio) + hop_size - 1) // hop_size)
        padded_length = (frame_count - 1) * hop_size + frame_size
        padded = np.pad(audio, (0, max(0, padded_length - len(audio))))
        starts = range(0, frame_count * hop_size, hop_size)
        frames = np.stack([padded[start : start + frame_size] for start in starts])
        window = np.hanning(frame_size).astype(np.float32)
        windowed = frames * window[None, :]
        rms = np.sqrt(np.mean(np.square(frames), axis=1, dtype=np.float32))
        spectrum = np.fft.rfft(windowed, axis=1)
        power = np.square(np.abs(spectrum), dtype=np.float32)
        band_edges = np.linspace(0, power.shape[1], 17, dtype=np.int32)
        bands = np.stack(
            [
                np.sqrt(
                    np.mean(
                        power[:, band_edges[index] : max(band_edges[index] + 1, band_edges[index + 1])],
                        axis=1,
                    )
                )
                for index in range(16)
            ],
            axis=1,
        ).astype(np.float32)
        return np.concatenate((rms[:, None], bands), axis=1).astype(np.float32)

    @staticmethod
    def _is_image_input(name: str, shape: Any) -> bool:
        lowered_name = name.casefold()
        if any(token in lowered_name for token in ("audio", "pcm", "speech", "wave", "feature", "mel")):
            return False
        if any(token in lowered_name for token in ("image", "frame", "face", "portrait", "source")):
            return True
        dimensions = tuple(shape or ())
        if len(dimensions) not in {3, 4}:
            return False
        symbolic_dimensions = " ".join(value.casefold() for value in dimensions if isinstance(value, str))
        if 17 in dimensions or any(token in symbolic_dimensions for token in ("audio", "feature", "mel")):
            return False
        candidates = (1, len(dimensions) - 1) if len(dimensions) == 4 else (0, len(dimensions) - 1)
        for channel_index in dict.fromkeys(candidates):
            channel_dimension = dimensions[channel_index]
            named_channel = isinstance(channel_dimension, str) and (
                channel_dimension.casefold() in {"c", "ch"}
                or any(marker in channel_dimension.casefold() for marker in ("channel", "color"))
            )
            explicit_channel = isinstance(channel_dimension, int) and channel_dimension in {3, 4}
            if not (explicit_channel or named_channel):
                continue
            spatial_dimensions = [
                dimension for index, dimension in enumerate(dimensions)
                if index != channel_index and not (len(dimensions) == 4 and index == 0)
            ]
            if all(
                isinstance(dimension, int) and dimension >= 2
                or dimension is None
                or isinstance(dimension, str) and not any(token in dimension.casefold() for token in ("audio", "feature", "mel"))
                for dimension in spatial_dimensions
            ):
                return True
        return False

    @staticmethod
    def _is_audio_input(name: str, shape: Any) -> bool:
        lowered_name = name.casefold()
        if any(token in lowered_name for token in ("audio", "pcm", "speech", "wave", "feature", "mel")):
            return True
        dimensions = tuple(shape or ())
        symbolic_dimensions = " ".join(value.casefold() for value in dimensions if isinstance(value, str))
        return len(dimensions) in {1, 2, 3, 4} and (
            17 in dimensions or any(token in symbolic_dimensions for token in ("audio", "feature", "mel"))
        )

    @staticmethod
    def _image_normalization(session: Any) -> str:
        try:
            metadata = session.get_modelmeta().custom_metadata_map
        except Exception:
            return "zero_one"
        text = " ".join(f"{key} {value}" for key, value in metadata.items()).casefold().replace(" ", "")
        if any(marker in text for marker in ("[-1,1]", "[-1.0,1.0]", "-1,1", "-1to1", "minus_one_to_one", "-1_1")):
            return "minus_one_one"
        return "zero_one"

    @classmethod
    def _audio_input(cls, np: Any, features: Any, shape: Any) -> Any:
        dimensions = tuple(shape or ())
        if not 1 <= len(dimensions) <= 4:
            raise ValueError("onnx_audio_shape_incompatible")
        if not cls._has_audio_feature_axis(dimensions):
            return cls._project_audio_features(np, features, dimensions)
        if len(dimensions) == 4:
            return cls._audio_input_4d(np, features, dimensions)
        if len(dimensions) == 1:
            return features.mean(axis=0, dtype=np.float32)
        if len(dimensions) == 2:
            first_is_feature_axis = dimensions[0] == 17 or (
                isinstance(dimensions[0], str)
                and any(token in dimensions[0].casefold() for token in ("feature", "mel", "audio"))
            )
            if first_is_feature_axis:
                frame_count = features.shape[0] if not isinstance(dimensions[1], int) else dimensions[1]
                sequence = cls._fit_axis(np, features, frame_count, axis=0)
                return sequence.mean(axis=0, keepdims=True, dtype=np.float32).T if frame_count == 1 else sequence.T
            if isinstance(dimensions[-1], int) and dimensions[-1] != 17:
                raise ValueError("onnx_audio_feature_width_incompatible")
            frame_count = features.shape[0] if not isinstance(dimensions[0], int) else dimensions[0]
            sequence = cls._fit_axis(np, features, frame_count, axis=0)
            if isinstance(dimensions[0], int) and dimensions[0] == 1:
                return sequence.mean(axis=0, keepdims=True, dtype=np.float32)
            return sequence
        middle_is_feature_axis = dimensions[1] == 17 or (
            isinstance(dimensions[1], str)
            and any(token in dimensions[1].casefold() for token in ("feature", "mel", "audio"))
        )
        feature_axis = 1 if middle_is_feature_axis else 2 if not isinstance(dimensions[2], int) or dimensions[2] == 17 else -1
        batch_dimension = dimensions[0]
        is_batch_dimension = batch_dimension in (None, 1) or (
            isinstance(batch_dimension, str) and "batch" in batch_dimension.casefold()
        )
        if feature_axis < 0 or not is_batch_dimension:
            raise ValueError("onnx_audio_shape_incompatible")
        if feature_axis == 2:
            frame_count = features.shape[0] if not isinstance(dimensions[1], int) else dimensions[1]
            sequence = cls._fit_axis(np, features, frame_count, axis=0)
            return sequence[None, :, :]
        frame_count = features.shape[0] if not isinstance(dimensions[2], int) else dimensions[2]
        sequence = cls._fit_axis(np, features, frame_count, axis=0)
        return sequence.T[None, :, :]

    @staticmethod
    def _has_audio_feature_axis(dimensions: tuple[Any, ...]) -> bool:
        return any(
            dimension == 17
            or (
                isinstance(dimension, str)
                and any(token in dimension.casefold() for token in ("feature", "mel", "audio"))
            )
            for dimension in dimensions
        )

    @staticmethod
    def _project_audio_features(np: Any, features: Any, dimensions: tuple[Any, ...]) -> Any:
        target_shape = []
        dynamic_axes = []
        content_axes = []
        for index, dimension in enumerate(dimensions):
            name = dimension.casefold() if isinstance(dimension, str) else ""
            if index == 0 and len(dimensions) > 1 and isinstance(dimension, int) and dimension > 1:
                raise ValueError("onnx_audio_batch_shape_incompatible")
            if index == 0 and (dimension in (None, 1) or "batch" in name):
                target_shape.append(1)
            elif dimension == 1 or "channel" in name:
                target_shape.append(1)
            elif isinstance(dimension, int) and dimension > 1:
                target_shape.append(dimension)
                content_axes.append(index)
            elif dimension in (None, 0) or isinstance(dimension, str):
                target_shape.append(0)
                dynamic_axes.append(index)
            else:
                raise ValueError("onnx_audio_shape_incompatible")
        if len(dynamic_axes) > 1 or len(content_axes) + len(dynamic_axes) > 1:
            raise ValueError("onnx_audio_shape_ambiguous")
        if dynamic_axes:
            target_shape[dynamic_axes[0]] = features.size
        target_size = 1
        for dimension in target_shape:
            target_size *= dimension
        if not 1 <= target_size <= 4_000_000:
            raise ValueError("onnx_audio_projection_size_unsupported")
        flattened = features.reshape(-1).astype(np.float32, copy=False)
        if flattened.size < target_size:
            projected = np.pad(flattened, (0, target_size - flattened.size))
        elif flattened.size > target_size:
            source_positions = np.arange(flattened.size, dtype=np.float32)
            target_positions = np.linspace(0, flattened.size - 1, target_size, dtype=np.float32)
            projected = np.interp(target_positions, source_positions, flattened).astype(np.float32)
        else:
            projected = flattened
        return projected.reshape(tuple(target_shape))

    @classmethod
    def _audio_input_4d(cls, np: Any, features: Any, dimensions: tuple[Any, ...]) -> Any:
        feature_axis = next((index for index, size in enumerate(dimensions) if size == 17), None)
        if feature_axis is None:
            feature_axis = next(
                (
                    index
                    for index, size in enumerate(dimensions)
                    if isinstance(size, str) and any(token in size.casefold() for token in ("feature", "mel", "audio"))
                ),
                None,
            )
        if feature_axis is None:
            raise ValueError("onnx_audio_feature_axis_unknown")
        time_candidates = [
            index for index, size in enumerate(dimensions)
            if index not in {0, feature_axis} and (size in (None, 0) or isinstance(size, str) or (isinstance(size, int) and size > 1))
        ]
        if not time_candidates:
            raise ValueError("onnx_audio_time_axis_unknown")
        time_axis = time_candidates[-1]
        for index, size in enumerate(dimensions):
            if index not in {0, feature_axis, time_axis} and isinstance(size, int) and size != 1:
                raise ValueError("onnx_audio_shape_incompatible")
        if isinstance(dimensions[0], int) and dimensions[0] != 1:
            raise ValueError("onnx_audio_batch_shape_incompatible")
        frame_count = features.shape[0] if not isinstance(dimensions[time_axis], int) else dimensions[time_axis]
        sequence = cls._fit_axis(np, features, frame_count, axis=0)
        shaped = sequence if time_axis < feature_axis else sequence.T
        output_shape = [1, 1, 1, 1]
        output_shape[time_axis] = frame_count
        output_shape[feature_axis] = 17
        return shaped.reshape(output_shape)

    @staticmethod
    def _fit_axis(np: Any, values: Any, target_size: int, *, axis: int) -> Any:
        if not 1 <= target_size <= 4096:
            raise ValueError("onnx_audio_frame_count_unsupported")
        if values.shape[axis] >= target_size:
            slices = [slice(None)] * values.ndim
            slices[axis] = slice(0, target_size)
            return values[tuple(slices)]
        padding_shape = list(values.shape)
        padding_shape[axis] = target_size - values.shape[axis]
        return np.concatenate((values, np.zeros(padding_shape, dtype=np.float32)), axis=axis)

    @staticmethod
    def _sample_rate_input(np: Any, sample_rate: int, shape: Any, tensor_type: str) -> Any:
        dimensions = tuple(shape or ())
        if any(isinstance(dimension, int) and dimension != 1 for dimension in dimensions):
            raise ValueError("onnx_sample_rate_shape_incompatible")
        dtype = np.float32 if "float" in tensor_type else np.int64
        return np.full(tuple(1 for _ in dimensions), sample_rate, dtype=dtype)

    @staticmethod
    def _output_shape_matches(expected_shape: Any, actual_shape: Any) -> bool:
        expected = tuple(expected_shape or ())
        actual = tuple(actual_shape or ())
        return len(expected) == len(actual) and all(
            not isinstance(size, int) or size <= 0 or size == actual[index]
            for index, size in enumerate(expected)
        )

    @classmethod
    def _image_input(cls, np: Any, image: Any, shape: Any, tensor_type: str, normalization: str) -> Any:
        dimensions = tuple(shape or ())
        if len(dimensions) not in {3, 4}:
            raise ValueError("onnx_image_shape_incompatible")
        channel_index = cls._image_channel_index(dimensions)
        channels = dimensions[channel_index] if isinstance(dimensions[channel_index], int) else 3
        if channels not in {1, 3, 4}:
            raise ValueError("onnx_image_channels_unsupported")
        height_index, width_index = ((2, 3) if channel_index == 1 else (1, 2)) if len(dimensions) == 4 else ((1, 2) if channel_index == 0 else (0, 1))
        target_height = image.height if dimensions[height_index] in (None, 0) or isinstance(dimensions[height_index], str) else dimensions[height_index]
        target_width = image.width if dimensions[width_index] in (None, 0) or isinstance(dimensions[width_index], str) else dimensions[width_index]
        if not 1 <= target_width <= 1920 or not 1 <= target_height <= 1080:
            raise ValueError("onnx_image_dimensions_unsupported")
        resized = image.resize((target_width, target_height))
        if channels == 1:
            resized = resized.convert("L")
        elif channels == 4:
            resized = resized.convert("RGBA")
        pixels = np.asarray(resized)
        if channels == 1:
            pixels = pixels[:, :, None]
        if tensor_type.startswith("tensor(float") or tensor_type.startswith("tensor(double"):
            pixels = pixels.astype(np.float32) / 255.0
            if normalization == "minus_one_one":
                pixels = pixels * 2.0 - 1.0
            if "float16" in tensor_type:
                pixels = pixels.astype(np.float16)
            elif "double" in tensor_type:
                pixels = pixels.astype(np.float64)
        else:
            pixels = pixels.astype(np.uint8)
        if channel_index == 1:
            pixels = np.transpose(pixels, (2, 0, 1))
        if len(dimensions) == 4:
            pixels = np.expand_dims(pixels, axis=0)
        return pixels

    @staticmethod
    def _image_channel_index(dimensions: tuple[Any, ...]) -> int:
        first_candidate = 1 if len(dimensions) == 4 else 0
        last_candidate = len(dimensions) - 1
        first_dimension = dimensions[first_candidate]
        last_dimension = dimensions[last_candidate]

        def named_channel(dimension: Any) -> bool:
            return isinstance(dimension, str) and (
                dimension.casefold() in {"c", "ch"}
                or "channel" in dimension.casefold()
                or "color" in dimension.casefold()
            )

        if named_channel(first_dimension):
            return first_candidate
        if named_channel(last_dimension):
            return last_candidate
        first_is_channel = isinstance(first_dimension, int) and first_dimension in {1, 3, 4}
        last_is_channel = isinstance(last_dimension, int) and last_dimension in {1, 3, 4}
        if first_is_channel and not last_is_channel:
            return first_candidate
        if last_is_channel and not first_is_channel:
            return last_candidate
        raise ValueError("onnx_image_channel_axis_unknown")

    @staticmethod
    def _image_output(np: Any, Image: Any, output: Any, metadata_shape: Any) -> bytes | None:
        value = np.asarray(output)
        expected_shape = tuple(metadata_shape or ())
        if value.ndim == 4:
            if value.shape[0] != 1:
                return None
            value = value[0]
            if len(expected_shape) == 4:
                expected_shape = expected_shape[1:]
        if value.ndim != 3:
            return None
        try:
            channel_axis = RealAvatarEngine._image_channel_index(expected_shape)
        except ValueError:
            channel_axis = RealAvatarEngine._image_channel_index(tuple(value.shape))
        if channel_axis == 0:
            value = np.transpose(value, (1, 2, 0))
        if value.shape[-1] not in {1, 3, 4}:
            return None
        if value.dtype.kind == "f":
            if not np.isfinite(value).all():
                return None
            if value.min() >= 0 and value.max() <= 1:
                value = value * 255
            elif value.min() >= -1 and value.max() <= 1:
                value = (value + 1) * 127.5
            value = np.clip(value, 0, 255).astype(np.uint8)
        elif value.dtype != np.uint8:
            value = np.clip(value, 0, 255).astype(np.uint8)
        if value.shape[-1] == 1:
            value = value[:, :, 0]
        output_image = Image.fromarray(value).convert("RGB")
        if not 2 <= output_image.width <= 1920 or not 2 <= output_image.height <= 1080:
            return None
        import io

        buffer = io.BytesIO()
        output_image.save(buffer, format="JPEG", quality=85)
        return buffer.getvalue()

    async def audio_hook(self, pcm: bytes, utterance_id: str, seq: int, sample_rate: int, final: bool) -> None:
        await self.render_frame_from_audio(pcm, utterance_id, seq, sample_rate, final)


__all__ = ["RealAvatarEngine"]
