# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller specification for the PersonaCast backend sidecar."""

import importlib.util
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules


ROOT = Path(SPEC).resolve().parent
if str(ROOT.parent) not in sys.path:
    sys.path.insert(0, str(ROOT.parent))


def _module_available(module_name: str) -> bool:
    """Return whether a module can be discovered in this build environment."""

    try:
        return importlib.util.find_spec(module_name) is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def _collect_available_submodules(module_names: list[str]) -> list[str]:
    """Collect submodules only for packages installed on the current runner."""

    collected: list[str] = []
    for module_name in module_names:
        if _module_available(module_name):
            collected.extend(collect_submodules(module_name))
    return collected


core_modules = [
    "uvicorn",
    "fastapi",
    "starlette",
    "anyio",
    "pydantic",
    "httpx",
    "websockets",
    "multipart",
    "PIL",
    "mss",
    "psutil",
    "platformdirs",
    "backend",
]

explicit_hiddenimports = [
    *core_modules,
    "brotli",
    "uvicorn.logging",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.websockets_impl",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "websockets.asyncio.client",
    "websockets.asyncio.server",
    "websockets.legacy.server",
    "websockets.legacy.client",
    "backend.main",
    "backend.schemas",
    "backend.config_store",
    "backend.routers",
    "backend.services",
    "backend.directors",
    "backend.protocol",
]

optional_modules = [
    module_name
    for module_name in ("onnxruntime", "mlx")
    if _module_available(module_name)
]

hiddenimports = list(
    dict.fromkeys(
        [
            *explicit_hiddenimports,
            *optional_modules,
            *_collect_available_submodules(core_modules),
            *_collect_available_submodules(optional_modules),
        ]
    )
)

static_dir = ROOT / "static"
compliance_file = ROOT / "data" / "compliance_terms.txt"
datas = []
if static_dir.is_dir():
    datas.append((str(static_dir), "static"))
if compliance_file.is_file():
    datas.append((str(compliance_file), "data"))

a = Analysis(
    [str(ROOT / "main.py")],
    pathex=[str(ROOT.parent)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="personacast-backend",
    console=True,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="personacast-backend",
)
