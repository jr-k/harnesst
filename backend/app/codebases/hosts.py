"""Where a codebase's working copy lives and runs.

A `CodeHost` is the only thing the Code server and the explorer API touch:
argv-based commands, file bytes, and Git. Two implementations share every
algorithm above those primitives:

- `LocalCodeHost`: the desktop app's own disk, as the desktop user. A local
  folder is the working copy itself, edited in place; a Git codebase is
  cloned once into the app's data folder.
- `SandboxCodeHost`: a clone in the conversation's sandbox, on a branch of
  its own, so every server-side conversation works on an isolated copy.

Checkpoints never touch the repository's own `.git`: each working copy has a
bare "shadow" repository next to it, driven with `--git-dir`/`--work-tree`.
A snapshot stages the whole tree (the work tree's ignore rules apply) into a
throwaway index and writes a commit there, so it captures untracked files
too and leaves the user's index, stash and branches alone.
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
import posixpath
import random
import re
import shlex
import shutil
import signal
import socket
import stat
import tarfile
import time
import uuid
from abc import ABC, abstractmethod
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

from deepagents.backends.sandbox import BaseSandbox


MAX_OUTPUT_BYTES = 60_000
# The file list of a large repository (about 100k paths).
MAX_LIST_OUTPUT_BYTES = 32_000_000
CLONE_TIMEOUT_SECONDS = 900
TOOLS_BOOTSTRAP_TIMEOUT_SECONDS = 300
# Git is required; ripgrep is installed separately so a distribution without
# it does not cost us Git.
TOOLS_BOOTSTRAP = (
    'SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo -n"; '
    "if command -v apt-get >/dev/null; then "
    "export DEBIAN_FRONTEND=noninteractive; "
    "$SUDO apt-get update -qq && "
    "$SUDO apt-get install -y -qq --no-install-recommends git ca-certificates; "
    "$SUDO apt-get install -y -qq --no-install-recommends ripgrep; "
    "elif command -v apk >/dev/null; then "
    "$SUDO apk add --no-cache git ca-certificates; $SUDO apk add --no-cache ripgrep; "
    "elif command -v dnf >/dev/null; then "
    "$SUDO dnf install -y -q git; $SUDO dnf install -y -q ripgrep; "
    "fi"
)
SANDBOX_CODE_ROOT = "/tmp/harnesst-code"  # nosec B108
# Outside SANDBOX_CODE_ROOT, which outlives the sandbox: the tools do not.
SANDBOX_TOOLS_MARKER = "/tmp/.harnesst-tools-bootstrapped"  # nosec B108
# The codebase's bare mirror, when mounted. Clones keep reading objects from
# it (`objects/info/alternates`): it must stay at this path, and is never
# garbage-collected.
SANDBOX_MIRROR_ROOT = "/var/lib/harnesst/mirror"
GIT_CONFIG = (
    "-c",
    "core.quotepath=false",
    "-c",
    "core.autocrlf=false",
    "-c",
    "user.name=Harnesst",
    "-c",
    "user.email=harnesst@localhost",
    "-c",
    "advice.detachedHead=false",
)
PUSH_TIMEOUT_SECONDS = 180
ARCHIVE_TIMEOUT_SECONDS = 300
# A build output is downloaded through the backend's memory.
MAX_ARCHIVE_BYTES = 200 * 1024 * 1024
GIT_ENV = {"GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"}
# Never worth a snapshot, even in a folder without a .gitignore.
DEFAULT_EXCLUDES = (
    ".git/",
    "node_modules/",
    ".venv/",
    "venv/",
    "__pycache__/",
    ".mypy_cache/",
    ".pytest_cache/",
    ".ruff_cache/",
    ".next/",
    ".turbo/",
    "dist/",
    "build/",
    "target/",
    ".DS_Store",
)
_SHA = re.compile(r"\b[0-9a-f]{40}\b")
# Taken before an agent turn's first edit: the changes from one to the next
# are that turn's.
TURN_CHECKPOINT_LABEL = "Before the agent's changes"
RESTORE_CHECKPOINT_PREFIX = "Before restoring: "
_CHANGE_STATUS = {"A": "added", "M": "modified", "D": "deleted", "T": "modified"}


class CodeHostError(Exception):
    """A failure the model can act on. `code` is one of the Code server's
    error categories (`NOT_FOUND`, `STALE_REVISION`, `PERMISSION_DENIED`,
    `CONFLICT`, `UNAVAILABLE`, `INVALID_ARGUMENTS`, `TIMEOUT`, ...)."""

    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(f"[{code}] {message}")


@dataclass(frozen=True)
class ExecResult:
    output: str
    exit_code: int | None
    truncated: bool = False
    timed_out: bool = False

    @property
    def ok(self) -> bool:
        return self.exit_code == 0


@dataclass(frozen=True)
class GitSource:
    url: str
    ref: str | None
    token: str | None


@dataclass(frozen=True)
class Checkpoint:
    id: str
    commit: str
    label: str
    created_at: datetime


@dataclass(frozen=True)
class ChangedFile:
    path: str
    status: str
    additions: int
    deletions: int


@dataclass(frozen=True)
class ChangeSet:
    files: list[ChangedFile]
    diff: str
    truncated: bool


def parse_change_set(output: str, *, truncated: bool) -> ChangeSet:
    """Read `git diff --raw --numstat --patch`: status lines, then line
    counts, then the patch."""
    if output.startswith("diff --git "):
        start = 0
    else:
        found = output.find("\ndiff --git ")
        start = found + 1 if found >= 0 else len(output)
    header, patch = output[:start], output[start:]
    statuses: dict[str, str] = {}
    counts: dict[str, tuple[int, int]] = {}
    for line in header.splitlines():
        if line.startswith(":"):
            meta, _, path = line.partition("\t")
            code = meta.split()[-1][:1] if meta.split() else ""
            if path and code in _CHANGE_STATUS:
                statuses[path] = _CHANGE_STATUS[code]
            continue
        parts = line.split("\t", 2)
        if len(parts) == 3:
            counts[parts[2]] = (
                int(parts[0]) if parts[0].isdigit() else 0,
                int(parts[1]) if parts[1].isdigit() else 0,
            )
    files = [
        ChangedFile(path, status, *counts.get(path, (0, 0)))
        for path, status in statuses.items()
    ]
    return ChangeSet(files, patch, truncated)


@dataclass(frozen=True)
class ProcessStatus:
    id: str
    output: str
    running: bool
    exit_code: int | None


def git_auth_args(token: str | None) -> list[str]:
    """The token as a per-command header: it is never written into the
    clone's config, so nothing in the working copy can read it back."""
    if not token:
        return []
    basic = base64.b64encode(f"x-access-token:{token}".encode()).decode()
    return ["-c", f"http.extraHeader=Authorization: Basic {basic}"]


