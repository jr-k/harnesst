"""This computer, connected to a Harnesst server: `python -m app.computers.bridge`.

Run by the desktop app when it opens a server instead of running one. It
serves the same Computer server as a local install (`app.desktop.computer_mcp`),
and the Browser server when the app shows one (`app.desktop.browser_mcp`),
to the server's runs: it reads what they send from an SSE stream it keeps
open, and posts the answers back (see `app.computers.relay` for the server
side). The computer only ever calls out, so it needs no inbound route.

The saved sudo password stays here, encrypted in a file with a key the
desktop app keeps in the OS keychain; the server only ever relays it.

Configured by the desktop app through the environment:

- ``HARNESST_SERVER``: the server's API base URL
- ``HARNESST_COMPUTER_TOKEN``: this computer's token
- ``HARNESST_COMPUTER_USER_ID``: the user it belongs to
- ``HARNESST_COMPUTER_STATE``: the file keeping its local settings
- ``HARNESST_COMPUTER_KEY``: the key encrypting that file
- ``HARNESST_BROWSER_URL`` / ``HARNESST_BROWSER_TOKEN``: the app's browser

It stops when the desktop app closes its stdin, and exits with
``EXIT_UNKNOWN_COMPUTER`` when the server no longer knows this computer.
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import logging
import math
import os
import platform
import sys
import threading
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import UUID

import anyio
import anyio.from_thread
import anyio.lowlevel
import httpx
import mcp_types
from cryptography.fernet import Fernet, InvalidToken
from mcp.server.auth.middleware.auth_context import auth_context_var
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.auth.provider import AccessToken
from mcp.server.mcpserver import MCPServer
from mcp.shared.memory import create_client_server_memory_streams
from mcp.shared.message import SessionMessage

from app.desktop import elevation
from app.desktop.browser_mcp import available as browser_available, browser_mcp
from app.desktop.computer_mcp import computer_mcp
from app.exceptions import DomainValidationError


logger = logging.getLogger("harnesst.computer")

EXIT_UNKNOWN_COMPUTER = 3
MAX_BACKOFF_SECONDS = 30
POST_BATCH = 100
# Tries for a post the server keeps failing on; while it cannot be reached at
# all, posts wait for as long as it takes.
POST_ATTEMPTS = 5
RETRIED_STATUSES = frozenset({408, 425, 429, 500, 502, 503, 504})


class UnknownComputerError(Exception):
    """The server answered 401: this computer was removed or never existed."""


class LocalSudoStore:
    """The sudo settings of this computer, in a file only it can read."""

    def __init__(self, path: Path, key: str):
        self.path = path
        digest = hashlib.sha256(key.encode()).digest()
        self._fernet = Fernet(base64.urlsafe_b64encode(digest))

    def _read(self) -> dict[str, Any]:
        try:
            return json.loads(self.path.read_text())
        except OSError, ValueError:
            return {}

    def _write(self, data: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as file:
            json.dump(data, file)
        os.replace(temp, self.path)

    def _password(self, data: dict[str, Any]) -> str | None:
        encrypted = data.get("sudo_password")
        if not isinstance(encrypted, str):
            return None
        try:
            return self._fernet.decrypt(encrypted.encode()).decode()
        except InvalidToken:
            logger.warning("The saved sudo password can no longer be decrypted")
            return None

    async def settings(self, _user_id: UUID | None) -> elevation.SudoSettings:
        data = self._read()
        return elevation.SudoSettings(
            password=self._password(data),
            auto_approve=bool(data.get("sudo_auto_approve")),
        )

    def status(self) -> dict[str, Any]:
        data = self._read()
        saved = self._password(data) is not None
        return {
            "supported": elevation.sudo_path() is not None,
            "saved": saved,
            "auto_approve": saved and bool(data.get("sudo_auto_approve")),
        }

    def save(self, password: str, auto_approve: bool | None) -> None:
        data = self._read()
        data["sudo_password"] = self._fernet.encrypt(password.encode()).decode()
        if auto_approve is not None:
            data["sudo_auto_approve"] = auto_approve
        self._write(data)

    def forget(self) -> None:
        self._write({})

    def set_auto_approve(self, auto_approve: bool) -> None:
        data = self._read()
        if auto_approve and self._password(data) is None:
            raise DomainValidationError("Save the session password first.")
        data["sudo_auto_approve"] = auto_approve
        self._write(data)


@dataclass
class _Session:
    inbox: Any
    server: MCPServer
    user: AuthenticatedUser
    scope: anyio.CancelScope = field(default_factory=anyio.CancelScope)


class Bridge:
    def __init__(self, server: str, token: str, user_id: UUID, store: LocalSudoStore):
        self.server = server.rstrip("/")
        self.token = token
        self.user_id = user_id
        self.store = store
        self.sessions: dict[str, _Session] = {}
        # Unbounded, as each session's inbox: a dropped message is a run left
        # waiting for it.
        self.outbox_send, self.outbox = anyio.create_memory_object_stream[
            dict[str, Any]
        ](max_buffer_size=math.inf)

    async def run(self) -> None:
        async with (
            httpx.AsyncClient(
                base_url=self.server,
                headers={"Authorization": f"Bearer {self.token}"},
                timeout=httpx.Timeout(30.0, read=60.0),
            ) as http,
            anyio.create_task_group() as tg,
        ):
            self.http = http
            self.tg = tg
            tg.start_soon(self._post_loop)
            await self._connect_loop()
            tg.cancel_scope.cancel()

    async def _connect_loop(self) -> None:
        backoff = 1.0
        while True:
            try:
                async with self.http.stream("GET", "/computers/connect") as response:
                    if response.status_code in (401, 404):
                        raise UnknownComputerError
                    response.raise_for_status()
                    logger.info("Connected to %s", self.server)
                    backoff = 1.0
                    self._post_status()
                    async for event in _sse_events(response.aiter_lines()):
                        if event.get("type") == "revoked":
                            raise UnknownComputerError
                        self._dispatch(event)
            except httpx.HTTPError as exc:
                logger.warning("Disconnected from the server: %s", exc)
            finally:
                for session in list(self.sessions.values()):
                    session.scope.cancel()
            await anyio.sleep(backoff)
            backoff = min(backoff * 2, MAX_BACKOFF_SECONDS)

    def _dispatch(self, event: dict[str, Any]) -> None:
        kind = event.get("type")
        session_id = str(event.get("session") or "")
        if kind == "open" and session_id and session_id not in self.sessions:
            server = self._server(event.get("server"))
            if server is None:
                self._post({"type": "closed", "session": session_id})
                return
            inbox_send, inbox = anyio.create_memory_object_stream[SessionMessage](
                max_buffer_size=math.inf
            )
            claims = event.get("claims")
            self.sessions[session_id] = _Session(
                inbox=inbox_send,
                server=server,
                user=self._user(claims if isinstance(claims, dict) else {}),
            )
            self.tg.start_soon(self._serve_session, session_id, inbox)
        elif kind == "message" and session_id and session_id not in self.sessions:
            # Opened before this app restarted or reconnected.
            self._post({"type": "closed", "session": session_id})
        elif kind == "message" and session_id:
            try:
                message = SessionMessage(
                    mcp_types.jsonrpc_message_adapter.validate_python(
                        event.get("message"), by_name=False
                    )
                )
            except ValueError:
                logger.warning("Dropped an invalid message from the server")
                return
            with contextlib.suppress(anyio.WouldBlock, anyio.ClosedResourceError):
                self.sessions[session_id].inbox.send_nowait(message)
        elif kind == "close" and session_id in self.sessions:
            self.sessions[session_id].scope.cancel()
        elif kind == "control":
            self.tg.start_soon(self._control, event)

    @staticmethod
    def _server(name: Any) -> MCPServer | None:
        if name in (None, "computer"):
            return computer_mcp
        if name == "browser" and browser_available():
            return browser_mcp
        return None

    def _user(self, claims: dict[str, Any]) -> AuthenticatedUser:
        return AuthenticatedUser(
            AccessToken(
                token="",
                client_id="harnesst-computer",
                scopes=[],
                subject=str(self.user_id),
                claims={str(key): str(value) for key, value in claims.items()},
            )
        )

    async def _serve_session(self, session_id: str, inbox: Any) -> None:
        """One MCP session of a run, served by the server it opened."""
        session = self.sessions[session_id]
        lowlevel = session.server._lowlevel_server
        try:
            with session.scope:
                async with (
                    create_client_server_memory_streams() as (
                        (from_server, to_server),
                        (server_read, server_write),
                    ),
                    anyio.create_task_group() as tg,
                ):
                    tg.start_soon(
                        lambda: lowlevel.run(
                            server_read,
                            server_write,
                            lowlevel.create_initialization_options(),
                        )
                    )
                    tg.start_soon(self._feed_server, session.user, inbox, to_server)
                    async for item in from_server:
                        if isinstance(item, Exception):
                            continue
                        self._post(
                            {
                                "type": "message",
                                "session": session_id,
                                "message": item.message.model_dump(
                                    by_alias=True, mode="json", exclude_unset=True
                                ),
                            }
                        )
        except Exception:  # one failed session must not stop the others
            logger.exception("MCP session %s failed", session_id)
        finally:
            self.sessions.pop(session_id, None)
            self._post({"type": "closed", "session": session_id})

    async def _feed_server(
        self, user: AuthenticatedUser, inbox: Any, to_server: Any
    ) -> None:
        # The server runs each handler in the context its message was sent
        # from: the run's user, as the server's auth middleware would set it.
        auth_context_var.set(user)
        async for message in inbox:
            await to_server.send(message)

    async def _control(self, event: dict[str, Any]) -> None:
        params = event.get("params") or {}
        answer: dict[str, Any] = {"type": "control_result", "id": event.get("id")}
        try:
            answer["result"] = await self._run_control(str(event.get("action")), params)
        except DomainValidationError as exc:
            answer["error"] = str(exc)
        except Exception:
            logger.exception("Control request failed")
            answer["error"] = "This computer could not apply the change."
        self._post(answer)
        self._post_status()

    async def _run_control(self, action: str, params: dict[str, Any]) -> dict[str, Any]:
        match action:
            case "sudo_status":
                pass
            case "sudo_save":
                password = str(params.get("password") or "")
                await elevation.verify_password(password)
                auto_approve = params.get("auto_approve")
                self.store.save(
                    password, None if auto_approve is None else bool(auto_approve)
                )
            case "sudo_forget":
                self.store.forget()
            case "sudo_auto_approve":
                self.store.set_auto_approve(bool(params.get("auto_approve")))
            case "sudo_once":
                password = str(params.get("password") or "")
                await elevation.verify_password(password)
                elevation.hold_one_time_password(self.user_id, password)
            case _:
                raise DomainValidationError(f"Unknown request: {action}")
        return self.store.status()

    def _post_status(self) -> None:
        self._post(
            {
                "type": "status",
                "status": {
                    "platform": platform.system(),
                    "sudo": self.store.status(),
                    "browser": browser_available(),
                },
            }
        )

    def _post(self, event: dict[str, Any]) -> None:
        with contextlib.suppress(anyio.WouldBlock, anyio.ClosedResourceError):
            self.outbox_send.send_nowait(event)

    async def _post_loop(self) -> None:
        """Post queued events in order, batching what piles up meanwhile."""
        async for first in self.outbox:
            batch = [first]
            while len(batch) < POST_BATCH:
                try:
                    batch.append(self.outbox.receive_nowait())
                except anyio.WouldBlock:
                    break
            if await self._deliver(batch):
                continue
            # Refused as a whole: find the event at fault, keep the others.
            for event in batch:
                if len(batch) > 1 and await self._deliver([event]):
                    continue
                if not await self._deliver([_undeliverable(event)]):
                    logger.error("The server refused an event; closing its session")
                    session = self.sessions.get(str(event.get("session")))
                    if session is not None:
                        session.scope.cancel()

    async def _deliver(self, events: list[dict[str, Any]]) -> bool:
        """Post ``events``; False when the server refuses them."""
        failures = 0
        backoff = 1.0
        while True:
            try:
                response = await self.http.post(
                    "/computers/connect/events", json={"events": events}
                )
            except httpx.TransportError as exc:
                logger.warning("Could not reach the server: %s", exc)
            else:
                status = response.status_code
                if status == 401:
                    raise UnknownComputerError
                if response.is_success:
                    return True
                logger.warning("The server answered a post with %s", status)
                failures += 1
                if status not in RETRIED_STATUSES or failures >= POST_ATTEMPTS:
                    return False
            await anyio.sleep(backoff)
            backoff = min(backoff * 2, MAX_BACKOFF_SECONDS)


def _undeliverable(event: dict[str, Any]) -> dict[str, Any]:
    """What to post instead of an event the server refuses: an error answering
    the same request, so the run waiting for it goes on."""
    if event.get("type") == "control_result":
        return {
            "type": "control_result",
            "id": event.get("id"),
            "error": "The server refused this computer's answer.",
        }
    message = event.get("message") or {}
    if "method" in message or "id" not in message:
        return {"type": "closed", "session": event.get("session")}
    size = len(json.dumps(message)) // 1000
    return {
        "type": "message",
        "session": event.get("session"),
        "message": {
            "jsonrpc": "2.0",
            "id": message["id"],
            "error": {
                "code": mcp_types.INTERNAL_ERROR,
                "message": (
                    f"The server refused this computer's answer ({size} kB), most "
                    "likely because it is too large. The command or change did "
                    "run; ask for a smaller part of its output."
                ),
            },
        },
    }


async def _sse_events(lines: AsyncIterator[str]) -> AsyncIterator[dict[str, Any]]:
    data: list[str] = []
    async for line in lines:
        if line.startswith("data:"):
            data.append(line[5:].lstrip())
        elif not line and data:
            try:
                event = json.loads("\n".join(data))
            except ValueError:
                event = None
            data = []
            if isinstance(event, dict):
                yield event


def _stop_when_stdin_closes(scope: anyio.CancelScope, token: Any) -> None:
    def wait() -> None:
        sys.stdin.read()
        anyio.from_thread.run_sync(scope.cancel, token=token)

    threading.Thread(target=wait, name="computer-stdin-watch", daemon=True).start()


async def _main() -> int:
    store = LocalSudoStore(
        Path(os.environ["HARNESST_COMPUTER_STATE"]),
        os.environ["HARNESST_COMPUTER_KEY"],
    )
    elevation.use_settings_source(store.settings)
    bridge = Bridge(
        os.environ["HARNESST_SERVER"],
        os.environ["HARNESST_COMPUTER_TOKEN"],
        UUID(os.environ["HARNESST_COMPUTER_USER_ID"]),
        store,
    )
    unknown = False
    with anyio.CancelScope() as scope:
        _stop_when_stdin_closes(scope, anyio.lowlevel.current_token())
        try:
            await bridge.run()
        except* UnknownComputerError:
            logger.warning("The server no longer knows this computer")
            unknown = True
    return EXIT_UNKNOWN_COMPUTER if unknown else 0


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    sys.exit(anyio.run(_main))


if __name__ == "__main__":
    main()
