from __future__ import annotations

import asyncio
import base64
import hashlib
import json
from typing import Any
from uuid import uuid4

from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from backend.schemas import StageLayout
from backend.services.broadcast_apps import (
    OBS_SCENE_NAME,
    OBS_SOURCE_NAME,
    build_obs_browser_source_settings,
    build_stage_url,
)

_OPEN_TIMEOUT_SECONDS = 3.0
_REQUEST_TIMEOUT_SECONDS = 3.0
_STARTUP_READY_TIMEOUT_SECONDS = 8.0
_STARTUP_RETRY_INTERVAL_SECONDS = 0.25
_OBS_CONNECT_LOCK = asyncio.Lock()


class ObsWebSocketError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)


class _ObsRequestError(Exception):
    def __init__(self, request_type: str, code: Any) -> None:
        super().__init__(request_type)
        self.code = code


async def _open_connection(port: int) -> Any:
    endpoint = f"ws://127.0.0.1:{port}"
    loop = asyncio.get_running_loop()
    deadline = loop.time() + _STARTUP_READY_TIMEOUT_SECONDS

    while True:
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise ObsWebSocketError("OBS_CONNECT_FAILED")

        try:
            return await connect(
                endpoint,
                open_timeout=min(_OPEN_TIMEOUT_SECONDS, remaining),
                close_timeout=1.0,
                max_size=1_048_576,
                proxy=None,
            )
        except ConnectionRefusedError as exc:
            remaining = deadline - loop.time()
            if remaining <= 0:
                raise ObsWebSocketError("OBS_CONNECT_FAILED") from exc
            await asyncio.sleep(min(_STARTUP_RETRY_INTERVAL_SECONDS, remaining))
        except Exception as exc:
            raise ObsWebSocketError("OBS_CONNECT_FAILED") from exc


async def _receive_message(connection: Any) -> dict[str, Any]:
    raw_message = await asyncio.wait_for(
        connection.recv(),
        timeout=_REQUEST_TIMEOUT_SECONDS,
    )
    if not isinstance(raw_message, str):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    try:
        message = json.loads(raw_message)
    except json.JSONDecodeError as exc:
        raise ObsWebSocketError("OBS_CONNECT_FAILED") from exc
    if not isinstance(message, dict):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")
    return message


async def _send_message(connection: Any, message: dict[str, Any]) -> None:
    await asyncio.wait_for(
        connection.send(json.dumps(message)),
        timeout=_REQUEST_TIMEOUT_SECONDS,
    )


def _authentication_response(password: str, salt: str, challenge: str) -> str:
    secret = base64.b64encode(
        hashlib.sha256((password + salt).encode("utf-8")).digest()
    ).decode("ascii")
    return base64.b64encode(
        hashlib.sha256((secret + challenge).encode("utf-8")).digest()
    ).decode("ascii")


async def _identify(connection: Any, password: str | None) -> None:
    hello = await _receive_message(connection)
    hello_data = hello.get("d")
    if hello.get("op") != 0 or not isinstance(hello_data, dict):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    version = hello_data.get("obsWebSocketVersion")
    rpc_version = hello_data.get("rpcVersion")
    if (
        not isinstance(version, str)
        or not version.startswith("5.")
        or type(rpc_version) is not int
        or rpc_version < 1
    ):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    authentication = hello_data.get("authentication")
    identify_data: dict[str, Any] = {
        "rpcVersion": rpc_version,
        "eventSubscriptions": 0,
    }
    if authentication is not None:
        if not isinstance(authentication, dict):
            raise ObsWebSocketError("OBS_CONNECT_FAILED")
        salt = authentication.get("salt")
        challenge = authentication.get("challenge")
        if not isinstance(salt, str) or not isinstance(challenge, str):
            raise ObsWebSocketError("OBS_CONNECT_FAILED")
        if not password:
            raise ObsWebSocketError("OBS_AUTH_FAILED")
        identify_data["authentication"] = _authentication_response(
            password,
            salt,
            challenge,
        )

    try:
        await _send_message(connection, {"op": 1, "d": identify_data})
        identified = await _receive_message(connection)
    except ConnectionClosed as exc:
        close_code = exc.rcvd.code if exc.rcvd is not None else None
        error_code = "OBS_AUTH_FAILED" if close_code == 4008 else "OBS_CONNECT_FAILED"
        raise ObsWebSocketError(error_code) from exc
    if identified.get("op") != 2 or not isinstance(identified.get("d"), dict):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")


