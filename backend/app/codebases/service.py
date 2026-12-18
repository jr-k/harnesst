from __future__ import annotations

import asyncio
import builtins
import time
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

from deepagents.backends.sandbox import BaseSandbox
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.repository import AgentRepository
from app.codebases.hosts import (
    RESTORE_CHECKPOINT_PREFIX,
    TURN_CHECKPOINT_LABEL,
    ChangeSet,
    Checkpoint,
    CodeHost,
    CodeHostError,
)
from app.codebases.mcp import revision_of
from app.codebases.models import CodebaseDB, CodebaseImageDB, CodebaseSource
from app.codebases.pull_requests import (
    cache_key,
    collect_pull_requests,
    message_texts,
    parse_repository,
)
from app.codebases.repository import CodebaseRepository
from app.codebases.runtime import (
    CODEBASE_SANDBOX_MISSING,
    build_host,
    codebase_volumes,
    runs_in_sandbox,
    sandbox_branch,
)
from app.codebases.schemas import (
    CodebaseChangeBatch,
    CodebaseChangedFile,
    CodebaseChanges,
    CodebaseCheckpoint,
    CodebaseCreate,
    CodebaseCreateDB,
    CodebaseFileContent,
    CodebaseFileList,
    CodebaseFileMove,
    CodebaseFileWrite,
    CodebasePatch,
    CodebasePullRequests,
    CodebaseResponse,
)
from app.database import get_checkpointer, get_db
from app.desktop.settings import desktop_settings
from app.exceptions import (
    AlreadyExistsError,
    DomainValidationError,
    NotFoundError,
    PermissionDeniedError,
)
from app.realtime.schemas import WorkspaceEventKind
from app.realtime.service import stage_workspace_event
from app.redis_client import get_redis
from app.runtime.checkpoints import checkpoint_thread_id, get_checkpoint_state
from app.runtime.runs.models import RunDB
from app.runtime.runs.repository import RunRepository
from app.sandbox.models import SandboxDB
from app.sandbox.provider import SandboxGoneError, build_provider, open_sandbox
from app.sandbox.repository import SandboxRepository
from app.service import BaseService
from app.teams.repository import TeamRepository
from app.threads.models import ThreadDB
from app.threads.repository import ThreadRepository
from app.users.models import UserDB, WorkspaceRole
from app.utils.encryption import decrypt_value, encrypt_value
from app.utils.images import ProcessedImage
from app.visibility import ResourceVisibility, is_resource_visible, validate_visibility
from app.workspaces.dependencies import get_active_workspace_id


MAX_EXPLORER_FILES = 20_000
MAX_VIEWED_FILE_BYTES = 1_000_000
# Scope of a working copy opened outside any conversation: it never holds
# checkpoints, which are always the conversation's.
BROWSE_SCOPE = "browse"
# The forges rate-limit anonymous reads (60 an hour on GitHub): the panel's
# polling is served from this cache.
PULL_REQUESTS_CACHE_SECONDS = 30
# Older turns stay in the conversation's total, not listed one by one.
MAX_CHANGE_BATCHES = 30
# Each diff is one command in the sandbox: run a few at once.
CHANGE_DIFF_CONCURRENCY = 6
# Reaching a conversation's sandbox and readying its working copy takes
# several seconds (a command costs about a second on OpenSandbox): the
# explorer's requests reuse the readied host for this long.
SANDBOX_HOST_CACHE_SECONDS = 120
_sandbox_hosts: dict[tuple[str, ...], tuple[float, CodeHost]] = {}


def _sandbox_host_key(codebase: CodebaseDB, thread: ThreadDB) -> tuple[str, ...]:
    return (
        str(codebase.id),
        str(codebase.updated_at),
        thread.id,
        str(thread.sandbox_source_id),
        str(thread.sandbox_id),
    )


def _cached_sandbox_host(key: tuple[str, ...]) -> CodeHost | None:
    now = time.monotonic()
    for stale in [k for k, (expires, _) in _sandbox_hosts.items() if expires <= now]:
        del _sandbox_hosts[stale]
    entry = _sandbox_hosts.get(key)
    return entry[1] if entry else None


def forget_sandbox_host(host: CodeHost) -> None:
    """Drop a host whose sandbox failed: the next request reconnects."""
    for key in [k for k, (_, cached) in _sandbox_hosts.items() if cached is host]:
        del _sandbox_hosts[key]


