from enum import StrEnum
from uuid import UUID

from sqlalchemy import Enum as SAEnum, LargeBinary, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Column, Field, SQLModel, UniqueConstraint

from app.models import BaseDBModel, TimestampMixin
from app.visibility import ResourceVisibility


class CodebaseSource(StrEnum):
    git = "git"
    # A folder on the desktop app's computer, edited in place.
    local = "local"


class CodebaseBase(SQLModel):
    name: str = Field(min_length=1, max_length=255, nullable=False)
    description: str = Field(
        default="", sa_column=Column(Text, nullable=False, server_default="")
    )
    emoji: str | None = Field(default=None, max_length=10, nullable=True)
    color: str | None = Field(default=None, max_length=7, nullable=True)
    group: str | None = Field(default=None, max_length=255, nullable=True, index=True)
    # Added to the system prompt of every run in the codebase, like a
    # project's instructions; the repository's own AGENTS.md comes on top.
    instructions: str = Field(
        default="", sa_column=Column(Text, nullable=False, server_default="")
    )


class CodebaseDB(CodebaseBase, BaseDBModel, table=True):
    __tablename__ = "codebases"

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", nullable=False, index=True
    )
    owner_id: UUID = Field(
        foreign_key="users.id", ondelete="CASCADE", nullable=False, index=True
    )
    visibility: ResourceVisibility = Field(
        default=ResourceVisibility.personal,
        sa_column=Column(
            SAEnum(ResourceVisibility, native_enum=False, create_constraint=False),
            nullable=False,
            server_default=ResourceVisibility.personal.value,
        ),
    )
    source: CodebaseSource = Field(
        sa_column=Column(
            SAEnum(CodebaseSource, native_enum=False, create_constraint=False),
            nullable=False,
        )
    )
    git_url: str | None = Field(default=None, max_length=500, nullable=True)
    # The branch a working copy starts from.
    git_ref: str | None = Field(default=None, max_length=200, nullable=True)
    # Read access to the repository, encrypted at rest. Only ever decrypted
    # to clone: it is passed per command and never written into the clone.
    encrypted_token: str | None = Field(
        default=None, sa_column=Column(Text, nullable=True)
    )
    local_path: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    # Where a Git codebase's working copies are cloned on a server, for an
    # agent that has no sandbox of its own.
    sandbox_id: UUID | None = Field(
        default=None,
        foreign_key="sandboxes.id",
        ondelete="SET NULL",
        nullable=True,
        index=True,
    )
    # How to build and preview the project (`CodebaseBuildConfig`); None
    # means "detect it from the repository".
    build_config: dict | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    # Set while the codebase has an uploaded image; it wins over emoji and color.
    image_revision: UUID | None = Field(default=None, nullable=True)


class CodebaseImageDB(BaseDBModel, table=True):
    __tablename__ = "codebase_images"
    __table_args__ = (
        UniqueConstraint("codebase_id", name="uq_codebase_image_codebase_id"),
    )

    codebase_id: UUID = Field(
        foreign_key="codebases.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    media_type: str = Field(max_length=50, nullable=False)
    sha256: str = Field(max_length=64, nullable=False)


class CodebaseUserFavoriteDB(TimestampMixin, SQLModel, table=True):
    """A codebase a user pinned to the top of their own list."""

    __tablename__ = "codebase_user_favorites"

    user_id: UUID = Field(
        foreign_key="users.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    codebase_id: UUID = Field(
        foreign_key="codebases.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
        index=True,
    )


class CodebaseTeamDB(TimestampMixin, SQLModel, table=True):
    __tablename__ = "codebase_teams"

    codebase_id: UUID = Field(
        foreign_key="codebases.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    team_id: UUID = Field(
        foreign_key="teams.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
        index=True,
    )
