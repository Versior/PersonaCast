from __future__ import annotations

import asyncio
import base64
import heapq
import json
import logging
import math
import random
import struct
import time
import zlib
from collections import deque
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from backend.services.platform_catalog import CANONICAL_PLATFORMS

try:
    import brotli  # type: ignore
except ImportError:  # pragma: no cover
    brotli = None
try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None
try:
    import websockets
except ImportError:  # pragma: no cover
    websockets = None

LOGGER = logging.getLogger(__name__)
EVENT_TYPES = {"chat", "gift", "superchat", "join", "order", "like"}
BILI_ROOM_INIT = "https://api.live.bilibili.com/room/v1/Room/room_init"
BILI_DANMU_INFO = "https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo"
BILI_BUVID_SPI = "https://api.bilibili.com/x/frontend/finger/spi"
BILI_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


def _ulid(prefix: str) -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    value = (int(time.time() * 1000) << 80) | random.getrandbits(80)
    chars = []
    for _ in range(26):
        chars.append(alphabet[value & 31])
        value >>= 5
    return prefix + "".join(reversed(chars))


@dataclass(order=True)
class _QueueItem:
    order: tuple[int, int] = field(init=False)
    priority: int
    sequence: int
    event: dict[str, Any] = field(compare=False)
    enqueued_at: float = field(compare=False, default_factory=time.monotonic)

    def __post_init__(self) -> None:
        self.order = (self.priority, self.sequence)


