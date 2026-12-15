"""Full-text matching for the project search: pure, no IO.

Matching ignores case and accents. A query is split into terms (a quoted
phrase is one term) and a resource matches when every term appears in it,
in its title or anywhere in its body. Highlights come back as text segments
rather than offsets, so the client never has to reconcile Python and
JavaScript string indices.
"""

import re
import unicodedata
from dataclasses import dataclass

from app.projects.schemas import (
    ProjectSearchRole,
    ProjectSearchSegment,
    ProjectSearchSnippet,
    ProjectSearchSource,
)


MAX_TERMS = 8
SNIPPETS_PER_HIT = 3
# A longer title is shown as the passage around its first match.
_MAX_TITLE_CHARS = 160
_CONTEXT_BEFORE = 60
_CONTEXT_AFTER = 120
# Spans kept per text; the count is a ranking signal, not a total.
_MAX_SPANS = 200
_TERM = re.compile(r'"([^"]+)"|(\S+)')
_FOLDED: dict[str, str] = {}


def _fold_char(char: str) -> str:
    folded = _FOLDED.get(char)
    if folded is None:
        folded = "".join(
            part
            for part in unicodedata.normalize("NFD", char)
            if not unicodedata.combining(part)
        ).casefold()
        _FOLDED[char] = folded
    return folded


def _fold(text: str) -> str:
    return "".join(_fold_char(char) for char in text)


class _Folded:
    """``text`` on one line, folded for matching, with each folded
    character's index in ``text`` when folding changed some lengths."""

    __slots__ = ("folded", "origins", "text")

    def __init__(self, text: str):
        self.text = " ".join(text.split())
        if self.text.isascii():
            self.folded = self.text.lower()
            self.origins: list[int] | None = None
            return
        parts = [_fold_char(char) for char in self.text]
        self.folded = "".join(parts)
        self.origins = (
            None
            if all(len(part) == 1 for part in parts)
            else [index for index, part in enumerate(parts) for _ in part]
        )

    def spans(self, terms: list[str]) -> list[tuple[int, int]]:
        """Sorted, merged ``(start, end)`` spans of ``text`` matching a term."""
        found: list[tuple[int, int]] = []
        for term in terms:
            start = self.folded.find(term)
            while start != -1 and len(found) < _MAX_SPANS:
                end = start + len(term)
                if self.origins is None:
                    found.append((start, end))
                else:
                    found.append((self.origins[start], self.origins[end - 1] + 1))
                start = self.folded.find(term, end)
        found.sort()
        merged: list[tuple[int, int]] = []
        for start, end in found:
            if merged and start <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
            else:
                merged.append((start, end))
        return merged


def parse_terms(query: str) -> list[str]:
    terms: list[str] = []
    for phrase, word in _TERM.findall(query):
        term = _fold(" ".join((phrase or word).split()))
        if term and term not in terms:
            terms.append(term)
    # A term inside another adds nothing: "auto" is found wherever
    # "automation" is.
    return [
        term
        for term in terms
        if not any(term != other and term in other for other in terms)
    ][:MAX_TERMS]


def _segments(text: str, spans: list[tuple[int, int]]) -> list[ProjectSearchSegment]:
    parts: list[ProjectSearchSegment] = []
    cursor = 0
    for start, end in spans:
        if start > cursor:
            parts.append(ProjectSearchSegment(text=text[cursor:start]))
        parts.append(ProjectSearchSegment(text=text[start:end], match=True))
        cursor = end
    if cursor < len(text):
        parts.append(ProjectSearchSegment(text=text[cursor:]))
    return parts


def _window(text: str, start: int, end: int) -> tuple[int, int]:
    """Bounds of the passage around ``text[start:end]``, cut between words."""
    floor = max(0, start - _CONTEXT_BEFORE)
    if floor > 0:
        space = text.find(" ", floor, start)
        floor = space + 1 if space != -1 else floor
    ceiling = min(len(text), end + _CONTEXT_AFTER)
    if ceiling < len(text):
        space = text.rfind(" ", end, ceiling)
        ceiling = space if space != -1 else ceiling
    return floor, ceiling


def _passages(
    folded: _Folded,
    spans: list[tuple[int, int]],
    limit: int,
    *,
    source: ProjectSearchSource,
    role: ProjectSearchRole | None,
) -> list[ProjectSearchSnippet]:
    passages: list[ProjectSearchSnippet] = []
    index = 0
    while index < len(spans) and len(passages) < limit:
        start, end = _window(folded.text, *spans[index])
        inside: list[tuple[int, int]] = []
        while index < len(spans) and spans[index][1] <= end:
            inside.append((spans[index][0] - start, spans[index][1] - start))
            index += 1
        passages.append(
            ProjectSearchSnippet(
                source=source,
                role=role,
                segments=_segments(folded.text[start:end], inside),
                truncated_start=start > 0,
                truncated_end=end < len(folded.text),
            )
        )
    return passages


@dataclass(frozen=True, slots=True)
class SearchField:
    """One text of a resource's body: where it comes from, and who wrote it
    for a conversation message."""

    source: ProjectSearchSource
    text: str
    role: ProjectSearchRole | None = None


@dataclass(frozen=True, slots=True)
class SearchMatch:
    title: list[ProjectSearchSegment]
    snippets: list[ProjectSearchSnippet]
    match_count: int
    title_match_count: int


def match(title: str, body: list[SearchField], terms: list[str]) -> SearchMatch | None:
    """How ``terms`` match a resource, or None when one of them is missing."""
    folded_title = _Folded(title)
    folded_body = [(item, _Folded(item.text)) for item in body]
    if not all(
        term in folded_title.folded
        or any(term in folded.folded for _, folded in folded_body)
        for term in terms
    ):
        return None

    title_spans = folded_title.spans(terms)
    if len(folded_title.text) > _MAX_TITLE_CHARS and title_spans:
        passage = _passages(folded_title, title_spans, 1, source="title", role=None)[0]
        title_segments = passage.segments
        if passage.truncated_start:
            title_segments.insert(0, ProjectSearchSegment(text="…"))
    else:
        title_segments = _segments(folded_title.text, title_spans)

    snippets: list[ProjectSearchSnippet] = []
    match_count = len(title_spans)
    for item, folded in folded_body:
        spans = folded.spans(terms)
        if not spans:
            continue
        match_count += len(spans)
        if len(snippets) < SNIPPETS_PER_HIT:
            snippets.extend(
                _passages(
                    folded,
                    spans,
                    SNIPPETS_PER_HIT - len(snippets),
                    source=item.source,
                    role=item.role,
                )
            )
    return SearchMatch(
        title=title_segments,
        snippets=snippets,
        match_count=match_count,
        title_match_count=len(title_spans),
    )
