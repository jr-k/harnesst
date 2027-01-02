from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AfterValidator, StringConstraints, field_validator, model_validator
from sqlmodel import Field, SQLModel

from app.projects.models import ProjectContextFileKind
from app.runtime.runs.state import RunStatus
from app.threads.models import ThreadSource
from app.triggers.models import TriggerType
from app.visibility import ResourceVisibility


FolderColor = Annotated[
    str,
    StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$"),
    AfterValidator(str.upper),
]


def _normalize_group(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = "/".join(part.strip() for part in value.split("/") if part.strip())
    if len(normalized) > 255:
        raise ValueError("group must be at most 255 characters")
    return normalized or None


class ProjectCreate(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    emoji: str | None = Field(default=None, max_length=10)
    color: FolderColor | None = None
    group: str | None = Field(
        default=None,
        description="Slash-delimited group the project is listed under, e.g. 'Clients/Acme'.",
    )
    description: str = Field(default="", max_length=4_000)
    visibility: ResourceVisibility = ResourceVisibility.personal
    team_ids: list[UUID] = Field(default_factory=list, exclude=True)

    @field_validator("group")
    @classmethod
    def normalize_group(cls, value: str | None) -> str | None:
        return _normalize_group(value)


class ProjectPatch(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    emoji: str | None = Field(default=None, max_length=10)
    color: FolderColor | None = None
    group: str | None = Field(
        default=None,
        description="Slash-delimited group; an explicit null or empty string ungroups.",
    )
    description: str | None = Field(default=None, max_length=4_000)
    visibility: ResourceVisibility | None = None
    team_ids: list[UUID] | None = Field(default=None, exclude=True)

    @field_validator("group")
    @classmethod
    def normalize_group(cls, value: str | None) -> str | None:
        return _normalize_group(value)


class ProjectResponse(SQLModel):
    id: UUID
    workspace_id: UUID
    owner_id: UUID
    name: str
    emoji: str | None = None
    color: str | None = None
    # Set while the project has an uploaded image; it wins over emoji and color.
    image_revision: UUID | None = None
    group: str | None = None
    description: str
    visibility: ResourceVisibility
    team_ids: list[UUID] = Field(default_factory=list)
    can_manage: bool = False
    # Pinned by the caller; each user has their own favorites.
    is_favorite: bool = False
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


class ProjectTableColumnType(StrEnum):
    text = "text"
    number = "number"
    # A number of percent, `42.5` for 42.5 %, shown as a progress bar.
    percent = "percent"
    # ISO `YYYY-MM-DD`.
    date = "date"
    checkbox = "checkbox"
    url = "url"
    # The cells below hold lists of references to the same project.
    # Rows of one table, the column's `target`: `row:<file id>:<row id>`.
    relation = "relation"
    # Markdown files, `file:<file id>`.
    markdown_ref = "markdown_ref"
    # Todo lists, `file:<file id>`.
    todo_list_ref = "todo_list_ref"
    # Todo items, `todo:<file id>:<item id>`.
    todo_item_ref = "todo_item_ref"


REFERENCE_COLUMN_TYPES = frozenset(
    {
        ProjectTableColumnType.relation,
        ProjectTableColumnType.markdown_ref,
        ProjectTableColumnType.todo_list_ref,
        ProjectTableColumnType.todo_item_ref,
    }
)


# `bool` before the numbers: the union keeps the JSON type it was given.
ProjectTableCellValue = bool | int | float | str | list[str] | None


class ProjectContextLinkKind(StrEnum):
    markdown = "markdown"
    todo = "todo"
    table = "table"
    document = "document"
    todo_item = "todo_item"
    table_row = "table_row"


class ProjectContextLink(SQLModel):
    """Something a relation cell can point to. Single-word fields: the client
    keeps `relation_targets` as is, keys included."""

    ref: str
    kind: ProjectContextLinkKind
    label: str
    # The file it lives in, for a todo item or a table row.
    detail: str | None = None
    file: UUID | None = None
    # The reference no longer resolves (deleted file, item or row).
    missing: bool = False


class ProjectTableColumn(SQLModel):
    id: str
    name: str
    type: ProjectTableColumnType = ProjectTableColumnType.text
    # The table a relation column links to. Unset on a relation column made
    # before columns had one: its cells keep any reference until it is set.
    target: UUID | None = None


class ProjectTableRow(SQLModel):
    id: str
    # Keyed by column id; a missing key is an empty cell.
    cells: dict[str, ProjectTableCellValue] = Field(default_factory=dict)


class ProjectTable(SQLModel):
    columns: list[ProjectTableColumn] = Field(default_factory=list)
    rows: list[ProjectTableRow] = Field(default_factory=list)


class ProjectTableColumnWrite(SQLModel):
    """An `id` from the current table keeps that column; without one it is new.
    A new column may bring its own id so later operations can target it."""

    id: str | None = None
    name: str = Field(min_length=1, max_length=100)
    type: ProjectTableColumnType = ProjectTableColumnType.text
    # A relation column's table: its file id or path.
    target: str | None = None


class ProjectTableRowWrite(SQLModel):
    id: str | None = None
    # Keyed by column id or column name.
    cells: dict[str, ProjectTableCellValue] = Field(default_factory=dict)


class ProjectTableWrite(SQLModel):
    columns: list[ProjectTableColumnWrite] = Field(default_factory=list)
    rows: list[ProjectTableRowWrite] = Field(default_factory=list)


class ProjectTableCellWrite(SQLModel):
    row_id: str
    # Column id or column name.
    column: str
    value: ProjectTableCellValue = None


class ProjectTableAddColumn(SQLModel):
    op: Literal["add_column"]
    id: str | None = None
    name: str = Field(min_length=1, max_length=100)
    type: ProjectTableColumnType = ProjectTableColumnType.text
    # A relation column's table: its file id or path.
    target: str | None = None
    # Column id or name to insert before; omitted appends it.
    before_column: str | None = None


class ProjectTableUpdateColumn(SQLModel):
    op: Literal["update_column"]
    column: str
    name: str | None = Field(default=None, min_length=1, max_length=100)
    # Converts every cell, or fails naming one that does not fit.
    type: ProjectTableColumnType | None = None
    # Another table for a relation column (file id or path): its cells must
    # already point to rows of it.
    target: str | None = None


class ProjectTableMoveColumn(SQLModel):
    op: Literal["move_column"]
    column: str
    before_column: str | None = None


class ProjectTableDeleteColumn(SQLModel):
    op: Literal["delete_column"]
    column: str


class ProjectTableAddRows(SQLModel):
    op: Literal["add_rows"]
    rows: list[ProjectTableRowWrite] = Field(min_length=1)
    # Row id to insert before; omitted appends them.
    before_row_id: str | None = None


class ProjectTableUpdateCells(SQLModel):
    op: Literal["update_cells"]
    updates: list[ProjectTableCellWrite] = Field(min_length=1)


class ProjectTableMoveRow(SQLModel):
    op: Literal["move_row"]
    row_id: str
    before_row_id: str | None = None


class ProjectTableDeleteRows(SQLModel):
    op: Literal["delete_rows"]
    row_ids: list[str] = Field(min_length=1)


ProjectTableOperation = Annotated[
    ProjectTableAddColumn
    | ProjectTableUpdateColumn
    | ProjectTableMoveColumn
    | ProjectTableDeleteColumn
    | ProjectTableAddRows
    | ProjectTableUpdateCells
    | ProjectTableMoveRow
    | ProjectTableDeleteRows,
    Field(discriminator="op"),
]


class ProjectTableOperations(SQLModel):
    """Applied in order, all or nothing."""

    operations: list[ProjectTableOperation] = Field(min_length=1, max_length=200)


class ProjectContextFileCreate(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    kind: ProjectContextFileKind = ProjectContextFileKind.markdown
    # Markdown files only.
    content: str = ""
    # Todo lists only.
    todo_items: list[ProjectTodoItemCreate] = Field(default_factory=list)
    # Tables only.
    table: ProjectTableWrite | None = None


class ProjectContextFileUpdate(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    revision: int = Field(ge=1)
    # Markdown files only; omitted keeps the current content.
    content: str | None = None
    # Todo lists only; omitted keeps the current items.
    todo_items: list[ProjectTodoItemWrite] | None = None
    # Tables only; replaces the whole table, omitted keeps it.
    table: ProjectTableWrite | None = None


class ProjectContextFileSummary(SQLModel):
    id: UUID
    project_id: UUID
    path: str
    kind: ProjectContextFileKind = ProjectContextFileKind.markdown
    description: str | None = None
    # A document's is the size of the uploaded file.
    size: int
    # Documents only: the uploaded file's type, its pages (slides, sheets),
    # and whether it is kept beside its text (`/original` serves it).
    media_type: str | None = None
    page_count: int | None = None
    has_original: bool = False
    todo_count: int = 0
    todo_done_count: int = 0
    todo_abandoned_count: int = 0
    table_column_count: int = 0
    table_row_count: int = 0
    revision: int
    position: int | None = None
    created_at: datetime
    updated_at: datetime


class ProjectContextFileResponse(ProjectContextFileSummary):
    content: str
    todo_items: list[ProjectTodoItem] = Field(default_factory=list)
    table: ProjectTable | None = None
    # What the relation cells of a table point to, by reference.
    relation_targets: dict[str, ProjectContextLink] = Field(default_factory=dict)


class ProjectContextFolderCreate(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    color: FolderColor | None = None


class ProjectContextFolderMove(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    new_path: str = Field(min_length=1, max_length=500)


class ProjectContextFolderColor(SQLModel):
    path: str = Field(min_length=1, max_length=500)
    # Null restores the default color.
    color: FolderColor | None


class ProjectContextFolderResponse(SQLModel):
    id: UUID
    project_id: UUID
    path: str
    color: str | None = None
    position: int | None = None
    created_at: datetime


class ProjectContextArrange(SQLModel):
    """The whole ordered content of one context folder, by kind. A kind left
    out keeps its order; an item of that kind left out of the list loses its
    rank and follows, by name."""

    # The folder; "" is the root.
    folder: str = Field(default="", max_length=500)
    # Paths of its direct subfolders.
    folder_paths: list[str] | None = Field(default=None, max_length=500)
    # IDs of the files directly inside it.
    file_ids: list[UUID] | None = Field(default=None, max_length=500)


class ProjectContextLevel(SQLModel):
    """One context folder's content, in the order it is shown."""

    folder: str
    folder_paths: list[str]
    file_ids: list[UUID]


class ProjectContextTreeChange(SQLModel):
    """What a folder move or delete touched, explicit folder rows included."""

    path: str
    new_path: str | None = None
    file_count: int
    folder_count: int


class ProjectFolderCreate(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: UUID | None = None
    color: FolderColor | None = None


class ProjectFolderPatch(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: UUID | None = None
    # Null restores the default color.
    color: FolderColor | None = None


class ProjectFolderResponse(SQLModel):
    id: UUID
    project_id: UUID
    parent_id: UUID | None = None
    name: str
    color: str | None = None
    position: int | None = None
    created_at: datetime
    updated_at: datetime


class ProjectArrange(SQLModel):
    """The whole ordered content of one level, by kind. A kind left out keeps
    its order."""

    # The level; none is the project root.
    folder_id: UUID | None = None
    folder_ids: list[UUID] | None = Field(default=None, max_length=500)
    thread_ids: list[str] | None = Field(default=None, max_length=500)


class ProjectOrder(SQLModel):
    """The caller's own order of the projects they see. Projects left out lose
    their rank and follow, by name."""

    project_ids: list[UUID] = Field(max_length=1000)


class ProjectFolderSearchResponse(SQLModel):
    id: UUID
    name: str
    path: str


class ProjectSearchKind(StrEnum):
    conversation = "conversation"
    context_file = "context_file"
    folder = "folder"
    trigger = "trigger"
    instructions = "instructions"


ProjectSearchSource = Literal["title", "message", "content", "instructions"]
ProjectSearchRole = Literal["user", "assistant"]


class ProjectSearchSegment(SQLModel):
    text: str
    match: bool = False


class ProjectSearchSnippet(SQLModel):
    """A passage around matches, on one line, cut between words."""

    source: ProjectSearchSource
    # Who wrote it, for a conversation message.
    role: ProjectSearchRole | None = None
    segments: list[ProjectSearchSegment]
    truncated_start: bool = False
    truncated_end: bool = False


class ProjectSearchHit(SQLModel):
    kind: ProjectSearchKind
    # A thread, context file, folder or trigger id; the project id for its
    # instructions.
    id: str
    # Empty for a resource without a title (an untitled conversation, the
    # project instructions): the client names it.
    title: list[ProjectSearchSegment] = Field(default_factory=list)
    snippets: list[ProjectSearchSnippet] = Field(default_factory=list)
    match_count: int


class ProjectSearchResponse(SQLModel):
    query: str
    hits: list[ProjectSearchHit]
    # Matching resources, including those past the limit.
    total: int


class ProjectThreadRow(SQLModel):
    id: str
    agent_id: UUID
    title: str | None = None
    source: ThreadSource
    completed_at: datetime | None = None
    folder_id: UUID | None = None
    # The trigger that fired this conversation; clients bundle its firings.
    trigger_id: UUID | None = None
    trigger_name: str | None = None
    # Owner-only edits; completion and deletion also open to workspace admins.
    can_manage: bool = False
    can_complete: bool = False
    can_delete: bool = False
    is_unread: bool = False
    # The caller's own tag; always null on someone else's conversation.
    tag_id: UUID | None = None
    # Outcome of the most recent run; "interrupted" = waiting on the user.
    last_run_status: RunStatus | None = None
    position: int | None = None
    created_at: datetime


class ProjectArchivedThreadRow(ProjectThreadRow):
    project_id: UUID
    archived_at: datetime


class ProjectTriggerRow(SQLModel):
    id: UUID
    name: str
    trigger_type: TriggerType
    folder_id: UUID | None = None
    is_active: bool
    archived_at: datetime | None = None
    can_manage: bool = False


class ProjectTreeResponse(ProjectResponse):
    folders: list[ProjectFolderResponse] = Field(default_factory=list)
    threads: list[ProjectThreadRow] = Field(default_factory=list)
    triggers: list[ProjectTriggerRow] = Field(default_factory=list)


class ProjectHome(SQLModel):
    """The context file the caller opens as the project's home page; null
    removes it. Each user has their own."""

    context_file_id: UUID | None = None


class ProjectDetailResponse(ProjectTreeResponse):
    system_prompt: str
    revision: int
    context_files: list[ProjectContextFileSummary] = Field(default_factory=list)
    context_folders: list[ProjectContextFolderResponse] = Field(default_factory=list)
    # The caller's own home page, a context file of this project.
    home_context_file_id: UUID | None = None
