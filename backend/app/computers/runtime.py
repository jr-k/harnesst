"""The connected computers a run carries, as Computer and Browser servers."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.computers import relay
from app.computers.models import ComputerDB
from app.computers.repository import ComputerRepository
from app.computers.service import computers_enabled
from app.desktop.browser_mcp import THREAD_CLAIM, browser_mcp
from app.desktop.builtin_mcp import BuiltinServer, browser_tool_statuses, tool_statuses
from app.desktop.computer_mcp import computer_mcp
from app.mcp.client.connection import ConnectionSpec
from app.redis_client import get_redis
from app.users.repository import UserRepository


def computer_server_name(computer: ComputerDB) -> str:
    return f"Computer {computer.name}"


async def approve_computer_writes(db: AsyncSession, user_id: str) -> bool:
    """Whether the user still approves each Computer action that changes something."""
    user = await UserRepository(db).get(user_id)
    return not (user is not None and user.auto_approve_computer_tools)


def browser_server_name(computer: ComputerDB) -> str:
    return f"Browser {computer.name}"


async def connected_computer_servers(
    db: AsyncSession,
    user_id: str,
    workspace_id: UUID,
    *,
    browser_thread_id: UUID | None = None,
) -> list[BuiltinServer]:
    """One Computer server per computer of the user online right now, unless
    the workspace turned connected computers off; and, for a run whose agent
    has the browser on (`browser_thread_id`), one Browser server per such
    computer whose desktop app shows a browser."""
    online = await relay.user_online_statuses(get_redis(), user_id)
    if not online or not await computers_enabled(db, workspace_id):
        return []
    computers = [
        computer
        for computer in await ComputerRepository(db).list_for_user(UUID(user_id))
        if str(computer.id) in online
    ]
    if not computers:
        return []
    # The computer runs this same server; its tool list sets the statuses.
    tools = await tool_statuses(
        computer_mcp, approve_writes=await approve_computer_writes(db, user_id)
    )
    servers = [
        BuiltinServer(
            name=computer_server_name(computer),
            description=(
                f"Runs shell commands and reads, searches and edits files on "
                f"the user's computer {computer.name} ({computer.platform})."
            ),
            connection=ConnectionSpec(
                url=f"computer://{computer.id}",
                transport=relay.ComputerRelayTransport(str(computer.id)),
            ),
            tools=dict(tools),
            key=f"computer:{computer.id}",
        )
        for computer in computers
    ]
    browsers = [
        computer
        for computer in computers
        if browser_thread_id is not None
        and online[str(computer.id)].get("browser") is True
    ]
    if browsers:
        browser_tools = await browser_tool_statuses()
        servers.extend(
            BuiltinServer(
                name=browser_server_name(computer),
                description=(
                    f"{browser_mcp.description} Shown in the Harnesst desktop "
                    f"app on {computer.name}."
                ),
                connection=ConnectionSpec(
                    url=f"browser://{computer.id}",
                    transport=relay.ComputerRelayTransport(
                        str(computer.id),
                        server="browser",
                        claims={THREAD_CLAIM: str(browser_thread_id)},
                    ),
                ),
                tools=dict(browser_tools),
                key=f"browser:{computer.id}",
            )
            for computer in browsers
        )
    return servers
