from __future__ import annotations

import logging
import sys
import time
import unicodedata
from collections import deque
from pathlib import Path
from typing import Iterable

logger = logging.getLogger(__name__)
_ZERO_WIDTH = frozenset("\u200b\u200c\u200d\ufeff")
_ASCII_SEPARATORS = frozenset("-_./\\|:")
_HOMOGLYPHS = {
    "а": "a", "в": "b", "с": "c", "е": "e", "н": "h", "і": "i",
    "ј": "j", "к": "k", "м": "m", "о": "o", "р": "p", "т": "t",
    "у": "y", "х": "x",
    "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ο": "o",
    "ρ": "p", "τ": "t", "υ": "y", "χ": "x",
}
_SAFE_FALLBACK = "这个就不展开啦，咱们看下一个亮点。"


class _AhoCorasick:
    def __init__(self, terms: Iterable[tuple[str, int]]) -> None:
        self._next: list[dict[str, int]] = [{}]
        self._failure = [0]
        self._outputs: list[list[tuple[int, int]]] = [[]]
        for term, term_id in terms:
            state = 0
            for character in term:
                next_state = self._next[state].get(character)
                if next_state is None:
                    next_state = len(self._next)
                    self._next[state][character] = next_state
                    self._next.append({})
                    self._failure.append(0)
                    self._outputs.append([])
                state = next_state
            self._outputs[state].append((len(term), term_id))

        queue: deque[int] = deque()
        for child in self._next[0].values():
            queue.append(child)
        while queue:
            state = queue.popleft()
            for character, child in self._next[state].items():
                queue.append(child)
                fallback = self._failure[state]
                while fallback and character not in self._next[fallback]:
                    fallback = self._failure[fallback]
                self._failure[child] = self._next[fallback].get(character, 0)
                self._outputs[child].extend(self._outputs[self._failure[child]])

    def find(self, text: str) -> list[tuple[int, int, int]]:
        state = 0
        matches: list[tuple[int, int, int]] = []
        for index, character in enumerate(text):
            while state and character not in self._next[state]:
                state = self._failure[state]
            state = self._next[state].get(character, 0)
            for term_length, term_id in self._outputs[state]:
                matches.append((index - term_length + 1, index + 1, term_id))
        return matches


def _is_cjk_or_alphanumeric(character: str) -> bool:
    name = unicodedata.name(character, "")
    return character.isalnum() or any(
        script in name for script in ("CJK", "HIRAGANA", "KATAKANA", "HANGUL")
    )


def _is_cjk(character: str) -> bool:
    name = unicodedata.name(character, "")
    return any(script in name for script in ("CJK", "HIRAGANA", "KATAKANA", "HANGUL"))


def _normalize_with_mapping(text: str) -> tuple[str, list[tuple[int, int]]]:
    normalized: list[str] = []
    mapping: list[tuple[int, int]] = []
    for original_index, original_character in enumerate(text):
        if original_character in _ZERO_WIDTH:
            continue
        for character in unicodedata.normalize("NFKC", original_character).lower():
            if character in _ZERO_WIDTH:
                continue
            character = _HOMOGLYPHS.get(character, character)
            normalized.append(character)
            mapping.append((original_index, original_index + 1))

    kept: list[str] = []
    kept_mapping: list[tuple[int, int]] = []
    index = 0
    while index < len(normalized):
        if normalized[index].isspace():
            separator_end = index + 1
            while separator_end < len(normalized) and normalized[separator_end].isspace():
                separator_end += 1
            previous = normalized[index - 1] if index > 0 else ""
            following = normalized[separator_end] if separator_end < len(normalized) else ""
            if not (previous and following and _is_cjk(previous) and _is_cjk(following)):
                kept.extend(normalized[index:separator_end])
                kept_mapping.extend(mapping[index:separator_end])
            index = separator_end
            continue
        if normalized[index] not in _ASCII_SEPARATORS:
            kept.append(normalized[index])
            kept_mapping.append(mapping[index])
            index += 1
            continue

        separator_end = index + 1
        while separator_end < len(normalized) and normalized[separator_end] in _ASCII_SEPARATORS:
            separator_end += 1
        previous = normalized[index - 1] if index > 0 else ""
        following = normalized[separator_end] if separator_end < len(normalized) else ""
        collapsible = (
            previous
            and following
            and _is_cjk_or_alphanumeric(previous)
            and _is_cjk_or_alphanumeric(following)
        )
        if not collapsible:
            kept.extend(normalized[index:separator_end])
            kept_mapping.extend(mapping[index:separator_end])
        index = separator_end
    return "".join(kept), kept_mapping


