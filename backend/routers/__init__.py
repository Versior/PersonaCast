"""HTTP router helpers for the PersonaCast sidecar."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse


@dataclass
class ApiRouterError(Exception):
    code: str
    message: str
    status_code: int = 400


_STATUS_BY_CODE = {
    "INVALID_ARGUMENT": 400,
    "SCREEN_PERMISSION_DENIED": 403,
    "NOT_FOUND": 404,
    "METHOD_NOT_ALLOWED": 405,
    "SESSION_ALREADY_ACTIVE": 409,
    "SESSION_NOT_ACTIVE": 409,
    "CONFIG_INCOMPLETE": 409,
    "AVATAR_DRIVER_UNAVAILABLE": 409,
    "DANMAKU_ALREADY_CONNECTED": 409,
    "SLOT_CONFLICT": 409,
    "DUPLICATE_ID": 409,
    "VOTE_CLOSED": 409,
    "DUPLICATE_VOTE": 409,
    "STORY_NOT_ACTIVE": 409,
    "PAYLOAD_TOO_LARGE": 413,
    "UNSUPPORTED_MEDIA_TYPE": 415,
    "INTERNAL_ERROR": 500,
    "UPSTREAM_AUTH_FAILED": 502,
    "UPSTREAM_UNAVAILABLE": 502,
    "PLATFORM_CONNECT_FAILED": 502,
    "SERVICE_UNAVAILABLE": 503,
}
_KNOWN_CODES = frozenset(_STATUS_BY_CODE)
_ERROR_MESSAGES = {
    "INVALID_ARGUMENT": "请求参数无效",
    "NOT_FOUND": "请求的资源不存在",
    "SESSION_ALREADY_ACTIVE": "当前已有活动会话",
    "SESSION_NOT_ACTIVE": "当前没有活动会话",
    "CONFIG_INCOMPLETE": "启动会话所需配置不完整",
    "AVATAR_DRIVER_UNAVAILABLE": "所选真人驱动当前不可用",
    "DANMAKU_ALREADY_CONNECTED": "该平台已连接弹幕",
    "SLOT_CONFLICT": "商品顺序号已被占用",
    "DUPLICATE_ID": "故事中存在重复的标识符",
    "VOTE_CLOSED": "当前投票已结束",
    "DUPLICATE_VOTE": "本轮已提交过投票",
    "STORY_NOT_ACTIVE": "当前故事尚未激活",
    "PAYLOAD_TOO_LARGE": "上传文件超过大小限制",
    "UNSUPPORTED_MEDIA_TYPE": "上传文件类型不受支持",
    "SCREEN_PERMISSION_DENIED": "系统未授予屏幕录制权限",
    "PLATFORM_CONNECT_FAILED": "弹幕平台连接失败",
    "UPSTREAM_AUTH_FAILED": "上游服务认证失败",
    "UPSTREAM_UNAVAILABLE": "上游服务暂时不可用",
    "SERVICE_UNAVAILABLE": "服务暂时不可用",
}


def api_error(code: str, message: str, status_code: int | None = None) -> ApiRouterError:
    if code not in _KNOWN_CODES:
        code = "INTERNAL_ERROR"
    return ApiRouterError(code, message, status_code or _STATUS_BY_CODE.get(code, 500))


def error_response(error: ApiRouterError) -> JSONResponse:
    return JSONResponse(
        status_code=error.status_code,
        content={"ok": False, "error": {"code": error.code, "message": error.message}},
    )


def ok_response(data: Any, status_code: int = 200) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content=jsonable_encoder({"ok": True, "data": data}),
    )


def get_runtime(request: Request) -> Any:
    runtime = getattr(request.app.state, "runtime", None)
    if runtime is None:
        raise api_error("SERVICE_UNAVAILABLE", "Sidecar 尚未完成启动")
    return runtime


async def invoke(call: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    try:
        value = call(*args, **kwargs)
        if isinstance(value, Awaitable):
            return await value
        return value
    except ApiRouterError:
        raise
    except Exception as exc:
        raise map_exception(exc) from None


def map_exception(exc: Exception) -> ApiRouterError:
    if isinstance(exc, ApiRouterError):
        return exc
    code = getattr(exc, "code", None)
    if not isinstance(code, str):
        code = str(exc) if str(exc) in _KNOWN_CODES else None
    if isinstance(exc, KeyError):
        code = "NOT_FOUND"
    if isinstance(exc, ValueError):
        code = "INVALID_ARGUMENT"
    if isinstance(exc, FileNotFoundError):
        code = "NOT_FOUND"
    if isinstance(exc, OSError) and code is None:
        code = "INTERNAL_ERROR"
    if isinstance(exc, ValueError) and exc.__class__.__name__ == "AssetValidationError":
        message = str(exc).lower()
        if "大小" in message or "超限" in message:
            code = "PAYLOAD_TOO_LARGE"
        elif "类型" in message or "类别" in message:
            code = "UNSUPPORTED_MEDIA_TYPE"
        else:
            code = "INVALID_ARGUMENT"
    runtime_codes = {
        "SESSION_ALREADY_ACTIVE": "SESSION_ALREADY_ACTIVE",
        "SESSION_NOT_ACTIVE": "SESSION_NOT_ACTIVE",
        "CONFIG_INCOMPLETE": "CONFIG_INCOMPLETE",
        "AVATAR_DRIVER_UNAVAILABLE": "AVATAR_DRIVER_UNAVAILABLE",
        "already_connected": "DANMAKU_ALREADY_CONNECTED",
        "DANMAKU_ALREADY_CONNECTED": "DANMAKU_ALREADY_CONNECTED",
        "SCREEN_PERMISSION_DENIED": "SCREEN_PERMISSION_DENIED",
        "PLATFORM_CONNECT_FAILED": "PLATFORM_CONNECT_FAILED",
        "VOTE_CLOSED": "VOTE_CLOSED",
        "DUPLICATE_VOTE": "DUPLICATE_VOTE",
        "STORY_NOT_ACTIVE": "STORY_NOT_ACTIVE",
        "DUPLICATE_ID": "DUPLICATE_ID",
        "SLOT_CONFLICT": "SLOT_CONFLICT",
        "UPSTREAM_AUTH_FAILED": "UPSTREAM_AUTH_FAILED",
        "UPSTREAM_UNAVAILABLE": "UPSTREAM_UNAVAILABLE",
        "httpx_unavailable": "PLATFORM_CONNECT_FAILED",
        "websocket_unavailable": "PLATFORM_CONNECT_FAILED",
    }
    if isinstance(exc, RuntimeError):
        runtime_message = str(exc)
        runtime_code = runtime_message.split(":", 1)[0]
        if runtime_code in runtime_codes:
            code = runtime_codes[runtime_code]
        if exc.__class__.__name__ == "ScreenPermissionDeniedError":
            code = "SCREEN_PERMISSION_DENIED"
    if isinstance(exc, (TimeoutError, ConnectionError)):
        code = "UPSTREAM_UNAVAILABLE"
    if isinstance(code, str) and code in _KNOWN_CODES:
        return api_error(code, _ERROR_MESSAGES.get(code, "服务暂时不可用"))
    return api_error("INTERNAL_ERROR", "服务暂时不可用")


def dump_model(value: Any, *, exclude_none: bool = False) -> dict[str, Any]:
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json", by_alias=True, exclude_none=exclude_none)
    if isinstance(value, Mapping):
        return dict(value)
    raise api_error("INVALID_ARGUMENT", "请求数据格式无效")


__all__ = [
    "ApiRouterError",
    "api_error",
    "error_response",
    "get_runtime",
    "dump_model",
    "invoke",
    "map_exception",
    "ok_response",
]
