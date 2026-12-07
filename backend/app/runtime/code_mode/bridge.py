"""Worker side of code mode: answer the tool calls a run's sandbox makes.

A script in the sandbox posts each call to `POST /code-mode/calls`, which any
API instance may receive. The relay (`relay.py`) queues it in Redis under the
run's session and waits for the answer. The bridge lives in the worker that
executes the run, next to the run's live MCP sessions: it pops the calls,
makes them and pushes the results back.

So MCP credentials never leave the backend, a call shares the session state of
the run's own tools (handles minted by one call survive to the next), and
calls are only possible while the run executes: closing the bridge deletes
the session token.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Sequence
from dataclasses import dataclass
from typing import Any, cast
from uuid import uuid4

from fastmcp.client import Client
from langchain_core.callbacks import AsyncCallbackManager, BaseCallbackHandler
from langchain_core.tools import BaseTool
from redis.asyncio import Redis

from app.exceptions import root_cause
from app.redis_client import get_redis
from app.runtime.code_mode import keys
from app.runtime.code_mode.settings import code_mode_settings
from app.runtime.runs.settings import run_settings
from app.runtime.toolset import Toolset


logger = logging.getLogger(__name__)

# How long a pushed result waits for the relay that asked for it.
RESULT_TTL_SECONDS = 60
# Poll period of the calls list; a closing bridge stops within it.
POLL_SECONDS = 1


@dataclass(frozen=True)
class CodeModeTool:
    """One MCP tool offered in the sandbox, bound to the run's live session."""

    name: str
    server: str
    mcp_name: str
    description: str
    input_schema: dict[str, Any]
    client: Client

    def manifest_entry(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "server": self.server,
            "description": self.description,
            "input_schema": self.input_schema,
        }


def code_mode_tools(toolset: Toolset) -> list[CodeModeTool]:
    """The run's MCP tools that code mode may offer: every tool that needs no
    approval. A script cannot stop for a human, so a tool behind an approval
    stays a direct tool call, where the approval applies."""
    tools: list[CodeModeTool] = []
    for agent_tool in toolset.tools:
        if agent_tool.requires_approval:
            continue
        tool = agent_tool.tool
        metadata = tool.metadata if isinstance(tool.metadata, dict) else {}
        server = metadata.get("harnesst_mcp_server")
        mcp_name = metadata.get("harnesst_mcp_tool")
        if not isinstance(server, str) or not isinstance(mcp_name, str):
            continue
        client = toolset.clients.get(server)
        if client is None:
            continue
        tools.append(
            CodeModeTool(
                name=tool.name,
                server=server,
                mcp_name=mcp_name,
                description=tool.description.removeprefix(
                    f"MCP server: {server}."
                ).strip(),
                input_schema=_input_schema(tool),
                client=client,
            )
        )
    return tools


def code_mode_bridge(
    toolset: Toolset, *, callbacks: Sequence[BaseCallbackHandler] = ()
) -> CodeModeBridge | None:
    """The run's bridge, or None when code mode has nothing to offer: no
    tool without approval, or no URL a sandbox could call back on."""
    calls_url = code_mode_settings.calls_url
    if calls_url is None:
        logger.info("Code mode is off: no callback URL reachable from a sandbox")
        return None
    tools = code_mode_tools(toolset)
    if not tools:
        return None
    return CodeModeBridge(tools, calls_url=calls_url, callbacks=callbacks)


def _input_schema(tool: BaseTool) -> dict[str, Any]:
    if isinstance(tool.args_schema, dict):
        return tool.args_schema
    try:
        return tool.get_input_jsonschema()
    except Exception:  # noqa: BLE001 — a schema-less tool still takes a JSON object
        return {"type": "object"}


def error_result(message: str) -> dict[str, Any]:
    return {"ok": False, "error": message}


def encode_result(result: Any) -> dict[str, Any]:
    """An MCP tool result as the sandbox client reads it: the structured
    content when the tool has one, the text when it returned a single text
    block, its content blocks otherwise."""
    blocks = [
        block.model_dump(mode="json", by_alias=True, exclude_none=True)
        for block in result.content
    ]
    if result.is_error:
        text = "\n".join(
            block["text"] for block in blocks if block.get("type") == "text"
        )
        return error_result(text or "The tool reported an error with no text.")
    if result.structured_content is not None:
        return {"ok": True, "type": "json", "value": result.structured_content}
    if len(blocks) == 1 and blocks[0].get("type") == "text":
        return {"ok": True, "type": "text", "value": blocks[0]["text"]}
    return {"ok": True, "type": "content", "value": blocks}


def session_ttl_seconds() -> int:
    """A backstop for a worker that dies without closing its bridge."""
    if run_settings.max_duration_seconds:
        return run_settings.max_duration_seconds + 300
    return 24 * 3600