def last_sha(output: str) -> str:
    matches = _SHA.findall(output)
    if not matches:
        raise CodeHostError(
            "INTERNAL_ERROR", f"Git returned no object id: {output[:500]}"
        )
    return matches[-1]


def _decode(data: bytes | bytearray) -> str:
    return bytes(data).decode("utf-8", errors="replace")


def _cap(text: str) -> tuple[str, bool]:
    if len(text) <= MAX_OUTPUT_BYTES:
        return text, False
    return text[:MAX_OUTPUT_BYTES], True


class CodeHost(ABC):
    root: str
    shadow: str
    # Checkpoint namespace: the conversation's id.
    scope: str
    # The remote a Git codebase was cloned from; None for a desktop folder.
    _git_source: GitSource | None = None

    def __init__(self) -> None:
        self._ready = False
        self._ready_lock = asyncio.Lock()
        self._is_git: bool | None = None
        # Taken before the run's first change; a host lives for one run.
        self.turn_checkpoint: Checkpoint | None = None

    # -- primitives ----------------------------------------------------------

    @abstractmethod
    async def run(
        self,
        argv: list[str],
        *,
        cwd: str = "",
        timeout: int = 60,  # noqa: ASYNC109 — forwarded to the process or sandbox
        env: dict[str, str] | None = None,
        max_output: int = MAX_OUTPUT_BYTES,
    ) -> ExecResult:
        """Run a program (no shell) in `cwd`, relative to the root."""

    @abstractmethod
    async def shell(
        self,
        command: str,
        *,
        cwd: str = "",
        timeout: int = 120,  # noqa: ASYNC109 — forwarded to the process or sandbox
    ) -> ExecResult:
        """Run a shell command line in `cwd`, relative to the root."""

    @abstractmethod
    async def read_bytes(self, path: str) -> bytes | None:
        """A file's bytes, or None when it does not exist."""

    @abstractmethod
    async def write_bytes(self, path: str, data: bytes) -> None:
        """Replace a file atomically, creating parent folders."""

    @abstractmethod
    async def delete_file(self, path: str) -> bool: ...

    @abstractmethod
    async def delete_folder(self, path: str) -> bool:
        """Remove a folder and everything in it; never the root."""

    @abstractmethod
    async def move_file(self, source: str, destination: str) -> None: ...

    @abstractmethod
    async def is_dir(self, path: str) -> bool: ...

    @abstractmethod
    async def start_process(self, command: str, *, cwd: str = "") -> str: ...

    @abstractmethod
    async def process_status(
        self, process_id: str, *, tail_bytes: int
    ) -> ProcessStatus: ...

    @abstractmethod
    async def stop_process(self, process_id: str) -> ProcessStatus: ...

    # -- build & preview -----------------------------------------------------

    @abstractmethod
    async def preview_port(self) -> int:
        """A port for a preview server to listen on."""

    @abstractmethod
    async def preview_target(self, port: int) -> tuple[str, dict[str, str]]:
        """The base URL the backend reaches a preview on, and the headers each
        request needs."""

    async def preview_upstream_host(self, port: int, url: str) -> str:
        """The `Host` the preview server receives, which the absolute URLs it
        writes carry: the target URL's own, unless a proxy replaces it."""
        return urlsplit(url).netloc

    @abstractmethod
    async def archive(self, path: str) -> bytes:
        """A file or folder of the working copy as a .tar.gz."""

    @abstractmethod
    async def _prepare(self) -> None:
        """Make the working copy exist (clone it if needed)."""

    @abstractmethod
    async def _discard(self, absolute_path: str) -> None:
        """Remove a scratch file of the host's own."""

    @property
    @abstractmethod
    def has_ripgrep(self) -> bool | None:
        """Whether `rg` is installed, when known without a round-trip."""

    # -- paths ---------------------------------------------------------------

    def relative(self, path: str, *, for_write: bool = False) -> str:
        """A model- or client-given path, relative to the root. Absolute paths
        under the root are accepted; anything resolving outside is refused."""
        raw = (path or "").strip().replace("\\", "/")
        root = self.root.replace("\\", "/").rstrip("/")
        if raw == root or raw in ("", ".", "./", "/"):
            return ""
        if raw.startswith(root + "/"):
            raw = raw[len(root) + 1 :]
        if raw.startswith("/") or re.match(r"^[A-Za-z]:/", raw):
            raise CodeHostError(
                "PERMISSION_DENIED",
                f"{path} is outside the codebase. Paths are relative to its root.",
            )
        normalized = posixpath.normpath(raw)
        if normalized == ".":
            return ""
        if normalized == ".." or normalized.startswith("../"):
            raise CodeHostError("PERMISSION_DENIED", f"{path} is outside the codebase.")
        if for_write and (normalized == ".git" or normalized.startswith(".git/")):
            raise CodeHostError(
                "PERMISSION_DENIED",
                "The .git folder is managed by Git. Use the Git tools instead.",
            )
        return normalized

    # -- lifecycle -----------------------------------------------------------

    async def ensure_ready(self) -> None:
        if self._ready:
            return
        async with self._ready_lock:
            if self._ready:
                return
            await self._prepare()
            await self._init_shadow()
            self._ready = True

    async def _init_shadow(self) -> None:
        exists = await self.run(
            ["git", "--git-dir", self.shadow, "rev-parse"], env=GIT_ENV
        )
        if not exists.ok:
            created = await self.run(
                ["git", "init", "--bare", "--quiet", self.shadow], env=GIT_ENV
            )
            if not created.ok:
                raise CodeHostError(
                    "UNAVAILABLE",
                    f"Could not create the checkpoint store: {created.output}",
                )
        # Rewritten every time so a new default reaches existing stores.
        await self._write_absolute(
            f"{self.shadow}/info/exclude", ("\n".join(DEFAULT_EXCLUDES) + "\n").encode()
        )

    @abstractmethod
    async def _write_absolute(self, absolute_path: str, data: bytes) -> None: ...

    # -- git -----------------------------------------------------------------

    async def git(self, *args: str, timeout: int = 60) -> ExecResult:  # noqa: ASYNC109
        return await self.run(["git", *GIT_CONFIG, *args], timeout=timeout, env=GIT_ENV)

    async def shadow_git(
        self,
        *args: str,
        index: str | None = None,
        timeout: int = 120,  # noqa: ASYNC109 — forwarded to the process or sandbox
        max_output: int = MAX_OUTPUT_BYTES,
    ) -> ExecResult:
        env = dict(GIT_ENV)
        if index is not None:
            env["GIT_INDEX_FILE"] = index
        return await self.run(
            [
                "git",
                *GIT_CONFIG,
                f"--git-dir={self.shadow}",
                f"--work-tree={self.root}",
                *args,
            ],
            timeout=timeout,
            env=env,
            max_output=max_output,
        )

    async def is_git_repo(self) -> bool:
        if self._is_git is None:
            result = await self.git("rev-parse", "--is-inside-work-tree")
            self._is_git = result.ok and result.output.strip().endswith("true")
        return self._is_git

    async def branch(self) -> str | None:
        if not await self.is_git_repo():
            return None
        result = await self.git("rev-parse", "--abbrev-ref", "HEAD")
        return result.output.strip().splitlines()[-1] if result.ok else None

    @property
    def git_source(self) -> GitSource | None:
        return self._git_source

    async def default_branch(self) -> str | None:
        """The remote's default branch, as the clone recorded it."""
        result = await self.git(
            "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"
        )
        if not result.ok or not result.output.strip():
            return self._git_source.ref if self._git_source else None
        return result.output.strip().splitlines()[-1].removeprefix("origin/")

    async def push(self, branch: str) -> ExecResult:
        """Push HEAD to `branch` on origin, never forced. The codebase's token
        goes as a header of this one command, like the clone's."""
        token = self._git_source.token if self._git_source else None
        return await self.run(
            [
                "git",
                *GIT_CONFIG,
                *git_auth_args(token),
                "push",
                "--porcelain",
                "origin",
                f"HEAD:refs/heads/{branch}",
            ],
            timeout=PUSH_TIMEOUT_SECONDS,
            env=GIT_ENV,
        )

    def _scratch_index(self) -> str:
        return f"{self.shadow}/index-{uuid.uuid4().hex}"

    async def list_files(self, limit: int) -> tuple[list[str], bool]:
        """Every file the ignore rules let through: the work tree's
        `.gitignore`s plus the checkpoint store's default excludes."""
        await self.ensure_ready()
        index = self._scratch_index()
        try:
            result = await self.shadow_git(
                "ls-files",
                "--others",
                "--cached",
                "--exclude-standard",
                "-z",
                index=index,
                timeout=120,
                max_output=MAX_LIST_OUTPUT_BYTES,
            )
        finally:
            await self._discard(index)
        if not result.ok:
            raise CodeHostError(
                "INTERNAL_ERROR", f"Could not list files: {result.output[:500]}"
            )
        names = result.output.split("\0")
        if result.truncated:
            names = names[:-1]  # cut mid-name
        files = sorted({name for name in names if name})
        return files[:limit], len(files) > limit or result.truncated

    async def snapshot(self, label: str) -> str:
        """Commit the whole working tree into the checkpoint store."""
        await self.ensure_ready()
        index = self._scratch_index()
        try:
            added = await self.shadow_git(
                "add", "--all", "--", ".", index=index, timeout=600
            )
            if not added.ok:
                raise CodeHostError(
                    "INTERNAL_ERROR",
                    f"Could not snapshot the files: {added.output[:500]}",
                )
            tree = last_sha((await self.shadow_git("write-tree", index=index)).output)
        finally:
            await self._discard(index)
        commit = await self.shadow_git("commit-tree", tree, "-m", label)
        return last_sha(commit.output)

    def _ref_prefix(self) -> str:
        return f"refs/harnesst/{self.scope}/"

    async def create_checkpoint(self, label: str) -> Checkpoint:
        commit = await self.snapshot(label)
        stamp = str(time.time_ns() // 1_000_000)
        await self.shadow_git("update-ref", self._ref_prefix() + stamp, commit)
        return Checkpoint(
            id=stamp,
            commit=commit,
            label=label,
            created_at=datetime.fromtimestamp(int(stamp) / 1000, UTC),
        )

    async def list_checkpoints(self) -> list[Checkpoint]:
        await self.ensure_ready()
        result = await self.shadow_git(
            "for-each-ref",
            "--sort=refname",
            "--format=%(refname)%09%(objectname)%09%(contents:subject)",
            self._ref_prefix(),
        )
        checkpoints: list[Checkpoint] = []
        for line in result.output.splitlines():
            parts = line.split("\t", 2)
            if len(parts) != 3 or not parts[0].startswith(self._ref_prefix()):
                continue
            stamp = parts[0][len(self._ref_prefix()) :]
            if not stamp.isdigit():
                continue
            checkpoints.append(
                Checkpoint(
                    id=stamp,
                    commit=parts[1],
                    label=parts[2],
                    created_at=datetime.fromtimestamp(int(stamp) / 1000, UTC),
                )
            )
        return checkpoints

    async def get_checkpoint(self, checkpoint_id: str) -> Checkpoint:
        for checkpoint in await self.list_checkpoints():
            if checkpoint.id == checkpoint_id:
                return checkpoint
        raise CodeHostError(
            "NOT_FOUND", f"No checkpoint {checkpoint_id} in this conversation."
        )

    async def restore_checkpoint(self, checkpoint_id: str) -> Checkpoint:
        """Put the working tree back as it was at a checkpoint. The current
        state is checkpointed first, so a restore can itself be undone."""
        target = await self.get_checkpoint(checkpoint_id)
        backup = await self.create_checkpoint(
            f"{RESTORE_CHECKPOINT_PREFIX}{target.label}"
        )
        added = await self.shadow_git(
            "diff",
            "--name-only",
            "--no-renames",
            "--diff-filter=A",
            "-z",
            target.commit,
            backup.commit,
        )
        index = self._scratch_index()
        try:
            read = await self.shadow_git("read-tree", target.commit, index=index)
            if not read.ok:
                raise CodeHostError("INTERNAL_ERROR", read.output[:500])
            written = await self.shadow_git(
                "checkout-index", "--all", "--force", index=index, timeout=600
            )
            if not written.ok:
                raise CodeHostError("INTERNAL_ERROR", written.output[:500])
        finally:
            await self._discard(index)
        for path in filter(None, added.output.split("\0")):
            await self.delete_file(path)
        return backup

    async def diff_commits(self, base: str, head: str) -> ChangeSet:
        """What changed from one snapshot to another, in a single command: a
        command costs about a second in a remote sandbox."""
        result = await self.shadow_git(
            "diff",
            "--raw",
            "--numstat",
            "--patch",
            "--no-renames",
            "--no-color",
            base,
            head,
        )
        if not result.ok and not result.truncated:
            raise CodeHostError(
                "INTERNAL_ERROR", f"Could not compare the files: {result.output[:500]}"
            )
        return parse_change_set(result.output, truncated=result.truncated)


# -- the desktop's disk ---------------------------------------------------------


@dataclass
class _LocalProcess:
    owner: str
    process: asyncio.subprocess.Process
    log_path: Path
    waiter: asyncio.Task


_LOCAL_PROCESSES: dict[str, _LocalProcess] = {}


async def _collect(
    stream: asyncio.StreamReader, sink: bytearray, limit: int = MAX_OUTPUT_BYTES
) -> bool:
    truncated = False
    while chunk := await stream.read(65_536):
        room = limit - len(sink)
        if room > 0:
            sink.extend(chunk[:room])
        if len(chunk) > room:
            truncated = True
    return truncated


def _kill_tree(
    process: asyncio.subprocess.Process,
    sig: int = signal.SIGKILL if os.name != "nt" else 9,
) -> None:
    if process.returncode is not None:
        return
    try:
        if os.name != "nt":
            os.killpg(process.pid, sig)
        else:
            process.kill()
    except ProcessLookupError, PermissionError:
        pass


def _shell_argv(command: str) -> list[str]:
    if os.name == "nt":
        return [os.environ.get("COMSPEC", "cmd.exe"), "/c", command]
    return ["/bin/sh", "-c", command]


class LocalCodeHost(CodeHost):
    def __init__(
        self,
        *,
        root: Path,
        data_dir: Path,
        scope: str,
        git_source: GitSource | None = None,
    ) -> None:
        super().__init__()
        self._root = root
        self._data_dir = data_dir
        self._git_source = git_source
        self.root = str(root)
        self.shadow = str(data_dir / "checkpoints.git")
        self.scope = scope
        self._process_owner = f"{data_dir}:{scope}"

    @property
    def has_ripgrep(self) -> bool:
        return shutil.which("rg") is not None

    def _abs(self, path: str) -> Path:
        relative = self.relative(path)
        target = (self._root / relative) if relative else self._root
        resolved_root = self._root.resolve()
        resolved = target.resolve()
        if resolved != resolved_root and not resolved.is_relative_to(resolved_root):
            raise CodeHostError(
                "PERMISSION_DENIED",
                f"{path} leads outside the codebase through a link.",
            )
        return target

    async def run(
        self,
        argv: list[str],
        *,
        cwd: str = "",
        timeout: int = 60,  # noqa: ASYNC109 — forwarded to the process or sandbox
        env: dict[str, str] | None = None,
        max_output: int = MAX_OUTPUT_BYTES,
    ) -> ExecResult:
        if shutil.which(argv[0]) is None and not os.path.isabs(argv[0]):
            if argv[0] == "git":
                raise CodeHostError(
                    "UNAVAILABLE",
                    "Git is required for codebases. Install Git and try again.",
                )
            return ExecResult(f"{argv[0]}: command not found", 127)
        working_directory = self._abs(cwd) if self._root.is_dir() else self._data_dir
        process = await asyncio.create_subprocess_exec(
            *argv,
            cwd=str(working_directory),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env={**os.environ, **(env or {})},
            start_new_session=os.name != "nt",
        )
        sink = bytearray()
        assert process.stdout is not None
        try:
            truncated = await asyncio.wait_for(
                _collect(process.stdout, sink, max_output), timeout
            )
            await process.wait()
        except TimeoutError:
            _kill_tree(process)
            await process.wait()
            return ExecResult(_decode(sink), None, truncated=True, timed_out=True)
        except asyncio.CancelledError:
            _kill_tree(process)
            raise
        return ExecResult(_decode(sink), process.returncode, truncated=truncated)

    async def shell(
        self,
        command: str,
        *,
        cwd: str = "",
        timeout: int = 120,  # noqa: ASYNC109 — forwarded to the process or sandbox
    ) -> ExecResult:
        return await self.run(_shell_argv(command), cwd=cwd, timeout=timeout)

    async def read_bytes(self, path: str) -> bytes | None:
        target = self._abs(path)
        try:
            return await asyncio.to_thread(target.read_bytes)
        except FileNotFoundError:
            return None
        except IsADirectoryError as exc:
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a folder.") from exc

    async def write_bytes(self, path: str, data: bytes) -> None:
        relative = self.relative(path, for_write=True)
        await self._write_absolute(str(self._abs(relative)), data)

    async def _write_absolute(self, absolute_path: str, data: bytes) -> None:
        def write() -> None:
            target = Path(absolute_path)
            target.parent.mkdir(parents=True, exist_ok=True)
            temporary = target.with_name(
                f".{target.name}.harnesst-{uuid.uuid4().hex[:8]}"
            )
            temporary.write_bytes(data)
            if target.exists():
                os.chmod(temporary, stat.S_IMODE(target.stat().st_mode))
            os.replace(temporary, target)

        await asyncio.to_thread(write)

    async def delete_file(self, path: str) -> bool:
        target = self._abs(self.relative(path, for_write=True))
        if target.is_dir():
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a folder.")
        try:
            await asyncio.to_thread(target.unlink)
        except FileNotFoundError:
            return False
        return True

    async def delete_folder(self, path: str) -> bool:
        relative = self.relative(path, for_write=True)
        if not relative:
            raise CodeHostError("INVALID_ARGUMENTS", "The root cannot be deleted.")
        target = self._abs(relative)
        if not target.exists():
            return False
        if not target.is_dir() or target.is_symlink():
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is not a folder.")
        await asyncio.to_thread(shutil.rmtree, target)
        return True

    async def move_file(self, source: str, destination: str) -> None:
        origin = self._abs(self.relative(source, for_write=True))
        target = self._abs(self.relative(destination, for_write=True))
        if not origin.exists():
            raise CodeHostError("NOT_FOUND", f"{source} does not exist.")
        if target.exists():
            raise CodeHostError("CONFLICT", f"{destination} already exists.")

        def move() -> None:
            target.parent.mkdir(parents=True, exist_ok=True)
            os.replace(origin, target)

        await asyncio.to_thread(move)

    async def is_dir(self, path: str) -> bool:
        return self._abs(path).is_dir()

    async def _discard(self, absolute_path: str) -> None:
        await asyncio.to_thread(Path(absolute_path).unlink, missing_ok=True)

    async def _prepare(self) -> None:
        if shutil.which("git") is None:
            raise CodeHostError(
                "UNAVAILABLE",
                "Git is required for codebases. Install Git and try again.",
            )
        self._data_dir.mkdir(parents=True, exist_ok=True)
        if self._git_source is None:
            if not self._root.is_dir():
                raise CodeHostError(
                    "NOT_FOUND", f"The folder {self._root} no longer exists."
                )
            return
        if (self._root / ".git").exists():
            return
        self._root.parent.mkdir(parents=True, exist_ok=True)
        source = self._git_source
        cloned = await self.run(
            [
                "git",
                *git_auth_args(source.token),
                "clone",
                *(["--branch", source.ref] if source.ref else []),
                "--",
                source.url,
                str(self._root),
            ],
            timeout=CLONE_TIMEOUT_SECONDS,
            env=GIT_ENV,
        )
        if not cloned.ok:
            shutil.rmtree(self._root, ignore_errors=True)
            raise CodeHostError(
                "UNAVAILABLE",
                f"Could not clone the repository: {cloned.output[-1500:]}",
            )

    # -- background processes -------------------------------------------------

    async def start_process(self, command: str, *, cwd: str = "") -> str:
        await self.ensure_ready()
        process_id = uuid.uuid4().hex[:10]
        log_dir = self._data_dir / "processes"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / f"{process_id}.log"
        log = open(log_path, "wb")  # noqa: SIM115, ASYNC230 — handed to the child, closed below
        try:
            process = await asyncio.create_subprocess_exec(
                *_shell_argv(command),
                cwd=str(self._abs(cwd)),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=log,
                stderr=asyncio.subprocess.STDOUT,
                start_new_session=os.name != "nt",
            )
        finally:
            log.close()
        _LOCAL_PROCESSES[process_id] = _LocalProcess(
            owner=self._process_owner,
            process=process,
            log_path=log_path,
            waiter=asyncio.create_task(process.wait()),
        )
        return process_id

    def _process(self, process_id: str) -> _LocalProcess:
        entry = _LOCAL_PROCESSES.get(process_id)
        if entry is None or entry.owner != self._process_owner:
            raise CodeHostError(
                "NOT_FOUND", f"No process {process_id} in this conversation."
            )
        return entry

    async def process_status(
        self, process_id: str, *, tail_bytes: int
    ) -> ProcessStatus:
        entry = self._process(process_id)

        def tail() -> str:
            with open(entry.log_path, "rb") as handle:
                handle.seek(0, os.SEEK_END)
                size = handle.tell()
                handle.seek(max(0, size - tail_bytes))
                return _decode(handle.read())

        return ProcessStatus(
            id=process_id,
            output=await asyncio.to_thread(tail),
            running=entry.process.returncode is None,
            exit_code=entry.process.returncode,
        )

    async def stop_process(self, process_id: str) -> ProcessStatus:
        entry = self._process(process_id)
        if entry.process.returncode is None:
            _kill_tree(entry.process, signal.SIGTERM)
            try:
                await asyncio.wait_for(asyncio.shield(entry.waiter), 5)
            except TimeoutError:
                _kill_tree(entry.process)
                await entry.waiter
        return await self.process_status(process_id, tail_bytes=8_000)

    async def preview_port(self) -> int:
        def free_port() -> int:
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                return int(probe.getsockname()[1])

        return await asyncio.to_thread(free_port)

    async def preview_target(self, port: int) -> tuple[str, dict[str, str]]:
        return f"http://127.0.0.1:{port}", {}

    async def archive(self, path: str) -> bytes:
        relative = self.relative(path)
        target = self._abs(relative)

        def pack() -> bytes:
            if not target.exists():
                raise CodeHostError("NOT_FOUND", f"{path} does not exist. Build first.")
            files = [target] if target.is_file() else list(target.rglob("*"))
            if sum(f.stat().st_size for f in files if f.is_file()) > MAX_ARCHIVE_BYTES:
                raise CodeHostError(
                    "INVALID_ARGUMENTS", f"{path} is too large to download."
                )
            buffer = io.BytesIO()
            with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
                tar.add(target, arcname=target.name or "output")
            return buffer.getvalue()

        return await asyncio.to_thread(pack)


# -- the conversation's sandbox ---------------------------------------------------


class SandboxCodeHost(CodeHost):
    _git_source: GitSource

    def __init__(
        self,
        *,
        backend: BaseSandbox,
        codebase_id: str,
        scope: str,
        git_source: GitSource,
        branch: str,
    ) -> None:
        super().__init__()
        self.backend = backend
        self._base = f"{SANDBOX_CODE_ROOT}/{codebase_id}"
        self.root = f"{self._base}/repo"
        self.shadow = f"{self._base}/checkpoints.git"
        self.scope = scope
        self._git_source = git_source
        self._branch = branch
        self._ripgrep: bool | None = None

    @property
    def has_ripgrep(self) -> bool | None:
        return self._ripgrep

    def _abs(self, path: str) -> str:
        relative = self.relative(path)
        return f"{self.root}/{relative}" if relative else self.root

    async def _exec(
        self,
        command: str,
        *,
        cwd: str,
        timeout: int,  # noqa: ASYNC109 — forwarded to the sandbox
        env: dict[str, str] | None = None,
    ) -> ExecResult:
        assignments = " ".join(shlex.quote(f"{k}={v}") for k, v in (env or {}).items())
        prefix = f"env {assignments} " if assignments else ""
        line = f"cd {shlex.quote(cwd)} && {prefix}{command}"
        result = await self.backend.aexecute(line, timeout=timeout)  # nosemgrep
        output, capped = _cap(result.output or "")
        return ExecResult(
            output, result.exit_code, truncated=capped or result.truncated
        )

    async def run(
        self,
        argv: list[str],
        *,
        cwd: str = "",
        timeout: int = 60,  # noqa: ASYNC109 — forwarded to the process or sandbox
        env: dict[str, str] | None = None,
        max_output: int = MAX_OUTPUT_BYTES,
    ) -> ExecResult:
        # Before the clone exists, internal commands run from the parent.
        directory = self._abs(cwd) if self._ready or cwd else self._base
        if max_output <= MAX_OUTPUT_BYTES:
            return await self._exec(
                shlex.join(argv), cwd=directory, timeout=timeout, env=env
            )
        # Providers cap what a command prints: a long output goes through a
        # file instead.
        target = f"{self._base}/output-{uuid.uuid4().hex}"
        try:
            result = await self._exec(
                f"{shlex.join(argv)} > {shlex.quote(target)} 2>&1",
                cwd=directory,
                timeout=timeout,
                env=env,
            )
            response = (await self.backend.adownload_files([target]))[0]
        finally:
            await self._discard(target)
        data = response.content or b""
        return ExecResult(
            _decode(data[:max_output]),
            result.exit_code,
            truncated=len(data) > max_output or result.timed_out,
            timed_out=result.timed_out,
        )

    async def shell(
        self,
        command: str,
        *,
        cwd: str = "",
        timeout: int = 120,  # noqa: ASYNC109 — forwarded to the process or sandbox
    ) -> ExecResult:
        return await self._exec(command, cwd=self._abs(cwd), timeout=timeout)

    async def read_bytes(self, path: str) -> bytes | None:
        target = self._abs(path)
        response = (await self.backend.adownload_files([target]))[0]
        if response.error in ("file_not_found",):
            return None
        if response.error in ("is_directory",):
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a folder.")
        if response.error:
            raise CodeHostError(
                "INTERNAL_ERROR", f"Could not read {path}: {response.error}"
            )
        return response.content or b""

    async def snapshot(self, label: str) -> str:
        # One command instead of four: each costs about a second here.
        await self.ensure_ready()
        index = self._scratch_index()
        git = shlex.join(
            [
                "git",
                *GIT_CONFIG,
                f"--git-dir={self.shadow}",
                f"--work-tree={self.root}",
            ]
        )
        env = " ".join(
            shlex.quote(f"{key}={value}")
            for key, value in {**GIT_ENV, "GIT_INDEX_FILE": index}.items()
        )
        script = (
            f"export {env}; "
            f"{git} add --all -- . >/dev/null && tree=$({git} write-tree) && "
            f'{git} commit-tree "$tree" -m {shlex.quote(label)}; '
            f"status=$?; rm -f -- {shlex.quote(index)}; exit $status"
        )
        result = await self._exec(script, cwd=self.root, timeout=600)
        if not result.ok:
            raise CodeHostError(
                "INTERNAL_ERROR", f"Could not snapshot the files: {result.output[:500]}"
            )
        return last_sha(result.output)

    async def write_bytes(self, path: str, data: bytes) -> None:
        relative = self.relative(path, for_write=True)
        await self._write_absolute(self._abs(relative), data)

    async def _write_absolute(self, absolute_path: str, data: bytes) -> None:
        target = shlex.quote(absolute_path)
        parent = shlex.quote(posixpath.dirname(absolute_path))
        before = await self._exec(
            f"mkdir -p {parent}; stat -c %a {target} 2>/dev/null", cwd="/", timeout=30
        )
        # The upload creates files as 0755: an edit must not make a file
        # executable, nor a new one.
        mode = before.output.strip().splitlines()[-1:] or ["644"]
        if not re.fullmatch(r"[0-7]{3,4}", mode[0]):
            mode = ["644"]
        response = (await self.backend.aupload_files([(absolute_path, data)]))[0]
        if response.error:
            raise CodeHostError(
                "INTERNAL_ERROR", f"Could not write {absolute_path}: {response.error}"
            )
        await self._exec(f"chmod {mode[0]} {target}", cwd="/", timeout=30)

    async def delete_file(self, path: str) -> bool:
        target = self._abs(self.relative(path, for_write=True))
        result = await self._exec(
            f"if [ -d {shlex.quote(target)} ]; then echo folder; exit 2; fi; "
            f"if [ -e {shlex.quote(target)} ]; then rm -f -- {shlex.quote(target)}; echo removed; fi",
            cwd="/",
            timeout=30,
        )
        if result.exit_code == 2:
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a folder.")
        return "removed" in result.output

    async def delete_folder(self, path: str) -> bool:
        relative = self.relative(path, for_write=True)
        if not relative:
            raise CodeHostError("INVALID_ARGUMENTS", "The root cannot be deleted.")
        target = shlex.quote(self._abs(relative))
        result = await self._exec(
            f"[ -e {target} ] || {{ echo missing; exit 3; }}; "
            f"if [ -L {target} ] || [ ! -d {target} ]; then echo file; exit 2; fi; "
            f"rm -rf -- {target}",
            cwd="/",
            timeout=120,
        )
        if result.exit_code == 3:
            return False
        if result.exit_code == 2:
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is not a folder.")
        if not result.ok:
            raise CodeHostError("INTERNAL_ERROR", result.output[:500])
        return True

    async def move_file(self, source: str, destination: str) -> None:
        origin = self._abs(self.relative(source, for_write=True))
        target = self._abs(self.relative(destination, for_write=True))
        result = await self._exec(
            f"[ -e {shlex.quote(origin)} ] || {{ echo missing; exit 3; }}; "
            f"[ -e {shlex.quote(target)} ] && {{ echo exists; exit 4; }}; "
            f"mkdir -p {shlex.quote(posixpath.dirname(target))} && "
            f"mv -- {shlex.quote(origin)} {shlex.quote(target)}",
            cwd="/",
            timeout=30,
        )
        if result.exit_code == 3:
            raise CodeHostError("NOT_FOUND", f"{source} does not exist.")
        if result.exit_code == 4:
            raise CodeHostError("CONFLICT", f"{destination} already exists.")
        if not result.ok:
            raise CodeHostError("INTERNAL_ERROR", result.output[:500])

    async def is_dir(self, path: str) -> bool:
        result = await self._exec(
            f"test -d {shlex.quote(self._abs(path))}", cwd="/", timeout=15
        )
        return result.ok

    async def _discard(self, absolute_path: str) -> None:
        await self._exec(f"rm -f -- {shlex.quote(absolute_path)}", cwd="/", timeout=15)

    async def _prepare(self) -> None:
        tried = shlex.quote(SANDBOX_TOOLS_MARKER)
        probe_command = (
            f"mkdir -p {shlex.quote(self._base)} && command -v git >/dev/null "
            f"&& echo git-ok; command -v rg >/dev/null && echo rg-ok; "
            f"test -f {tried} && echo tools-tried; "
            f"test -d {shlex.quote(self.root + '/.git')} && echo cloned"
        )
        probe = await self._exec(probe_command, cwd="/", timeout=30)
        missing = "git-ok" not in probe.output or "rg-ok" not in probe.output
        if missing and "tools-tried" not in probe.output:
            # Slim base images ship without Git; install it (and ripgrep, best
            # effort) with whatever package manager the image has, once per
            # sandbox.
            await self._exec(
                f"{TOOLS_BOOTSTRAP}; touch {tried}",
                cwd="/",
                timeout=TOOLS_BOOTSTRAP_TIMEOUT_SECONDS,
            )
            probe = await self._exec(probe_command, cwd="/", timeout=30)
        if "git-ok" not in probe.output:
            raise CodeHostError(
                "UNAVAILABLE",
                "Git is not installed in this sandbox and could not be installed "
                "(no apt, apk or dnf, or no root access). Use a sandbox image with Git.",
            )
        self._ripgrep = "rg-ok" in probe.output
        if "cloned" in probe.output:
            return
        cloned = await self._exec(
            f"sh -c {shlex.quote(self._clone_script())}",
            cwd=self._base,
            timeout=CLONE_TIMEOUT_SECONDS,
            env=GIT_ENV,
        )
        if not cloned.ok:
            await self._exec(f"rm -rf -- {shlex.quote(self.root)}", cwd="/", timeout=60)
            raise CodeHostError(
                "UNAVAILABLE",
                f"Could not clone the repository: {cloned.output[-1500:]}",
            )
        branch = shlex.quote(self._branch)
        await self._exec(
            f"git checkout -q -B {branch}", cwd=self.root, timeout=60, env=GIT_ENV
        )

    def _clone_script(self) -> str:
        """Clone, taking the objects the codebase's mirror already has from
        it rather than from the network, after fetching what is new into it.
        Without a mirror, or if it cannot be fetched, a plain clone."""
        source = self._git_source
        auth = git_auth_args(source.token)
        mirror = shlex.quote(SANDBOX_MIRROR_ROOT)

        def clone(*extra: str) -> str:
            return shlex.join(
                [
                    "git",
                    *auth,
                    "clone",
                    *extra,
                    *(["--branch", source.ref] if source.ref else []),
                    "--",
                    source.url,
                    self.root,
                ]
            )

        # The mirror is shared by the user's conversations: none of its own
        # configuration may run anything (hooks run on every ref update).
        fetch = shlex.join(
            [
                "git",
                *auth,
                "-c",
                "core.hooksPath=/dev/null",
                f"--git-dir={SANDBOX_MIRROR_ROOT}",
                "fetch",
                "--quiet",
                source.url,
                "+refs/heads/*:refs/heads/*",
                "+refs/tags/*:refs/tags/*",
            ]
        )
        return (
            "mirrored=\n"
            f"if grep -qs ' {SANDBOX_MIRROR_ROOT} ' /proc/mounts; then\n"
            f"  [ -f {mirror}/HEAD ] || git init -q --bare {mirror}\n"
            f"  git --git-dir={mirror} config gc.auto 0\n"
            "  if command -v flock >/dev/null; then lock="
            f"'flock {SANDBOX_MIRROR_ROOT}/.fetch.lock'; else lock=; fi\n"
            f"  $lock {fetch} && mirrored=1\n"
            "fi\n"
            f'if [ -n "$mirrored" ]; then {clone("--reference-if-able", SANDBOX_MIRROR_ROOT)}\n'
            f"else {clone()}; fi"
        )

    # -- background processes -------------------------------------------------

    def _process_paths(self, process_id: str) -> tuple[str, str]:
        if not re.fullmatch(r"[0-9a-f]{10}", process_id):
            raise CodeHostError(
                "NOT_FOUND", f"No process {process_id} in this conversation."
            )
        directory = f"{self._base}/processes"
        return f"{directory}/{process_id}.log", f"{directory}/{process_id}"

    async def start_process(self, command: str, *, cwd: str = "") -> str:
        await self.ensure_ready()
        process_id = uuid.uuid4().hex[:10]
        log, stem = self._process_paths(process_id)
        inner = f"{command}\nprintf '%s' $? > {shlex.quote(stem + '.exit')}"
        background = getattr(self.backend, "start_background", None)
        if background is not None:
            execution = await asyncio.to_thread(
                background,
                f"mkdir -p {shlex.quote(posixpath.dirname(log))} && "
                f"cd {shlex.quote(self._abs(cwd))} && echo $$ > {shlex.quote(stem + '.pid')} && "
                f"exec sh -c {shlex.quote(inner)} > {shlex.quote(log)} 2>&1 < /dev/null",
            )
            # The launch returns before the command writes its pid: a status
            # read right after must find the process.
            await self.backend.aupload_files([(stem + ".exec", execution.encode())])
            for _ in range(40):
                (pid,) = await self.backend.adownload_files([stem + ".pid"])
                if not pid.error:
                    return process_id
                await asyncio.sleep(0.15)
            raise CodeHostError("INTERNAL_ERROR", "The process did not start.")
        launcher = (
            f"mkdir -p {shlex.quote(posixpath.dirname(log))} && "
            f"if command -v setsid >/dev/null; then runner=setsid; else runner=nohup; fi; "
            f"$runner sh -c {shlex.quote(inner)} > {shlex.quote(log)} 2>&1 < /dev/null & "
            f"echo $! > {shlex.quote(stem + '.pid')}"
        )
        started = await self._exec(launcher, cwd=self._abs(cwd), timeout=30)
        if not started.ok:
            raise CodeHostError("INTERNAL_ERROR", started.output[:500])
        return process_id

    async def process_status(
        self, process_id: str, *, tail_bytes: int
    ) -> ProcessStatus:
        log, stem = self._process_paths(process_id)
        # Downloads, not a command: a sandbox command costs about a second,
        # and this is polled.
        pid, exit_file, log_file, execution = await self.backend.adownload_files(
            [stem + ".pid", stem + ".exit", log, stem + ".exec"]
        )
        if pid.error:
            raise CodeHostError(
                "NOT_FOUND", f"No process {process_id} in this conversation."
            )
        output = _decode((log_file.content or b"")[-tail_bytes:])
        code = _decode(exit_file.content or b"").strip()
        alive = not code.isdigit()
        running = getattr(self.backend, "background_running", None)
        if alive and running is not None and not execution.error:
            # A killed process never records its exit code: ask the sandbox.
            alive = await asyncio.to_thread(
                running, _decode(execution.content or b"").strip()
            )
        return ProcessStatus(
            id=process_id,
            output=output.rstrip("\n"),
            running=alive,
            exit_code=int(code) if code.isdigit() else None,
        )

    async def stop_process(self, process_id: str) -> ProcessStatus:
        _, stem = self._process_paths(process_id)
        pid_file = shlex.quote(stem + ".pid")
        await self._exec(
            f"pid=$(cat {pid_file} 2>/dev/null) || exit 0; "
            f"kill -TERM -- -$pid 2>/dev/null || kill -TERM $pid 2>/dev/null; "
            f"sleep 2; kill -KILL -- -$pid 2>/dev/null || kill -KILL $pid 2>/dev/null; true",
            cwd="/",
            timeout=30,
        )
        return await self.process_status(process_id, tail_bytes=8_000)

    async def preview_port(self) -> int:
        # Several working copies can share a sandbox: a random high port
        # rather than a framework's default.
        return random.randint(20_000, 39_999)

    async def preview_target(self, port: int) -> tuple[str, dict[str, str]]:
        endpoint = getattr(self.backend, "endpoint", None)
        if endpoint is None:
            raise CodeHostError(
                "UNAVAILABLE", "This sandbox provider cannot serve a preview."
            )
        return await asyncio.to_thread(endpoint, port)

    async def preview_upstream_host(self, port: int, url: str) -> str:
        upstream = getattr(self.backend, "upstream_host", None)
        if upstream is None:
            return await super().preview_upstream_host(port, url)
        try:
            return await asyncio.to_thread(upstream, port)
        except Exception:  # noqa: BLE001 — without it, only the URL's own is rewritten
            return await super().preview_upstream_host(port, url)

    async def archive(self, path: str) -> bytes:
        relative = self.relative(path)
        source = self._abs(relative)
        target = f"{self._base}/output-{uuid.uuid4().hex[:8]}.tar.gz"
        packed = await self._exec(
            f"[ -e {shlex.quote(source)} ] || exit 3; "
            f"tar czf {shlex.quote(target)} -C {shlex.quote(posixpath.dirname(source))} "
            f"{shlex.quote(posixpath.basename(source))} && stat -c %s {shlex.quote(target)}",
            cwd="/",
            timeout=ARCHIVE_TIMEOUT_SECONDS,
        )
        try:
            if packed.exit_code == 3:
                raise CodeHostError("NOT_FOUND", f"{path} does not exist. Build first.")
            size = packed.output.strip().splitlines()[-1:] if packed.ok else []
            if not size or not size[0].isdigit():
                raise CodeHostError(
                    "INTERNAL_ERROR",
                    f"Could not archive {path}: {packed.output[-500:]}",
                )
            if int(size[0]) > MAX_ARCHIVE_BYTES:
                raise CodeHostError(
                    "INVALID_ARGUMENTS", f"{path} is too large to download."
                )
            response = (await self.backend.adownload_files([target]))[0]
            if response.error:
                raise CodeHostError(
                    "INTERNAL_ERROR", f"Could not download {path}: {response.error}"
                )
            return response.content or b""
        finally:
            await self._exec(f"rm -f -- {shlex.quote(target)}", cwd="/", timeout=30)


# -- the host a run's Code server works on ------------------------------------------

_BOUND: dict[str, CodeHost] = {}


@contextmanager
def bind_host(thread_id: str, host: CodeHost) -> Iterator[CodeHost]:
    """Make `host` the one the Code server's sessions for this conversation
    use, for the length of a run. The worker that executes the run also
    serves the in-memory Code server, so a process-local map is enough."""
    _BOUND[thread_id] = host
    try:
        yield host
    finally:
        if _BOUND.get(thread_id) is host:
            del _BOUND[thread_id]


def bound_host(thread_id: str) -> CodeHost | None:
    return _BOUND.get(thread_id)
