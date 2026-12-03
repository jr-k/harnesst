"""MCP servers every agent carries in the desktop app.

On a desktop install the Harnesst management server and the Computer server
are part of the product, not workspace configuration: they have no
`mcp_servers` row, no binding and no settings, and the runtime adds them to
every agent of a run (`Toolset.prepare`). Both are servers of this process,
reached in memory as the run's user, so neither needs OAuth or a network
route.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from mcp.server.auth.provider import AccessToken
from mcp.server.mcpserver import MCPServer

from app.agents.models import ToolStatus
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

    @property
    def server_id(self) -> str:
        return f"builtin:{self.name.lower()}"


async def _tool_statuses(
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


async def builtin_servers(
    user_id: str, workspace_id: UUID, *, approve_computer_writes: bool = True
) -> list[BuiltinServer]:
    # app.mcp.router reaches the runtime, which imports this module.
    from app.mcp.router import harnesst_mcp

    identity = AccessToken(
        token="",
        client_id=BUILTIN_CLIENT_ID,
        scopes=[SCOPE],
        subject=user_id,
        claims={"workspace_id": str(workspace_id)},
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
            tools=await _tool_statuses(harnesst_mcp, approve_writes=False),
        ),
        BuiltinServer(
            name="Computer",
            description=computer_mcp.description or "",
            # The identity finds the user's saved sudo password.
            connection=ConnectionSpec(
                url="builtin://computer", server=computer_mcp, identity=identity
            ),
            tools=await _tool_statuses(
                computer_mcp, approve_writes=approve_computer_writes
            ),
        ),
    ]