async def _request(
    connection: Any,
    request_type: str,
    request_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    request_id = str(uuid4())
    data: dict[str, Any] = {
        "requestType": request_type,
        "requestId": request_id,
    }
    if request_data is not None:
        data["requestData"] = request_data

    await _send_message(connection, {"op": 6, "d": data})
    response = await _receive_message(connection)
    response_data = response.get("d")
    if (
        response.get("op") != 7
        or not isinstance(response_data, dict)
        or response_data.get("requestId") != request_id
    ):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    request_status = response_data.get("requestStatus")
    response_payload = response_data.get("responseData", {})
    if not isinstance(request_status, dict) or not isinstance(response_payload, dict):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")
    if request_status.get("result") is not True:
        raise _ObsRequestError(request_type, request_status.get("code"))
    return response_payload


async def _ensure_scene(connection: Any) -> None:
    scene_list = await _request(connection, "GetSceneList")
    scenes = scene_list.get("scenes")
    if not isinstance(scenes, list):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    scene_exists = any(
        isinstance(scene, dict) and scene.get("sceneName") == OBS_SCENE_NAME
        for scene in scenes
    )
    if not scene_exists:
        try:
            await _request(
                connection,
                "CreateScene",
                {"sceneName": OBS_SCENE_NAME},
            )
        except _ObsRequestError as exc:
            error_code = "OBS_SCENE_CONFLICT" if exc.code == 701 else "OBS_CONNECT_FAILED"
            raise ObsWebSocketError(error_code) from exc


async def _ensure_browser_source(
    connection: Any,
    layout: StageLayout,
    stage_url: str,
) -> None:
    input_list = await _request(connection, "GetInputList")
    inputs = input_list.get("inputs")
    if not isinstance(inputs, list):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")

    existing_input = next(
        (
            item
            for item in inputs
            if isinstance(item, dict) and item.get("inputName") == OBS_SOURCE_NAME
        ),
        None,
    )
    settings = build_obs_browser_source_settings(layout, stage_url)
    if existing_input is not None:
        if existing_input.get("inputKind") != "browser_source":
            raise ObsWebSocketError("OBS_SCENE_CONFLICT")
        await _request(
            connection,
            "SetInputSettings",
            {
                "inputName": OBS_SOURCE_NAME,
                "inputSettings": settings,
                "overlay": False,
            },
        )
    else:
        try:
            await _request(
                connection,
                "CreateInput",
                {
                    "sceneName": OBS_SCENE_NAME,
                    "inputName": OBS_SOURCE_NAME,
                    "inputKind": "browser_source",
                    "inputSettings": settings,
                    "sceneItemEnabled": True,
                },
            )
        except _ObsRequestError as exc:
            error_code = "OBS_SCENE_CONFLICT" if exc.code == 701 else "OBS_CONNECT_FAILED"
            raise ObsWebSocketError(error_code) from exc

    scene_items = await _request(
        connection,
        "GetSceneItemList",
        {"sceneName": OBS_SCENE_NAME},
    )
    items = scene_items.get("sceneItems")
    if not isinstance(items, list):
        raise ObsWebSocketError("OBS_CONNECT_FAILED")
    existing_item = next(
        (
            item
            for item in items
            if isinstance(item, dict) and item.get("sourceName") == OBS_SOURCE_NAME
        ),
        None,
    )
    if existing_item is None:
        await _request(
            connection,
            "CreateSceneItem",
            {
                "sceneName": OBS_SCENE_NAME,
                "sourceName": OBS_SOURCE_NAME,
                "sceneItemEnabled": True,
            },
        )
    elif existing_item.get("sceneItemEnabled") is False:
        scene_item_id = existing_item.get("sceneItemId")
        if type(scene_item_id) is not int:
            raise ObsWebSocketError("OBS_CONNECT_FAILED")
        await _request(
            connection,
            "SetSceneItemEnabled",
            {
                "sceneName": OBS_SCENE_NAME,
                "sceneItemId": scene_item_id,
                "sceneItemEnabled": True,
            },
        )


async def ensure_obs_scene(
    layout: StageLayout,
    port: int,
    password: str | None,
) -> dict[str, Any]:
    async with _OBS_CONNECT_LOCK:
        stage_url = build_stage_url(layout)
        try:
            connection = await _open_connection(port)
            async with connection:
                await _identify(connection, password)
                await _ensure_scene(connection)
                await _ensure_browser_source(connection, layout, stage_url)
                await _request(
                    connection,
                    "SetCurrentProgramScene",
                    {"sceneName": OBS_SCENE_NAME},
                )
        except ObsWebSocketError:
            raise
        except Exception as exc:
            raise ObsWebSocketError("OBS_CONNECT_FAILED") from exc

        return {
            "layout": layout,
            "stage_url": stage_url,
            "scene_name": OBS_SCENE_NAME,
            "source_name": OBS_SOURCE_NAME,
            "program_scene_selected": True,
        }
