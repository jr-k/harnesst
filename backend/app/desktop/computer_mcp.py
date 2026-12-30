"""The computer the desktop app runs on, as an MCP server.

Built into every desktop agent (see `app/desktop/builtin_mcp.py`) and reached
in memory only: it is never mounted on an HTTP route, so nothing but this
process's own runtime can call it. Commands (`app.desktop.shell`) and file
operations (deepagents' `FilesystemBackend`) run with the desktop user's own
permissions.
"""

from __future__ import annotations

import os
import platform
from pathlib import Path
from typing import Annotated

from deepagents.backends import FilesystemBackend
from deepagents.backends.utils import format_content_with_line_numbers
from mcp.server.mcpserver import (
    AcceptedElicitation,
    ElicitationResult,
    MCPServer,
    Resolve,
)
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from app.desktop.elevation import (
    REDACTED,
    SudoAccess,
    SudoApproval,
    approved_password,
    resolve_sudo_access,
    saved_password,
    sudo_environment,
)
from app.desktop.shell import ShellResult, run_shell


COMMAND_TIMEOUT_SECONDS = 120
MAX_COMMAND_TIMEOUT_SECONDS = 1_800
MAX_OUTPUT_BYTES = 100_000
MAX_LISTED_ENTRIES = 500
SUDO_NEEDS_PASSWORD = "a terminal is required to read the password"
SUDO_NOT_APPROVED = (
    "[sudo was not approved for this command: write `sudo` in the command "
    "itself so the user is asked]"
)
SUDO_DENIED = (
    "The user denied administrator access, so the command did not run. Do not "
    "retry it with sudo unless they ask."
)

READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)
WRITES = ToolAnnotations(
    read_only_hint=False, destructive_hint=True, idempotent_hint=False
)


def _home() -> Path:
    return Path.home()


def _shell() -> str:
    if os.name == "nt":
        return os.environ.get("COMSPEC", "cmd.exe")
    return "/bin/sh"


def _instructions() -> str:
    return (
        f"Runs on the user's own computer ({platform.system()} "
        f"{platform.release()}, {platform.machine()}) as the user, with their "
        f"files and permissions. Home directory: {_home()}. Commands run "
        f"through {_shell()}, starting in the home directory unless a working "
        "directory is given. Prefer the file tools over shell commands to read, "
        "search and edit files. Nothing here is sandboxed: never delete or "
        "overwrite data, install software or change system settings unless the "
        "user asked for it. A command that runs `sudo` asks the user to approve "
        "administrator access and to give their password in their own card; "
        "never ask for that password in the conversation."
    )


computer_mcp = MCPServer(
    "Computer",
    description=(
        "Runs shell commands and reads, searches and edits files on the user's "
        "computer."
    ),
    instructions=_instructions(),
)


def _path(value: str) -> str:
    path = Path(os.path.expandvars(os.path.expanduser(value.strip() or ".")))
    if not path.is_absolute():
        path = _home() / path
    return str(path)


def _backend() -> FilesystemBackend:
    return FilesystemBackend(root_dir=str(_home()), virtual_mode=False)


def _working_directory(value: str | None) -> str:
    root = _path(value) if value else str(_home())
    if not Path(root).is_dir():
        raise ToolError(f"Not a directory: {root}")
    return root


async def _run(
    command: str,
    working_directory: str | None,
    timeout_seconds: int,
    env: dict[str, str] | None = None,
) -> ShellResult:
    root = _working_directory(working_directory)
    try:
        return await run_shell(
            command,
            cwd=root,
            timeout_seconds=timeout_seconds,
            max_output_bytes=MAX_OUTPUT_BYTES,
            env=env,
        )
    except (OSError, ValueError) as exc:
        raise ToolError(f"The command could not start: {exc}") from exc


@computer_mcp.tool(annotations=WRITES)
async def run_command(
    command: str,
    sudo: Annotated[ElicitationResult[SudoApproval], Resolve(resolve_sudo_access)],
    working_directory: str | None = None,
    timeout_seconds: int = COMMAND_TIMEOUT_SECONDS,
) -> str:
    """Run a shell command on the user's computer and return its combined
    stdout and stderr with the exit code.

    `working_directory` defaults to the home directory. Interactive programs
    never return: avoid them. Start a long-running server in the background
    with `&`, its output sent to a log file: the call returns at once and the
    server keeps running. Write `sudo` in the command itself when it needs
    administrator rights: the user is asked to approve it.
    """
    if not command.strip():
        raise ToolError("command is empty")
    if not isinstance(sudo, AcceptedElicitation):
        return SUDO_DENIED
    timeout = max(1, min(timeout_seconds, MAX_COMMAND_TIMEOUT_SECONDS))
    if isinstance(sudo.data, SudoApproval):
        password = await approved_password()
        if password is None:
            raise ToolError("No administrator password was given for this command.")
    elif sudo.data is SudoAccess.always:
        password = await saved_password()
    else:
        password = None
    if password is None:
        result = await _run(command, working_directory, timeout)
        output = result.output.rstrip() or "(no output)"
        if SUDO_NEEDS_PASSWORD in output:
            output += f"\n\n{SUDO_NOT_APPROVED}"
    else:
        with sudo_environment(password) as env:
            result = await _run(command, working_directory, timeout, env)
        output = result.output.rstrip().replace(password, REDACTED) or "(no output)"
    suffix = " (output truncated)" if result.truncated else ""
    if result.background:
        suffix += "; still running in the background"
    return f"{output}\n\n[exit code {result.exit_code}{suffix}]"


