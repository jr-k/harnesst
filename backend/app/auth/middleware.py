import re
from contextlib import suppress
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import Response
from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.auth.settings import TWO_FACTOR_CHALLENGE_COOKIE, auth_settings
from app.auth.utils import attach_auth_cookie, renew_access_token
from app.workspaces.constants import ACTIVE_WORKSPACE_COOKIE
from app.workspaces.cookies import set_active_workspace_cookie


SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# Relayed to the preview server without the session (see `preview_proxy.py`),
# and called by the preview's own page.
PREVIEW_PATH = "/codebases/previews/"
PREVIEW_HOST = re.compile(r"p--[a-f0-9]{24}\.")


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower()


def _from_another_origin(headers: Headers) -> bool:
    origin = headers.get("origin", "").lower()
    if origin and origin == _origin(auth_settings.FRONTEND_URL):
        return False
    if headers.get("sec-fetch-site") in ("same-site", "cross-site"):
        return True
    # Browsers leave Sec-Fetch-Site out over plain HTTP.
    return PREVIEW_HOST.match(origin.partition("://")[2]) is not None


class CrossOriginWriteMiddleware:
    """Refuse writes another origin sends with the user's session cookie.

    SameSite=Lax does not cover it: a codebase preview (`p--{token}.<host>`)
    runs untrusted code on the app's own site, so its requests carry the cookie.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] not in SAFE_METHODS
            and not scope["path"].startswith(PREVIEW_PATH)
            and auth_settings.COOKIE_NAME in HTTPConnection(scope).cookies
            and _from_another_origin(Headers(scope=scope))
        ):
            response = JSONResponse(
                {"detail": "Cross-origin request refused"}, status_code=403
            )
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)


class SlidingSessionMiddleware:
    """Renew active browser sessions without depending on response shape."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        cookies = HTTPConnection(scope).cookies
        token = cookies.get(auth_settings.COOKIE_NAME)
        renewed = renew_access_token(token) if token else None
        if renewed is None:
            await self.app(scope, receive, send)
            return

        carrier = Response()
        attach_auth_cookie(carrier, renewed)
        workspace_value = cookies.get(ACTIVE_WORKSPACE_COOKIE)
        if workspace_value is not None:
            with suppress(ValueError):
                set_active_workspace_cookie(carrier, UUID(workspace_value))
        renewal_cookies = carrier.headers.getlist("set-cookie")

        async def send_renewed(message: Message) -> None:
            if message["type"] == "http.response.start" and message["status"] < 400:
                headers = MutableHeaders(scope=message)
                existing = headers.getlist("set-cookie")
                # A 2FA challenge must never inherit or renew an older full
                # session present in the browser.
                challenge = f"{TWO_FACTOR_CHALLENGE_COOKIE}="
                if not any(value.startswith(challenge) for value in existing):
                    for cookie in renewal_cookies:
                        name = cookie.partition("=")[0]
                        # Sign-in, sign-out, or a workspace switch wins over
                        # values read at the beginning of this request.
                        if not any(value.startswith(f"{name}=") for value in existing):
                            headers.append("set-cookie", cookie)
            await send(message)

        await self.app(scope, receive, send_renewed)