def _domain_error(exc: CodeHostError) -> Exception:
    message = exc.message
    if exc.code == "NOT_FOUND":
        return NotFoundError(message)
    if exc.code == "CONFLICT":
        return AlreadyExistsError(message)
    if exc.code in ("PERMISSION_DENIED", "SANDBOX_DENIED"):
        return PermissionDeniedError(message)
    return DomainValidationError(message)


def _file_content(relative: str, data: bytes) -> CodebaseFileContent:
    binary = b"\0" in data[:8_000]
    shown = data[:MAX_VIEWED_FILE_BYTES]
    return CodebaseFileContent(
        path=relative,
        content=None if binary else shown.decode("utf-8", errors="replace"),
        binary=binary,
        truncated=len(data) > MAX_VIEWED_FILE_BYTES,
        size=len(data),
        revision=revision_of(data),
    )


def _checkpoint(checkpoint: Checkpoint) -> CodebaseCheckpoint:
    return CodebaseCheckpoint(
        id=checkpoint.id, label=checkpoint.label, created_at=checkpoint.created_at
    )


def _changed_files(change_set: ChangeSet) -> list[CodebaseChangedFile]:
    return [
        CodebaseChangedFile(
            path=item.path,
            status=item.status,
            additions=item.additions,
            deletions=item.deletions,
        )
        for item in change_set.files
    ]


def _batch_kind(label: str) -> Literal["turn", "restore", "manual"]:
    if label == TURN_CHECKPOINT_LABEL:
        return "turn"
    if label.startswith(RESTORE_CHECKPOINT_PREFIX):
        return "restore"
    return "manual"


def _prompt_text(run_input: dict | None) -> str | None:
    """The text of the user message a run was started with."""
    messages = (run_input or {}).get("messages")
    if not isinstance(messages, list):
        return None
    for message in reversed(messages):
        if not isinstance(message, dict) or message.get("type") not in (
            "human",
            "user",
        ):
            continue
        content = message.get("content")
        if isinstance(content, list):
            content = " ".join(
                part.get("text", "")
                for part in content
                if isinstance(part, dict) and part.get("type") == "text"
            )
        if isinstance(content, str) and content.strip():
            return content.strip()[:500]
    return None


def _turn_prompts(
    runs: list[RunDB], checkpoints: list[Checkpoint]
) -> dict[str, str | None]:
    """Each checkpoint's turn prompt: the latest run started before it, or
    the run it resumed (an approval resumes without a message)."""

    def started(run: RunDB) -> datetime:
        return run.started_at or run.created_at or datetime.min.replace(tzinfo=UTC)

    timeline = sorted(runs, key=started)
    prompts: dict[str, str | None] = {}
    for checkpoint in checkpoints:
        prompt = None
        for run in timeline:
            if started(run) > checkpoint.created_at:
                break
            prompt = _prompt_text(run.input) or prompt
        prompts[checkpoint.id] = prompt
    return prompts


