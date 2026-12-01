from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.service import AuthService
from app.database import get_db
from app.desktop.settings import desktop_settings
from app.users.models import UserDB
from app.users.repository import UserRepository


class DesktopService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.auth = AuthService(db)
        self.users = UserRepository(db)

    async def open_session(self) -> tuple[UserDB, str]:
        """A long-lived session for the local owner, created on first launch.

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
        return self.auth.build_jwt_for_user(owner, remember_me=True)


def get_desktop_service(db: AsyncSession = Depends(get_db)) -> DesktopService:
    return DesktopService(db)
