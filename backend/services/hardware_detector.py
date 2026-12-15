from __future__ import annotations

import importlib.util
import json
import logging
import os
import platform as _platform
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from backend.schemas import (
    DITTO_CUDA_DRIVER,
    MUSETALK_CUDA_DRIVER,
    MUSETALK_MLX_DRIVER,
    ONNX_COREML_DRIVER,
    ONNX_DIRECTML_DRIVER,
    REALTIME_DRIVER,
    HardwareModelsDetected,
    HardwareProfile,
    RealDriver,
)

LOGGER = logging.getLogger(__name__)
_CACHE_TTL_SEC = 10.0
_MODEL_DRIVERS: tuple[RealDriver, ...] = (
    MUSETALK_MLX_DRIVER,
    ONNX_COREML_DRIVER,
    MUSETALK_CUDA_DRIVER,
    DITTO_CUDA_DRIVER,
    ONNX_DIRECTML_DRIVER,
)


def _safe_run(command: list[str], *, timeout: float = 3.0) -> subprocess.CompletedProcess[str] | None:
    try:
        return subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _ram_gb() -> float:
    try:
        import psutil

        value = float(psutil.virtual_memory().total) / (1024**3)
    except (ImportError, OSError, AttributeError, TypeError, ValueError):
        value = 0.0
        if sys.platform == "darwin":
            result = _safe_run(["sysctl", "-n", "hw.memsize"])
            if result and result.returncode == 0:
                try:
                    value = float(result.stdout.strip()) / (1024**3)
                except ValueError:
                    value = 0.0
    return max(0.1, round(value, 1))


def _cpu_cores() -> int:
    try:
        import psutil

        count = psutil.cpu_count(logical=True)
    except (ImportError, OSError, AttributeError):
        count = os.cpu_count()
    return max(1, int(count or 1))


def _normalise_platform() -> str:
    system = sys.platform.lower()
    if system == "darwin":
        return "macos"
    if system.startswith("win"):
        return "windows"
    if system.startswith("linux"):
        return "linux"
    return "unknown"


def _normalise_arch() -> str:
    machine = _platform.machine().lower()
    if machine in {"arm64", "aarch64"}:
        return "arm64"
    if machine in {"x86_64", "amd64", "x64"}:
        return "x64"
    return "other"


def _mac_gpu() -> tuple[str, str, float]:
    result = _safe_run(["system_profiler", "SPDisplaysDataType", "-json"])
    if result is None or result.returncode != 0:
        return "apple", "Unknown", 0.0
    try:
        payload = json.loads(result.stdout)
        displays = payload.get("SPDisplaysDataType", [])
        names: list[str] = []
        for item in displays:
            if not isinstance(item, dict):
                continue
            name = item.get("sppci_model") or item.get("_name")
            if isinstance(name, str) and name.strip():
                names.append(name.strip())
        return "apple", ", ".join(dict.fromkeys(names)) or "Unknown", 0.0
    except (ValueError, TypeError, AttributeError):
        return "apple", "Unknown", 0.0


def _windows_gpu() -> tuple[str, str, float]:
    result = _safe_run([
        "nvidia-smi",
        "--query-gpu=name,memory.total",
        "--format=csv,noheader,nounits",
    ])
    if result and result.returncode == 0 and result.stdout.strip():
        first = result.stdout.strip().splitlines()[0]
        parts = [part.strip() for part in first.split(",", 1)]
        name = parts[0] or "Unknown"
        try:
            vram = float(parts[1]) / 1024 if len(parts) > 1 else 0.0
        except ValueError:
            vram = 0.0
        return "nvidia", name, round(max(0.0, vram), 1)

    powershell = _safe_run([
        "powershell",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,VideoProcessor | ConvertTo-Json -Compress",
    ])
    if powershell and powershell.returncode == 0:
        try:
            records = json.loads(powershell.stdout)
            if isinstance(records, dict):
                records = [records]
            if isinstance(records, list) and records:
                record = records[0]
                name = str(record.get("Name") or "Unknown").strip() or "Unknown"
                vendor_text = f"{name} {record.get('VideoProcessor') or ''}".lower()
                if "nvidia" in vendor_text or "geforce" in vendor_text:
                    vendor = "nvidia"
                elif "amd" in vendor_text or "radeon" in vendor_text:
                    vendor = "amd"
                elif "intel" in vendor_text:
                    vendor = "intel"
                else:
                    vendor = "none"
                try:
                    vram = float(record.get("AdapterRAM") or 0) / (1024**3)
                except (TypeError, ValueError):
                    vram = 0.0
                return vendor, name, round(max(0.0, vram), 1)
        except (ValueError, TypeError, AttributeError):
            LOGGER.debug("Unable to parse Windows GPU metadata", exc_info=True)
    return "none", "Unknown", 0.0


