"""What a run of a codebase conversation adds: the Code server, its host,
and the system prompt section that tells the model where it works."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from deepagents.backends.sandbox import BaseSandbox
from mcp.server.auth.provider import AccessToken
from sqlalchemy.ext.asyncio import AsyncSession

from app.codebases.access import is_codebase_visible
from app.codebases.hosts import (
    SANDBOX_CODE_ROOT,
    SANDBOX_MIRROR_ROOT,
    CodeHost,
    GitSource,
    LocalCodeHost,
    SandboxCodeHost,
)
from app.codebases.mcp import THREAD_CLAIM, EditStyle, code_mcp, code_tool_statuses
from app.codebases.models import CodebaseDB, CodebaseSource
from app.codebases.repository import CodebaseRepository
from app.codebases.settings import codebase_settings
from app.database import AsyncSessionLocal
from app.desktop.builtin_mcp import BUILTIN_CLIENT_ID, BuiltinServer
from app.desktop.settings import desktop_settings
from app.exceptions import DomainValidationError
from app.mcp.client.connection import ConnectionSpec
from app.mcp.oauth.service import SCOPE
from app.sandbox.models import SandboxDB
from app.sandbox.provider import PersistentVolume, build_provider, open_sandbox
from app.sandbox.repository import SandboxRepository
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)


CODE_SERVER_NAME = "Code"

CODEBASE_SANDBOX_MISSING = (
    "This codebase works in a sandbox. Choose one in its settings, or give the "
    "agent a sandbox."
)

# Model families trained on one edit format; the others get both tools.
EDIT_STYLES: dict[str, EditStyle] = {
    "openai": "patch",
    "anthropic": "replace",
}


def sandbox_branch(thread_id: str) -> str:
    return f"harnesst/{thread_id[:8]}"


SANDBOX_CACHE_ROOT = "/var/cache/harnesst"
# Package managers' caches, wherever the image's tools would put them.
SANDBOX_CACHE_ENV = {
    "XDG_CACHE_HOME": SANDBOX_CACHE_ROOT,
    "npm_config_cache": f"{SANDBOX_CACHE_ROOT}/npm",
    "npm_config_store_dir": f"{SANDBOX_CACHE_ROOT}/pnpm-store",
    "YARN_CACHE_FOLDER": f"{SANDBOX_CACHE_ROOT}/yarn",
    "BUN_INSTALL_CACHE_DIR": f"{SANDBOX_CACHE_ROOT}/bun",
    "PIP_CACHE_DIR": f"{SANDBOX_CACHE_ROOT}/pip",
    "UV_CACHE_DIR": f"{SANDBOX_CACHE_ROOT}/uv",
    "GOMODCACHE": f"{SANDBOX_CACHE_ROOT}/go/mod",
    "GOCACHE": f"{SANDBOX_CACHE_ROOT}/go/build",
    "COMPOSER_CACHE_DIR": f"{SANDBOX_CACHE_ROOT}/composer",
    "GRADLE_USER_HOME": f"{SANDBOX_CACHE_ROOT}/gradle",
}


def working_copy_volume(thread_id: str) -> PersistentVolume:
    """Where the conversation's clone lives: a volume every sandbox of the
    conversation mounts, so an expired sandbox costs nothing but a restart."""
    return PersistentVolume(
        name=f"harnesst-code-{thread_id.lower()}", mount_path=SANDBOX_CODE_ROOT
    )


def codebase_volumes(
    thread_id: str, codebase_id: UUID, user_id: UUID
) -> list[PersistentVolume]:
    """What every sandbox of a codebase conversation mounts: its working
    copy, the codebase's Git mirror that clones borrow objects from, and the
    package caches. The mirror and the caches are the user's, shared by
    their conversations only: an agent can write to both, and a poisoned
    cache must not reach another user's builds."""
    return [
        working_copy_volume(thread_id),
        PersistentVolume(
            name=f"harnesst-mirror-{codebase_id}-{user_id}",
            mount_path=SANDBOX_MIRROR_ROOT,
        ),
        PersistentVolume(
            name=f"harnesst-cache-{user_id}",
            mount_path=SANDBOX_CACHE_ROOT,
            env=SANDBOX_CACHE_ENV,
        ),
    ]


