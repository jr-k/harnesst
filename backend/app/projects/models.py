from enum import StrEnum
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import JSON, Enum as SAEnum, LargeBinary, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Column, Field, SQLModel, UniqueConstraint

from app.models import BaseDBModel, TimestampMixin
from app.visibility import ResourceVisibility


class ProjectContextFileKind(StrEnum):
    markdown = "markdown"
    todo = "todo"
    table = "table"
    # An uploaded file (PDF, Office, image, text), read only.
    document = "document"


class ProjectBase(SQLModel):
    name: str = Field(min_length=1, max_length=255, nullable=False)
    emoji: str | None = Field(default=None, max_length=10, nullable=True)
    # `#RRGGBB`, shown as a dot when the project has neither image nor emoji.
    color: str | None = Field(default=None, max_length=7, nullable=True)
    group: str | None = Field(default=None, max_length=255, nullable=True, index=True)
    description: str = Field(
        default="",
        sa_column=Column(Text, nullable=False, server_default=""),
    )


class ProjectDB(ProjectBase, BaseDBModel, table=True):
    __tablename__ = "projects"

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
    system_prompt: str = Field(
        default="",
        sa_column=Column(Text, nullable=False, server_default=""),
    )
    revision: int = Field(default=1, nullable=False)
    image_revision: UUID | None = Field(default=None, nullable=True)


class ProjectImageDB(BaseDBModel, table=True):
    __tablename__ = "project_images"
    __table_args__ = (
        UniqueConstraint("project_id", name="uq_project_image_project_id"),
    )

    project_id: UUID = Field(
        foreign_key="projects.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    media_type: str = Field(max_length=50, nullable=False)
    sha256: str = Field(max_length=64, nullable=False)


class ProjectTeamDB(TimestampMixin, SQLModel, table=True):
    __tablename__ = "project_teams"

    project_id: UUID = Field(
        foreign_key="projects.id",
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


class ProjectUserPositionDB(TimestampMixin, SQLModel, table=True):
    """Where a user put a project in their own list. Each user orders the
    projects they see; projects they never ranked follow, by name."""

    __tablename__ = "project_user_positions"

    user_id: UUID = Field(
        foreign_key="users.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    project_id: UUID = Field(
        foreign_key="projects.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
        index=True,
    )
    position: int = Field(nullable=False)


class ProjectUserFavoriteDB(TimestampMixin, SQLModel, table=True):
    """A project a user pinned to the top of their own list."""

    __tablename__ = "project_user_favorites"

    user_id: UUID = Field(
        foreign_key="users.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    project_id: UUID = Field(
        foreign_key="projects.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
        index=True,
    )


class ProjectUserHomeDB(TimestampMixin, SQLModel, table=True):
    """The context file a user opens as a project's home page. Each user picks
    their own; deleting the file clears it."""

    __tablename__ = "project_user_homes"

    user_id: UUID = Field(
        foreign_key="users.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    project_id: UUID = Field(
        foreign_key="projects.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
        index=True,
    )
    context_file_id: UUID = Field(
        foreign_key="project_context_files.id",
        ondelete="CASCADE",
        nullable=False,
        index=True,
    )


class ProjectFolderDB(BaseDBModel, table=True):
    __tablename__ = "project_folders"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "parent_id",
            "name",
            name="uq_project_folder_sibling_name",
            postgresql_nulls_not_distinct=True,
        ),
    )

    project_id: UUID = Field(
        foreign_key="projects.id", ondelete="CASCADE", nullable=False, index=True
    )
    parent_id: UUID | None = Field(
        default=None,
        foreign_key="project_folders.id",
        ondelete="SET NULL",
        nullable=True,
        index=True,
    )
    name: str = Field(min_length=1, max_length=255, nullable=False)
    # `#RRGGBB`; none shows the default folder color.
    color: str | None = Field(default=None, max_length=7, nullable=True)
    # Rank among its siblings once arranged by hand; unranked folders follow,
    # by name.
    position: int | None = Field(default=None, nullable=True)


class ProjectContextFileDB(BaseDBModel, table=True):
    __tablename__ = "project_context_files"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "path",
            name="uq_project_context_file_path",
        ),
    )

    project_id: UUID = Field(
        foreign_key="projects.id", ondelete="CASCADE", nullable=False, index=True
    )
    path: str = Field(max_length=500, nullable=False)
    kind: ProjectContextFileKind = Field(
        default=ProjectContextFileKind.markdown,
        sa_column=Column(
            SAEnum(ProjectContextFileKind, native_enum=False, create_constraint=False),
            nullable=False,
            server_default=ProjectContextFileKind.markdown.value,
        ),
    )
    # For a todo list, `content` is the Markdown rendering of these items: the
    # copy the agent reads in its sandbox and the one the size limits measure.
    todo_items: list[dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(
            JSON().with_variant(JSONB(), "postgresql"),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    # For a table, `{"columns": [...], "rows": [...]}`; `content` is its
    # Markdown rendering, like a todo list's.
    table_data: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(
            JSON().with_variant(JSONB(), "postgresql"),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
    )
    content: str = Field(sa_column=Column(Text, nullable=False))
    # For a document, `content` is its text (Markdown for a converted file) and
    # these describe the uploaded file.
    media_type: str | None = Field(default=None, max_length=100, nullable=True)
    original_size: int | None = Field(default=None, nullable=True)
    page_count: int | None = Field(default=None, nullable=True)
    revision: int = Field(default=1, nullable=False)
    # Rank among the files of its folder once arranged by hand; unranked files
    # follow, by name.
    position: int | None = Field(default=None, nullable=True)


class ProjectContextOriginalDB(TimestampMixin, SQLModel, table=True):
    """The uploaded file behind a document whose text is not the whole of it
    (PDF, Office file, image). Kept apart so listing files never loads it."""

    __tablename__ = "project_context_originals"

    file_id: UUID = Field(
        foreign_key="project_context_files.id",
        ondelete="CASCADE",
        nullable=False,
        primary_key=True,
    )
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    sha256: str = Field(max_length=64, nullable=False)


class ProjectContextFolderDB(BaseDBModel, table=True):
    """An explicit context folder, so it can exist before it holds a file.
    Folders that only appear in file paths need no row."""

    __tablename__ = "project_context_folders"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "path",
            name="uq_project_context_folder_path",
        ),
    )

    project_id: UUID = Field(
        foreign_key="projects.id", ondelete="CASCADE", nullable=False, index=True
    )
    path: str = Field(max_length=500, nullable=False)
    # `#RRGGBB`; none shows the default folder color.
    color: str | None = Field(default=None, max_length=7, nullable=True)
    # Rank among the subfolders of its parent once arranged by hand; unranked
    # folders follow, by name.
    position: int | None = Field(default=None, nullable=True)
