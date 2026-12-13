"""Languages for the text the backend writes for people: error details,
emails, notifications and messaging replies.

The English source stays where it is written. Each catalog
(`locales/<language>.json`) maps an English template, with `str.format`
placeholders, to its translation; a template missing from a catalog reads in
English. Leaf module: imports nothing from `app`.
"""

import json
import re
from functools import cache
from pathlib import Path
from string import Formatter


SUPPORTED_LANGUAGES = (
    "en",
    "fr",
    "es",
    "it",
    "de",
    "pt",
    "ru",
    "pl",
    "tr",
    "el",
    "ar",
    "hi",
    "zh",
    "ja",
    "ko",
    "th",
    "vi",
    "da",
    "fi",
    "nb",
    "sv",
)
DEFAULT_LANGUAGE = "en"

_LOCALES = Path(__file__).parent / "locales"
# Norwegian arrives as `no` or `nn` as well as `nb`.
_ALIASES = {"no": "nb", "nn": "nb"}


def negotiate(accept_language: str | None) -> str:
    """The best supported language for an `Accept-Language` header."""
    if not accept_language:
        return DEFAULT_LANGUAGE
    ranked: list[tuple[float, str]] = []
    for part in accept_language.split(","):
        tag, _, params = part.strip().partition(";")
        quality = 1.0
        for param in params.split(";"):
            name, _, value = param.strip().partition("=")
            if name == "q":
                try:
                    quality = float(value)
                except ValueError:
                    quality = 0.0
        primary = tag.strip().lower().split("-")[0]
        ranked.append((quality, _ALIASES.get(primary, primary)))
    for _, language in sorted(ranked, key=lambda entry: -entry[0]):
        if language in SUPPORTED_LANGUAGES:
            return language
    return DEFAULT_LANGUAGE


def resolve(language: str | None) -> str:
    # A `str` enum member (`UserDB.language`) formats as `Language.fr`, not `fr`.
    code = getattr(language, "value", language)
    return code if code in SUPPORTED_LANGUAGES else DEFAULT_LANGUAGE


@cache
def _catalog(language: str) -> dict[str, str]:
    path = _LOCALES / f"{language}.json"
    if language == DEFAULT_LANGUAGE or not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def translate(language: str | None, template: str, /, **params: object) -> str:
    """`template` in `language`, formatted with `params`."""
    text = _catalog(resolve(language)).get(template, template)
    return text.format(**params) if params else text


@cache
def _patterns(language: str) -> list[tuple[re.Pattern[str], str]]:
    """Every catalog template with placeholders, as an anchored pattern
    capturing them; the most specific (longest literal text) first."""
    patterns: list[tuple[int, re.Pattern[str], str]] = []
    for template, translation in _catalog(language).items():
        regex: list[str] = []
        literal_length = 0
        names: set[str] = set()
        for literal, field, _, _ in Formatter().parse(template):
            regex.append(re.escape(literal))
            literal_length += len(literal)
            if field is None:
                continue
            if field in names:
                regex.append(f"(?P={field})")
            else:
                names.add(field)
                regex.append(f"(?P<{field}>.+?)")
        if names and literal_length >= 3:
            pattern = re.compile("".join(regex) + r"\Z", re.DOTALL)
            patterns.append((literal_length, pattern, translation))
    patterns.sort(key=lambda entry: -entry[0])
    return [(pattern, translation) for _, pattern, translation in patterns]


def localize(text: str, language: str | None) -> str:
    """An already formatted message in `language`.

    Matches the text against the catalog's templates, so a message is
    translated where it is shown (the error handler) rather than where it is
    raised. Captured values that are messages themselves are translated too.
    Text no template matches is returned unchanged.
    """
    language = resolve(language)
    catalog = _catalog(language)
    if not catalog:
        return text
    exact = catalog.get(text)
    if exact is not None:
        return exact.replace("{{", "{").replace("}}", "}")
    for pattern, translation in _patterns(language):
        match = pattern.match(text)
        if match is None:
            continue
        values = {
            name: catalog.get(value, value) for name, value in match.groupdict().items()
        }
        try:
            return translation.format(**values)
        except KeyError, IndexError, ValueError:
            return text
    return text
