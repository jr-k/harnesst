"""API side of code mode: hand a sandbox's call to the worker running its
conversation, and wait for the answer (see `bridge.py`)."""

import json
import math
from collections.abc import Awaitable
from typing import Any, cast
from uuid import uuid4

from redis.asyncio import Redis

from app.exceptions import (
    CodeModeTimeoutError,
    DomainValidationError,
    InvalidCredentialsError,
    NotFoundError,
)
from app.redis_client import get_redis
from app.runtime.code_mode import keys
from app.runtime.code_mode.settings import code_mode_settings


# Headroom over the bridge's own call timeout, which covers the wait for a
# free slot too, so the bridge's answer always arrives first.
REPLY_GRACE_SECONDS = 10


class CodeModeRelay:
    def __init__(self, redis: Redis | None = None) -> None:
        self.redis: Redis = redis or get_redis()

    async def call(
        self, token: str, tool: str, arguments: dict[str, Any]
    ) -> dict[str, Any]:
        raw = await self.redis.get(keys.session_key(token))
        if raw is None:
            raise InvalidCredentialsError(
                "This code mode session has ended. Code mode tools can only be "
                "called while the conversation's run is in progress."
            )
        session = json.loads(raw)
        if tool not in session["tools"]:
            raise NotFoundError(
                f"Tool '{tool}' is not available in code mode. Run "
                "`harnesst-tools list` to see the tools that are."
            )
        call_id = uuid4().hex
        request = json.dumps(
            {"id": call_id, "tool": tool, "arguments": arguments}, ensure_ascii=False
        )
        if len(request.encode()) > code_mode_settings.max_argument_bytes:
            raise DomainValidationError(
                "The arguments are over the "
                f"{code_mode_settings.max_argument_bytes}-byte limit."
            )
        wait = math.ceil(code_mode_settings.call_timeout_seconds + REPLY_GRACE_SECONDS)
        calls = keys.calls_key(session["session_id"])
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.rpush(calls, request)
            pipe.expire(calls, wait)
            await pipe.execute()
        reply = await cast(
            Awaitable[list[str] | None],
            self.redis.blpop(
                [keys.result_key(session["session_id"], call_id)], timeout=wait
            ),
        )
        if reply is None:
            raise CodeModeTimeoutError(
                "The conversation's run did not answer this call in time. It may "
                "still have taken effect."
            )
        return json.loads(reply[1])