class CodebaseService(BaseService[CodebaseDB, CodebaseRepository]):
    not_found_message = "Codebase not found"

    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(db, CodebaseRepository(db, workspace_id))
        self.workspace_id = workspace_id
        self.teams = TeamRepository(db)

    # -- access ----------------------------------------------------------------

    @staticmethod
    def _can_edit(codebase: CodebaseDB, user: UserDB) -> bool:
        return codebase.owner_id == user.id or user.role == WorkspaceRole.admin

    def ensure_can_edit(self, codebase: CodebaseDB, user: UserDB) -> None:
        if not self._can_edit(codebase, user):
            raise PermissionDeniedError("Not authorized to manage this codebase")

    async def _team_ids(self, codebase: CodebaseDB) -> builtins.list[UUID]:
        if codebase.visibility != ResourceVisibility.teams:
            return []
        return await self.repository.list_team_ids(codebase.id)

    async def get_visible(
        self, codebase_id: UUID, user: UserDB, *, for_update: bool = False
    ) -> CodebaseDB:
        codebase = (
            await self.repository.get_for_update(codebase_id)
            if for_update
            else await self.repository.get_scoped(codebase_id)
        )
        if codebase is None or not is_resource_visible(
            visibility=codebase.visibility,
            owner_id=codebase.owner_id,
            team_ids=set(await self._team_ids(codebase)),
            user=user,
        ):
            raise NotFoundError(self.not_found_message)
        return codebase

    async def _validate_team_ids(self, team_ids: builtins.list[UUID]) -> None:
        for team_id in set(team_ids):
            if (
                await self.teams.get_in_workspace_for_key_share(
                    team_id, self.workspace_id
                )
                is None
            ):
                raise NotFoundError("Team not found")

    async def _validate_sandbox(self, sandbox_id: UUID | None) -> None:
        if sandbox_id is None:
            return
        if (
            await SandboxRepository(self.db).get_scoped(sandbox_id, self.workspace_id)
            is None
        ):
            raise NotFoundError("Sandbox not found")

    # -- responses -------------------------------------------------------------

    async def _responses(
        self, codebases: builtins.list[CodebaseDB], user: UserDB
    ) -> builtins.list[CodebaseResponse]:
        ids = [codebase.id for codebase in codebases]
        owners = await self.repository.owner_names(c.owner_id for c in codebases)
        counts = await self.repository.thread_counts(ids, user.id)
        team_ids = await self.repository.list_team_ids_for(ids)
        favorites = await self.repository.favorite_ids(ids, user.id)
        return [
            CodebaseResponse.model_validate(
                codebase,
                update={
                    "owner_name": owners.get(codebase.owner_id),
                    "team_ids": team_ids.get(codebase.id, []),
                    "has_git_token": codebase.encrypted_token is not None,
                    "thread_count": counts.get(codebase.id, 0),
                    "can_edit": self._can_edit(codebase, user),
                    "is_favorite": codebase.id in favorites,
                },
            )
            for codebase in codebases
        ]

    async def _response(self, codebase: CodebaseDB, user: UserDB) -> CodebaseResponse:
        return (await self._responses([codebase], user))[0]

    # -- CRUD ------------------------------------------------------------------

    async def list(self, user: UserDB) -> builtins.list[CodebaseResponse]:
        codebases = await self.repository.list_all()
        team_ids = await self.repository.list_team_ids_for(c.id for c in codebases)
        visible = [
            codebase
            for codebase in codebases
            if is_resource_visible(
                visibility=codebase.visibility,
                owner_id=codebase.owner_id,
                team_ids=set(team_ids.get(codebase.id, [])),
                user=user,
            )
        ]
        return await self._responses(visible, user)

    async def get(self, codebase_id: UUID, user: UserDB) -> CodebaseResponse:
        return await self._response(await self.get_visible(codebase_id, user), user)

    @staticmethod
    def _validate_source(data: CodebaseCreate) -> str | None:
        """The folder of a local codebase, resolved."""
        if data.source == CodebaseSource.git:
            if not data.git_url:
                raise DomainValidationError("A Git codebase needs the repository URL")
            if data.local_path:
                raise DomainValidationError("A Git codebase has no local folder")
            return None
        if not desktop_settings.enabled:
            raise DomainValidationError(
                "Local folders can only be added from the desktop app"
            )
        if data.git_url or data.git_token:
            raise DomainValidationError("A local codebase has no Git URL")
        if not data.local_path or not data.local_path.strip():
            raise DomainValidationError("Choose the folder of the codebase")
        folder = Path(data.local_path.strip()).expanduser()
        if not folder.is_absolute():
            raise DomainValidationError("The folder must be an absolute path")
        if not folder.is_dir():
            raise DomainValidationError(f"The folder {folder} does not exist")
        return str(folder.resolve())

    async def create(self, data: CodebaseCreate, owner: UserDB) -> CodebaseResponse:
        local_path = self._validate_source(data)
        await self._validate_team_ids(data.team_ids)
        validate_visibility(data.visibility, data.team_ids)
        await self._validate_sandbox(data.sandbox_id)
        codebase = await self.repository.create(
            CodebaseCreateDB(
                workspace_id=self.workspace_id,
                owner_id=owner.id,
                name=data.name,
                description=data.description,
                emoji=data.emoji,
                color=data.color,
                group=data.group,
                instructions=data.instructions,
                visibility=data.visibility,
                source=data.source,
                git_url=data.git_url,
                git_ref=data.git_ref,
                encrypted_token=encrypt_value(data.git_token)
                if data.git_token
                else None,
                local_path=local_path,
                sandbox_id=data.sandbox_id,
            )
        )
        if data.team_ids:
            await self.repository.set_team_ids(codebase.id, data.team_ids)
        await self._stage_events()
        return await self._response(codebase, owner)

    async def update(
        self, codebase_id: UUID, data: CodebasePatch, user: UserDB
    ) -> CodebaseResponse:
        codebase = await self.get_visible(codebase_id, user, for_update=True)
        self.ensure_can_edit(codebase, user)
        previous_visibility = codebase.visibility
        previous_team_ids = await self._team_ids(codebase)
        visibility = data.visibility or codebase.visibility
        team_ids = data.team_ids if data.team_ids is not None else previous_team_ids
        await self._validate_team_ids(team_ids)
        validate_visibility(visibility, team_ids)
        if "sandbox_id" in data.model_fields_set:
            await self._validate_sandbox(data.sandbox_id)
        changes = data.model_dump(exclude_unset=True, exclude={"team_ids", "git_token"})
        if "git_token" in data.model_fields_set:
            if codebase.source != CodebaseSource.git:
                raise DomainValidationError("A local codebase has no Git token")
            changes["encrypted_token"] = (
                encrypt_value(data.git_token) if data.git_token else None
            )
        if "git_ref" in changes and codebase.source != CodebaseSource.git:
            raise DomainValidationError("A local codebase has no Git branch")
        for field in ("name", "visibility"):
            if field in changes and changes[field] is None:
                del changes[field]
        codebase = await self.repository.apply(codebase, changes)
        if data.team_ids is not None or visibility != previous_visibility:
            await self.repository.set_team_ids(codebase.id, team_ids)
        await self._stage_events(
            threads=visibility != previous_visibility
            or set(team_ids) != set(previous_team_ids)
        )
        return await self._response(codebase, user)

    async def get_image(self, codebase_id: UUID, user: UserDB) -> CodebaseImageDB:
        codebase = await self.get_visible(codebase_id, user)
        image = await self.repository.get_image(codebase.id)
        if image is None:
            raise NotFoundError("Codebase image not found")
        return image

    async def set_image(
        self, codebase_id: UUID, user: UserDB, image: ProcessedImage
    ) -> UUID:
        codebase = await self.get_visible(codebase_id, user)
        self.ensure_can_edit(codebase, user)
        revision = uuid4()
        await self.repository.set_image(
            codebase.id,
            data=image.data,
            media_type=image.media_type,
            sha256=image.sha256,
            revision=revision,
        )
        await self._stage_events()
        return revision

    async def delete_image(self, codebase_id: UUID, user: UserDB) -> None:
        codebase = await self.get_visible(codebase_id, user)
        self.ensure_can_edit(codebase, user)
        await self.repository.delete_image(codebase.id)
        await self._stage_events()

    async def set_favorite(
        self, codebase_id: UUID, user: UserDB, *, favorite: bool
    ) -> CodebaseResponse:
        """Pin or unpin a codebase in the caller's own list."""
        codebase = await self.get_visible(codebase_id, user)
        await self.repository.set_user_favorite(user.id, codebase.id, favorite)
        await self._stage_events()
        return await self._response(codebase, user)

    async def delete(self, codebase_id: UUID, user: UserDB) -> None:
        """Delete the row; the conversations stay, detached. The caller
        removes the codebase's data folder once this has committed."""
        codebase = await self.get_visible(codebase_id, user, for_update=True)
        self.ensure_can_edit(codebase, user)
        await self.repository.delete(codebase)
        await self._stage_events(threads=True)

    # -- explorer --------------------------------------------------------------

    async def _thread(
        self, codebase: CodebaseDB, thread_id: str, user: UserDB
    ) -> ThreadDB:
        thread = await ThreadRepository(self.db, self.workspace_id).get(thread_id)
        if (
            thread is None
            or thread.workspace_id != self.workspace_id
            or thread.user_id != user.id
            or thread.codebase_id != codebase.id
        ):
            raise NotFoundError("Conversation not found")
        return thread

    async def _host(
        self, codebase: CodebaseDB, thread: ThreadDB | None, *, create: bool = False
    ) -> tuple[CodeHost | None, str | None]:
        """The host to read the working copy through, or why there is none.
        `create` starts the conversation's sandbox and clones the repository
        when no run has done it yet."""
        scope = thread.id if thread is not None else BROWSE_SCOPE
        if codebase.source == CodebaseSource.local and not desktop_settings.enabled:
            return (
                None,
                "This folder is on a desktop computer: open it in the desktop app.",
            )
        if not runs_in_sandbox(codebase):
            try:
                return build_host(codebase, scope=scope), None
            except DomainValidationError as exc:
                return None, str(exc)
        # A server-side clone lives in its conversation's sandbox, which a run
        # creates: reading reconnects to it, only `create` starts one.
        if thread is None:
            return None, "The working copy is created by the conversation's first run."
        if thread.sandbox_id is None or thread.sandbox_source_id is None:
            if not create:
                return (
                    None,
                    "The working copy is created by the conversation's first run.",
                )
            row = await self._sandbox_row_for(codebase, thread)
            try:
                backend = await self._replace_sandbox(row, codebase, thread)
            except Exception as exc:  # noqa: BLE001 — the provider's reason is the message
                return None, f"The conversation's sandbox could not be started: {exc}"
            replaced = True
        else:
            cached = _cached_sandbox_host(_sandbox_host_key(codebase, thread))
            if cached is not None:
                return cached, None
            existing = await SandboxRepository(self.db).get_scoped(
                thread.sandbox_source_id, self.workspace_id
            )
            if existing is None:
                return None, "The conversation's sandbox no longer exists."
            row = existing
            replaced = False
            try:
                backend = await asyncio.to_thread(
                    build_provider(row).connect, thread.sandbox_id
                )
            except SandboxGoneError:
                try:
                    backend = await self._replace_sandbox(row, codebase, thread)
                except Exception as exc:  # noqa: BLE001 — the provider's reason is the message
                    return (
                        None,
                        f"The conversation's sandbox could not be restarted: {exc}",
                    )
                replaced = True
            except Exception as exc:  # noqa: BLE001 — any provider failure means "not reachable now"
                return None, f"The conversation's sandbox is not reachable: {exc}"
        host = build_host(codebase, scope=scope, sandbox=backend)
        if replaced:
            # The volume brings the clone back; one from before volumes
            # existed is cloned again.
            try:
                await host.ensure_ready()
            except CodeHostError as exc:
                return None, exc.message
        else:
            # A file read, not `is_dir`: it skips the cost of a command.
            try:
                cloned = await host.read_bytes(".git/HEAD") is not None
            except CodeHostError:
                cloned = False
            if not cloned:
                return (
                    None,
                    "The working copy is created by the conversation's first run.",
                )
        _sandbox_hosts[_sandbox_host_key(codebase, thread)] = (
            time.monotonic() + SANDBOX_HOST_CACHE_SECONDS,
            host,
        )
        return host, None

    async def _replace_sandbox(
        self, row: SandboxDB, codebase: CodebaseDB, thread: ThreadDB
    ) -> BaseSandbox:
        """Start a new sandbox for a conversation whose sandbox expired, on
        the volume that keeps its working copy: what its next run would do,
        without making the user send a message first."""
        expired = thread.sandbox_id
        provider = build_provider(row)
        # The explorer polls several endpoints at once: the others wait here,
        # then reconnect to the sandbox the first one started.
        await self.db.refresh(thread, with_for_update=True)
        if (
            thread.sandbox_id not in (None, expired)
            and thread.sandbox_source_id == row.id
        ):
            return await asyncio.to_thread(provider.connect, thread.sandbox_id)
        session = await asyncio.to_thread(
            partial(
                open_sandbox,
                volumes=codebase_volumes(thread.id, codebase.id, thread.user_id),
            ),
            provider,
            None,
        )
        thread.sandbox_id = session.sandbox_id
        thread.sandbox_source_id = row.id
        # Committed now: the sandbox exists whatever the request does next,
        # and a rollback would lose the only reference to it.
        await self.db.commit()
        return session.backend

    async def _sandbox_row_for(
        self, codebase: CodebaseDB, thread: ThreadDB
    ) -> SandboxDB:
        """The sandbox the conversation's first run would open: the agent
        graph's first one, else the one the codebase names."""
        spec = await AgentRepository(self.db, self.workspace_id).get_run_spec(
            thread.agent_id
        )
        disabled = {str(sandbox_id) for sandbox_id in thread.disabled_sandbox_ids}
        for row in spec.all_sandbox_rows if spec is not None else []:
            if str(row.id) not in disabled:
                return row
        if codebase.sandbox_id is not None:
            named = await SandboxRepository(self.db).get_scoped(
                codebase.sandbox_id, self.workspace_id
            )
            if named is not None:
                return named
        raise DomainValidationError(CODEBASE_SANDBOX_MISSING)

    async def open_working_copy(
        self,
        codebase_id: UUID,
        user: UserDB,
        thread_id: str | None,
        *,
        create: bool = False,
    ) -> tuple[CodebaseDB, ThreadDB | None, CodeHost | None, str | None]:
        codebase = await self.get_visible(codebase_id, user)
        thread = (
            await self._thread(codebase, thread_id, user)
            if thread_id is not None
            else None
        )
        host, reason = await self._host(codebase, thread, create=create)
        return codebase, thread, host, reason

    async def files(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None = None
    ) -> CodebaseFileList:
        # A cached sandbox host can outlive its sandbox: the second attempt
        # reconnects, which restarts an expired one.
        for attempt in range(2):
            _, _, host, reason = await self.open_working_copy(
                codebase_id, user, thread_id
            )
            if host is None:
                return CodebaseFileList(available=False, reason=reason)
            try:
                await host.ensure_ready()
                (files, truncated), branch = await asyncio.gather(
                    host.list_files(MAX_EXPLORER_FILES), host.branch()
                )
                break
            except CodeHostError as exc:
                forget_sandbox_host(host)
                return CodebaseFileList(available=False, reason=exc.message)
            except Exception:
                forget_sandbox_host(host)
                if attempt:
                    raise
        return CodebaseFileList(
            available=True, files=files, truncated=truncated, branch=branch
        )

    async def file(
        self,
        codebase_id: UUID,
        user: UserDB,
        path: str,
        thread_id: str | None = None,
    ) -> CodebaseFileContent:
        codebase, _, host, reason = await self.open_working_copy(
            codebase_id, user, thread_id
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        try:
            # A sandbox host is only handed out once its clone exists, and a
            # read needs nothing else.
            if not runs_in_sandbox(codebase):
                await host.ensure_ready()
            relative = host.relative(path)
            data = await host.read_bytes(relative)
        except CodeHostError as exc:
            forget_sandbox_host(host)
            raise _domain_error(exc) from exc
        except Exception:
            forget_sandbox_host(host)
            raise
        if data is None:
            raise NotFoundError(f"{path} does not exist")
        return _file_content(relative, data)

    async def _editable_host(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodeHost:
        """The working copy the explorer may change: never under a running
        agent."""
        codebase, thread, host, reason = await self.open_working_copy(
            codebase_id, user, thread_id
        )
        if thread is None:
            self.ensure_can_edit(codebase, user)
        elif (
            thread.awaiting_input
            or await RunRepository(self.db, self.workspace_id).get_active_for_thread(
                thread.id
            )
            is not None
        ):
            raise DomainValidationError(
                "Wait for the conversation to finish before you edit its files."
            )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        return host

    async def delete_entry(
        self, codebase_id: UUID, user: UserDB, path: str, thread_id: str | None
    ) -> None:
        """Delete a file or a folder with everything in it."""
        host = await self._editable_host(codebase_id, user, thread_id)
        try:
            await host.ensure_ready()
            relative = host.relative(path, for_write=True)
            if await host.is_dir(relative):
                deleted = await host.delete_folder(relative)
            else:
                deleted = await host.delete_file(relative)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        if not deleted:
            raise NotFoundError(f"{path} does not exist")

    async def move_entry(
        self, codebase_id: UUID, user: UserDB, data: CodebaseFileMove
    ) -> None:
        host = await self._editable_host(codebase_id, user, data.thread_id)
        try:
            await host.ensure_ready()
            await host.move_file(data.path, data.destination)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc

    async def write_file(
        self, codebase_id: UUID, user: UserDB, data: CodebaseFileWrite
    ) -> CodebaseFileContent:
        """Save a file the user edited in the explorer, only over the version
        they loaded."""
        host = await self._editable_host(codebase_id, user, data.thread_id)
        encoded = data.content.encode("utf-8")
        try:
            await host.ensure_ready()
            relative = host.relative(data.path, for_write=True)
            current = await host.read_bytes(relative)
            if data.expected_revision is None and current is not None:
                raise AlreadyExistsError(f"{relative} already exists")
            if data.expected_revision is not None and (
                current is None or revision_of(current) != data.expected_revision
            ):
                raise AlreadyExistsError(
                    f"{relative} changed since you opened it. Reload it and try again."
                )
            await host.write_bytes(relative, encoded)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        return _file_content(relative, encoded)

    async def _changes(self, host: CodeHost, thread: ThreadDB) -> CodebaseChanges:
        try:
            await host.ensure_ready()
            checkpoints, current = await asyncio.gather(
                host.list_checkpoints(), host.snapshot("Current state")
            )
            if not checkpoints:
                return CodebaseChanges(available=True)
            baseline = checkpoints[0]
            recent = checkpoints[-MAX_CHANGE_BATCHES:]
            heads = [checkpoint.commit for checkpoint in recent[1:]] + [current]
            limit = asyncio.Semaphore(CHANGE_DIFF_CONCURRENCY)

            async def diff(base: str, head: str) -> ChangeSet:
                async with limit:
                    return await host.diff_commits(base, head)

            total, *steps = await asyncio.gather(
                diff(baseline.commit, current),
                *(
                    diff(checkpoint.commit, head)
                    for checkpoint, head in zip(recent, heads, strict=True)
                ),
            )
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        runs = await RunRepository(self.db, self.workspace_id).list_for_thread(
            thread.id
        )
        prompts = _turn_prompts(runs, recent)
        batches = [
            CodebaseChangeBatch(
                checkpoint=_checkpoint(checkpoint),
                kind=_batch_kind(checkpoint.label),
                prompt=prompts[checkpoint.id],
                ended_at=recent[index + 1].created_at
                if index + 1 < len(recent)
                else None,
                files=_changed_files(step),
                diff=step.diff,
                truncated=step.truncated,
            )
            for index, (checkpoint, step) in enumerate(zip(recent, steps, strict=True))
            if step.files
        ]
        return CodebaseChanges(
            available=True,
            baseline=_checkpoint(baseline),
            files=_changed_files(total),
            diff=total.diff,
            truncated=total.truncated,
            checkpoints=[_checkpoint(c) for c in reversed(checkpoints)],
            batches=batches[::-1],
        )

    async def changes(
        self, codebase_id: UUID, user: UserDB, thread_id: str
    ) -> CodebaseChanges:
        _, thread, host, _ = await self.open_working_copy(codebase_id, user, thread_id)
        if host is None or thread is None:
            return CodebaseChanges(available=False)
        return await self._changes(host, thread)

    async def restore(
        self, codebase_id: UUID, user: UserDB, thread_id: str, checkpoint_id: str
    ) -> CodebaseChanges:
        _, thread, host, reason = await self.open_working_copy(
            codebase_id, user, thread_id
        )
        if host is None or thread is None:
            raise DomainValidationError(reason or "The working copy is not available")
        runs = RunRepository(self.db, self.workspace_id)
        if (
            thread.awaiting_input
            or await runs.get_active_for_thread(thread.id) is not None
        ):
            raise DomainValidationError(
                "Wait for the conversation to finish before you restore a checkpoint."
            )
        try:
            await host.restore_checkpoint(checkpoint_id)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        return await self._changes(host, thread)

    async def pull_requests(
        self, codebase_id: UUID, user: UserDB, thread_id: str
    ) -> CodebasePullRequests:
        codebase = await self.get_visible(codebase_id, user)
        thread = await self._thread(codebase, thread_id, user)
        key = cache_key(self.workspace_id, thread.id)
        redis = get_redis()
        cached = await redis.get(key)
        if cached:
            return CodebasePullRequests.model_validate_json(cached)
        async with get_checkpointer() as checkpointer:
            state = await get_checkpoint_state(
                checkpointer, checkpoint_thread_id(self.workspace_id, thread.id)
            )
        repository = (
            parse_repository(codebase.git_url)
            if codebase.source == CodebaseSource.git
            else None
        )
        items = await collect_pull_requests(
            message_texts(state.messages),
            repository=repository,
            branch=sandbox_branch(thread.id) if runs_in_sandbox(codebase) else None,
            token=decrypt_value(codebase.encrypted_token)
            if repository is not None and codebase.encrypted_token
            else None,
        )
        result = CodebasePullRequests(items=items)
        await redis.set(key, result.model_dump_json(), ex=PULL_REQUESTS_CACHE_SECONDS)
        return result

    async def _stage_events(self, *, threads: bool = False) -> None:
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.codebases,
        )
        if threads:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.threads,
            )


def get_codebase_service_before_response(
    # The client loads the image as soon as it gets the new revision; finalize
    # the transaction before responding so that request cannot see the old row.
    db: AsyncSession = Depends(get_db, scope="function"),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> CodebaseService:
    return CodebaseService(db, workspace_id)


def get_codebase_service(
    db: AsyncSession = Depends(get_db),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> CodebaseService:
    return CodebaseService(db, workspace_id)