@computer_mcp.tool(annotations=READ_ONLY)
async def list_directory(path: str = "~") -> str:
    """List the files and folders directly inside a directory. Folders end
    with `/`. Relative paths start from the home directory."""
    result = await _backend().als(_path(path))
    if result.error:
        raise ToolError(result.error)
    entries = sorted(result.entries or [], key=lambda entry: entry["path"])
    if not entries:
        return "(empty directory)"
    lines = [
        entry["path"]
        if entry.get("is_dir")
        else f"{entry['path']} ({entry.get('size', 0)} bytes)"
        for entry in entries[:MAX_LISTED_ENTRIES]
    ]
    if len(entries) > MAX_LISTED_ENTRIES:
        lines.append(f"... {len(entries) - MAX_LISTED_ENTRIES} more entries")
    return "\n".join(lines)


@computer_mcp.tool(annotations=READ_ONLY)
async def read_file(path: str, offset: int = 0, limit: int = 2_000) -> str:
    """Read a text file with line numbers. `offset` is the 0-based first line
    and `limit` the number of lines; read large files page by page."""
    result = await _backend().aread(
        _path(path), offset=max(0, offset), limit=max(1, min(limit, 5_000))
    )
    if result.error:
        raise ToolError(result.error)
    data = result.file_data
    if data is None:
        return "(empty file)"
    if data["encoding"] != "utf-8":
        return "This is a binary file; inspect it with run_command instead."
    content = format_content_with_line_numbers(
        data["content"], start_line=result.start_line or 1
    )
    if result.total_lines and result.end_line and result.end_line < result.total_lines:
        content += (
            f"\n\n[lines {result.start_line}-{result.end_line} of "
            f"{result.total_lines}; continue with offset={result.next_offset}]"
        )
    return content or "(empty file)"


@computer_mcp.tool(annotations=WRITES)
async def write_file(path: str, content: str) -> str:
    """Create a file, or replace an existing file's content entirely. Missing
    parent folders are created."""
    target = _path(path)
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    result = await _backend().awrite(target, content)
    if result.error:
        raise ToolError(result.error)
    return f"Wrote {result.path or target}"


@computer_mcp.tool(annotations=WRITES)
async def edit_file(
    path: str, old_string: str, new_string: str, replace_all: bool = False
) -> str:
    """Replace `old_string` with `new_string` in a file. `old_string` must
    match exactly once unless `replace_all` is set."""
    result = await _backend().aedit(
        _path(path), old_string, new_string, replace_all=replace_all
    )
    if result.error:
        raise ToolError(result.error)
    return f"Edited {result.path}: {result.occurrences} replacement(s)"


@computer_mcp.tool(annotations=READ_ONLY)
async def find_files(pattern: str, path: str = "~") -> str:
    """Find files by glob pattern under a directory, e.g. `*.pdf` (any depth)
    or `src/**/*.ts`."""
    result = await _backend().aglob(pattern, _path(path))
    if result.error:
        raise ToolError(result.error)
    matches = [match["path"] for match in result.matches or []]
    if not matches:
        return "No files found"
    lines = matches[:MAX_LISTED_ENTRIES]
    if len(matches) > MAX_LISTED_ENTRIES or result.truncated:
        lines.append("... more matches; narrow the pattern or the directory")
    return "\n".join(lines)


@computer_mcp.tool(annotations=READ_ONLY)
async def search_files(text: str, path: str = "~", file_glob: str | None = None) -> str:
    """Search files under a directory for a literal text, optionally limited
    to file names matching `file_glob` (e.g. `*.md`). Returns `path:line:
    text` for each match."""
    result = await _backend().agrep(
        text, _path(path), file_glob, max_count=MAX_LISTED_ENTRIES
    )
    if result.error and not result.matches:
        raise ToolError(result.error)
    matches = result.matches or []
    if not matches:
        return "No matches"
    lines = [f"{m['path']}:{m['line']}: {m['text']}" for m in matches]
    if result.truncated:
        lines.append("... more matches; narrow the search")
    return "\n".join(lines)
