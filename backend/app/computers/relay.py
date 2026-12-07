"""Relay between this server and the computers connected from the desktop app.

A computer cannot be reached from here, so the desktop app's bridge
(`app.computers.bridge`) holds an SSE stream open to the server and posts its
answers back. Any backend process may hold that stream, and any may run the
agent calling the computer, so both sides meet through Redis pub/sub:

- ``computers:{id}:down`` carries what the computer must receive: MCP
  messages of a session, session opens (naming the server, Computer or
  Browser) and closes, control requests.
- ``computers:session:{session}:up`` carries a session's MCP messages back to
  the run that opened it.
- ``computers:control:{request}`` carries the answer to one control request.

``computers:{id}:online`` exists while the stream is open (refreshed by its
heartbeat) and holds the status the computer last reported.
"""

from __future__ import annotations

import contextlib
import json
import logging
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable
from typing import Any, Unpack, cast
from uuid import uuid4

import anyio
import mcp_types
from fastmcp.client.transports.base import (
    ClientTransport,
    SessionKwargs,
    TransportOptions,
)
from mcp import ClientSession
from mcp.shared.memory import create_client_server_memory_streams
from mcp.shared.message import SessionMessage
from redis.asyncio import Redis

from app.exceptions import DomainValidationError
from app.redis_client import get_redis


logger = logging.getLogger(__name__)

ONLINE_TTL_SECONDS = 45
HEARTBEAT_SECONDS = 15
CONTROL_TIMEOUT_SECONDS = 30
_PRESENCE_CHECK_SECONDS = 10


def down_channel(computer_id: str) -> str:
    return f"computers:{computer_id}:down"


def session_channel(session_id: str) -> str:
    return f"computers:session:{session_id}:up"


def control_channel(request_id: str) -> str:
    return f"computers:control:{request_id}"


def online_key(computer_id: str) -> str:
    return f"computers:{computer_id}:online"


def user_online_key(user_id: str) -> str:
    return f"computers:user:{user_id}:online"


async def publish_down(redis: Redis, computer_id: str, event: dict[str, Any]) -> None:
    await redis.publish(down_channel(computer_id), json.dumps(event))


async def mark_online(
    redis: Redis, computer_id: str, status: dict[str, Any] | None = None
) -> None:
    """Refresh the presence key, replacing the reported status when given."""
    key = online_key(computer_id)
    if status is None:
        if await redis.expire(key, ONLINE_TTL_SECONDS):
            return
        status = {}
    await redis.set(key, json.dumps(status), ex=ONLINE_TTL_SECONDS)


async def mark_offline(redis: Redis, computer_id: str) -> None:
    await redis.delete(online_key(computer_id))


async def connect_user_computer(redis: Redis, user_id: str, computer_id: str) -> None:
    await cast(Awaitable[int], redis.sadd(user_online_key(user_id), computer_id))


async def disconnect_user_computer(
    redis: Redis, user_id: str, computer_id: str
) -> None:
    await cast(Awaitable[int], redis.srem(user_online_key(user_id), computer_id))


async def user_online_statuses(redis: Redis, user_id: str) -> dict[str, dict[str, Any]]:
    """The user's online computers, without a database read: what most runs
    need to learn is that there are none."""
    members = await cast(Awaitable[set[str]], redis.smembers(user_online_key(user_id)))
    computer_ids = sorted(members)
    return await online_statuses(redis, computer_ids)


async def online_statuses(
    redis: Redis, computer_ids: list[str]
) -> dict[str, dict[str, Any]]:
    """The reported status of each online computer among ``computer_ids``."""
    if not computer_ids:
        return {}
    values = await redis.mget([online_key(cid) for cid in computer_ids])
    statuses: dict[str, dict[str, Any]] = {}
    for computer_id, value in zip(computer_ids, values, strict=True):
        if value is None:
            continue
        try:
            statuses[computer_id] = json.loads(value)
        except ValueError:
            statuses[computer_id] = {}
    return statuses


