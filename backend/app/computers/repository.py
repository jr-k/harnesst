from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.computers.models import ComputerDB
from app.repository import BaseRepository


class ComputerRepository(BaseRepository[ComputerDB]):
    def __init__(self, db: AsyncSession):
        super().__init__(ComputerDB, db)

    async def list_for_user(self, user_id: UUID) -> list[ComputerDB]:
        stmt = (
            select(ComputerDB)
            .where(ComputerDB.user_id == user_id)
            .order_by(col(ComputerDB.created_at))
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_token_hash(self, token_hash: str) -> ComputerDB | None:
        stmt = select(ComputerDB).where(ComputerDB.token_hash == token_hash)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()
