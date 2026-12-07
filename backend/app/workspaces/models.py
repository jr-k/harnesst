from enum import Enum
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import LargeBinary
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Column, Field, UniqueConstraint

from app.models import BaseDBModel


class WorkspaceRole(str, Enum):
    member = "member"
    editor = "editor"
    admin = "admin"


class WorkspaceDB(BaseDBModel, table=True):
    __tablename__ = "workspaces"

    name: str = Field(max_length=255, nullable=False)
    emoji: str | None = Field(default=None, max_length=10, nullable=True)
    color: str | None = Field(default=None, max_length=7, nullable=True)
    image_revision: UUID | None = Field(default=None, nullable=True)
    # How models may be paid for in this workspace, set by the instance owner.
    # Turning a mode off keeps its credentials stored, only unused.
    api_keys_enabled: bool = Field(default=True, nullable=False)
    subscriptions_enabled: bool = Field(default=True, nullable=False)
    # Computers connected from the desktop app join their owner's runs.
    computers_enabled: bool = Field(default=True, nullable=False)


class WorkspaceImageDB(BaseDBModel, table=True):
    __tablename__ = "workspace_images"
    __table_args__ = (
        UniqueConstraint("workspace_id", name="uq_workspace_image_workspace_id"),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    media_type: str = Field(max_length=50, nullable=False)
    sha256: str = Field(max_length=64, nullable=False)


class WorkspaceMembershipDB(BaseDBModel, table=True):
    __tablename__ = "workspace_memberships"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "user_id",
            name="uq_workspace_membership_workspace_user",
        ),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )
    user_id: UUID = Field(
        foreign_key="users.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )
    role: WorkspaceRole = Field(default=WorkspaceRole.member, nullable=False)
    team_id: UUID | None = Field(
        default=None,
        foreign_key="teams.id",
        ondelete="SET NULL",
        nullable=True,
    )
    # Conversations the member keeps open as tabs, in display order
    # (`ThreadTab` dumps, with a display snapshot so tabs render before
    # their threads load).
    thread_tabs: list[dict] = Field(
        default_factory=list,
        sa_column=Column(JSONB, nullable=False, server_default=sa.text("'[]'")),
    )
