from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import model_validator
from sqlmodel import Field, SQLModel

from app.projects.models import ProjectContextFileKind
from app.runtime.runs.state import RunStatus
from app.threads.models import ThreadSource
from app.triggers.models import TriggerType
from app.visibility import ResourceVisibility


class ProjectCreate(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    emoji: str | None = Field(default=None, max_length=10)
    description: str = Field(default="", max_length=4_000)
    visibility: ResourceVisibility = ResourceVisibility.personal
    team_ids: list[UUID] = Field(default_factory=list, exclude=True)


class ProjectPatch(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    emoji: str | None = Field(default=None, max_length=10)
    description: str | None = Field(default=None, max_length=4_000)
    visibility: ResourceVisibility | None = None
    team_ids: list[UUID] | None = Field(default=None, exclude=True)


class ProjectResponse(SQLModel):
    id: UUID
    workspace_id: UUID
    owner_id: UUID
    name: str
    emoji: str | None = None
    description: str
    visibility: ResourceVisibility
    team_ids: list[UUID] = Field(default_factory=list)
    can_manage: bool = False
    created_at: datetime
    updated_at: datetime


class ProjectConfigUpdate(SQLModel):
    system_prompt: str = Field(max_length=110_000)
    revision: int = Field(ge=1)


class ProjectConfigResponse(SQLModel):
    system_prompt: str
    revision: int
    updated_at: datetime


class ProjectTodoStatus(StrEnum):
    open = "open"
    done = "done"
    # Seen and deliberately not done.
    abandoned = "abandoned"


def _status_from_done(data: Any) -> Any:
    """Read the former `done` flag as a status, for items stored before
    statuses existed and callers that still tick with it."""
    if isinstance(data, dict) and data.get("status") is None and "done" in data:
        done = data["done"]
        if done is not None:
            data = {
                **data,
                "status": ProjectTodoStatus.done if done else ProjectTodoStatus.open,
            }
    return data


class ProjectTodoItem(SQLModel):
    id: str
    text: str
    status: ProjectTodoStatus = ProjectTodoStatus.open
    created_at: datetime
    # When the item was done or abandoned.
    completed_at: datetime | None = None
    # A note on why it was done or abandoned; cleared when the item reopens.
    comment: str | None = None

    @model_validator(mode="before")
    @classmethod
    def read_legacy_done(cls, data: Any) -> Any:
        return _status_from_done(data)


class ProjectTodoItemCreate(SQLModel):
    text: str = Field(min_length=1, max_length=2_000)
    status: ProjectTodoStatus = ProjectTodoStatus.open
    # Done or abandoned items only.
    comment: str | None = Field(default=None, max_length=2_000)

    @model_validator(mode="before")
    @classmethod
    def read_legacy_done(cls, data: Any) -> Any:
        return _status_from_done(data)


class ProjectTodoItemWrite(ProjectTodoItemCreate):
    """One item of a whole-list replacement. An `id` from the current list keeps
    that item's identity and dates; without one the item is new."""

    id: str | None = None


class ProjectTodoItemPatch(SQLModel):
    text: str | None = Field(default=None, min_length=1, max_length=2_000)
    status: ProjectTodoStatus | None = None
    # Done or abandoned items only; null or "" removes it, omitted keeps it.
    comment: str | None = Field(default=None, max_length=2_000)

    @model_validator(mode="before")
    @classmethod
    def read_legacy_done(cls, data: Any) -> Any:
        return _status_from_done(data)


class ProjectTodoItemMove(SQLModel):
    """Puts the item right before `before_id`, or last when it is omitted."""

    before_id: str | None = None


class ProjectContextFileCreate(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    kind: ProjectContextFileKind = ProjectContextFileKind.markdown
    # Markdown files only.
    content: str = ""
    # Todo lists only.
    todo_items: list[ProjectTodoItemCreate] = Field(default_factory=list)


class ProjectContextFileUpdate(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    revision: int = Field(ge=1)
    # Markdown files only; omitted keeps the current content.
    content: str | None = None
    # Todo lists only; omitted keeps the current items.
    todo_items: list[ProjectTodoItemWrite] | None = None


class ProjectContextFileSummary(SQLModel):
    id: UUID
    project_id: UUID
    path: str
    kind: ProjectContextFileKind = ProjectContextFileKind.markdown
    description: str | None = None
    size: int
    todo_count: int = 0
    todo_done_count: int = 0
    todo_abandoned_count: int = 0
    revision: int
    created_at: datetime
    updated_at: datetime


class ProjectContextFileResponse(ProjectContextFileSummary):
    content: str
    todo_items: list[ProjectTodoItem] = Field(default_factory=list)


class ProjectContextFolderCreate(SQLModel):
    path: str = Field(min_length=1, max_length=500)


class ProjectContextFolderMove(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    new_path: str = Field(min_length=1, max_length=500)


class ProjectContextFolderResponse(SQLModel):
    id: UUID
    project_id: UUID
    path: str
    created_at: datetime


class ProjectContextTreeChange(SQLModel):
    """What a folder move or delete touched, explicit folder rows included."""

    path: str
    new_path: str | None = None
    file_count: int
    folder_count: int


class ProjectFolderCreate(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: UUID | None = None


class ProjectFolderPatch(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: UUID | None = None


class ProjectFolderResponse(SQLModel):
    id: UUID
    project_id: UUID
    parent_id: UUID | None = None
    name: str
    created_at: datetime
    updated_at: datetime


class ProjectFolderSearchResponse(SQLModel):
    id: UUID
    name: str
    path: str


class ProjectThreadRow(SQLModel):
    id: str
    agent_id: UUID
    title: str | None = None
    source: ThreadSource
    completed_at: datetime | None = None
    folder_id: UUID | None = None
    # Owner-only edits; completion and deletion also open to workspace admins.
    can_manage: bool = False
    can_complete: bool = False
    can_delete: bool = False
    is_unread: bool = False
    # Outcome of the most recent run; "interrupted" = waiting on the user.
    last_run_status: RunStatus | None = None
    created_at: datetime


class ProjectTriggerRow(SQLModel):
    id: UUID
    name: str
    trigger_type: TriggerType
    folder_id: UUID | None = None
    is_active: bool
    can_manage: bool = False


class ProjectTreeResponse(ProjectResponse):
    folders: list[ProjectFolderResponse] = Field(default_factory=list)
    threads: list[ProjectThreadRow] = Field(default_factory=list)
    triggers: list[ProjectTriggerRow] = Field(default_factory=list)


class ProjectDetailResponse(ProjectTreeResponse):
    system_prompt: str
    revision: int
    context_files: list[ProjectContextFileSummary] = Field(default_factory=list)
    context_folders: list[ProjectContextFolderResponse] = Field(default_factory=list)
