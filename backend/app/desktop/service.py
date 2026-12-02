from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.mcp_servers.service import AgentMCPServerService
from app.auth.service import AuthService
from app.database import get_db
from app.desktop.settings import desktop_settings
from app.mcp.servers.models import HARNESST_MANAGED_BY
from app.mcp.servers.service import MCPServerService
from app.model_providers.service import ModelService
from app.users.models import UserDB
from app.users.repository import UserRepository
from app.workspaces.service import WorkspaceService


class DesktopService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.auth = AuthService(db)
        self.users = UserRepository(db)

    async def open_session(self) -> tuple[UserDB, str, bool]:
        """A long-lived session for the local owner, created on first launch,
        and whether the owner still has no model to run.

        The owner keeps the regular model (instance owner, admin of the first
        workspace), so every permission check passes unchanged and the data
        stays compatible with a server install.
        """
        owner = await self.users.get_instance_owner()
        if owner is None:
            owner = await self.auth.create_instance_owner(
                name=desktop_settings.owner_name
            )
        else:
            await self.auth.hydrate_default_workspace(owner)
        for workspace in await WorkspaceService(self.db).list_for_user(owner.id):
            await self._retire_harnesst_servers(workspace.id)
        user, token = self.auth.build_jwt_for_user(owner, remember_me=True)
        models = ModelService(self.db, user.active_workspace_id, user.id)
        needs_model_setup = not await models.list_available()
        return user, token, needs_model_setup

    async def _retire_harnesst_servers(self, workspace_id: UUID) -> None:
        """Every desktop run carries the Harnesst server built in
        (`app/desktop/builtin_mcp.py`): a workspace row for it, such as the
        one agents created before were bound to, would be a second,
        configurable copy."""
        servers = MCPServerService(self.db, workspace_id)
        bindings = AgentMCPServerService(self.db, workspace_id)
        for server in await servers.list_harnesst():
            await bindings.detach_server(server.id)
            await servers.delete(server.id, _managed_by=HARNESST_MANAGED_BY)


def get_desktop_service(db: AsyncSession = Depends(get_db)) -> DesktopService:
    return DesktopService(db)
