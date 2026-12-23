"""Folding shared by the indexed conversation text and the queries run on it:
pure, no IO.

Text is folded once, when indexed, so the search is a plain `LIKE` that ignores
case and accents and a trigram index can serve.
"""

import re
import unicodedata


MAX_TERMS = 8
_TERM = re.compile(r'"([^"]+)"|(\S+)')


def fold(text: str) -> str:
    """``text`` lower case, without accents, its whitespace runs single spaces."""
    if text.isascii():
        folded = text.lower()
    else:
        folded = "".join(
            char
            for char in unicodedata.normalize("NFD", text)
            if not unicodedata.combining(char)
        ).casefold()
    return " ".join(folded.split())


def search_terms(query: str) -> list[str]:
    """The folded terms of a query: words, or a quoted phrase as one term."""
    terms: list[str] = []
    for phrase, word in _TERM.findall(query):
        term = fold(phrase or word)
        if term and term not in terms:
            terms.append(term)
    return terms[:MAX_TERMS]


def escape_like(term: str, escape: str = "\\") -> str:
    return (
        term.replace(escape, escape * 2)
        .replace("%", f"{escape}%")
        .replace("_", f"{escape}_")
    )
