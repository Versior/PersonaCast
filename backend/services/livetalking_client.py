from __future__ import annotations

import io
import logging
import time
import wave
from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx

LOGGER = logging.getLogger(__name__)
_HTTP_TIMEOUT = httpx.Timeout(8.0, connect=3.0)
_SPEAKING_TIMEOUT = httpx.Timeout(2.0, connect=1.0)


class LiveTalkingClient:
    """HTTP bridge for a local lipku/LiveTalking WebRTC engine."""

    def __init__(self) -> None:
        self.active_sessionid: int | None = None
        self.current_audiotype: int = 0
        self._client: httpx.AsyncClient | None = None

    @staticmethod
    def _normalize_base_url(base_url: str) -> str:
        if not isinstance(base_url, str):
            raise ValueError("LiveTalking 地址必须是字符串")
        value = base_url.strip()
        if not value:
            raise ValueError("LiveTalking 地址不能为空")
        if any(character.isspace() for character in value):
            raise ValueError("LiveTalking 地址不得包含空白字符")

        try:
            parsed = urlsplit(value)
            port = parsed.port
        except ValueError as error:
            raise ValueError("LiveTalking 地址格式无效") from error

        if parsed.scheme.lower() not in {"http", "https"}:
            raise ValueError("LiveTalking 地址必须使用 HTTP 或 HTTPS")
        if not parsed.hostname:
            raise ValueError("LiveTalking 地址必须包含主机名")
        if parsed.username is not None or parsed.password is not None:
            raise ValueError("LiveTalking 地址不得包含用户名或密码")
        if parsed.query or parsed.fragment:
            raise ValueError("LiveTalking 地址不得包含查询参数或片段")
        if parsed.netloc.endswith(":"):
            raise ValueError("LiveTalking 地址端口无效")
        if port is not None and not 1 <= port <= 65535:
            raise ValueError("LiveTalking 地址端口必须在 1 到 65535 之间")

        path = parsed.path.rstrip("/")
        return urlunsplit((parsed.scheme.lower(), parsed.netloc, path, "", ""))

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=_HTTP_TIMEOUT,
                follow_redirects=False,
            )
        return self._client

    @staticmethod
    def _elapsed_ms(started_at: float) -> int:
        return max(0, round((time.perf_counter() - started_at) * 1000))

    async def probe(self, base_url: str) -> dict[str, Any]:
        try:
            normalized_url = self._normalize_base_url(base_url)
        except ValueError as error:
            return {
                "reachable": False,
                "base_url": base_url if isinstance(base_url, str) else str(base_url),
                "latency_ms": None,
                "message": f"LiveTalking 地址无效：{error}",
            }

        started_at = time.perf_counter()
        client = await self._get_client()
        attempts: tuple[tuple[str, str, dict[str, int] | None], ...] = (
            ("GET", "/webrtcapi.html", None),
            ("GET", "/", None),
            ("POST", "/is_speaking", {"sessionid": 0}),
        )
        last_status: int | None = None

        for method, path, payload in attempts:
            try:
                if method == "GET":
                    response = await client.get(f"{normalized_url}{path}")
                else:
                    response = await client.post(
                        f"{normalized_url}{path}",
                        json=payload,
                    )
            except httpx.TimeoutException:
                return {
                    "reachable": False,
                    "base_url": normalized_url,
                    "latency_ms": None,
                    "message": "连接 LiveTalking 服务超时，请检查地址与服务状态",
                }
            except httpx.ConnectError:
                return {
                    "reachable": False,
                    "base_url": normalized_url,
                    "latency_ms": None,
                    "message": "无法连接 LiveTalking 服务，请确认服务已启动并检查端口",
                }
            except httpx.HTTPError as error:
                LOGGER.warning("LiveTalking probe failed (%s)", type(error).__name__)
                return {
                    "reachable": False,
                    "base_url": normalized_url,
                    "latency_ms": None,
                    "message": "请求 LiveTalking 服务失败，请检查地址与网络连接",
                }

            last_status = response.status_code
            if 200 <= last_status < 400:
                return {
                    "reachable": True,
                    "base_url": normalized_url,
                    "latency_ms": self._elapsed_ms(started_at),
                    "message": "LiveTalking 服务连接正常",
                }
            if last_status in {400, 401, 403, 429}:
                return {
                    "reachable": True,
                    "base_url": normalized_url,
                    "latency_ms": self._elapsed_ms(started_at),
                    "message": f"LiveTalking 服务已响应，但请求被拒绝（HTTP {last_status}）",
                }

        if last_status in {404, 405}:
            message = f"LiveTalking 地址可连接，但未找到探测接口（HTTP {last_status}）"
        elif last_status is not None and last_status >= 500:
            message = f"LiveTalking 服务暂时异常（HTTP {last_status}）"
        else:
            message = "LiveTalking 服务未能通过接口探测"
        return {
            "reachable": False,
            "base_url": normalized_url,
            "latency_ms": self._elapsed_ms(started_at),
            "message": message,
        }

    async def exchange_offer(
        self,
        base_url: str,
        sdp: str,
        sdp_type: str = "offer",
    ) -> dict[str, Any]:
        normalized_url = self._normalize_base_url(base_url)
        if not isinstance(sdp, str) or not sdp.strip():
            raise ValueError("SDP 内容不能为空")
        if sdp_type != "offer":
            raise ValueError("SDP 类型必须为 offer")

        client = await self._get_client()
        try:
            response = await client.post(
                f"{normalized_url}/offer",
                json={"sdp": sdp, "type": sdp_type},
            )
            response.raise_for_status()
        except httpx.TimeoutException as error:
            raise RuntimeError("连接 LiveTalking 服务超时") from error
        except httpx.HTTPStatusError as error:
            raise RuntimeError(
                f"LiveTalking 服务返回 HTTP {error.response.status_code}"
            ) from error
        except httpx.ConnectError as error:
            raise RuntimeError("无法连接 LiveTalking 服务") from error
        except httpx.HTTPError as error:
            LOGGER.warning("LiveTalking offer failed (%s)", type(error).__name__)
            raise RuntimeError("请求 LiveTalking 服务失败") from error

        try:
            response_data = response.json()
        except ValueError as error:
            raise RuntimeError("LiveTalking 返回的响应不是有效 JSON") from error
        if not isinstance(response_data, Mapping):
            raise RuntimeError("LiveTalking 返回的数据格式无效")

        answer_sdp = response_data.get("sdp")
        answer_type = response_data.get("type")
        raw_sessionid = response_data.get("sessionid")
        if not isinstance(answer_sdp, str) or not isinstance(answer_type, str):
            raise RuntimeError("LiveTalking 响应缺少有效的 SDP 答案")
        if isinstance(raw_sessionid, bool):
            raise RuntimeError("LiveTalking 响应中的会话编号无效")
        if isinstance(raw_sessionid, float) and not raw_sessionid.is_integer():
            raise RuntimeError("LiveTalking 响应中的会话编号无效")
        try:
            sessionid = int(raw_sessionid)
        except (TypeError, ValueError, OverflowError) as error:
            raise RuntimeError("LiveTalking 响应中的会话编号无效") from error

        self.active_sessionid = sessionid
        self.current_audiotype = 0
        return {
            "sdp": answer_sdp,
            "type": answer_type,
            "sessionid": sessionid,
        }

    async def set_action(
        self,
        base_url: str,
        audiotype: int,
        *,
        reinit: bool = True,
        sessionid: int | None = None,
    ) -> bool:
        sid = sessionid if sessionid is not None else self.active_sessionid
        if sid is None:
            return False

        try:
            normalized_url = self._normalize_base_url(base_url)
            client = await self._get_client()
            response = await client.post(
                f"{normalized_url}/set_audiotype",
                json={
                    "sessionid": sid,
                    "audiotype": int(audiotype),
                    "reinit": bool(reinit),
                },
            )
            response.raise_for_status()
        except (ValueError, httpx.HTTPError) as error:
            status_code = (
                error.response.status_code
                if isinstance(error, httpx.HTTPStatusError)
                else None
            )
            LOGGER.warning(
                "LiveTalking action change failed (status=%s, error=%s)",
                status_code,
                type(error).__name__,
            )
            return False

        if not self._response_succeeded(response, operation="action change"):
            return False

        self.current_audiotype = int(audiotype)
        return True

    async def is_speaking(
        self,
        base_url: str,
        sessionid: int | None = None,
    ) -> bool:
        sid = sessionid if sessionid is not None else self.active_sessionid
        if sid is None:
            return False

        try:
            normalized_url = self._normalize_base_url(base_url)
            client = await self._get_client()
            response = await client.post(
                f"{normalized_url}/is_speaking",
                json={"sessionid": sid},
                timeout=_SPEAKING_TIMEOUT,
            )
            response.raise_for_status()
            response_data = response.json()
        except (ValueError, httpx.HTTPError) as error:
            LOGGER.warning(
                "LiveTalking speaking status failed (error=%s)",
                type(error).__name__,
            )
            return False

        if not isinstance(response_data, Mapping):
            return False
        return bool(response_data.get("data", False))

    async def push_pcm_audio(
        self,
        base_url: str,
        pcm_bytes: bytes,
        sample_rate: int = 24000,
        sessionid: int | None = None,
    ) -> bool:
        sid = sessionid if sessionid is not None else self.active_sessionid
        if sid is None or not pcm_bytes:
            return False
        if sample_rate <= 0 or len(pcm_bytes) % 2 != 0:
            LOGGER.warning("LiveTalking audio upload skipped (invalid PCM format)")
            return False

        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(sample_rate)
            wav_file.writeframes(pcm_bytes)
        return await self._post_success(
            base_url,
            "/humanaudio",
            operation="audio upload",
            files={
                "file": (
                    "speech.wav",
                    wav_buffer.getvalue(),
                    "audio/wav",
                )
            },
            data={"sessionid": str(sid)},
        )

    async def push_text(
        self,
        base_url: str,
        text: str,
        sessionid: int | None = None,
        interrupt: bool = False,
    ) -> bool:
        sid = sessionid if sessionid is not None else self.active_sessionid
        if sid is None or not text.strip():
            return False
        return await self._post_success(
            base_url,
            "/human",
            operation="text push",
            json_body={
                "text": text,
                "type": "echo",
                "interrupt": interrupt,
                "sessionid": sid,
            },
        )

    async def interrupt(
        self,
        base_url: str,
        sessionid: int | None = None,
    ) -> bool:
        sid = sessionid if sessionid is not None else self.active_sessionid
        if sid is None:
            return False
        return await self._post_success(
            base_url,
            "/interrupt_talk",
            operation="interrupt",
            json_body={"sessionid": sid},
        )

    @staticmethod
    def _response_succeeded(response: httpx.Response, *, operation: str) -> bool:
        try:
            response_data = response.json()
        except ValueError:
            LOGGER.warning(
                "LiveTalking %s returned invalid JSON (status=%s)",
                operation,
                response.status_code,
            )
            return False
        if not isinstance(response_data, Mapping):
            LOGGER.warning(
                "LiveTalking %s returned an invalid response shape (status=%s)",
                operation,
                response.status_code,
            )
            return False

        error_code = response_data.get("code")
        if isinstance(error_code, bool):
            failed = error_code
        elif isinstance(error_code, (int, float)):
            failed = error_code != 0
        elif isinstance(error_code, str):
            failed = error_code.strip().casefold() not in {
                "",
                "0",
                "ok",
                "success",
            }
        else:
            failed = bool(error_code)
        if failed:
            LOGGER.warning(
                "LiveTalking %s was rejected (code=%s)",
                operation,
                error_code,
            )
            return False
        return True

    async def _post_success(
        self,
        base_url: str,
        path: str,
        *,
        operation: str,
        json_body: dict[str, Any] | None = None,
        files: dict[str, tuple[str, bytes, str]] | None = None,
        data: Mapping[str, str] | None = None,
    ) -> bool:
        try:
            normalized_url = self._normalize_base_url(base_url)
            client = await self._get_client()
            response = await client.post(
                f"{normalized_url}{path}",
                json=json_body,
                files=files,
                data=data,
            )
            response.raise_for_status()
        except (ValueError, httpx.HTTPError) as error:
            status_code = (
                error.response.status_code
                if isinstance(error, httpx.HTTPStatusError)
                else None
            )
            LOGGER.warning(
                "LiveTalking %s failed (status=%s, error=%s)",
                operation,
                status_code,
                type(error).__name__,
            )
            return False
        return self._response_succeeded(response, operation=operation)

    def get_active_sessionid(self) -> int | None:
        return self.active_sessionid

    def clear_session(self) -> None:
        self.active_sessionid = None
        self.current_audiotype = 0

    async def aclose(self) -> None:
        client = self._client
        self._client = None
        try:
            if client is not None:
                await client.aclose()
        finally:
            self.clear_session()