def _runtime_providers() -> set[str]:
    try:
        import onnxruntime

        providers = onnxruntime.get_available_providers()
        return {str(provider) for provider in providers}
    except (ImportError, OSError, RuntimeError, AttributeError):
        return set()


def _accelerators(platform_name: str, arch: str, gpu_vendor: str) -> list[str]:
    found: set[str] = {"webgl2"} if platform_name in {"macos", "windows"} else set()
    providers = _runtime_providers()
    if platform_name == "macos" and arch == "arm64":
        found.add("metal")
        try:
            mlx_installed = importlib.util.find_spec("mlx") is not None
        except (ImportError, ValueError, ModuleNotFoundError):
            mlx_installed = False
        if mlx_installed:
            version = _safe_run(["sw_vers", "-productVersion"])
            supported_os = True
            if version and version.returncode == 0:
                try:
                    supported_os = tuple(int(x) for x in version.stdout.strip().split(".")[:2]) >= (13, 5)
                except (ValueError, TypeError):
                    supported_os = False
            if supported_os:
                found.add("mlx")
        if "CoreMLExecutionProvider" in providers:
            found.add("coreml")
    if platform_name == "windows" and arch == "x64":
        if gpu_vendor == "nvidia" and "CUDAExecutionProvider" in providers:
            found.add("cuda")
        elif gpu_vendor == "nvidia":
            result = _safe_run(["nvidia-smi", "-L"])
            if result and result.returncode == 0:
                try:
                    import torch

                    if bool(torch.cuda.is_available()):
                        found.add("cuda")
                except (ImportError, OSError, RuntimeError, AttributeError):
                    LOGGER.debug("Torch CUDA probe unavailable", exc_info=True)
        if "DmlExecutionProvider" in providers:
            found.add("directml")
    return [name for name in ("webgl2", "metal", "mlx", "coreml", "cuda", "directml") if name in found]


def _models_root() -> Path:
    configured = os.environ.get("PERSONACAST_MODELS_DIR")
    if configured:
        return Path(configured).expanduser()
    if getattr(sys, "_MEIPASS", None):
        bundled = Path(str(sys._MEIPASS)) / "models"
        if bundled.exists():
            return bundled
    repo_models = Path(__file__).resolve().parents[2] / "models"
    if repo_models.exists():
        return repo_models
    data_dir = os.environ.get("PERSONACAST_DATA_DIR")
    if data_dir:
        return Path(data_dir).expanduser() / "models"
    return repo_models


def _safe_relative_file(root: Path, value: Any) -> Path | None:
    if not isinstance(value, str) or not value or Path(value).is_absolute():
        return None
    if ".." in Path(value).parts:
        return None
    candidate = (root / value).resolve()
    try:
        candidate.relative_to(root.resolve())
    except ValueError:
        return None
    return candidate


def _scan_manifest(driver: RealDriver, root: Path) -> bool:
    directory = root / driver
    manifest_path = directory / "manifest.json"
    try:
        with manifest_path.open("r", encoding="utf-8") as handle:
            manifest = json.load(handle)
    except (OSError, ValueError, TypeError):
        return False
    if not isinstance(manifest, dict) or manifest.get("schema_version") != 1 or manifest.get("driver") != driver:
        return False
    display_name = manifest.get("display_name")
    if not isinstance(display_name, str) or not 1 <= len(display_name) <= 80:
        return False
    files = manifest.get("files")
    entry = manifest.get("entry")
    if not isinstance(files, list) or not files or not isinstance(entry, str) or entry not in files:
        return False
    for item in files:
        path = _safe_relative_file(directory, item)
        if path is None:
            return False
        try:
            if not path.is_file() or path.stat().st_size <= 0:
                return False
        except OSError:
            return False
    return _safe_relative_file(directory, entry) is not None