async def discard_working_copy(
    workspace_id: UUID,
    thread_id: str,
    *,
    codebase_id: UUID | None,
    sandbox_id: str | None,
    sandbox_source_id: UUID | None,
) -> None:
    """Empty a deleted conversation's working-copy volume and stop its
    sandbox. OpenSandbox has no call to delete a volume, so it is emptied
    from a sandbox: an expired one is started again for this. Best effort."""
    if (
        codebase_id is None
        or sandbox_id is None
        or sandbox_source_id is None
        or desktop_settings.enabled
    ):
        return
    async with AsyncSessionLocal() as db:
        row = await SandboxRepository(db).get_scoped(sandbox_source_id, workspace_id)
    if row is None:
        return

    def wipe() -> None:
        provider = build_provider(row)
        session = open_sandbox(
            provider, sandbox_id, volumes=[working_copy_volume(thread_id)]
        )
        session.backend.execute(
            f"find {SANDBOX_CODE_ROOT} -mindepth 1 -delete", timeout=600
        )
        provider.destroy(session.backend)

    try:
        await asyncio.to_thread(wipe)
    except Exception:  # noqa: BLE001 — the conversation is already deleted
        logger.warning(
            "Could not empty the working copy of deleted thread %s",
            thread_id,
            exc_info=True,
        )


def runs_in_sandbox(codebase: CodebaseDB) -> bool:
    """A Git codebase on a server works on a clone in the conversation's
    sandbox; everything on the desktop works on the computer's own disk."""
    return codebase.source == CodebaseSource.git and not desktop_settings.enabled


def git_source(codebase: CodebaseDB) -> GitSource | None:
    if codebase.source != CodebaseSource.git or not codebase.git_url:
        return None
    return GitSource(
        url=codebase.git_url,
        ref=codebase.git_ref,
        token=decrypt_value(codebase.encrypted_token)
        if codebase.encrypted_token
        else None,
    )


def local_data_dir(codebase_id: UUID) -> Path:
    return codebase_settings.local_path / str(codebase_id)


def build_host(
    codebase: CodebaseDB, *, scope: str, sandbox: BaseSandbox | None = None
) -> CodeHost:
    data_dir = local_data_dir(codebase.id)
    if codebase.source == CodebaseSource.local:
        if not desktop_settings.enabled or not codebase.local_path:
            raise DomainValidationError(
                "This codebase is a folder on a desktop computer: open it in the desktop app."
            )
        return LocalCodeHost(
            root=Path(codebase.local_path), data_dir=data_dir, scope=scope
        )
    source = git_source(codebase)
    if source is None:
        raise DomainValidationError("This codebase has no Git URL.")
    if not runs_in_sandbox(codebase):
        return LocalCodeHost(
            root=data_dir / "repo", data_dir=data_dir, scope=scope, git_source=source
        )
    if sandbox is None:
        raise DomainValidationError(CODEBASE_SANDBOX_MISSING)
    return SandboxCodeHost(
        backend=sandbox,
        codebase_id=str(codebase.id),
        scope=scope,
        git_source=source,
        branch=sandbox_branch(scope),
    )


