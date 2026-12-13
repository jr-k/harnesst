from fastapi import Request

from app.i18n import negotiate


def request_language(request: Request) -> str:
    """The caller's language, from `Accept-Language` (the web app sends the
    interface language)."""
    return negotiate(request.headers.get("accept-language"))