class HardwareDetector:
    """Cross-platform hardware and local-model capability detector."""

    def __init__(self, models_dir: str | Path | None = None) -> None:
        self.models_dir = Path(models_dir).expanduser() if models_dir else _models_root()
        self._profile: HardwareProfile | None = None
        self._profile_at = 0.0
        self._telemetry_at = 0.0
        self._telemetry_cache: dict[str, float | int | None] = {}

    def scan_models(self) -> dict[RealDriver, bool]:
        root = self.models_dir
        return {driver: _scan_manifest(driver, root) for driver in _MODEL_DRIVERS}

    def refresh(self) -> HardwareProfile:
        self._profile = None
        self._profile_at = 0.0
        return self.profile(force=True)

    def detect(self, *, refresh: bool = False) -> HardwareProfile:
        return self.profile(force=refresh)

    def profile(self, *, force: bool = False) -> HardwareProfile:
        if self._profile is not None and not force and time.monotonic() - self._profile_at < _CACHE_TTL_SEC:
            return self._profile
        platform_name = _normalise_platform()
        arch = _normalise_arch()
        if platform_name == "macos":
            gpu_vendor, gpu_name, vram_gb = _mac_gpu()
        elif platform_name == "windows":
            gpu_vendor, gpu_name, vram_gb = _windows_gpu()
        else:
            gpu_vendor, gpu_name, vram_gb = "none", "Unknown", 0.0
        accelerators = _accelerators(platform_name, arch, gpu_vendor)
        detected = self.scan_models()
        candidates: list[RealDriver] = [REALTIME_DRIVER]
        if platform_name == "macos" and arch == "arm64":
            candidates = [driver for driver in (MUSETALK_MLX_DRIVER, ONNX_COREML_DRIVER) if detected[driver] and ((driver == MUSETALK_MLX_DRIVER and "mlx" in accelerators) or (driver == ONNX_COREML_DRIVER and "coreml" in accelerators)) and _ram_gb() >= 16]
            candidates.append(REALTIME_DRIVER)
        elif platform_name == "windows" and arch == "x64":
            if gpu_vendor == "nvidia" and "cuda" in accelerators:
                if detected[MUSETALK_CUDA_DRIVER] and vram_gb >= 6:
                    candidates.append(MUSETALK_CUDA_DRIVER)
                if detected[DITTO_CUDA_DRIVER] and vram_gb >= 8:
                    candidates.append(DITTO_CUDA_DRIVER)
            if detected[ONNX_DIRECTML_DRIVER] and "directml" in accelerators and (vram_gb >= 4 or _ram_gb() >= 16):
                candidates.append(ONNX_DIRECTML_DRIVER)
            if gpu_vendor != "nvidia":
                candidates = [ONNX_DIRECTML_DRIVER] if ONNX_DIRECTML_DRIVER in candidates else []
                candidates.append(REALTIME_DRIVER)
        ordered = [driver for driver in (MUSETALK_MLX_DRIVER, ONNX_COREML_DRIVER, MUSETALK_CUDA_DRIVER, DITTO_CUDA_DRIVER, ONNX_DIRECTML_DRIVER, REALTIME_DRIVER) if driver in candidates]
        profile = HardwareProfile(
            platform=platform_name if platform_name in {"macos", "windows", "linux"} else "unknown",
            arch=arch if arch in {"arm64", "x64", "other"} else "other",
            cpu_cores=_cpu_cores(),
            ram_gb=_ram_gb(),
            gpu_vendor=gpu_vendor if gpu_vendor in {"apple", "nvidia", "amd", "intel", "none"} else "none",
            gpu_name=gpu_name or "Unknown",
            vram_gb=max(0.0, float(vram_gb)),
            accelerators=accelerators,
            recommended_driver=ordered[0],
            available_drivers=ordered,
            models_detected=HardwareModelsDetected.model_validate(detected),
        )
        self._profile = profile
        self._profile_at = time.monotonic()
        return profile

    get_profile = profile

    def get_telemetry(self, *, force: bool = False) -> dict[str, float | int | None]:
        now = time.monotonic()
        if self._telemetry_cache and not force and now - self._telemetry_at < 1.0:
            return dict(self._telemetry_cache)
        cpu_percent = 0.0
        memory_mb = 0.0
        try:
            import psutil

            cpu_percent = float(psutil.cpu_percent(interval=None))
            memory_mb = float(psutil.Process(os.getpid()).memory_info().rss) / (1024**2)
        except (ImportError, OSError, AttributeError, ValueError):
            LOGGER.debug("psutil telemetry probe unavailable", exc_info=True)
        gpu_util: float | None = None
        vram_used_mb: int | None = None
        profile = self.profile()
        if profile.gpu_vendor == "nvidia" and "cuda" in profile.accelerators:
            result = _safe_run(["nvidia-smi", "--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"])
            if result and result.returncode == 0:
                try:
                    parts = [part.strip() for part in result.stdout.strip().splitlines()[0].split(",", 1)]
                    gpu_util = float(parts[0])
                    vram_used_mb = int(float(parts[1]))
                except (IndexError, ValueError):
                    LOGGER.debug("Unable to parse NVIDIA telemetry", exc_info=True)
        self._telemetry_cache = {"cpu_percent": cpu_percent, "memory_mb": memory_mb, "gpu_util": gpu_util, "vram_used_mb": vram_used_mb}
        self._telemetry_at = now
        return dict(self._telemetry_cache)

    def model_path(self, driver: RealDriver) -> Path | None:
        if driver == REALTIME_DRIVER or driver not in _MODEL_DRIVERS:
            return None
        if not self.scan_models().get(driver, False):
            return None
        try:
            with (self.models_dir / driver / "manifest.json").open("r", encoding="utf-8") as handle:
                manifest = json.load(handle)
            return _safe_relative_file(self.models_dir / driver, manifest.get("entry"))
        except (OSError, ValueError, TypeError):
            return None
