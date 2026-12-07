"""The browser the desktop app shows next to a conversation, as an MCP server.

The browser itself lives in the desktop app (`desktop/src/browser.ts`), one
per conversation, drawn in the chat's side panel so the user follows each
step. The app serves a control API on the loopback interface; this server's
tools call it. It runs in the process the app started: the local backend, or
the bridge of a computer connected to a server (`app.computers.bridge`).

Configured by the desktop app through the environment:

- ``HARNESST_BROWSER_URL``: the control API's base URL
- ``HARNESST_BROWSER_TOKEN``: the bearer token it expects

Each session carries the conversation it drives as the ``thread_id`` claim
of its identity.
"""

from __future__ import annotations

import base64
import os
from typing import Any, Literal

import httpx
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.mcpserver import Image, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations


URL_ENV = "HARNESST_BROWSER_URL"
TOKEN_ENV = "HARNESST_BROWSER_TOKEN"
THREAD_CLAIM = "thread_id"

ACTION_TIMEOUT_SECONDS = 60
# The user may take a while to sign in or finish a step; past this the agent
# gets control back and can ask again.
HAND_OVER_TIMEOUT_SECONDS = 15 * 60

READS = ToolAnnotations(read_only_hint=True, open_world_hint=True)
ACTS = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, open_world_hint=True
)


def available() -> bool:
    """Whether the desktop app that started this process shows a browser."""
    return bool(os.environ.get(URL_ENV) and os.environ.get(TOKEN_ENV))


browser_mcp = MCPServer(
    "Browser",
    description=(
        "Drives a browser shown next to the conversation in the user's desktop "
        "app: opens pages, reads them, clicks and types, and highlights "
        "elements to guide the user."
    ),
    instructions=(
        "The browser is shown next to the conversation in the user's desktop "
        "app, and the user watches every step. Work from `snapshot`: it lists "
        "the page's elements with refs such as `e12`, which `click`, `type_text`, "
        "`select_option`, `scroll` and `highlight` take. Refs change with the "
        "page: take a new snapshot after a navigation. Use `screenshot` when "
        "the layout matters. To teach or guide the user rather than act for "
        "them, `highlight` what to use with a short message, then call "
        "`hand_over`. Call `hand_over` as well whenever the user must act "
        "themselves: signing in, a captcha, a payment, or a choice only they "
        "can make. Never type passwords or payment details yourself."
    ),
)


def _thread_id() -> str:
    token = get_access_token()
    thread_id = (token.claims or {}).get(THREAD_CLAIM) if token else None
    if not thread_id:
        raise ToolError("The browser is only available in a conversation.")
    return str(thread_id)


async def _call(
    action: str, params: dict[str, Any] | None = None, *, wait_seconds: float = 0
) -> dict[str, Any]:
    base_url = os.environ.get(URL_ENV)
    token = os.environ.get(TOKEN_ENV)
    if not base_url or not token:
        raise ToolError("The browser is only available in the Harnesst desktop app.")
    read = (wait_seconds or ACTION_TIMEOUT_SECONDS) + 15
    try:
        async with httpx.AsyncClient(
            base_url=base_url,
            headers={"Authorization": f"Bearer {token}"},
            timeout=httpx.Timeout(10.0, read=read),
        ) as client:
            response = await client.post(
                f"/sessions/{_thread_id()}/{action}", json=params or {}
            )
    except httpx.HTTPError as exc:
        raise ToolError(
            "The browser did not answer. Is the Harnesst desktop app still open?"
        ) from exc
    try:
        body = response.json()
    except ValueError:
        body = {}
    if response.status_code >= 400:
        raise ToolError(str(body.get("error") or "The browser could not do that."))
    return body if isinstance(body, dict) else {}


def _text(body: dict[str, Any]) -> str:
    return str(body.get("text") or "Done")


@browser_mcp.tool(annotations=ACTS)
async def navigate(url: str) -> str:
    """Open a URL in the browser next to the conversation (opening the browser
    first if needed), wait for it to load and return its snapshot. A URL
    without a scheme gets https://."""
    return _text(await _call("navigate", {"url": url}))


@browser_mcp.tool(annotations=READS)
async def snapshot() -> str:
    """Return the current page: its URL, title, headings, text, and each
    interactive element with the ref the other tools take."""
    return _text(await _call("snapshot"))


@browser_mcp.tool(annotations=READS, structured_output=False)
async def screenshot() -> list[Any]:
    """Return an image of what the browser shows right now."""
    body = await _call("screenshot")
    data = body.get("image")
    if not isinstance(data, str):
        raise ToolError("The browser could not capture the page.")
    return [_text(body), Image(data=base64.b64decode(data), format="png")]


@browser_mcp.tool(annotations=ACTS)
async def click(ref: str) -> str:
    """Click an element from the latest snapshot, then return the page's new
    snapshot."""
    return _text(await _call("click", {"ref": ref}))


@browser_mcp.tool(annotations=ACTS)
async def type_text(
    ref: str, text: str, submit: bool = False, replace: bool = True
) -> str:
    """Type text into a field from the latest snapshot. `replace` clears what
    the field holds first; `submit` presses Enter afterwards."""
    return _text(
        await _call(
            "type", {"ref": ref, "text": text, "submit": submit, "replace": replace}
        )
    )


@browser_mcp.tool(annotations=ACTS)
async def select_option(ref: str, values: list[str]) -> str:
    """Choose options, by value or visible label, in a select element from the
    latest snapshot."""
    return _text(await _call("select", {"ref": ref, "values": values}))


@browser_mcp.tool(annotations=ACTS)
async def press_key(key: str) -> str:
    """Press a key in the focused element, e.g. `Enter`, `Escape`, `Tab`,
    `ArrowDown`, or a combination such as `Control+a`."""
    return _text(await _call("press_key", {"key": key}))


@browser_mcp.tool(annotations=ACTS)
async def scroll(
    direction: Literal["up", "down"] = "down", ref: str | None = None
) -> str:
    """Scroll the page by about one screen, or bring an element from the
    latest snapshot into view when `ref` is given."""
    return _text(await _call("scroll", {"direction": direction, "ref": ref}))


@browser_mcp.tool(annotations=ACTS)
async def go_back() -> str:
    """Go back to the previous page."""
    return _text(await _call("back"))


@browser_mcp.tool(annotations=ACTS)
async def highlight(ref: str, message: str | None = None) -> str:
    """Draw attention to an element from the latest snapshot, on top of the
    page: an outline, and a short message next to it when given. Highlights
    add up, numbered in order, until `clear_highlights` or a new page."""
    return _text(await _call("highlight", {"ref": ref, "message": message}))


@browser_mcp.tool(annotations=ACTS)
async def clear_highlights() -> str:
    """Remove every highlight from the page."""
    return _text(await _call("clear_highlights"))


@browser_mcp.tool(annotations=ACTS)
async def hand_over(message: str) -> str:
    """Give the browser to the user with a short instruction of what to do
    (sign in, solve a captcha, follow the highlighted steps), and wait until
    they hand it back. Returns their note, if any, and the page's snapshot."""
    return _text(
        await _call(
            "hand_over",
            {"message": message, "timeout_seconds": HAND_OVER_TIMEOUT_SECONDS},
            wait_seconds=HAND_OVER_TIMEOUT_SECONDS,
        )
    )