class CodeModeBridge:
    """Serves one run's code mode session, as an async context manager."""

    def __init__(
        self,
        tools: Sequence[CodeModeTool],
        *,
        calls_url: str,
        redis: Redis | None = None,
        callbacks: Sequence[BaseCallbackHandler] = (),
    ) -> None:
        self.tools = {tool.name: tool for tool in tools}
        self.calls_url = calls_url
        self.redis: Redis = redis or get_redis()
        self.session_id = uuid4().hex
        self.token = keys.new_token()
        self._callbacks = list(callbacks)
        self._calls_key = keys.calls_key(self.session_id)
        self._semaphore = asyncio.Semaphore(code_mode_settings.max_concurrent_calls)
        self._serving: asyncio.Task | None = None
        self._in_flight: set[asyncio.Task] = set()

    @property
    def session_file(self) -> bytes:
        """What the sandbox client reads to reach this session."""
        return json.dumps({"url": self.calls_url, "token": self.token}).encode()

    @property
    def manifest(self) -> list[dict[str, Any]]:
        return [self.tools[name].manifest_entry() for name in sorted(self.tools)]

    async def __aenter__(self) -> CodeModeBridge:
        session = {"session_id": self.session_id, "tools": sorted(self.tools)}
        await self.redis.set(
            keys.session_key(self.token),
            json.dumps(session),
            ex=session_ttl_seconds(),
        )
        self._serving = asyncio.create_task(self._serve())
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        try:
            await self.redis.delete(keys.session_key(self.token))
        except Exception:  # noqa: BLE001 — the token's TTL is the backstop
            logger.warning("Could not revoke code mode session %s", self.session_id)
        if self._serving is not None:
            self._serving.cancel()
            await asyncio.gather(self._serving, return_exceptions=True)
        for task in list(self._in_flight):
            task.cancel()
        await asyncio.gather(*self._in_flight, return_exceptions=True)
        try:
            while (
                raw := await cast(
                    Awaitable[str | None], self.redis.lpop(self._calls_key)
                )
            ) is not None:
                call_id = _call_id(raw)
                if call_id is not None:
                    await self._reply(call_id, error_result(RUN_ENDED))
            await self.redis.delete(self._calls_key)
        except Exception:  # noqa: BLE001 — unanswered relays time out on their own
            logger.warning("Could not drain code mode session %s", self.session_id)

    async def _serve(self) -> None:
        while True:
            try:
                item = await cast(
                    Awaitable[list[str] | None],
                    self.redis.blpop([self._calls_key], timeout=POLL_SECONDS),
                )
            except Exception:  # noqa: BLE001 — a Redis blip must not end the session
                logger.warning(
                    "Code mode session %s could not read its calls; retrying",
                    self.session_id,
                    exc_info=True,
                )
                await asyncio.sleep(POLL_SECONDS)
                continue
            if item is None:
                continue
            task = asyncio.create_task(self._answer(item[1]))
            self._in_flight.add(task)
            task.add_done_callback(self._in_flight.discard)

    async def _answer(self, raw: str) -> None:
        try:
            request = json.loads(raw)
            call_id = str(request["id"])
            name = str(request["tool"])
            arguments = request.get("arguments") or {}
        except ValueError, KeyError, TypeError:
            logger.warning("Dropping a malformed code mode call")
            return
        try:
            result = await self._call(name, arguments)
        except asyncio.CancelledError:
            await self._reply(call_id, error_result(RUN_ENDED_DURING_CALL))
            raise
        except Exception as exc:  # a waiting script always gets an answer
            logger.exception("Code mode call %s to %s failed", call_id, name)
            result = error_result(str(exc) or type(exc).__name__)
        await self._reply(call_id, result)

    async def _call(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        tool = self.tools.get(name)
        if tool is None:
            return error_result(f"Unknown tool '{name}'.")
        # Traced like any tool call, under the run's tracing session.
        manager = AsyncCallbackManager.configure(
            inheritable_callbacks=self._callbacks,
            local_metadata={"code_mode": True, "mcp_server": tool.server},
        )
        run = await manager.on_tool_start(
            {"name": name, "description": tool.description},
            json.dumps(arguments, ensure_ascii=False),
            inputs=arguments,
            name=name,
        )
        timeout = code_mode_settings.call_timeout_seconds
        try:
            async with asyncio.timeout(timeout), self._semaphore, tool.client:
                result = await tool.client.call_tool(
                    tool.mcp_name, arguments, raise_on_error=False
                )
            encoded = encode_result(result)
        except TimeoutError as exc:
            await run.on_tool_error(exc)
            return error_result(
                f"The call did not finish within {timeout:g} seconds. It may "
                "still have taken effect."
            )
        except Exception as exc:  # noqa: BLE001 — every failure is the script's to handle
            await run.on_tool_error(exc)
            cause = root_cause(exc)
            return error_result(str(cause) or type(cause).__name__)
        size = len(json.dumps(encoded, ensure_ascii=False).encode())
        if size > code_mode_settings.max_result_bytes:
            await run.on_tool_end(f"result of {size} bytes dropped")
            return error_result(
                f"The result is {size} bytes, over the "
                f"{code_mode_settings.max_result_bytes}-byte limit. Ask the tool "
                "for less, for example with a smaller page or a filter."
            )
        await run.on_tool_end(encoded)
        return encoded

    async def _reply(self, call_id: str, result: dict[str, Any]) -> None:
        key = keys.result_key(self.session_id, call_id)
        try:
            async with self.redis.pipeline(transaction=True) as pipe:
                pipe.rpush(key, json.dumps(result, ensure_ascii=False))
                pipe.expire(key, RESULT_TTL_SECONDS)
                await pipe.execute()
        except Exception:  # noqa: BLE001 — the relay times out and says so
            logger.warning("Could not answer code mode call %s", call_id, exc_info=True)


RUN_ENDED = (
    "The conversation's run ended before this call was made. Code mode tools "
    "can only be called while the run is in progress."
)
RUN_ENDED_DURING_CALL = (
    "The conversation's run ended during this call. It may still have taken effect."
)


def _call_id(raw: str) -> str | None:
    try:
        return str(json.loads(raw)["id"])
    except ValueError, KeyError, TypeError:
        return None
