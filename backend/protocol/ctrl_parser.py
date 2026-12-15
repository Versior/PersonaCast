from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from backend.schemas import Emotion, Motion, UI

logger = logging.getLogger(__name__)

_CTRL_TAG = re.compile(r"<ctrl\s+([^>]*?)\s*/>")
_ATTRIBUTE = re.compile(r'([a-zA-Z_][a-zA-Z0-9_]*)="([^"]*)"')
_EMOTIONS = {"neutral", "happy", "excited", "surprised", "sad", "angry", "thinking", "whisper"}
_MOTIONS = {"idle", "talk", "wave", "point_card", "nod", "cheer", "shocked", "listen"}
_UIS = {"none", "highlight_price", "show_coupon", "flash_alert", "vote_start", "vote_end"}
_MAX_PREFIX_LENGTH = 256


@dataclass(frozen=True)
class CtrlEvent:
    emotion: Emotion
    motion: Motion
    ui: UI


@dataclass(frozen=True)
class ParserOutput:
    parts: tuple[CtrlEvent | str, ...] = ()

    @property
    def events(self) -> tuple[CtrlEvent, ...]:
        return tuple(part for part in self.parts if isinstance(part, CtrlEvent))

    @property
    def text(self) -> str:
        return "".join(part for part in self.parts if isinstance(part, str))


