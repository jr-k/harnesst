import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator
from sqlmodel import SQLModel

from app.codebases.models import CodebaseSource
from app.visibility import ResourceVisibility


_GIT_URL = re.compile(r"^(https://|http://)[^\s]+$")
_REF = re.compile(r"^[A-Za-z0-9._/\-]+$")


def _normalize_color(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.upper()
    if re.fullmatch(r"#[0-9A-F]{6}", normalized) is None:
        raise ValueError("color must be a six-digit hex value")
    return normalized


def _normalize_group(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = "/".join(part.strip() for part in value.split("/") if part.strip())
    if len(normalized) > 255:
        raise ValueError("group must be at most 255 characters")
    return normalized or None


def _validate_git_url(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not _GIT_URL.fullmatch(value):
        raise ValueError("must be an HTTPS Git URL")
    return value


def _validate_ref(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if not _REF.fullmatch(value) or ".." in value or value.startswith("-"):
        raise ValueError("must be a branch name")
    return value


class CodebaseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=2_000)
    emoji: str | None = Field(default=None, max_length=10)
    color: str | None = None
    group: str | None = Field(
        default=None,
        description="Slash-delimited group the codebase is listed under, e.g. 'Clients/Acme'.",
    )
    instructions: str = Field(default="", max_length=50_000)
    visibility: ResourceVisibility = ResourceVisibility.personal
    team_ids: list[UUID] = Field(default_factory=list)
    source: CodebaseSource
    git_url: str | None = None
    git_ref: str | None = None
    # Write-only: a response says whether one is set, never what it is.
    git_token: str | None = Field(default=None, max_length=4_000)
    local_path: str | None = Field(default=None, max_length=4_000)
    sandbox_id: UUID | None = None

    _color = field_validator("color")(_normalize_color)
    _group = field_validator("group")(_normalize_group)
    _git_url = field_validator("git_url")(_validate_git_url)
    _git_ref = field_validator("git_ref")(_validate_ref)


BuildRuntime = Literal["commands", "dockerfile", "compose"]

_COMPOSE_SERVICE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")


class CodebaseBuildConfig(BaseModel):
    """How the Preview tab builds and serves the project.

    `commands`: shell commands run in the working copy's root; the preview
    command serves the project on `$PORT` (bound to 0.0.0.0), unless it has a
    port of its own in `preview_port`.
    `dockerfile` / `compose`: an image (or a Compose project) built from the
    repository, previewed on `container_port` of the container (of
    `compose_service`). Paths are relative to the working copy's root."""

    runtime: BuildRuntime = "commands"
    build_command: str | None = Field(default=None, max_length=4_000)
    preview_command: str | None = Field(default=None, max_length=4_000)
    preview_port: int | None = Field(default=None, ge=1, le=65_535)
    # What the build produces, downloadable as an archive.
    output_dir: str | None = Field(default=None, max_length=500)
    dockerfile: str | None = Field(default=None, max_length=500)
    docker_context: str | None = Field(default=None, max_length=500)
    compose_file: str | None = Field(default=None, max_length=500)
    compose_service: str | None = Field(default=None, max_length=255)
    container_port: int | None = Field(default=None, ge=1, le=65_535)

    @field_validator(
        "build_command",
        "preview_command",
        "output_dir",
        "dockerfile",
        "docker_context",
        "compose_file",
        "compose_service",
    )
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("compose_service")
    @classmethod
    def _service_name(cls, value: str | None) -> str | None:
        if value is not None and not _COMPOSE_SERVICE.fullmatch(value):
            raise ValueError("compose_service is not a valid service name")
        return value


class CodebasePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2_000)
    emoji: str | None = Field(default=None, max_length=10)
    color: str | None = None
    group: str | None = Field(
        default=None,
        description="Slash-delimited group; an explicit null or empty string ungroups.",
    )
    instructions: str | None = Field(default=None, max_length=50_000)
    visibility: ResourceVisibility | None = None
    team_ids: list[UUID] | None = None
    git_ref: str | None = None
    # An empty string clears the stored token.
    git_token: str | None = Field(default=None, max_length=4_000)
    sandbox_id: UUID | None = None
    # Null goes back to the detected configuration.
    build_config: CodebaseBuildConfig | None = None

    _color = field_validator("color")(_normalize_color)
    _group = field_validator("group")(_normalize_group)
    _git_ref = field_validator("git_ref")(_validate_ref)


class CodebaseCreateDB(SQLModel):
    workspace_id: UUID
    owner_id: UUID
    name: str
    description: str = ""
    emoji: str | None = None
    color: str | None = None
    group: str | None = None
    instructions: str = ""
    visibility: ResourceVisibility
    source: CodebaseSource
    git_url: str | None = None
    git_ref: str | None = None
    encrypted_token: str | None = None
    local_path: str | None = None
    sandbox_id: UUID | None = None


class CodebaseResponse(SQLModel):
    id: UUID
    owner_id: UUID
    owner_name: str | None = None
    name: str
    description: str
    emoji: str | None
    color: str | None
    # Set while the codebase has an uploaded image; it wins over emoji and color.
    image_revision: UUID | None = None
    group: str | None = None
    instructions: str
    visibility: ResourceVisibility
    team_ids: list[UUID]
    source: CodebaseSource
    git_url: str | None
    git_ref: str | None
    has_git_token: bool
    local_path: str | None
    sandbox_id: UUID | None
    build_config: CodebaseBuildConfig | None = None
    thread_count: int = 0
    can_edit: bool
    # Pinned by the caller; each user has their own favorites.
    is_favorite: bool = False
    created_at: datetime
    updated_at: datetime


class CodebaseFileList(BaseModel):
    """Every file of a working copy the ignore rules let through, relative to
    its root. `available` is false when there is no working copy to read yet
    (a Git codebase before its conversation's first run)."""

    available: bool
    files: list[str] = Field(default_factory=list)
    truncated: bool = False
    branch: str | None = None
    reason: str | None = None


class CodebaseFileContent(BaseModel):
    path: str
    content: str | None
    binary: bool = False
    truncated: bool = False
    size: int
    revision: str


class CodebaseCheckpoint(BaseModel):
    id: str
    label: str
    created_at: datetime


class CodebaseChangedFile(BaseModel):
    path: str
    status: Literal["added", "modified", "deleted", "renamed"]
    additions: int = 0
    deletions: int = 0
    previous_path: str | None = None


class CodebaseFileWrite(BaseModel):
    path: str = Field(min_length=1, max_length=4_000)
    content: str = Field(max_length=1_000_000)
    thread_id: str | None = Field(default=None, min_length=1, max_length=255)
    # The revision the editor loaded; None creates the file and refuses to
    # replace one that already exists.
    expected_revision: str | None = Field(default=None, max_length=128)


class CodebaseFileMove(BaseModel):
    """Rename or move a file or folder; never over an existing path."""

    path: str = Field(min_length=1, max_length=4_000)
    destination: str = Field(min_length=1, max_length=4_000)
    thread_id: str | None = Field(default=None, min_length=1, max_length=255)


class CodebaseRestore(BaseModel):
    thread_id: str = Field(min_length=1, max_length=255)
    checkpoint_id: str = Field(min_length=1, max_length=32, pattern=r"^\d+$")


class CodebaseChangeBatch(BaseModel):
    """The changes from one checkpoint to the next (or to now): usually one
    agent turn's."""

    checkpoint: CodebaseCheckpoint
    # turn: an agent turn's edits / restore: a checkpoint restored /
    # manual: after a checkpoint the agent named.
    kind: Literal["turn", "restore", "manual"]
    # The message that started the turn, when the run is still on record.
    prompt: str | None = None
    # When the next checkpoint was taken; None for changes up to now.
    ended_at: datetime | None = None
    files: list[CodebaseChangedFile] = Field(default_factory=list)
    diff: str = ""
    truncated: bool = False


class CodebaseChanges(BaseModel):
    """What the agent changed in a conversation: the working copy against
    the conversation's first checkpoint, and turn by turn."""

    available: bool
    baseline: CodebaseCheckpoint | None = None
    files: list[CodebaseChangedFile] = Field(default_factory=list)
    diff: str = ""
    truncated: bool = False
    checkpoints: list[CodebaseCheckpoint] = Field(default_factory=list)
    # Newest first; batches without changes are left out.
    batches: list[CodebaseChangeBatch] = Field(default_factory=list)


PullRequestState = Literal["open", "draft", "merged", "closed", "unknown"]


class CodebasePullRequest(BaseModel):
    url: str
    forge: Literal["github", "gitlab"]
    repository: str
    number: int
    # None when the forge could not be read (private repository, rate limit).
    title: str | None = None
    state: PullRequestState
    source_branch: str | None = None
    target_branch: str | None = None
    author: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    additions: int | None = None
    deletions: int | None = None
    changed_files: int | None = None


class CodebasePullRequests(BaseModel):
    """The pull requests a conversation opened or mentions."""

    items: list[CodebasePullRequest] = []


BuildStatus = Literal["idle", "running", "succeeded", "failed", "stopped"]
PreviewStatus = Literal["stopped", "starting", "running", "failed"]


class CodebaseBuildRun(BaseModel):
    status: BuildStatus = "idle"
    command: str | None = None
    started_at: datetime | None = None
    exit_code: int | None = None
    log: str = ""


class CodebasePreview(BaseModel):
    status: PreviewStatus = "stopped"
    command: str | None = None
    started_at: datetime | None = None
    # The preview's address is `p--{token}` under the app's host, or the
    # backend's `/codebases/previews/{token}/` route.
    token: str | None = None
    log: str = ""


class CodebaseBuildOutput(BaseModel):
    path: str
    exists: bool


class CodebaseDockerStatus(BaseModel):
    """Whether the working copy's host can reach a Docker daemon.
    `problem`: `sandbox_disabled` when the sandbox was not given Docker access,
    `not_running` when the computer's Docker is missing or stopped."""

    available: bool
    version: str | None = None
    problem: Literal["sandbox_disabled", "not_running"] | None = None
    detail: str | None = None


class CodebaseDockerImage(BaseModel):
    name: str
    size: int | None = None
    created_at: datetime | None = None


class CodebaseComposeService(BaseModel):
    name: str
    # Docker's own words: "running", "exited", ... and "Up 2 minutes".
    state: str
    status: str = ""
    # The service the preview shows.
    previewed: bool = False


class CodebaseBuildState(BaseModel):
    """What the Preview tab shows. `available` is false when there is no
    working copy to build yet; `reason` says why."""

    available: bool
    reason: str | None = None
    config: CodebaseBuildConfig = CodebaseBuildConfig()
    # The configuration comes from the repository's files, not the user.
    detected: bool = False
    # What was recognized ("Vite", "Next.js", "Static site"...).
    framework: str | None = None
    build: CodebaseBuildRun = CodebaseBuildRun()
    preview: CodebasePreview = CodebasePreview()
    output: CodebaseBuildOutput | None = None
    # Only for the Docker runtimes.
    docker: CodebaseDockerStatus | None = None
    image: CodebaseDockerImage | None = None
    services: list[CodebaseComposeService] = []


class CodebaseBuildSuggestions(BaseModel):
    """What the repository suggests for each runtime; None when it has no
    Dockerfile or Compose file."""

    commands: CodebaseBuildConfig
    dockerfile: CodebaseBuildConfig | None = None
    compose: CodebaseBuildConfig | None = None
    compose_services: list[str] = []


class CodebaseBuildRequest(BaseModel):
    thread_id: str | None = Field(default=None, max_length=255)


class CodebaseReleaseAsset(BaseModel):
    id: str
    name: str
    size: int | None = None
    download_count: int | None = None
    url: str
    # Downloaded through the backend (`/releases/assets/{id}`), which holds
    # the codebase's token: the forge's own URL needs it.
    proxied: bool = False


class CodebaseRelease(BaseModel):
    name: str
    tag: str
    url: str
    published_at: datetime | None = None
    draft: bool = False
    prerelease: bool = False
    author: str | None = None
    assets: list[CodebaseReleaseAsset] = []


class CodebaseReleases(BaseModel):
    """`available` is false for a codebase with no GitHub or GitLab remote."""

    available: bool
    forge: Literal["github", "gitlab"] | None = None
    repository: str | None = None
    items: list[CodebaseRelease] = []
    error: str | None = None