@dataclass(frozen=True)
class CodebaseRunContext:
    codebase: CodebaseDB
    # The sandbox to clone into when the agent has none of its own.
    sandbox: SandboxDB | None

    @property
    def needs_sandbox(self) -> bool:
        return runs_in_sandbox(self.codebase)

    def builtin_server(
        self,
        *,
        thread_id: str,
        workspace_id: UUID,
        user_id: str,
        approve_commands: bool,
        edit_style: EditStyle | None,
    ) -> BuiltinServer:
        return BuiltinServer(
            name=CODE_SERVER_NAME,
            description=code_mcp.description or "",
            connection=ConnectionSpec(
                url="builtin://code",
                server=code_mcp,
                identity=AccessToken(
                    token="",
                    client_id=BUILTIN_CLIENT_ID,
                    scopes=[SCOPE],
                    subject=user_id,
                    claims={
                        "workspace_id": str(workspace_id),
                        THREAD_CLAIM: thread_id,
                    },
                ),
            ),
            tools=code_tool_statuses(
                # A sandbox is isolated; the user's own computer is not.
                approve_commands=approve_commands and not self.needs_sandbox,
                edit_style=edit_style,
            ),
            key=f"codebase:{self.codebase.id}",
        )

    def system_context(self, thread_id: str) -> str:
        codebase = self.codebase
        lines = [
            "## Codebase",
            "",
            f'This conversation works on the codebase "{codebase.name}".'
            + (
                f" {codebase.description.strip()}"
                if codebase.description.strip()
                else ""
            ),
        ]
        if codebase.source == CodebaseSource.local:
            lines.append(
                f"It is the folder `{codebase.local_path}` on the user's computer, "
                "edited in place: the user sees your changes immediately."
            )
        elif self.needs_sandbox:
            lines.append(
                f"It is a clone of {codebase.git_url}"
                + (f" (from `{codebase.git_ref}`)" if codebase.git_ref else "")
                + " in this conversation's sandbox, on its own branch "
                f"`{sandbox_branch(thread_id)}`. Nothing reaches the remote unless "
                "the user asks you to push."
            )
        else:
            lines.append(f"It is a clone of {codebase.git_url} on the user's computer.")
        lines += [
            "",
            f"Use the `{CODE_SERVER_NAME}_*` tools for everything in the codebase; "
            "their paths are relative to its root. Your own built-in file tools "
            "(`ls`, `read_file`, `write_file`, `edit_file`...) are a separate "
            "scratch space, not the codebase. Every run's first change creates a "
            "checkpoint the user can restore from the conversation.",
            "",
            "### Preview",
            "",
            "The user watches the project in a live preview beside the "
            "conversation. It starts by itself and restarts after each of your "
            "turns that changed files. Many users are not developers: never ask "
            "them to run a command or install anything, and leave Docker and "
            "infrastructure out of your answers unless they ask.",
        ]
        if codebase.build_config is not None:
            lines.append(
                "The preview follows the build settings saved on this codebase."
            )
        else:
            lines += [
                "",
                "The preview runs what the repository describes: a Compose file "
                "at the root (`compose.yaml`) first, then a `Dockerfile`, then the "
                "language's own tooling (`package.json` scripts...). When the "
                "project needs a database, a cache, a queue or any other service "
                "(PostgreSQL, Redis...), put the whole stack in `compose.yaml`:",
                "- the app as a service built from a Dockerfile, listening on "
                '0.0.0.0, with its HTTP port under `ports` (`"3000:3000"`) and '
                'the label `harnesst.preview: "true"`;',
                "- the other services from official images, their data in named "
                "volumes, no published ports, reached by service name "
                "(`postgres://app:app@db:5432/app`, `redis://redis:6379`);",
                "- `depends_on` with `condition: service_healthy` and health "
                "checks, so the app starts once its services answer.",
                "Settings go in `environment`, with working local defaults: the "
                "stack must start with nothing to fill in. Data in named volumes "
                "survives the preview's restarts.",
            ]
        if codebase.instructions.strip():
            lines += [
                "",
                "### Codebase instructions",
                "",
                codebase.instructions.strip(),
            ]
        return "\n".join(lines)


async def resolve_codebase_run_context(
    db: AsyncSession,
    workspace_id: UUID,
    codebase_id: UUID | None,
    user_id: UUID,
) -> CodebaseRunContext | None:
    if codebase_id is None:
        return None
    codebase = await CodebaseRepository(db, workspace_id).get_scoped(codebase_id)
    if codebase is None or not await is_codebase_visible(db, codebase, user_id):
        return None
    sandbox = (
        await db.get(SandboxDB, codebase.sandbox_id) if codebase.sandbox_id else None
    )
    return CodebaseRunContext(codebase=codebase, sandbox=sandbox)