async def control(
    computer_id: str, action: str, params: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Ask the computer to run one control ``action`` and return its result.

    Used for the settings only the computer holds (its saved sudo password),
    so the answer is never stored here.
    """
    redis = get_redis()
    if not await redis.exists(online_key(computer_id)):
        raise DomainValidationError(
            "This computer is offline. Open the Harnesst app on it and try again."
        )
    request_id = uuid4().hex
    pubsub = redis.pubsub()
    await pubsub.subscribe(control_channel(request_id))
    try:
        await publish_down(
            redis,
            computer_id,
            {
                "type": "control",
                "id": request_id,
                "action": action,
                "params": params or {},
            },
        )
        with anyio.fail_after(CONTROL_TIMEOUT_SECONDS):
            while True:
                message = await pubsub.get_message(
                    ignore_subscribe_messages=True, timeout=1.0
                )
                if message is not None:
                    break
    except TimeoutError:
        raise DomainValidationError("This computer did not answer in time") from None
    finally:
        await pubsub.unsubscribe()
        await pubsub.aclose()
    answer = json.loads(message["data"])
    if answer.get("error"):
        raise DomainValidationError(str(answer["error"]))
    return answer.get("result") or {}


def encode_message(message: SessionMessage) -> dict[str, Any]:
    return message.message.model_dump(by_alias=True, mode="json", exclude_unset=True)


def decode_message(payload: Any) -> SessionMessage:
    return SessionMessage(
        mcp_types.jsonrpc_message_adapter.validate_python(payload, by_name=False)
    )


class ComputerRelayTransport(ClientTransport):
    """An MCP client transport reaching one of a connected computer's servers:
    ``computer`` (shell and files) or ``browser`` (the desktop app's browser),
    the session's identity carrying ``claims``.

    The session ends, failing what it still waits for, when the computer goes
    offline or closes it.
    """

    def __init__(
        self,
        computer_id: str,
        *,
        server: str = "computer",
        claims: dict[str, str] | None = None,
    ):
        self.computer_id = computer_id
        self.server = server
        self.claims = claims or {}

    @contextlib.asynccontextmanager
    async def connect_session(
        self,
        *,
        transport_options: TransportOptions | None = None,
        **session_kwargs: Unpack[SessionKwargs],
    ) -> AsyncGenerator[ClientSession]:
        options = transport_options or TransportOptions()
        redis = get_redis()
        session_id = uuid4().hex
        pubsub = redis.pubsub()
        await pubsub.subscribe(session_channel(session_id))
        try:
            async with (
                create_client_server_memory_streams() as (
                    (client_read, client_write),
                    (outgoing, incoming),
                ),
                anyio.create_task_group() as tg,
            ):
                tg.start_soon(self._send, redis, session_id, outgoing)
                tg.start_soon(self._receive, pubsub, incoming)
                tg.start_soon(self._watch_presence, redis, incoming)
                await publish_down(
                    redis,
                    self.computer_id,
                    {
                        "type": "open",
                        "session": session_id,
                        "server": self.server,
                        "claims": self.claims,
                    },
                )
                try:
                    async with options.session_class(
                        read_stream=client_read,
                        write_stream=client_write,
                        **session_kwargs,
                    ) as session:
                        yield session
                finally:
                    tg.cancel_scope.cancel()
        finally:
            with contextlib.suppress(Exception):
                await publish_down(
                    redis, self.computer_id, {"type": "close", "session": session_id}
                )
            await pubsub.unsubscribe()
            await pubsub.aclose()

    async def _send(self, redis: Redis, session_id: str, outgoing: Any) -> None:
        async for item in outgoing:
            if isinstance(item, Exception):
                continue
            await publish_down(
                redis,
                self.computer_id,
                {
                    "type": "message",
                    "session": session_id,
                    "message": encode_message(item),
                },
            )

    async def _receive(self, pubsub: Any, incoming: Any) -> None:
        """Hand the computer's messages to the session; closing ``incoming``
        ends the session's read loop, failing its pending requests."""
        try:
            async for event in _events(pubsub):
                if event.get("type") == "closed":
                    break
                try:
                    message = decode_message(event.get("message"))
                except ValueError:
                    logger.warning("Dropped an invalid message from a computer")
                    continue
                await incoming.send(message)
        except anyio.ClosedResourceError:
            return
        await incoming.aclose()

    async def _watch_presence(self, redis: Redis, incoming: Any) -> None:
        while True:
            await anyio.sleep(_PRESENCE_CHECK_SECONDS)
            if not await redis.exists(online_key(self.computer_id)):
                logger.info("Computer %s went offline mid-session", self.computer_id)
                await incoming.aclose()
                return

    def __repr__(self) -> str:
        return (
            f"<ComputerRelayTransport(computer='{self.computer_id}', "
            f"server='{self.server}')>"
        )


async def _events(pubsub: Any) -> AsyncIterator[dict[str, Any]]:
    while True:
        message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=5.0)
        if message is None:
            continue
        try:
            yield json.loads(message["data"])
        except ValueError:
            continue
