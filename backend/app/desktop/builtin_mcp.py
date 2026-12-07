"""MCP servers every agent carries in the desktop app.

On a desktop install the Harnesst management server and the Computer server
are part of the product, not workspace configuration: they have no
`mcp_servers` row, no binding and no settings, and the runtime adds them to
every agent of a run (`Toolset.prepare`). Both are servers of this process,
reached in memory as the run's user, so neither needs OAuth or a network
route. The Browser server joins them for the agents that have the browser on.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from mcp.server.auth.provider import AccessToken
from mcp.server.mcpserver import MCPServer

from app.agents.models import ToolStatus
from app.desktop.browser_mcp import (
    THREAD_CLAIM,
    available as browser_available,
    browser_mcp,
)
from app.desktop.computer_mcp import computer_mcp
from app.mcp.client.connection import ConnectionSpec
from app.mcp.oauth.service import SCOPE


BUILTIN_CLIENT_ID = "harnesst-desktop"


@dataclass(frozen=True)
class BuiltinServer:
    name: str
    description: str
    connection: ConnectionSpec
    tools: dict[str, ToolStatus]
    key: str | None = None

    @property
    def server_id(self) -> str:
        return self.key or f"builtin:{self.name.lower()}"


async def tool_statuses(
    server: MCPServer, *, approve_writes: bool
) -> dict[str, ToolStatus]:
    """Every tool enabled; with `approve_writes`, a tool not marked read-only
    waits for the user's approval."""
    statuses: dict[str, ToolStatus] = {}
    for tool in await server.list_tools():
        read_only = bool(tool.annotations and tool.annotations.read_only_hint)
        statuses[tool.name] = (
            ToolStatus.needs_approval
            if approve_writes and not read_only
            else ToolStatus.always_allow
        )
    return statuses


async def browser_tool_statuses() -> dict[str, ToolStatus]:
    """Every browser tool runs freely: turning the browser on for an agent is
    the consent, and the user watches each step."""
    return await tool_statuses(browser_mcp, approve_writes=False)


async def builtin_servers(
    user_id: str,
    workspace_id: UUID,
    *,
    approve_computer_writes: bool = True,
    browser_thread_id: UUID | None = None,
) -> list[BuiltinServer]:
    """The desktop's built-in servers; the Browser one only for a run whose
    agent has the browser on (`browser_thread_id`) and when the app shows one."""
    # app.mcp.router reaches the runtime, which imports this module.
    from app.mcp.router import harnesst_mcp

    identity = AccessToken(
        token="",
        client_id=BUILTIN_CLIENT_ID,
        scopes=[SCOPE],
        subject=user_id,
        claims={"workspace_id": str(workspace_id)},
    )
    browser = (
        [
            BuiltinServer(
                name="Browser",
                description=browser_mcp.description or "",
                connection=ConnectionSpec(
                    url="builtin://browser",
                    server=browser_mcp,
                    identity=AccessToken(
                        token="",
                        client_id=BUILTIN_CLIENT_ID,
                        scopes=[SCOPE],
                        subject=user_id,
                        claims={
                            "workspace_id": str(workspace_id),
                            THREAD_CLAIM: str(browser_thread_id),
                        },
                    ),
                ),
                tools=await browser_tool_statuses(),
            )
        ]
        if browser_thread_id is not None and browser_available()
        else []
    )
    return [
        BuiltinServer(
            name="Harnesst",
            description=(
                "Manages this Harnesst workspace: agents, triggers, skills, "
                "conversations, projects, MCP servers and settings."
            ),
            connection=ConnectionSpec(
                url="builtin://harnesst", server=harnesst_mcp, identity=identity
            ),
            tools=await tool_statuses(harnesst_mcp, approve_writes=False),
        ),
        BuiltinServer(
            name="Computer",
            description=computer_mcp.description or "",
            # The identity finds the user's saved sudo password.
            connection=ConnectionSpec(
                url="builtin://computer", server=computer_mcp, identity=identity
            ),
            tools=await tool_statuses(
                computer_mcp, approve_writes=approve_computer_writes
            ),
        ),
        *browser,
    ]