class ComplianceFilter:
    def __init__(
        self,
        *,
        enabled: bool = True,
        terms_path: Path | None = None,
        terms: Iterable[str] | None = None,
        custom_terms: Iterable[str] | None = None,
        audit_capacity: int = 256,
    ) -> None:
        self.enabled = enabled
        self.audit: deque[dict[str, object]] = deque(maxlen=audit_capacity)
        if not enabled:
            logger.warning("compliance_filter_disabled")
        if terms is None:
            if terms_path is None:
                meipass = getattr(sys, "_MEIPASS", None)
                bundled_terms_path = (
                    Path(meipass) / "data" / "compliance_terms.txt"
                    if meipass
                    else None
                )
                if (
                    bundled_terms_path is not None
                    and bundled_terms_path.is_file()
                ):
                    terms_path = bundled_terms_path
                else:
                    terms_path = (
                        Path(__file__).resolve().parents[1]
                        / "data"
                        / "compliance_terms.txt"
                    )
            terms = self._read_terms(terms_path)
        self._base_terms: tuple[str, ...] = tuple(terms)
        self._custom_terms: tuple[str, ...] = ()
        self._replacements: dict[int, str] = {}
        self._rebuild_matcher()
        if custom_terms is not None:
            self.set_custom_terms(custom_terms)

    def set_custom_terms(self, custom_terms: Iterable[str]) -> None:
        normalized_terms: set[str] = set()
        cleaned_terms: list[str] = []
        for term in custom_terms:
            if not isinstance(term, str):
                continue
            cleaned = term.strip()
            if not cleaned:
                continue
            normalized, _ = _normalize_with_mapping(cleaned)
            if not normalized or normalized in normalized_terms:
                continue
            normalized_terms.add(normalized)
            cleaned_terms.append(cleaned)
        self._custom_terms = tuple(cleaned_terms)
        self._rebuild_matcher()

    def _rebuild_matcher(self) -> None:
        normalized_terms: list[tuple[str, int]] = []
        replacements: dict[int, str] = {}
        seen_terms: set[str] = set()
        term_id = 0
        for terms, is_base_term in (
            (self._base_terms, True),
            (self._custom_terms, False),
        ):
            for term in terms:
                term_text, separator, replacement = (
                    term.partition("|") if is_base_term else (term, "", "")
                )
                normalized, _ = _normalize_with_mapping(term_text.strip())
                if not normalized or normalized in seen_terms:
                    continue
                seen_terms.add(normalized)
                term_id += 1
                normalized_terms.append((normalized, term_id))
                replacements[term_id] = replacement if separator else "***"
        self._replacements = replacements
        self._matcher = _AhoCorasick(normalized_terms)

    @staticmethod
    def _read_terms(path: Path) -> list[str]:
        return [
            line.strip()
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ]

    def filter_text(self, text: str) -> str:
        if not self.enabled:
            return text
        normalized, mapping = _normalize_with_mapping(text)
        matches = self._matcher.find(normalized)
        spans: list[tuple[int, int, int]] = []
        for start, end, term_id in matches:
            spans.append((mapping[start][0], mapping[end - 1][1], term_id))
        spans.sort(key=lambda span: (span[0], -span[1]))

        replacements: list[tuple[int, int, str]] = []
        term_ids: set[int] = set()
        for start, end, term_id in spans:
            if replacements and start < replacements[-1][1]:
                if end > replacements[-1][1]:
                    replacements[-1] = (replacements[-1][0], end, self._replacements[term_id])
                term_ids.add(term_id)
                continue
            replacements.append((start, end, self._replacements[term_id]))
            term_ids.add(term_id)

        output_parts: list[str] = []
        masked_parts: list[str] = []
        cursor = 0
        for start, end, replacement in replacements:
            output_parts.extend((text[cursor:start], replacement))
            masked_parts.extend((text[cursor:start], "***"))
            cursor = end
        output_parts.append(text[cursor:])
        masked_parts.append(text[cursor:])
        filtered = "".join(output_parts)
        if not any(
            not character.isspace()
            and not unicodedata.category(character).startswith("P")
            and character != "*"
            for character in filtered
        ):
            filtered = _SAFE_FALLBACK
        if replacements:
            audit_entry = {
                "ts_ms": time.time_ns() // 1_000_000,
                "original_masked": "".join(masked_parts),
                "replaced": filtered,
                "matched_count": len(replacements),
            }
            self.audit.append(audit_entry)
            logger.info(
                "compliance_filter_match %s",
                {
                    "term_ids": sorted(term_ids),
                    "matched_count": len(replacements),
                    "ts_ms": audit_entry["ts_ms"],
                },
            )
        return filtered
