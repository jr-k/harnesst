"""Relay a browser's requests to a running preview server.

The token is the only credential: the preview is a server the agent wrote,
reached by an address only its conversation's viewer got. The web app sends
`p--{token}.<its host>` here, its own origin (the preview cannot reach the
app's session), and marks those requests with `PREVIEW_HOST_HEADER`. Opened
any other way, the route is under the app's origin: the page is sandboxed by
CSP and may not set cookies, which would land on the app's.
"""

from __future__ import annotations

import json
import re
from urllib.parse import urlsplit

import httpx
from fastapi import Request
from fastapi.responses import HTMLResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from app.codebases.build_service import preview_key
from app.redis_client import get_redis


PREVIEW_HOST_HEADER = "x-harnesst-preview-host"
SANDBOX_POLICY = (
    "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads"
)
HOP_BY_HOP = frozenset(
    {
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailer",
        "trailers",
        "transfer-encoding",
        "upgrade",
        "host",
        "content-length",
        "accept-encoding",
        PREVIEW_HOST_HEADER,
    }
)
_client = httpx.AsyncClient(
    timeout=httpx.Timeout(30.0, read=300.0), follow_redirects=False
)

_PAGE = """<!doctype html><html><head><meta charset="utf-8">{refresh}
<style>body{{font:14px system-ui,sans-serif;color:#555;display:flex;height:90vh;
align-items:center;justify-content:center;margin:0}}</style></head>
<body><p>{text}</p></body></html>"""


REWRITTEN_TYPES = ("text/html", "text/css", "javascript", "json", "image/svg+xml")
MAX_REWRITTEN_BYTES = 8 * 1024 * 1024


def _upstream_urls(upstream_host: str | None) -> re.Pattern[str] | None:
    """Absolute URLs on the address the preview server is called on, which
    the browser cannot reach (`host.docker.internal:54140`), JSON-escaped
    or not; also without the port, which a server like nginx leaves out."""
    if not upstream_host:
        return None
    parts = urlsplit(f"//{upstream_host}")
    if not parts.hostname:
        return None
    port = rf"(?::{parts.port})?" if parts.port else ""
    return re.compile(
        rf"(?:https?:)?(\\?/)\\?/{re.escape(parts.hostname)}{port}(?![\w.:-])(?:\\?/)?",
        re.IGNORECASE,
    )


def _root_relative(text: str, urls: re.Pattern[str]) -> str:
    return urls.sub(lambda match: match.group(1), text)


def _page(text: str, status: int, *, refresh: bool = False) -> HTMLResponse:
    return HTMLResponse(
        _PAGE.format(
            text=text,
            refresh='<meta http-equiv="refresh" content="2">' if refresh else "",
        ),
        status_code=status,
    )


async def proxy_preview(token: str, path: str, request: Request) -> Response:
    raw = await get_redis().get(preview_key(token.lower()))
    if not raw:
        return _page(
            "This preview is not running. Start it again from the Preview tab.", 404
        )
    target = json.loads(raw)
    own_origin = PREVIEW_HOST_HEADER in request.headers
    url = f"{target['url']}/{path}"
    if request.url.query:
        url += f"?{request.url.query}"
    headers = [
        (key, value)
        for key, value in request.headers.items()
        if key.lower() not in HOP_BY_HOP
    ]
    # Uncompressed: the bytes pass through untouched, whatever relays them.
    headers.append(("accept-encoding", "identity"))
    headers.extend(target["headers"].items())
    upstream_request = _client.build_request(
        request.method, url, headers=headers, content=request.stream()
    )
    try:
        upstream = await _client.send(upstream_request, stream=True)
    except httpx.HTTPError:
        return _page("The preview is starting...", 502, refresh=True)
    urls = _upstream_urls(target.get("upstream_host"))
    # OpenSandbox's proxy puts its own path before a redirect's.
    prefix = urlsplit(target["url"]).path.rstrip("/")
    response_headers: list[tuple[str, str]] = []
    for key, value in upstream.headers.multi_items():
        name = key.lower()
        if name in HOP_BY_HOP:
            continue
        if not own_origin and name in ("set-cookie", "content-security-policy"):
            continue
        if name == "location":
            if value.startswith(target["url"]):
                value = value[len(target["url"]) :] or "/"
            elif prefix and (value == prefix or value.startswith(f"{prefix}/")):
                value = value[len(prefix) :] or "/"
            elif urls is not None:
                value = _root_relative(value, urls)
        response_headers.append((key, value))
    content_type = upstream.headers.get("content-type", "").lower()
    length = upstream.headers.get("content-length")
    if (
        urls is not None
        and any(kind in content_type for kind in REWRITTEN_TYPES)
        and "content-encoding" not in upstream.headers
        and (length is None or int(length) <= MAX_REWRITTEN_BYTES)
    ):
        # The page's links, assets and redirects are written for the address
        # the server was called on: made relative, they land back here.
        try:
            body = await upstream.aread()
        finally:
            await upstream.aclose()
        charset = upstream.encoding or "utf-8"
        text = body.decode(charset, errors="surrogateescape")
        response: Response = Response(
            _root_relative(text, urls).encode(charset, errors="surrogateescape"),
            status_code=upstream.status_code,
        )
    else:
        response = StreamingResponse(
            upstream.aiter_raw(),
            status_code=upstream.status_code,
            background=BackgroundTask(upstream.aclose),
        )
    for key, value in response_headers:
        response.headers.append(key, value)
    if not own_origin:
        response.headers["content-security-policy"] = SANDBOX_POLICY
    return response
