from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, UnaryExpression, case, delete, func, or_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased
from sqlmodel import select

from app.pagination import PageParams, SortDirection, sort_clause
from app.repository import BaseRepository
from app.runtime.runs.models import RunDB
from app.runtime.runs.state import RunStatus
from app.teams.models import TeamDB
from app.usage.models import LLMUsageDB
from app.users.models import (
    UserDB,
    UserImageDB,
    UserModelAccess,
    UserTwoFactorDB,
    WorkspaceRole,
)
from app.users.schemas import UserSort
from app.workspaces.models import WorkspaceDB, WorkspaceMembershipDB


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@dataclass(frozen=True)
class UserSortContext:
    """What the computed sort columns are measured over. `prompt_workspace_id`
    None counts prompts in every workspace; spend is always the active
    workspace's, since `month_start`."""

    workspace_id: UUID
    prompt_workspace_id: UUID | None
    month_start: datetime


def _sort_column(
    sort: UserSort,
    context: UserSortContext,
    role: ColumnElement[WorkspaceRole],
    team_name: ColumnElement[str],
) -> ColumnElement[Any]:
    match sort:
        case "name":
            return func.lower(func.nullif(UserDB.name, ""))
        case "email":
            return func.lower(UserDB.email)
        case "role":
            return case(
                (role == WorkspaceRole.admin, 0),
                (role == WorkspaceRole.editor, 1),
                (role == WorkspaceRole.member, 2),
                else_=None,
            )
        case "team":
            return func.lower(team_name)
        case "last_prompt":
            prompts = select(func.max(RunDB.created_at)).where(
                RunDB.user_id == UserDB.id,
                RunDB.input.is_not(None),
            )
            if context.prompt_workspace_id is not None:
                prompts = prompts.where(
                    RunDB.workspace_id == context.prompt_workspace_id
                )
            return prompts.correlate(UserDB).scalar_subquery()
        case "usage":
            spend = select(func.sum(LLMUsageDB.cost_usd)).where(
                LLMUsageDB.user_id == UserDB.id,
                LLMUsageDB.workspace_id == context.workspace_id,
                LLMUsageDB.occurred_at >= context.month_start,
            )
            return spend.correlate(UserDB).scalar_subquery()
        case "workspaces":
            # Aliased: the workspace list already joins the membership table,
            # which would otherwise correlate this count to the outer row.
            membership = aliased(WorkspaceMembershipDB)
            count = (
                select(func.count())
                .select_from(membership)
                .where(membership.user_id == UserDB.id)
            )
            return count.correlate(UserDB).scalar_subquery()
        case "can_create_workspace":
            return UserDB.can_create_workspace
        case "can_delete_threads":
            return UserDB.can_delete_threads
        case "model_access":
            return case(
                (UserDB.model_access == UserModelAccess.both, 0),
                (UserDB.model_access == UserModelAccess.account, 1),
                (UserDB.model_access == UserModelAccess.api_key, 2),
                else_=None,
            )


def _user_order(
    sort: UserSort | None,
    direction: SortDirection,
    context: UserSortContext,
    role: ColumnElement[WorkspaceRole],
    team_name: ColumnElement[str],
) -> list[ColumnElement[Any] | UnaryExpression[Any]]:
    """Order for a user list: the requested column first, then by name. The
    callers join whatever `role` and `team_name` come from."""
    name = func.lower(func.coalesce(func.nullif(UserDB.name, ""), "Unnamed"))
    email = func.lower(func.coalesce(UserDB.email, ""))
    by_name = [name, email, UserDB.id]
    if sort is None:
        return by_name
    column = sort_clause(_sort_column(sort, context, role, team_name), direction)
    if sort == "name":
        return [column, sort_clause(email, direction), UserDB.id]
    return [column, *by_name]


