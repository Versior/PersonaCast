from __future__ import annotations

import argparse
import asyncio
import os
import signal
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

import psutil
import uvicorn
from fastapi import FastAPI, Request, WebSocket
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend import CONTRACT_VERSION
from backend.runtime import AppRuntime
from backend.routers import ApiRouterError, api_error, error_response, map_exception
from backend.routers.assets import router as assets_router
from backend.routers.avatar import router as avatar_router
from backend.routers.compliance import router as compliance_router
from backend.routers.config import router as config_router
from backend.routers.danmaku import router as danmaku_router
from backend.routers.health import router as health_router
from backend.routers.knowledge import router as knowledge_router
from backend.routers.mode import router as mode_router
from backend.routers.monitor import router as monitor_router
from backend.routers.operator import router as operator_router
from backend.routers.products import router as products_router
from backend.routers.screen import router as screen_router
from backend.routers.session import router as session_router
from backend.routers.story import router as story_router
from backend.routers.system import router as system_router
from backend.routers.talents import router as talents_router
from backend.routers.templates import router as templates_router
from backend.routers.viewers import router as viewers_router
from backend.services.platform_catalog import BRIDGE_ALLOWED_ORIGINS

APP_VERSION = os.environ.get("PERSONACAST_APP_VERSION", "1.0.0")


def _static_root() -> Path:
    bundle_root = getattr(sys, "_MEIPASS", None)
    if isinstance(bundle_root, str):
        packaged = Path(bundle_root) / "static"
        if packaged.is_dir():
            return packaged
    return Path(__file__).resolve().parent / "static"


def _media_root(runtime: AppRuntime) -> Path:
    if runtime.asset_store is None:
        raise api_error("SERVICE_UNAVAILABLE", "资产存储尚未就绪")
    root = runtime.asset_store.assets_dir.resolve()
    if root.is_symlink() or not root.is_dir():
        raise api_error("SERVICE_UNAVAILABLE", "资产存储尚未就绪")
    return root


def _parent_alive(parent_pid: int) -> bool:
    try:
        return psutil.pid_exists(parent_pid)
    except (OSError, psutil.Error):
        try:
            os.kill(parent_pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        except OSError:
            return False
        return True


async def _parent_watchdog(app: FastAPI) -> None:
    raw_pid = os.environ.get("PERSONACAST_PARENT_PID")
    if raw_pid is None:
        return
    try:
        parent_pid = int(raw_pid)
    except ValueError:
        return
    if parent_pid <= 0:
        return
    while True:
        await asyncio.sleep(5)
        if not _parent_alive(parent_pid):
            runtime: AppRuntime = app.state.runtime
            await runtime.shutdown()
            os.kill(os.getpid(), signal.SIGTERM)
            return


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    runtime = AppRuntime(app_version=APP_VERSION, contract_version=CONTRACT_VERSION)
    app.state.runtime = runtime
    watchdog: asyncio.Task[None] | None = None
    try:
        await runtime.start()
        watchdog = asyncio.create_task(_parent_watchdog(app), name="parent-watchdog")
        app.state.parent_watchdog = watchdog
        yield
    finally:
        if watchdog is not None:
            watchdog.cancel()
            await asyncio.gather(watchdog, return_exceptions=True)
        await runtime.shutdown()


def create_app() -> FastAPI:
    app = FastAPI(title="PersonaCast Backend", version=APP_VERSION, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys((
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:8765",
            "http://localhost:8765",
            *BRIDGE_ALLOWED_ORIGINS,
        ))),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    app.include_router(health_router)
    app.include_router(system_router)
    app.include_router(config_router)
    app.include_router(compliance_router)
    app.include_router(templates_router)
    app.include_router(viewers_router)
    app.include_router(session_router)
    app.include_router(mode_router)
    app.include_router(monitor_router)
    app.include_router(avatar_router)
    app.include_router(products_router)
    app.include_router(knowledge_router)
    app.include_router(talents_router)
    app.include_router(story_router)
    app.include_router(danmaku_router)
    app.include_router(operator_router)
    app.include_router(screen_router)
    app.include_router(assets_router)

    static_root = _static_root()
    assets_root = static_root / "assets"
    demo_root = static_root / "demo"
    if assets_root.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_root, check_dir=True), name="static-assets")
    if demo_root.is_dir():
        app.mount("/demo", StaticFiles(directory=demo_root, check_dir=True), name="demo-assets")

    @app.middleware("http")
    async def static_cache_headers(request: Request, call_next: Any) -> Any:
        response = await call_next(request)
        if request.url.path.startswith("/assets/") and response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif request.url.path.startswith("/demo/") and response.status_code == 200:
            response.headers["Cache-Control"] = "no-cache"
        elif request.url.path.startswith("/media/") and response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=3600"
        return response

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/console", status_code=302)

    @app.get("/console", include_in_schema=False)
    @app.get("/console/", include_in_schema=False)
    async def console() -> FileResponse:
        page = static_root / "console.html"
        if not page.is_file():
            raise api_error("NOT_FOUND", "控制台页面不存在")
        return FileResponse(page)

    @app.get("/stage", include_in_schema=False)
    @app.get("/stage/", include_in_schema=False)
    async def stage() -> FileResponse:
        page = static_root / "stage.html"
        if not page.is_file():
            raise api_error("NOT_FOUND", "舞台页面不存在")
        return FileResponse(page)

    @app.get("/media/{relative_path:path}", include_in_schema=False)
    async def media(relative_path: str, request: Request) -> FileResponse:
        runtime: AppRuntime = request.app.state.runtime
        root_dir = _media_root(runtime)
        file_path = (root_dir / relative_path).resolve()
        try:
            file_path.relative_to(root_dir)
        except ValueError:
            raise api_error("NOT_FOUND", "资源不存在") from None
        if not file_path.is_file():
            raise api_error("NOT_FOUND", "资源不存在")
        return FileResponse(file_path)

    @app.websocket("/ws/stage")
    async def stage_socket(websocket: WebSocket) -> None:
        runtime: AppRuntime = websocket.app.state.runtime
        if runtime.stage_hub is None:
            await websocket.close(code=1013, reason="try_again_later")
            return
        await runtime.stage_hub.handle_websocket(websocket)

    @app.exception_handler(ApiRouterError)
    async def api_router_error_handler(_: Request, exc: ApiRouterError) -> JSONResponse:
        return error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def request_validation_error_handler(_: Request, __: RequestValidationError) -> JSONResponse:
        return error_response(api_error("INVALID_ARGUMENT", "请求参数无效"))

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 404:
            error = api_error("NOT_FOUND", "请求的路径不存在")
        elif exc.status_code == 405:
            error = api_error("METHOD_NOT_ALLOWED", "请求方法不受支持")
        elif exc.status_code == 413:
            error = api_error("PAYLOAD_TOO_LARGE", "请求内容超过大小限制")
        else:
            error = api_error("INTERNAL_ERROR", "服务暂时不可用")
        return error_response(error)

    @app.exception_handler(Exception)
    async def unexpected_error_handler(_: Request, exc: Exception) -> JSONResponse:
        return error_response(map_exception(exc))

    return app


app = create_app()


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="PersonaCast backend sidecar")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if args.host != "127.0.0.1":
        parser.error("Sidecar 只能绑定 127.0.0.1")
    if not 1 <= args.port <= 65535:
        parser.error("端口必须在 1 到 65535 之间")
    return args


if __name__ == "__main__":
    arguments = _parse_args()
    uvicorn.run(app, host="127.0.0.1", port=arguments.port)