@dataclass
class CtrlParser:
    """Parse control tags from an incrementally received LLM response."""

    _waiting_prefix: bool = True
    _prefix_buffer: str = ""
    _stream_buffer: str = ""
    _default_emitted: bool = False

    @staticmethod
    def _default_event() -> CtrlEvent:
        return CtrlEvent(emotion="neutral", motion="talk", ui="none")

    @staticmethod
    def _parse_tag(tag: str) -> CtrlEvent | None:
        match = _CTRL_TAG.fullmatch(tag)
        if match is None:
            return None

        attributes: dict[str, str] = {}
        for attribute in _ATTRIBUTE.finditer(match.group(1)):
            attributes[attribute.group(1)] = attribute.group(2)

        emotion = attributes.get("emotion", "neutral")
        motion = attributes.get("motion", "talk")
        ui = attributes.get("ui", "none")
        return CtrlEvent(
            emotion=emotion if emotion in _EMOTIONS else "neutral",
            motion=motion if motion in _MOTIONS else "talk",
            ui=ui if ui in _UIS else "none",
        )

    def feed(self, chunk: str) -> ParserOutput:
        if not chunk:
            return ParserOutput()
        if self._waiting_prefix:
            return self._feed_prefix(chunk)
        return self._feed_stream(chunk)

    def _feed_prefix(self, chunk: str) -> ParserOutput:
        self._prefix_buffer += chunk
        content_start = 1 if self._prefix_buffer.startswith("\ufeff") else 0
        while content_start < len(self._prefix_buffer) and self._prefix_buffer[content_start].isspace():
            content_start += 1
        candidate = self._prefix_buffer[content_start:]

        if not candidate:
            return ParserOutput()
        if candidate.startswith("<ctrl"):
            if len(candidate) > len("<ctrl") and not candidate[len("<ctrl")].isspace():
                self._waiting_prefix = False
                self._default_emitted = True
                buffered_text = self._prefix_buffer
                self._prefix_buffer = ""
                return ParserOutput((self._default_event(), buffered_text))
            tag_end = self._prefix_buffer.find("/>", content_start)
            if tag_end >= 0 and tag_end + 2 > _MAX_PREFIX_LENGTH:
                logger.warning("Malformed <ctrl> prefix exceeded %d characters", _MAX_PREFIX_LENGTH)
                self._waiting_prefix = False
                self._default_emitted = True
                buffered_text = self._prefix_buffer
                self._prefix_buffer = ""
                return ParserOutput((self._default_event(), buffered_text))
            if tag_end >= 0 and tag_end + 2 <= _MAX_PREFIX_LENGTH:
                tag_end += 2
                tag = self._prefix_buffer[content_start:tag_end]
                event = self._parse_tag(tag)
                self._waiting_prefix = False
                self._default_emitted = True
                buffered_text = self._prefix_buffer[tag_end:]
                self._prefix_buffer = ""
                parsed = self._scan_stream(buffered_text)
                return ParserOutput((event or self._default_event(), *parsed.parts))
            if len(self._prefix_buffer) <= _MAX_PREFIX_LENGTH and tag_end < 0:
                return ParserOutput()
            logger.warning("Malformed <ctrl> prefix exceeded %d characters", _MAX_PREFIX_LENGTH)
            self._waiting_prefix = False
            self._default_emitted = True
            buffered_text = self._prefix_buffer
            self._prefix_buffer = ""
            return ParserOutput((self._default_event(), buffered_text))

        if "<ctrl".startswith(candidate):
            if len(self._prefix_buffer) <= _MAX_PREFIX_LENGTH:
                return ParserOutput()
            logger.warning("Malformed <ctrl> prefix exceeded %d characters", _MAX_PREFIX_LENGTH)
            self._waiting_prefix = False
            self._default_emitted = True
            buffered_text = self._prefix_buffer
            self._prefix_buffer = ""
            return ParserOutput((self._default_event(), buffered_text))

        self._waiting_prefix = False
        self._default_emitted = True
        buffered_text = self._prefix_buffer
        self._prefix_buffer = ""
        parsed = self._scan_stream(buffered_text)
        return ParserOutput((self._default_event(), *parsed.parts))

    def _scan_stream(self, text: str) -> ParserOutput:
        self._stream_buffer += text
        output: list[CtrlEvent | str] = []

        while self._stream_buffer:
            start = self._stream_buffer.find("<ctrl")
            if start < 0:
                safe_length = len(self._stream_buffer)
                partial_start = self._stream_buffer.rfind("<")
                if partial_start >= 0 and "<ctrl".startswith(self._stream_buffer[partial_start:]):
                    safe_length = partial_start
                if safe_length:
                    output.append(self._stream_buffer[:safe_length])
                self._stream_buffer = self._stream_buffer[safe_length:]
                break

            if start:
                output.append(self._stream_buffer[:start])
            tag_end = self._stream_buffer.find("/>", start)
            next_tag = self._stream_buffer.find("<ctrl", start + 5)
            if tag_end < 0:
                if next_tag >= 0:
                    output.append(self._stream_buffer[start:next_tag])
                    self._stream_buffer = self._stream_buffer[next_tag:]
                    continue
                self._stream_buffer = self._stream_buffer[start:]
                break

            tag_end += 2
            tag = self._stream_buffer[start:tag_end]
            event = self._parse_tag(tag)
            if event is None:
                output.append(tag)
            else:
                output.append(event)
            self._stream_buffer = self._stream_buffer[tag_end:]

        return ParserOutput(tuple(output))

    def _feed_stream(self, chunk: str) -> ParserOutput:
        return self._scan_stream(chunk)

    def flush(self) -> ParserOutput:
        if self._waiting_prefix:
            self._waiting_prefix = False
            buffered_text = self._prefix_buffer
            self._prefix_buffer = ""
            if buffered_text.lstrip("\ufeff \t\r\n").startswith("<ctrl"):
                self._default_emitted = True
                return ParserOutput((self._default_event(), buffered_text))
            parsed = self._scan_stream(buffered_text)
            if self._default_emitted:
                return parsed
            self._default_emitted = True
            return ParserOutput((self._default_event(), *parsed.parts))

        remaining = self._stream_buffer
        self._stream_buffer = ""
        return ParserOutput((remaining,) if remaining else ())

    def reset(self) -> None:
        self._waiting_prefix = True
        self._prefix_buffer = ""
        self._stream_buffer = ""
        self._default_emitted = False

    def finish(self) -> ParserOutput:
        return self.flush()


CtrlStreamParser = CtrlParser
CtrlParseOutput = ParserOutput
