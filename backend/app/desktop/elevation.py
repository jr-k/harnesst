"""sudo for the Computer server's commands (desktop app, macOS and Linux).

A command that calls `sudo` asks the user first, in the conversation: approve
once, always approve, or deny. The answer recorded in the conversation is a
decision only; the password reaches this process through the desktop API
instead, saved encrypted on the user or held in memory for one command. A
computer connected to a server keeps it on the computer instead
(`app.computers.bridge`, through `use_settings_source`).
Always approve with a saved password skips the question, and then lets any
command use sudo.

Commands run without a terminal, where sudo can only ask an askpass helper,
and only when given `-A` unless a display is set. A command run with a
password gets a private directory holding the password (0600), the helper
and a `sudo` shim adding `-A`, first on its PATH; the directory is removed
when the command ends. Windows elevates through a consent dialog, which no
password answers.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import shlex
import shutil
import tempfile
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from uuid import UUID

from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.mcpserver import Elicit
from pydantic import BaseModel, Field

from app.exceptions import DomainValidationError


logger = logging.getLogger(__name__)

VERIFY_TIMEOUT_SECONDS = 15
ONE_TIME_TTL_SECONDS = 600
REDACTED = "[saved password]"
SUDO_QUESTION = "This command runs sudo. Allow administrator access?"

# `sudo` where a command starts: line start, after ; & | ( or $( and a backtick.
_SUDO_COMMAND = re.compile(r"(?:^|[;&|(`\n]|\$\()\s*sudo(?=\s|$)", re.MULTILINE)

_SHIM = """#!/bin/sh
for arg in "$@"; do
  case "$arg" in
    -A|--askpass|-S|--stdin) exec {sudo} "$@" ;;
  esac
done
exec {sudo} -A "$@"
"""


class SudoApproval(BaseModel):
    """The user's answer; the password itself never travels in it."""

    # The web client renders this elicitation as its own card, found by this
    # field's name (a schema title does not reach the client).
    always_approve_sudo: bool = Field(default=False, title="Always approve")


class SudoAccess(Enum):
    """Resolved without asking."""

    none = "none"
    always = "always"


@dataclass(frozen=True)
class SudoSettings:
    password: str | None
    auto_approve: bool


type SudoSettingsSource = Callable[[UUID | None], Awaitable[SudoSettings]]

_one_time: dict[UUID, tuple[str, float]] = {}


def sudo_path() -> str | None:
    if os.name == "nt":
        return None
    return shutil.which("sudo")


def calls_sudo(command: str) -> bool:
    return _SUDO_COMMAND.search(command) is not None


async def verify_password(password: str) -> None:
    """Raise unless sudo accepts ``password`` for this user."""
    sudo = sudo_path()
    if sudo is None:
        raise DomainValidationError("sudo is not available on this computer")
    process = await asyncio.create_subprocess_exec(
        sudo,
        "-S",
        "-k",
        "-v",
        "-p",
        "",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, stderr = await asyncio.wait_for(
            process.communicate(f"{password}\n".encode()),
            timeout=VERIFY_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        process.kill()
        await process.wait()
        raise DomainValidationError("sudo did not answer in time") from None
    if process.returncode == 0:
        return
    lines = [line.strip() for line in stderr.decode(errors="replace").splitlines()]
    if any("incorrect password" in line for line in lines):
        raise DomainValidationError("This is not the password of this session.")
    reason = next((line for line in reversed(lines) if line), "unknown error")
    raise DomainValidationError(f"sudo refused this password: {reason}")


def hold_one_time_password(user_id: UUID, password: str) -> None:
    """Keep ``password`` for the user's next approved sudo command only."""
    _one_time[user_id] = (password, time.monotonic() + ONE_TIME_TTL_SECONDS)


def _take_one_time_password(user_id: UUID) -> str | None:
    held = _one_time.pop(user_id, None)
    if held is None or held[1] < time.monotonic():
        return None
    return held[0]


def _caller_id() -> UUID | None:
    access_token = get_access_token()
    if access_token is None or access_token.subject is None:
        return None
    return UUID(access_token.subject)


async def _database_settings(user_id: UUID | None) -> SudoSettings:
    """The desktop app's own backend: saved encrypted on the user."""
    from cryptography.fernet import InvalidToken

    from app.database import AsyncSessionLocal
    from app.users.repository import UserRepository
    from app.utils.encryption import decrypt_value

    if user_id is None:
        return SudoSettings(password=None, auto_approve=False)
    async with AsyncSessionLocal() as db:
        user = await UserRepository(db).get(user_id)
    if user is None:
        return SudoSettings(password=None, auto_approve=False)
    password = None
    if user.computer_sudo_password_encrypted:
        try:
            password = decrypt_value(user.computer_sudo_password_encrypted)
        except InvalidToken:
            logger.warning("The saved sudo password can no longer be decrypted")
    return SudoSettings(password=password, auto_approve=user.auto_approve_computer_sudo)


_settings_source: SudoSettingsSource = _database_settings


def use_settings_source(source: SudoSettingsSource) -> None:
    """Read the saved password elsewhere: a computer connected to a server
    keeps it on the computer (`app.computers.bridge`)."""
    global _settings_source
    _settings_source = source


async def _settings(user_id: UUID | None) -> SudoSettings:
    return await _settings_source(user_id)


async def resolve_sudo_access(command: str) -> SudoAccess | Elicit[SudoApproval]:
    """Resolver of `run_command`'s sudo access, asking the user when needed.

    The question must render the same on every round, so it never depends on
    whether a password is saved: the card reads that from the desktop API.
    """
    if sudo_path() is None:
        return SudoAccess.none
    settings = await _settings(_caller_id())
    if settings.auto_approve and settings.password is not None:
        return SudoAccess.always
    if not calls_sudo(command):
        return SudoAccess.none
    return Elicit(SUDO_QUESTION, SudoApproval)


async def approved_password() -> str | None:
    """The password for a command the user just approved: given once, or saved."""
    user_id = _caller_id()
    one_time = _take_one_time_password(user_id) if user_id is not None else None
    return one_time or (await _settings(user_id)).password


async def saved_password() -> str | None:
    return (await _settings(_caller_id())).password


def _write_private(path: Path, content: str, mode: int) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    with os.fdopen(fd, "w") as file:
        file.write(content)


@contextmanager
def sudo_environment(password: str) -> Iterator[dict[str, str]]:
    """Environment overrides letting one command's sudo use ``password``."""
    sudo = sudo_path()
    if sudo is None:
        yield {}
        return
    directory = Path(tempfile.mkdtemp(prefix="harnesst-sudo-"))
    try:
        secret = directory / "password"
        _write_private(secret, f"{password}\n", 0o600)
        askpass = directory / "askpass"
        _write_private(
            askpass, f"#!/bin/sh\nexec cat {shlex.quote(str(secret))}\n", 0o700
        )
        bin_dir = directory / "bin"
        bin_dir.mkdir(mode=0o700)
        _write_private(bin_dir / "sudo", _SHIM.format(sudo=shlex.quote(sudo)), 0o700)
        yield {
            "SUDO_ASKPASS": str(askpass),
            "PATH": f"{bin_dir}{os.pathsep}{os.environ.get('PATH', '')}",
        }
    finally:
        shutil.rmtree(directory, ignore_errors=True)