class DanmakuHub:
    """Unified multi-platform event hub with priority scheduling."""

    MAX_QUEUE_SIZE = 500
    MAX_P2_QUEUE_SIZE = 50
    P2_WINDOW_SEC = 2.0

    def __init__(
        self,
        stage_hub: Any | None = None,
        event_callback: Callable[[dict[str, Any]], Awaitable[None] | None] | None = None,
        interrupt_callback: Callable[..., Awaitable[None] | None] | None = None,
    ) -> None:
        self.stage_hub = stage_hub
        self.event_callback = event_callback
        self.interrupt_callback = interrupt_callback
        self._queue: list[_QueueItem] = []
        self._sequence = 0
        self._condition = asyncio.Condition()
        self._history: deque[dict[str, Any]] = deque(maxlen=200)
        self._connections: dict[str, dict[str, Any]] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._dedup: dict[tuple[str, str, str, str, str], float] = {}
        self._p2_windows: dict[tuple[str, str, str], tuple[float, _QueueItem]] = {}
        self._stopping = False

    @property
    def history(self) -> list[dict[str, Any]]:
        return list(self._history)

    @property
    def connections(self) -> dict[str, dict[str, Any]]:
        return {k: dict(v) for k, v in self._connections.items()}

    @property
    def connected(self) -> bool:
        return any(connection.get("connected", False) for connection in self._connections.values())

    def _priority(self, event_type: str, priority: str | None) -> tuple[str, int]:
        if priority in {"P0", "P1", "P2"}:
            value = priority
        elif event_type in {"gift", "superchat", "order"}:
            value = "P0"
        elif event_type in {"join", "like"}:
            value = "P2"
        else:
            value = "P1"
        return value, int(value[1])

    async def _broadcast(self, event: dict[str, Any]) -> None:
        self._history.append(dict(event))
        if self.stage_hub is not None:
            try:
                result = self.stage_hub.broadcast_danmaku_event(event)
                if asyncio.iscoroutine(result):
                    await result
            except Exception:
                LOGGER.exception("failed to broadcast danmaku event")

    async def ingest_event(
        self,
        *,
        platform: str,
        user: str,
        text: str,
        event_type: str = "chat",
        priority: str | None = None,
        gift_name: str | None = None,
        gift_value: float | None = None,
        product_name: str | None = None,
        room_id: str | None = None,
        created_at_ms: int | None = None,
    ) -> dict[str, Any]:
        if platform not in CANONICAL_PLATFORMS:
            raise ValueError("invalid platform")
        if event_type not in EVENT_TYPES:
            raise ValueError("invalid event_type")
        user = user.strip()
        text = text.strip()
        if not user or not text:
            raise ValueError("user and text are required")
        priority_name, priority_num = self._priority(event_type, priority)
        timestamp = _now_ms() if created_at_ms is None else int(created_at_ms)
        normalized_gift_value: float | None = None
        if gift_value is not None and not isinstance(gift_value, bool):
            try:
                parsed_gift_value = float(gift_value)
            except (ValueError, TypeError):
                parsed_gift_value = None
            if (
                parsed_gift_value is not None
                and math.isfinite(parsed_gift_value)
                and parsed_gift_value >= 0
            ):
                normalized_gift_value = parsed_gift_value
        event = {
            "id": _ulid("dm_"),
            "platform": platform,
            "user": user[:64],
            "text": text[:500],
            "event_type": event_type,
            "priority": priority_name,
            "product_name": product_name[:120] if product_name else None,
            "gift_name": str(gift_name)[:80] if gift_name else None,
            "gift_value": normalized_gift_value,
            "dropped": False,
            "drop_reason": None,
            "created_at_ms": timestamp,
        }
        now = time.monotonic()
        room_key = str(room_id or self._connections.get(platform, {}).get("room_id", "")).strip().casefold()
        dedup_key = (
            platform,
            room_key,
            event_type,
            event["user"].casefold(),
            event["text"].casefold(),
        )
        old = self._dedup.get(dedup_key)
        if old is not None and now - old <= 1.0:
            event["dropped"] = True
            event["drop_reason"] = "duplicate"
            await self._broadcast(event)
            return {"event": event, "queued": False, "dropped": True, "drop_reason": "duplicate"}
        self._dedup[dedup_key] = now
        self._prune_dedup(now)

        queued = True
        drop_reason: str | None = None
        evicted: dict[str, Any] | None = None
        async with self._condition:
            self._prune_p2_windows_locked(now)
            window_key = (platform, event_type, event["text"][:80].casefold())
            existing = self._p2_windows.get(window_key) if priority_name == "P2" else None
            if existing and now - existing[0] <= self.P2_WINDOW_SEC:
                queued = False
                drop_reason = "p2_aggregated"
            elif priority_name == "P2" and sum(
                item.priority == 2 for item in self._queue
            ) >= self.MAX_P2_QUEUE_SIZE:
                queued = False
                drop_reason = "p2_queue_full"
            else:
                candidate = None
                if len(self._queue) >= self.MAX_QUEUE_SIZE:
                    eligible = [item for item in self._queue if item.priority > priority_num]
                    if eligible:
                        candidate = max(eligible, key=lambda item: (item.priority, -item.sequence))
                    else:
                        queued = False
                        drop_reason = "queue_full"
                if (
                    queued
                    and priority_name == "P0"
                    and event_type in {"chat", "order", "gift", "superchat"}
                ):
                    await self._interrupt_p0()
                if queued:
                    if candidate is not None:
                        self._queue.remove(candidate)
                        heapq.heapify(self._queue)
                        self._remove_p2_window_locked(candidate)
                        evicted = dict(candidate.event)
                        evicted["dropped"] = True
                        evicted["drop_reason"] = "queue_full"
                    item = self._enqueue_locked(event, priority_num)
                    if priority_name == "P2":
                        self._p2_windows[window_key] = (now, item)
                else:
                    event["dropped"] = True
                    event["drop_reason"] = drop_reason
            self._condition.notify()
        if evicted is not None:
            await self._broadcast(evicted)
        await self._broadcast(event)
        return {"event": event, "queued": queued, "dropped": bool(event["dropped"]), "drop_reason": drop_reason}

    async def _interrupt_p0(self) -> None:
        if self.interrupt_callback is not None:
            result = self.interrupt_callback(reason="danmaku_p0")
            if asyncio.iscoroutine(result):
                await result
        elif self.stage_hub is not None:
            clear_queue = getattr(self.stage_hub, "clear_audio_queue", None)
            if clear_queue is not None:
                cleared = clear_queue()
                if asyncio.iscoroutine(cleared):
                    await cleared
            await self.stage_hub.broadcast_interrupt({
                "utterance_id": None,
                "reason": "danmaku_p0",
                "clear_audio_queue": True,
                "filler_motion": "listen",
            })

    def _remove_p2_window_locked(self, item: _QueueItem) -> None:
        for key, value in list(self._p2_windows.items()):
            if value[1] is item:
                self._p2_windows.pop(key, None)

    def _prune_p2_windows_locked(self, now: float) -> None:
        stale = [
            key for key, value in self._p2_windows.items()
            if now - value[0] > self.P2_WINDOW_SEC
        ]
        for key in stale:
            self._p2_windows.pop(key, None)

    def _enqueue_locked(self, event: dict[str, Any], priority: int) -> _QueueItem:
        self._sequence += 1
        item = _QueueItem(priority, self._sequence, event)
        heapq.heappush(self._queue, item)
        return item

    def _prune_dedup(self, now: float) -> None:
        stale = [key for key, timestamp in self._dedup.items() if now - timestamp > 2.0]
        for key in stale:
            self._dedup.pop(key, None)

    async def get_next(self, timeout: float | None = None) -> dict[str, Any] | None:
        async def wait_for_item() -> dict[str, Any] | None:
            async with self._condition:
                while not self._queue and not self._stopping:
                    await self._condition.wait()
                if self._stopping:
                    return None
                item = heapq.heappop(self._queue)
                age = time.monotonic() - item.enqueued_at
                self._remove_p2_window_locked(item)
            if age > 8.0:
                expired = dict(item.event)
                expired["dropped"] = True
                expired["drop_reason"] = "ttl_expired"
                await self._broadcast(expired)
                return None
            if self.event_callback is not None:
                try:
                    result = self.event_callback(item.event)
                    if asyncio.iscoroutine(result):
                        await result
                except Exception:
                    LOGGER.exception("danmaku consumer callback failed")
            return item.event
        try:
            return await asyncio.wait_for(wait_for_item(), timeout) if timeout is not None else await wait_for_item()
        except asyncio.TimeoutError:
            return None

    async def pop(self, timeout: float | None = None) -> dict[str, Any] | None:
        return await self.get_next(timeout)

    async def inject(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        result = await self.ingest_event(
            platform=str(payload.get("platform", "mock")),
            user=str(payload.get("user", "unknown")),
            text=str(payload.get("text", "")),
            event_type=str(payload.get("event_type", "chat")),
            priority=payload.get("priority"),
            gift_name=payload.get("gift_name"),
            gift_value=payload.get("gift_value"),
            product_name=payload.get("product_name"),
            room_id=str(payload.get("room_id", "")),
        )
        event = result["event"]
        return {
            "danmaku_id": event["id"],
            "priority": event["priority"],
            "queued": result["queued"],
            "dropped": result["dropped"],
            "drop_reason": result["drop_reason"],
        }

    async def ingest_external_event(self, event: Mapping[str, Any], platform: str = "douyin") -> dict[str, Any]:
        raw_event_type = str(event.get("event_type") or event.get("type") or "chat").strip().casefold()
        aliases = {
            "comment": "chat",
            "message": "chat",
            "enter": "join",
            "joined": "join",
            "purchase": "order",
            "buy": "order",
            "paid": "order",
        }
        event_type = aliases.get(raw_event_type, raw_event_type)
        user_value = event.get("user") or event.get("User") or event.get("nickname") or event.get("Nickname")
        if isinstance(user_value, Mapping):
            user_value = user_value.get("Nickname") or user_value.get("Name") or "unknown"
        text_value = event.get("text") or event.get("content") or event.get("Content") or event.get("comment") or event.get("Message") or ""
        return await self.ingest_event(
            platform=platform,
            user=str(user_value or "unknown"),
            text=str(text_value),
            event_type=event_type,
            priority=event.get("priority"),
            gift_name=event.get("gift_name"),
            gift_value=event.get("gift_value"),
            product_name=event.get("product_name"),
            room_id=str(event.get("room_id") or self._connections.get(platform, {}).get("room_id", "")),
        )

    async def connect(
        self,
        platform: str,
        room_id: str,
        cookie: str | None = None,
        bridge_ws_url: str | None = None,
    ) -> dict[str, Any]:
        if platform not in CANONICAL_PLATFORMS:
            raise ValueError("invalid platform")
        if platform in self._connections:
            raise RuntimeError("already_connected")
        adapter = (
            "native_ws"
            if platform == "bilibili"
            else "mock"
            if platform == "mock"
            else "external_webhook"
        )
        connection = {
            "platform": platform,
            "room_id": room_id,
            "connected": True,
            "connection_state": "connecting",
            "connected_at_ms": _now_ms(),
            "reconnect_count": 0,
            "last_error": None,
            "adapter": adapter,
            "bridge_ws_url": bridge_ws_url,
        }
        self._connections[platform] = connection
        try:
            if bridge_ws_url:
                connection["adapter"] = "bridge_ws"
                connection["connection_state"] = "connecting"
                self._tasks[platform] = asyncio.create_task(
                    self._bridge_ws_loop(platform, room_id, bridge_ws_url),
                    name=f"danmaku-bridge-{platform}",
                )
            elif platform == "bilibili":
                room = await self._lookup_bilibili(room_id, cookie)
                task = asyncio.create_task(self._bilibili_loop(room, cookie), name="danmaku-bilibili")
                self._tasks[platform] = task
            elif platform == "mock":
                self._tasks[platform] = asyncio.create_task(self._mock_loop(room_id), name="danmaku-mock")
                connection["connection_state"] = "connected"
            else:
                connection["adapter"] = "external_webhook"
                connection["connection_state"] = "webhook_ready"
        except Exception:
            self._connections.pop(platform, None)
            raise
        return {
            "platform": platform,
            "room_id": room_id,
            "connected": True,
            "connected_at_ms": connection["connected_at_ms"],
        }

    async def disconnect(self, platform: str, room_id: str | None = None) -> bool:
        connection = self._connections.get(platform)
        if connection is None or (room_id is not None and connection.get("room_id") != room_id):
            return False
        self._connections.pop(platform, None)
        task = self._tasks.pop(platform, None)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        return True

    async def close(self) -> None:
        self._stopping = True
        async with self._condition:
            self._condition.notify_all()
        for platform in list(self._connections):
            await self.disconnect(platform)

    async def stop(self) -> None:
        await self.close()

    async def _lookup_bilibili(self, room_id: str, cookie: str | None) -> dict[str, Any]:
        if httpx is None:
            raise RuntimeError("httpx_unavailable")
        room_url = f"https://live.bilibili.com/{room_id}"
        headers = {
            "User-Agent": BILI_USER_AGENT,
            "Referer": room_url,
            "Origin": "https://live.bilibili.com",
        }
        async with httpx.AsyncClient(timeout=8.0, headers=headers) as client:
            fingerprint = await client.get(BILI_BUVID_SPI)
            fingerprint.raise_for_status()
            fingerprint_data = fingerprint.json().get("data") or {}
            buvid = str(fingerprint_data.get("b_3") or "")
            if not buvid:
                raise RuntimeError("bilibili_fingerprint_unavailable")
        fresh_cookie = _cookie_with_buvid3(cookie, buvid)
        headers["Cookie"] = fresh_cookie
        async with httpx.AsyncClient(timeout=8.0, headers=headers) as client:
            response = await client.get(BILI_ROOM_INIT, params={"id": room_id})
            response.raise_for_status()
            body = response.json()
            data = body.get("data") or {}
            real_room_id = str(data.get("room_id") or room_id)
            info = await client.get(BILI_DANMU_INFO, params={"id": real_room_id, "type": 0})
            info.raise_for_status()
            info_data = info.json().get("data") or {}
        token = info_data.get("token") or ""
        hosts = info_data.get("host_list") or []
        host = hosts[0] if hosts else {"host": "broadcastlv.chat.bilibili.com", "wss_port": 443, "ws_port": 2244}
        return {
            "room_id": real_room_id,
            "token": token,
            "host": host.get("host", "broadcastlv.chat.bilibili.com"),
            "port": host.get("wss_port", 443),
            "buvid": buvid,
            "cookie_header": fresh_cookie,
        }

    async def _bilibili_loop(self, room: dict[str, Any], cookie: str | None) -> None:
        if websockets is None:
            connection = self._connections.get("bilibili")
            if connection is not None:
                connection["connected"] = False
                connection["connection_state"] = "error"
                connection["reconnect_count"] += 1
                connection["last_error"] = "websockets package unavailable"
            LOGGER.warning("websockets package unavailable")
            return
        room_id = str(room["room_id"])
        current_room = room
        reconnect_delay = 2.0
        refresh_room = False

        while not self._stopping and "bilibili" in self._connections:
            connected_since: float | None = None
            try:
                if refresh_room:
                    current_room = await self._lookup_bilibili(room_id, cookie)
                    refresh_room = False

                uri = f"wss://{current_room['host']}:{current_room['port']}/sub"
                headers = {
                    "User-Agent": BILI_USER_AGENT,
                    "Referer": f"https://live.bilibili.com/{current_room['room_id']}",
                    "Origin": "https://live.bilibili.com",
                }
                fresh_cookie = str(
                    current_room.get("cookie_header")
                    or _cookie_with_buvid3(cookie, str(current_room["buvid"]))
                )
                headers["Cookie"] = fresh_cookie
                async with websockets.connect(
                    uri,
                    additional_headers=headers,
                    ping_interval=None,
                    open_timeout=10,
                ) as websocket:
                    await websocket.send(
                        build_bili_packet(
                            json.dumps(
                                {
                                    "uid": 0,
                                    "roomid": int(current_room["room_id"]),
                                    "protover": 3,
                                    "platform": "web",
                                    "type": 2,
                                    "key": current_room.get("token", ""),
                                    "buvid": current_room["buvid"],
                                },
                                separators=(",", ":"),
                                ensure_ascii=False,
                            ).encode(),
                            7,
                        )
                    )
                    connection = self._connections.get("bilibili")
                    if connection is None:
                        return
                    connection["connected"] = True
                    connection["connection_state"] = "connected"
                    connected_since = time.monotonic()
                    last_heartbeat = connected_since

                    while not self._stopping and "bilibili" in self._connections:
                        if time.monotonic() - last_heartbeat >= 30:
                            await websocket.send(build_bili_packet(b"", 2))
                            last_heartbeat = time.monotonic()
                        try:
                            raw = await asyncio.wait_for(websocket.recv(), timeout=1.0)
                        except asyncio.TimeoutError:
                            continue
                        if isinstance(raw, str):
                            raw = raw.encode()
                        for packet in parse_bili_packets(raw):
                            if packet.get("op") == 5:
                                for notice in decode_bili_body(
                                    packet.get("body", b""), packet.get("proto_ver", 0)
                                ):
                                    await self._handle_bili_notice(
                                        notice, current_room["room_id"]
                                    )
            except asyncio.CancelledError:
                raise
            except Exception as error:
                connection = self._connections.get("bilibili")
                if self._stopping or connection is None:
                    return
                if connected_since is not None and time.monotonic() - connected_since > 30:
                    reconnect_delay = 2.0
                connection["connected"] = False
                connection["connection_state"] = "reconnecting"
                connection["reconnect_count"] += 1
                connection["last_error"] = f"{type(error).__name__}: {error}"
                refresh_room = True
                LOGGER.warning(
                    "Bilibili connection dropped. Reconnecting in %.0fs after %s",
                    reconnect_delay,
                    type(error).__name__,
                )
                await asyncio.sleep(reconnect_delay)
                reconnect_delay = min(reconnect_delay * 2, 30.0)

    async def _bridge_ws_loop(self, platform: str, room_id: str, bridge_ws_url: str) -> None:
        if websockets is None:
            connection = self._connections.get(platform)
            if connection is not None:
                connection["connected"] = False
                connection["connection_state"] = "error"
                connection["reconnect_count"] += 1
                connection["last_error"] = "websockets package unavailable"
            LOGGER.warning("websockets package unavailable for danmaku bridge")
            return

        reconnect_delay = 2.0
        while not self._stopping and platform in self._connections:
            connected_since: float | None = None
            try:
                async with websockets.connect(bridge_ws_url, open_timeout=10) as websocket:
                    connection = self._connections.get(platform)
                    if connection is None:
                        return
                    connection["connected"] = True
                    connection["connection_state"] = "connected"
                    connection["last_error"] = None
                    connected_since = time.monotonic()
                    async for raw in websocket:
                        for event in self._parse_bridge_message(raw):
                            event.setdefault("room_id", room_id)
                            await self.ingest_external_event(event, platform=platform)
            except asyncio.CancelledError:
                raise
            except Exception as error:
                connection = self._connections.get(platform)
                if self._stopping or connection is None:
                    return
                if connected_since is not None and time.monotonic() - connected_since > 30:
                    reconnect_delay = 2.0
                connection["connected"] = False
                connection["connection_state"] = "reconnecting"
                connection["reconnect_count"] += 1
                connection["last_error"] = f"{type(error).__name__}: {error}"
                LOGGER.warning(
                    "Danmaku bridge disconnected. Reconnecting in %.0fs after %s",
                    reconnect_delay,
                    type(error).__name__,
                )
                await asyncio.sleep(reconnect_delay)
                reconnect_delay = min(reconnect_delay * 2, 30.0)

    @staticmethod
    def _parse_bridge_message(raw: str | bytes) -> list[dict[str, Any]]:
        try:
            value = json.loads(raw.decode("utf-8") if isinstance(raw, bytes) else raw)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return []

        if isinstance(value, Mapping) and isinstance(value.get("events"), list):
            messages = value["events"]
        else:
            messages = value if isinstance(value, list) else [value]
        parsed: list[dict[str, Any]] = []
        type_map = {1: "chat", 2: "like", 3: "join", 4: "join", 5: "gift", 6: "order"}
        aliases = {
            "comment": "chat", "message": "chat", "danmu": "chat", "barrage": "chat",
            "joined": "join", "enter": "join", "enter_room": "join",
            "purchase": "order", "buy": "order", "paid": "order",
            "purchased": "order", "follow": "like", "favorite": "like",
        }
        for message in messages:
            if not isinstance(message, Mapping):
                continue
            data = message.get("Data", message.get("data", message))
            if isinstance(data, str):
                try:
                    data = json.loads(data)
                except json.JSONDecodeError:
                    continue
            if not isinstance(data, Mapping):
                continue
            raw_type = message.get("Type", message.get("type", data.get("event_type", data.get("type", "chat"))))
            type_code = int(raw_type) if isinstance(raw_type, int) or (isinstance(raw_type, str) and raw_type.isdigit()) else None
            if type_code is not None:
                event_type = type_map.get(type_code, "chat")
            else:
                normalized_type = str(raw_type).strip().casefold().replace("-", "_").replace(" ", "_")
                event_type = aliases.get(normalized_type, normalized_type)
                if event_type not in EVENT_TYPES:
                    event_type = "chat"
            user = data.get("user", data.get("User", data.get("nickname", data.get("Nickname", data.get("username", data.get("uname", data.get("UserName", "unknown")))))))
            if isinstance(user, Mapping):
                user = user.get("Nickname") or user.get("Name") or user.get("nickname") or user.get("name") or "unknown"
            text = data.get("text", data.get("content", data.get("Content", data.get("comment", data.get("message", data.get("Message", data.get("Msg", "")))))))
            gift_name = data.get("gift_name", data.get("giftName", data.get("GiftName")))
            product_name = data.get("product_name", data.get("ProductName", data.get("productName", data.get("goods_name", data.get("GoodsName")))))
            if product_name is not None:
                event_type = "order"
            fallback_text = {
                "chat": "发送了弹幕",
                "like": "点赞了直播间",
                "join": "进入了直播间",
                "gift": f"赠送了{gift_name or '礼物'}",
                "superchat": "发送了醒目留言",
                "order": f"下单了{product_name}" if product_name else "下单了商品",
            }[event_type]
            if type_code == 4 and event_type == "join":
                fallback_text = "关注了主播"
            normalized: dict[str, Any] = {
                "user": str(user or "unknown"),
                "text": str(text or fallback_text),
                "event_type": event_type,
            }
            priority = data.get("priority", message.get("priority"))
            if priority is not None:
                normalized["priority"] = priority
            if gift_name is not None:
                normalized["gift_name"] = gift_name
            gift_value = data.get("gift_value", data.get("GiftValue", data.get("giftValue", data.get("DiamondCount", data.get("GiftCount", data.get("price"))))))
            if gift_value is not None:
                normalized["gift_value"] = gift_value
            if product_name is not None:
                normalized["product_name"] = product_name
            room_id = data.get("room_id", data.get("roomId"))
            if room_id is not None:
                normalized["room_id"] = room_id
            parsed.append(normalized)
        return parsed

    async def _handle_bili_notice(self, notice: Mapping[str, Any], room_id: str) -> None:
        command = notice.get("cmd", "")
        base = command.split(":", 1)[0]
        info = notice.get("info") or []
        if base == "DANMU_MSG":
            text = str(info[1]) if len(info) > 1 else ""
            user = str((info[2][1] if len(info) > 2 and isinstance(info[2], list) and len(info[2]) > 1 else "unknown"))
            await self.ingest_event(platform="bilibili", room_id=room_id, user=user, text=text, event_type="chat")
        elif base == "SEND_GIFT":
            data = notice.get("data") or {}
            await self.ingest_event(platform="bilibili", room_id=room_id, user=str(data.get("uname", "unknown")), text=f"赠送了{data.get('giftName', '礼物')}", event_type="gift", gift_name=str(data.get("giftName", "")), gift_value=float(data.get("price", 0) or 0) / 1000)
        elif base == "SUPER_CHAT_MESSAGE":
            data = notice.get("data") or {}
            await self.ingest_event(platform="bilibili", room_id=room_id, user=str(data.get("user_info", {}).get("uname", "unknown")), text=str(data.get("message", "")), event_type="superchat", gift_value=float(data.get("price", 0) or 0))

    async def _mock_loop(self, room_id: str) -> None:
        samples = [
            ("小星", "这个产品适合学生党吗？", "chat", "冷萃咖啡液"),
            ("阿乐", "主播讲得很清楚！", "chat", "冷萃咖啡液"),
            ("热心观众", "点了赞", "like", None),
            ("打赏用户", "送出小心心", "gift", "冷萃咖啡液"),
            ("下单观众", "已下单", "order", "冷萃咖啡液"),
        ]
        index = 0
        while True:
            await asyncio.sleep(4.0)
            user, text, event_type, product_name = samples[index % len(samples)]
            index += 1
            await self.ingest_event(
                platform="mock", room_id=room_id, user=user, text=text,
                event_type=event_type, product_name=product_name,
                gift_name="小心心" if event_type == "gift" else None,
                gift_value=1 if event_type == "gift" else None,
            )


def build_bili_packet(body: bytes, operation: int, proto_ver: int = 1, sequence: int = 1) -> bytes:
    return struct.pack(">IHHII", 16 + len(body), 16, proto_ver, operation, sequence) + body


def _cookie_with_buvid3(cookie: str | None, buvid: str) -> str:
    retained = []
    if cookie:
        retained = [
            part.strip()
            for part in cookie.split(";")
            if part.strip() and part.split("=", 1)[0].strip().casefold() != "buvid3"
        ]
    retained.append(f"buvid3={buvid}")
    return "; ".join(retained)


def parse_bili_packets(data: bytes) -> list[dict[str, Any]]:
    packets: list[dict[str, Any]] = []
    offset = 0
    while offset + 16 <= len(data):
        total_len, header_len, proto_ver, operation, sequence = struct.unpack(">IHHII", data[offset:offset + 16])
        if total_len < header_len or offset + total_len > len(data):
            break
        body = data[offset + header_len:offset + total_len]
        packets.append({"total_len": total_len, "header_len": header_len, "proto_ver": proto_ver, "op": operation, "seq": sequence, "body": body})
        offset += total_len
    return packets


def decode_bili_body(body: bytes, proto_ver: int) -> list[dict[str, Any]]:
    if proto_ver == 2:
        try:
            body = zlib.decompress(body)
        except zlib.error:
            return []
        return [notice for packet in parse_bili_packets(body) for notice in decode_bili_body(packet["body"], packet["proto_ver"])]
    if proto_ver == 3:
        if brotli is None:
            LOGGER.warning("brotli unavailable, skipping compressed Bilibili packet")
            return []
        try:
            body = brotli.decompress(body)
        except Exception:
            return []
        return [notice for packet in parse_bili_packets(body) for notice in decode_bili_body(packet["body"], packet["proto_ver"])]
    notices: list[dict[str, Any]] = []
    for raw in body.split(b"\x00"):
        if not raw.strip():
            continue
        try:
            value = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
        if isinstance(value, dict):
            notices.append(value)
    return notices
