from uuid import UUID

from sqlalchemy import delete, func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.agents.core.repository import visible_agent_clause
from app.agents.models import AgentDB, AgentMCPServerDB
from app.mcp.servers.models import MCPServerDB
from app.repository import BaseRepository


class AgentMCPServerRepository(BaseRepository[AgentMCPServerDB]):
    def __init__(self, db: AsyncSession):
        super().__init__(AgentMCPServerDB, db)

    async def get(self, agent_id: UUID, server_id: UUID) -> AgentMCPServerDB | None:
        stmt = select(AgentMCPServerDB).where(
            AgentMCPServerDB.agent_id == agent_id,
            AgentMCPServerDB.mcp_server_id == server_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_for_agent(self, agent_id: UUID) -> list[AgentMCPServerDB]:
        stmt = select(AgentMCPServerDB).where(AgentMCPServerDB.agent_id == agent_id)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def delete_all_for_agent(self, agent_id: UUID) -> None:
        stmt = delete(AgentMCPServerDB).where(AgentMCPServerDB.agent_id == agent_id)
        await self.db.execute(stmt)

    async def list_agents_for_server(
        self,
        server_id: UUID,
        *,
        visible_to: tuple[UUID, UUID | None] | None = None,
    ) -> list[AgentDB]:
        """Agents currently bound to the MCP server, by name. `visible_to`
        (user id, team id) keeps only the agents that user can see."""
        stmt = (
            select(AgentDB)
            .join(AgentMCPServerDB, AgentMCPServerDB.agent_id == AgentDB.id)
            .where(AgentMCPServerDB.mcp_server_id == server_id)
            .order_by(AgentDB.name)
        )
        if visible_to is not None:
            stmt = stmt.where(visible_agent_clause(*visible_to))
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_for_server(self, server_id: UUID) -> list[AgentMCPServerDB]:
        stmt = select(AgentMCPServerDB).where(
            AgentMCPServerDB.mcp_server_id == server_id
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_unconfigured_for_server(
        self, server_id: UUID
    ) -> list[AgentMCPServerDB]:
        """Bindings to the server whose tool map was never fetched. The ORM
        writes `None` as a JSON null, so both nulls mean "never fetched"."""
        tools = col(AgentMCPServerDB.tools)
        stmt = select(AgentMCPServerDB).where(
            AgentMCPServerDB.mcp_server_id == server_id,
            or_(tools.is_(None), func.jsonb_typeof(tools) == "null"),
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_for_managed_or_url_for_update(
        self, managed_by: str, url: str
    ) -> list[AgentMCPServerDB]:
        """Bindings, in every workspace, to the servers a control plane manages
        or that were added by hand at `url`."""
        bare = url.rstrip("/")
        stmt = (
            select(AgentMCPServerDB)
            .join(MCPServerDB, MCPServerDB.id == AgentMCPServerDB.mcp_server_id)
            .where(
                or_(
                    MCPServerDB.managed_by == managed_by,
                    MCPServerDB.url.in_([bare, f"{bare}/"]),
                )
            )
            .with_for_update(of=AgentMCPServerDB)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def delete_all_for_server(self, server_id: UUID) -> None:
        stmt = delete(AgentMCPServerDB).where(
            AgentMCPServerDB.mcp_server_id == server_id
        )
        await self.db.execute(stmt)
