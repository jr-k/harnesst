from __future__ import annotations

import builtins
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import AlreadyExistsError, NotFoundError
from app.realtime.schemas import WorkspaceEventKind
from app.realtime.service import stage_workspace_event
from app.service import BaseService
from app.threads.tags.models import ThreadTagDB
from app.threads.tags.repository import ThreadTagRepository
from app.threads.tags.schemas import (
    ThreadTagCreate,
    ThreadTagCreateDB,
    ThreadTagPatch,
    ThreadTagResponse,
)
from app.workspaces.dependencies import get_active_workspace_id


class ThreadTagService(BaseService[ThreadTagDB, ThreadTagRepository]):
    """A user's conversation tags. Someone else's tag reads as not found."""

    not_found_message = "Tag not found"

    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(db, ThreadTagRepository(db, workspace_id))
        self.workspace_id = workspace_id

    async def get_owned(self, tag_id: UUID, user_id: UUID) -> ThreadTagDB:
        tag = await self.repository.get_owned(tag_id, user_id)
        if tag is None:
            raise NotFoundError(self.not_found_message)
        return tag

    async def list(self, user_id: UUID) -> builtins.list[ThreadTagResponse]:
        tags = await self.repository.list_for_user(user_id)
        return [ThreadTagResponse.model_validate(tag) for tag in tags]

    async def create(self, data: ThreadTagCreate, user_id: UUID) -> ThreadTagResponse:
        await self._ensure_name_free(data.name, user_id)
        tag = await self.repository.create(
            ThreadTagCreateDB(
                **data.model_dump(), workspace_id=self.workspace_id, user_id=user_id
            )
        )
        await self._stage_changed(user_id)
        return ThreadTagResponse.model_validate(tag)

    async def update(
        self, tag_id: UUID, data: ThreadTagPatch, user_id: UUID
    ) -> ThreadTagResponse:
        tag = await self.get_owned(tag_id, user_id)
        if "name" in data.model_fields_set:
            await self._ensure_name_free(data.name, user_id, except_id=tag.id)
        tag = await self.repository.update(tag, data)
        await self._stage_changed(user_id)
        return ThreadTagResponse.model_validate(tag)

    async def delete(self, tag_id: UUID, user_id: UUID) -> None:
        """Delete the tag; the conversations carrying it become untagged."""
        await self.repository.delete(await self.get_owned(tag_id, user_id))
        await self._stage_changed(user_id)

    async def _ensure_name_free(
        self, name: str, user_id: UUID, except_id: UUID | None = None
    ) -> None:
        existing = await self.repository.get_by_name(name, user_id)
        if existing is not None and existing.id != except_id:
            raise AlreadyExistsError(f"You already have a tag named '{existing.name}'")

    async def _stage_changed(self, user_id: UUID) -> None:
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=user_id,
        )


def get_thread_tag_service(
    # The client puts a tag on a conversation right after creating it, so the
    # transaction closes before the response.
    db: AsyncSession = Depends(get_db, scope="function"),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> ThreadTagService:
    return ThreadTagService(db, workspace_id)
