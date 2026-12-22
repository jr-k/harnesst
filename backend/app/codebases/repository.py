from collections.abc import Iterable
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.codebases.models import (
    CodebaseDB,
    CodebaseImageDB,
    CodebaseTeamDB,
    CodebaseUserFavoriteDB,
)
from app.repository import BaseRepository
from app.threads.models import ThreadDB
from app.users.models import UserDB


class CodebaseRepository(BaseRepository[CodebaseDB]):
    def __init__(self, db: AsyncSession, workspace_id: UUID | None = None):
        super().__init__(CodebaseDB, db)
        self.workspace_id = workspace_id

    def _codebases(self):
        stmt = select(CodebaseDB)
        if self.workspace_id is not None:
            stmt = stmt.where(CodebaseDB.workspace_id == self.workspace_id)
        return stmt

    async def get_scoped(self, codebase_id: UUID) -> CodebaseDB | None:
        stmt = self._codebases().where(CodebaseDB.id == codebase_id)
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def get_for_update(self, codebase_id: UUID) -> CodebaseDB | None:
        stmt = self._codebases().where(CodebaseDB.id == codebase_id).with_for_update()
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def apply(self, codebase: CodebaseDB, changes: dict[str, Any]) -> CodebaseDB:
        codebase.sqlmodel_update(changes)
        self.db.add(codebase)
        await self.db.flush()
        await self.db.refresh(codebase)
        return codebase

    async def list_all(self) -> list[CodebaseDB]:
        stmt = self._codebases().order_by(func.lower(CodebaseDB.name), CodebaseDB.id)
        return list((await self.db.execute(stmt)).scalars().all())

    async def owner_names(self, owner_ids: Iterable[UUID]) -> dict[UUID, str]:
        ids = list(set(owner_ids))
        if not ids:
            return {}
        stmt = select(UserDB.id, UserDB.name, UserDB.email).where(
            col(UserDB.id).in_(ids)
        )
        return {
            user_id: name or email
            for user_id, name, email in (await self.db.execute(stmt)).all()
        }

    async def thread_counts(
        self, codebase_ids: Iterable[UUID], user_id: UUID
    ) -> dict[UUID, int]:
        ids = list(codebase_ids)
        if not ids:
            return {}
        stmt = (
            select(ThreadDB.codebase_id, func.count())
            .where(col(ThreadDB.codebase_id).in_(ids))
            .where(ThreadDB.user_id == user_id)
            .where(col(ThreadDB.archived_at).is_(None))
            .group_by(col(ThreadDB.codebase_id))
        )
        return dict((await self.db.execute(stmt)).tuples().all())

    async def get_image(self, codebase_id: UUID) -> CodebaseImageDB | None:
        stmt = select(CodebaseImageDB).where(
            col(CodebaseImageDB.codebase_id) == codebase_id
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def set_image(
        self,
        codebase_id: UUID,
        *,
        data: bytes,
        media_type: str,
        sha256: str,
        revision: UUID,
    ) -> None:
        await self.get_for_update(codebase_id)
        image = await self.get_image(codebase_id)
        if image is None:
            image = CodebaseImageDB(
                codebase_id=codebase_id,
                data=data,
                media_type=media_type,
                sha256=sha256,
            )
        else:
            image.data = data
            image.media_type = media_type
            image.sha256 = sha256
        self.db.add(image)
        stmt = (
            update(CodebaseDB)
            .where(col(CodebaseDB.id) == codebase_id)
            .values(image_revision=revision)
        )
        await self.db.execute(stmt)
        await self.db.flush()

    async def delete_image(self, codebase_id: UUID) -> None:
        await self.get_for_update(codebase_id)
        delete_stmt = delete(CodebaseImageDB).where(
            col(CodebaseImageDB.codebase_id) == codebase_id
        )
        await self.db.execute(delete_stmt)
        update_stmt = (
            update(CodebaseDB)
            .where(col(CodebaseDB.id) == codebase_id)
            .values(image_revision=None)
        )
        await self.db.execute(update_stmt)
        await self.db.flush()

    async def favorite_ids(
        self, codebase_ids: Iterable[UUID], user_id: UUID
    ) -> set[UUID]:
        ids = list(codebase_ids)
        if not ids:
            return set()
        stmt = select(CodebaseUserFavoriteDB.codebase_id).where(
            col(CodebaseUserFavoriteDB.user_id) == user_id,
            col(CodebaseUserFavoriteDB.codebase_id).in_(ids),
        )
        return set((await self.db.execute(stmt)).scalars().all())

    async def set_user_favorite(
        self, user_id: UUID, codebase_id: UUID, favorite: bool
    ) -> None:
        if favorite:
            insert_stmt = (
                pg_insert(CodebaseUserFavoriteDB)
                .values(user_id=user_id, codebase_id=codebase_id)
                .on_conflict_do_nothing(index_elements=["user_id", "codebase_id"])
            )
            await self.db.execute(insert_stmt)
            return
        delete_stmt = delete(CodebaseUserFavoriteDB).where(
            col(CodebaseUserFavoriteDB.user_id) == user_id,
            col(CodebaseUserFavoriteDB.codebase_id) == codebase_id,
        )
        await self.db.execute(delete_stmt)

    async def list_team_ids(self, codebase_id: UUID) -> list[UUID]:
        stmt = select(CodebaseTeamDB.team_id).where(
            CodebaseTeamDB.codebase_id == codebase_id
        )
        return list((await self.db.execute(stmt)).scalars().all())

    async def list_team_ids_for(
        self, codebase_ids: Iterable[UUID]
    ) -> dict[UUID, list[UUID]]:
        ids = list(codebase_ids)
        if not ids:
            return {}
        stmt = select(CodebaseTeamDB.codebase_id, CodebaseTeamDB.team_id).where(
            col(CodebaseTeamDB.codebase_id).in_(ids)
        )
        grouped: dict[UUID, list[UUID]] = {}
        for codebase_id, team_id in (await self.db.execute(stmt)).all():
            grouped.setdefault(codebase_id, []).append(team_id)
        return grouped

    async def set_team_ids(self, codebase_id: UUID, team_ids: Iterable[UUID]) -> None:
        stmt = delete(CodebaseTeamDB).where(
            col(CodebaseTeamDB.codebase_id) == codebase_id
        )
        await self.db.execute(stmt)
        self.db.add_all(
            [
                CodebaseTeamDB(codebase_id=codebase_id, team_id=team_id)
                for team_id in dict.fromkeys(team_ids)
            ]
        )
        await self.db.flush()
