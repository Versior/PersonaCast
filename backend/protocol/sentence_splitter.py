from __future__ import annotations

import unicodedata

_MAJOR_PUNCTUATION = frozenset("。！？!?；;~…\n")
_COMMAS = frozenset("，,")
_BRACKET_PAIRS = {"[": "]", "【": "】"}


def _is_speakable(text: str) -> bool:
    return any(
        not character.isspace() and not unicodedata.category(character).startswith("P")
        for character in text
    )


class SentenceSplitter:
    """Split streamed speech into contract-sized chunks, preserving bracket tags."""

    def __init__(self, maximum_length: int = 32, comma_threshold: int = 12) -> None:
        self._maximum_length = maximum_length
        self._comma_threshold = comma_threshold
        self._buffer = ""

    def feed(self, text: str, *, final: bool = False) -> list[str]:
        self._buffer += text
        segments: list[str] = []
        while self._buffer:
            split_at = self._find_split()
            if split_at == -1:
                break
            if split_at is None:
                if len(self._buffer) < self._maximum_length and not final:
                    break
                split_at = min(len(self._buffer), self._maximum_length)

            segment, self._buffer = self._buffer[:split_at], self._buffer[split_at:]
            if _is_speakable(segment):
                segments.append(segment)

            if split_at == 0:
                break

        if final and self._buffer:
            remaining, self._buffer = self._buffer, ""
            if _is_speakable(remaining):
                segments.append(remaining)
        return segments

    def _find_split(self) -> int | None:
        bracket_close: str | None = None
        for index, character in enumerate(self._buffer):
            if bracket_close is not None:
                if character == bracket_close:
                    bracket_close = None
                    if index + 1 >= self._maximum_length:
                        return index + 1
                elif index + 1 >= self._maximum_length:
                    closing_index = self._buffer.find(bracket_close, index + 1)
                    if closing_index < 0:
                        return -1
                    return closing_index + 1
                continue
            if character in _BRACKET_PAIRS:
                bracket_close = _BRACKET_PAIRS[character]
                continue
            if character in _MAJOR_PUNCTUATION and index > 0:
                return index + 1
            if character in _COMMAS and index + 1 > self._comma_threshold:
                return index + 1
            if index + 1 >= self._maximum_length:
                if bracket_close is not None:
                    closing_index = self._buffer.find(bracket_close, index + 1)
                    if closing_index < 0:
                        return -1
                    return closing_index + 1
                return self._maximum_length
        return None

    def flush(self) -> list[str]:
        return self.feed("", final=True)

    def reset(self) -> None:
        self._buffer = ""


def split_sentences(text: str) -> list[str]:
    splitter = SentenceSplitter()
    return splitter.feed(text, final=True)


StreamingSentenceSplitter = SentenceSplitter
