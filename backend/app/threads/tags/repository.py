from uuid import UUID

from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.repository import BaseRepository
from app.threads.tags.models import ThreadTagDB


class ThreadTagRepository(BaseRepository[ThreadTagDB]):
    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(ThreadTagDB, db)
        self.workspace_id = workspace_id

    def _owned(self, user_id: UUID):
        return select(ThreadTagDB).where(
            col(ThreadTagDB.workspace_id) == self.workspace_id,
            col(ThreadTagDB.user_id) == user_id,
        )

    async def list_for_user(self, user_id: UUID) -> list[ThreadTagDB]:
        stmt = self._owned(user_id).order_by(
            func.lower(col(ThreadTagDB.name)), col(ThreadTagDB.id)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_owned(self, tag_id: UUID, user_id: UUID) -> ThreadTagDB | None:
        stmt = self._owned(user_id).where(col(ThreadTagDB.id) == tag_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_name(self, name: str, user_id: UUID) -> ThreadTagDB | None:
        """The user's tag with this name, whatever its case."""
        stmt = self._owned(user_id).where(
            func.lower(col(ThreadTagDB.name)) == func.lower(name)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()