class UserRepository(BaseRepository[UserDB]):
    def __init__(self, db: AsyncSession):
        super().__init__(UserDB, db)

    async def list_by_ids(self, user_ids: list[UUID]) -> list[UserDB]:
        if not user_ids:
            return []
        stmt = select(UserDB).where(UserDB.id.in_(user_ids))
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_email(self, email: str) -> UserDB | None:
        stmt = select(UserDB).where(UserDB.email == email)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_instance_owner(self) -> UserDB | None:
        stmt = (
            select(UserDB)
            .where(UserDB.is_instance_owner.is_(True))
            .order_by(UserDB.created_at)
            .limit(1)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_for_update(self, user_id: UUID) -> UserDB | None:
        stmt = select(UserDB).where(UserDB.id == user_id).with_for_update()
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_in_workspace(
        self, user_id: UUID, workspace_id: UUID
    ) -> tuple[UserDB, WorkspaceMembershipDB] | None:
        stmt = (
            select(UserDB, WorkspaceMembershipDB)
            .join(
                WorkspaceMembershipDB,
                WorkspaceMembershipDB.user_id == UserDB.id,
            )
            .where(
                UserDB.id == user_id,
                WorkspaceMembershipDB.workspace_id == workspace_id,
            )
        )
        result = await self.db.execute(stmt)
        return result.one_or_none()

    async def get_image(self, user_id: UUID) -> UserImageDB | None:
        stmt = select(UserImageDB).where(UserImageDB.user_id == user_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def set_image(
        self,
        user_id: UUID,
        *,
        data: bytes,
        media_type: str,
        sha256: str,
        revision: UUID,
    ) -> None:
        await self.get_for_update(user_id)
        image = await self.get_image(user_id)
        if image is None:
            image = UserImageDB(
                user_id=user_id,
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
            update(UserDB).where(UserDB.id == user_id).values(image_revision=revision)
        )
        await self.db.execute(stmt)
        await self.db.flush()

    async def delete_image(self, user_id: UUID) -> None:
        await self.get_for_update(user_id)
        stmt = delete(UserImageDB).where(UserImageDB.user_id == user_id)
        await self.db.execute(stmt)
        stmt = update(UserDB).where(UserDB.id == user_id).values(image_revision=None)
        await self.db.execute(stmt)
        await self.db.flush()

    async def get_two_factor(
        self, user_id: UUID, *, for_update: bool = False
    ) -> UserTwoFactorDB | None:
        stmt = select(UserTwoFactorDB).where(UserTwoFactorDB.user_id == user_id)
        if for_update:
            stmt = stmt.with_for_update()
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def set_two_factor(
        self,
        user_id: UUID,
        *,
        secret_encrypted: str,
        backup_code_hashes: list[str],
        last_used_totp_counter: int,
    ) -> None:
        existing = await self.get_two_factor(user_id)
        if existing is None:
            existing = UserTwoFactorDB(
                user_id=user_id,
                secret_encrypted=secret_encrypted,
                backup_code_hashes=backup_code_hashes,
                last_used_totp_counter=last_used_totp_counter,
            )
        else:
            existing.secret_encrypted = secret_encrypted
            existing.backup_code_hashes = backup_code_hashes
            existing.last_used_totp_counter = last_used_totp_counter
        self.db.add(existing)
        stmt = (
            update(UserDB).where(UserDB.id == user_id).values(two_factor_enabled=True)
        )
        await self.db.execute(stmt)
        await self.db.flush()

    async def disable_two_factor(self, user_id: UUID) -> None:
        stmt = delete(UserTwoFactorDB).where(UserTwoFactorDB.user_id == user_id)
        await self.db.execute(stmt)
        stmt = (
            update(UserDB).where(UserDB.id == user_id).values(two_factor_enabled=False)
        )
        await self.db.execute(stmt)
        await self.db.flush()

    async def set_backup_code_hashes(
        self, two_factor: UserTwoFactorDB, hashes: list[str]
    ) -> None:
        two_factor.backup_code_hashes = hashes
        self.db.add(two_factor)
        await self.db.flush()

    async def list(
        self,
        workspace_id: UUID,
        page: PageParams,
        *,
        month_start: datetime,
        role: WorkspaceRole | None = None,
        search: str | None = None,
        team_id: UUID | None = None,
        sort: UserSort | None = None,
        direction: SortDirection = "asc",
    ) -> tuple[list[tuple[UserDB, WorkspaceMembershipDB]], int]:
        stmt = (
            select(UserDB, WorkspaceMembershipDB)
            .join(
                WorkspaceMembershipDB,
                WorkspaceMembershipDB.user_id == UserDB.id,
            )
            .where(WorkspaceMembershipDB.workspace_id == workspace_id)
        )
        if sort == "team":
            stmt = stmt.outerjoin(TeamDB, TeamDB.id == WorkspaceMembershipDB.team_id)
        context = UserSortContext(
            workspace_id=workspace_id,
            prompt_workspace_id=workspace_id,
            month_start=month_start,
        )
        stmt = stmt.order_by(
            *_user_order(
                sort, direction, context, WorkspaceMembershipDB.role, TeamDB.name
            )
        )
        if role is not None:
            stmt = stmt.where(WorkspaceMembershipDB.role == role)
        if team_id is not None:
            stmt = stmt.where(WorkspaceMembershipDB.team_id == team_id)
        if search:
            pattern = f"%{_escape_like(search)}%"
            stmt = stmt.where(
                or_(
                    UserDB.name.ilike(pattern, escape="\\"),
                    UserDB.email.ilike(pattern, escape="\\"),
                )
            )
        result, total = await self.paginate(stmt, page)
        return list(result.all()), total

    async def get_prompt_activity(
        self,
        user_ids: list[UUID],
        *,
        workspace_id: UUID | None,
    ) -> dict[UUID, tuple[datetime | None, bool]]:
        if not user_ids:
            return {}
        last_prompt_at = func.max(
            case((RunDB.input.is_not(None), RunDB.created_at), else_=None)
        ).label("last_prompt_at")
        has_active_prompt = func.max(
            case(
                (
                    RunDB.status.in_((RunStatus.pending, RunStatus.running)),
                    1,
                ),
                else_=0,
            )
        ).label("has_active_prompt")
        stmt = (
            select(RunDB.user_id, last_prompt_at, has_active_prompt)
            .where(RunDB.user_id.in_(user_ids))
            .group_by(RunDB.user_id)
        )
        if workspace_id is not None:
            stmt = stmt.where(RunDB.workspace_id == workspace_id)
        result = await self.db.execute(stmt)
        return {
            row.user_id: (row.last_prompt_at, bool(row.has_active_prompt))
            for row in result.all()
        }

    async def list_instance_users(
        self,
        page: PageParams,
        *,
        workspace_id: UUID,
        month_start: datetime,
        role: WorkspaceRole | None = None,
        search: str | None = None,
        team_id: UUID | None = None,
        sort: UserSort | None = None,
        direction: SortDirection = "asc",
    ) -> tuple[list[UserDB], int]:
        # Role and team are the user's in the active workspace; aliased so
        # the membership filter below still correlates with its own table.
        active_membership = aliased(WorkspaceMembershipDB)
        stmt = select(UserDB)
        if sort in ("role", "team"):
            stmt = stmt.outerjoin(
                active_membership,
                (active_membership.user_id == UserDB.id)
                & (active_membership.workspace_id == workspace_id),
            )
        if sort == "team":
            stmt = stmt.outerjoin(TeamDB, TeamDB.id == active_membership.team_id)
        context = UserSortContext(
            workspace_id=workspace_id,
            prompt_workspace_id=None,
            month_start=month_start,
        )
        stmt = stmt.order_by(
            *_user_order(sort, direction, context, active_membership.role, TeamDB.name)
        )
        if role is not None or team_id is not None:
            membership_filter = select(WorkspaceMembershipDB.user_id).where(
                WorkspaceMembershipDB.user_id == UserDB.id,
                WorkspaceMembershipDB.workspace_id == workspace_id,
            )
            if role is not None:
                membership_filter = membership_filter.where(
                    WorkspaceMembershipDB.role == role
                )
            if team_id is not None:
                membership_filter = membership_filter.where(
                    WorkspaceMembershipDB.team_id == team_id
                )
            stmt = stmt.where(membership_filter.exists())
        if search:
            pattern = f"%{_escape_like(search)}%"
            stmt = stmt.where(
                or_(
                    UserDB.name.ilike(pattern, escape="\\"),
                    UserDB.email.ilike(pattern, escape="\\"),
                )
            )
        result, total = await self.paginate(stmt, page)
        return list(result.scalars().all()), total

    async def list_workspace_memberships_for_users(
        self,
        user_ids: list[UUID],
    ) -> list[tuple[WorkspaceMembershipDB, WorkspaceDB]]:
        if not user_ids:
            return []
        stmt = (
            select(WorkspaceMembershipDB, WorkspaceDB)
            .join(
                WorkspaceDB,
                WorkspaceDB.id == WorkspaceMembershipDB.workspace_id,
            )
            .where(WorkspaceMembershipDB.user_id.in_(user_ids))
            .order_by(
                WorkspaceDB.name,
                WorkspaceDB.id,
                WorkspaceMembershipDB.user_id,
            )
        )
        result = await self.db.execute(stmt)
        return list(result.all())

    async def count_by_role(self, workspace_id: UUID) -> dict[WorkspaceRole, int]:
        stmt = (
            select(WorkspaceMembershipDB.role, func.count())
            .where(WorkspaceMembershipDB.workspace_id == workspace_id)
            .group_by(WorkspaceMembershipDB.role)
        )
        result = await self.db.execute(stmt)
        return dict(result.all())
