"""The built-in Code server: a coding agent's tools on one codebase.

Every run of a codebase conversation carries it (`app/codebases/runtime.py`),
reached in memory and never mounted on an HTTP route. Each session carries
its conversation as the `thread_id` claim; the run binds that conversation's
working copy (`hosts.bind_host`) for as long as it streams.

The tools follow a few rules, from the agent-computer interface literature
and the harnesses that work well:

- Exact primitives first: ripgrep-backed search, bounded reads with line
  numbers, strict edits. Every result is bounded and says when it is not
  complete and how to get the rest.
- Edits are preconditioned: a file's `revision` (from `read_file`) can be
  passed back to refuse writing over a change made since. A match is exact
  (or exact but for trailing whitespace) and unique, never fuzzy.
- Errors start with a category in brackets (`[NOT_FOUND]`,
  `[AMBIGUOUS_MATCH]`, `[STALE_REVISION]`...) and say what to do next.
- The first change of every run checkpoints the whole working tree, so the
  user can restore it, and so can the agent.
"""

from __future__ import annotations

import fnmatch
import hashlib
import json
import posixpath
import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Literal

from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from app.agents.models import ToolStatus
from app.codebases.hosts import (
    DEFAULT_EXCLUDES,
    TURN_CHECKPOINT_LABEL,
    CodeHost,
    CodeHostError,
    bound_host,
)
from app.codebases.patch import PatchError, apply_hunks, parse_patch
from app.codebases.pull_requests import (
    ForgeError,
    cache_key,
    create_pull_request,
    parse_repository,
)
from app.exceptions import SandboxUnavailableError
from app.redis_client import get_redis


THREAD_CLAIM = "thread_id"
MAX_READ_LINES = 2_000
MAX_READ_BYTES = 256_000
MAX_LINE_CHARS = 2_000
MAX_SEARCH_RESULTS = 200
MAX_LISTED_FILES = 1_000
COMMAND_TIMEOUT_SECONDS = 120
MAX_COMMAND_TIMEOUT_SECONDS = 1_800
RULE_FILES = ("AGENTS.md", "CLAUDE.md", ".cursorrules", "CONTRIBUTING.md")
MANIFESTS = (
    "package.json",
    "pnpm-workspace.yaml",
    "pyproject.toml",
    "requirements.txt",
    "Cargo.toml",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "Gemfile",
    "composer.json",
    "Makefile",
    "Dockerfile",
    "docker-compose.yml",
    ".github/workflows",
)

READS = ToolAnnotations(read_only_hint=True, open_world_hint=False)
EDITS = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, idempotent_hint=False
)
RUNS = ToolAnnotations(
    read_only_hint=False, destructive_hint=True, open_world_hint=True
)
PUBLISHES = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, open_world_hint=True
)

# Commands run arbitrary programs. On the user's own computer each one waits
# for approval unless they turned that off; edits never do, since the
# run's checkpoint can undo them.
COMMAND_TOOLS = frozenset({"run_command", "start_process", "restore_checkpoint"})
# What reaches the remote is seen by others and cannot be taken back by a
# checkpoint: always the user's call, in a sandbox too.
PUBLISH_TOOLS = frozenset({"git_push", "open_pull_request"})
_BRANCH = re.compile(r"^(?!-)(?!.*\.\.)(?!.*//)[A-Za-z0-9._/-]{1,200}(?<![./])$")


code_mcp = MCPServer(
    "Code",
    description=(
        "Reads, searches, edits and runs the code of the codebase this "
        "conversation works on."
    ),
    instructions=(
        "Work on the codebase with these tools; paths are relative to its "
        "root. Start with `overview` when you do not know the codebase yet, "
        "and follow the rules files it shows. Find code with `search_text` "
        "(exact text or a regex) and `list_files` (a glob), then read the "
        "relevant ranges with `read_file` before changing anything. Edit with "
        "`replace_text` (an exact, unique excerpt) or `apply_patch`, passing "
        "the `revision` `read_file` gave you. Create files with `write_file`. "
        "Verify your changes with the project's own commands (tests, type "
        "checks, linters) through `run_command`; use `start_process` for "
        "servers and watchers. Review `git_diff` before you finish. Never "
        "claim a check passed unless you ran it. Do not commit or push unless "
        "the user asks; when they do, `git_commit`, then `git_push` the "
        "conversation's branch and `open_pull_request`."
    ),
)


EditStyle = Literal["patch", "replace"]


def code_tool_statuses(
    *, approve_commands: bool, edit_style: EditStyle | None = None
) -> dict[str, ToolStatus]:
    """`edit_style` keeps only the edit format a model family is trained on:
    `apply_patch` for OpenAI's, exact replacement for Anthropic's."""
    hidden = {"patch": {"replace_text"}, "replace": {"apply_patch"}}.get(
        edit_style or "", set()
    )
    statuses: dict[str, ToolStatus] = {}
    for name in CODE_TOOL_NAMES:
        if name in hidden:
            statuses[name] = ToolStatus.disabled
        elif name in PUBLISH_TOOLS or (approve_commands and name in COMMAND_TOOLS):
            statuses[name] = ToolStatus.needs_approval
        else:
            statuses[name] = ToolStatus.always_allow
    return statuses


@contextmanager
def _errors() -> Iterator[None]:
    try:
        yield
    except CodeHostError as exc:
        raise ToolError(str(exc)) from exc
    except PatchError as exc:
        raise ToolError(f"[INVALID_ARGUMENTS] {exc}") from exc
    except SandboxUnavailableError as exc:
        # Retrying cannot help: the model should stop and say so.
        raise ToolError(f"[SANDBOX_DENIED] {exc}") from exc


async def _host() -> CodeHost:
    token = get_access_token()
    thread_id = (token.claims or {}).get(THREAD_CLAIM) if token else None
    host = bound_host(str(thread_id)) if thread_id else None
    if host is None:
        raise ToolError(
            "[UNAVAILABLE] The codebase is only reachable during a run of its conversation."
        )
    with _errors():
        await host.ensure_ready()
    return host


async def _mutating_host() -> CodeHost:
    host = await _host()
    with _errors():
        if host.turn_checkpoint is None:
            host.turn_checkpoint = await host.create_checkpoint(TURN_CHECKPOINT_LABEL)
    return host


def revision_of(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:12]


def _is_binary(data: bytes) -> bool:
    return b"\0" in data[:8_000]


def _text(data: bytes, path: str) -> str:
    if _is_binary(data):
        raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a binary file.")
    return data.decode("utf-8", errors="replace")


def _check_revision(path: str, data: bytes | None, expected: str | None) -> None:
    if expected is None:
        return
    current = revision_of(data) if data is not None else None
    if current != expected.strip():
        raise CodeHostError(
            "STALE_REVISION",
            f"{path} changed since you read it (revision {current or 'none'}, you "
            f"passed {expected}). Read it again before editing.",
        )


def _closest_lines(content: str, excerpt: str) -> str:
    """Where the first line of a failed excerpt nearly appears, as a hint."""
    first = next((line.strip() for line in excerpt.splitlines() if line.strip()), "")
    if not first:
        return ""
    hits = [
        f"{number}: {line.strip()[:200]}"
        for number, line in enumerate(content.splitlines(), start=1)
        if first[:40].lower() in line.lower()
    ][:5]
    return ("\nLines that look similar:\n" + "\n".join(hits)) if hits else ""


# -- reading -------------------------------------------------------------------


@code_mcp.tool(annotations=READS)
async def overview() -> str:
    """Summarize the codebase: its branch and uncommitted changes, its
    top-level layout, the manifests that tell its stack, and its rules files
    (AGENTS.md, CLAUDE.md...) in full. Call it first in a codebase you do not
    know."""
    host = await _host()
    with _errors():
        files, truncated = await host.list_files(20_000)
        branch = await host.branch()
        sections = [
            f"Root: {host.root}",
            f"Files: {len(files)}{'+' if truncated else ''}",
        ]
        if branch:
            status = await host.git("status", "--short", "--branch")
            sections.append(
                f"Branch: {branch}\nGit status:\n{status.output.strip()[:3_000] or '(clean)'}"
            )
        else:
            sections.append("Not a Git repository: rely on checkpoints to undo.")
        top: dict[str, int] = {}
        for name in files:
            head = name.split("/", 1)[0] + ("/" if "/" in name else "")
            top[head] = top.get(head, 0) + 1
        layout = [
            f"{name} ({count} files)" if name.endswith("/") else name
            for name, count in sorted(top.items(), key=lambda item: item[0])
        ][:120]
        sections.append("Top level:\n" + "\n".join(layout))
        manifests = [
            name
            for name in files
            if any(
                name == manifest
                or name.endswith("/" + manifest)
                or name.startswith(manifest + "/")
                for manifest in MANIFESTS
            )
            and name.count("/") <= 2
        ][:40]
        if manifests:
            sections.append("Manifests:\n" + "\n".join(manifests))
        rules = [
            name
            for name in files
            if posixpath.basename(name) in RULE_FILES and name.count("/") <= 1
        ] + [name for name in files if name.startswith(".cursor/rules/")][:20]
        for name in rules[:8]:
            data = await host.read_bytes(name)
            if data is None or _is_binary(data):
                continue
            text = data.decode("utf-8", errors="replace")
            clipped = text[:8_000] + ("\n[... truncated]" if len(text) > 8_000 else "")
            sections.append(f"--- {name} ---\n{clipped}")
    return "\n\n".join(sections)


@code_mcp.tool(annotations=READS)
async def list_files(
    glob: str | None = None, path: str = "", offset: int = 0, limit: int = 500
) -> str:
    """List the codebase's files (ignored ones excluded), optionally under
    `path` and matching `glob` (e.g. `**/*.py`, `src/**/test_*.ts`, `*.md`
    matches at any depth). Paginate with `offset`."""
    host = await _host()
    with _errors():
        prefix = host.relative(path)
        files, truncated = await host.list_files(100_000)
    if prefix:
        files = [
            name for name in files if name == prefix or name.startswith(prefix + "/")
        ]
    if glob:
        pattern = glob.strip().lstrip("./")
        loose = pattern.replace("**/", "")
        files = [
            name
            for name in files
            if fnmatch.fnmatchcase(name, pattern)
            or fnmatch.fnmatchcase(name, loose)
            or (
                "/" not in pattern
                and fnmatch.fnmatchcase(posixpath.basename(name), pattern)
            )
        ]
    limit = max(1, min(limit, MAX_LISTED_FILES))
    offset = max(0, offset)
    page = files[offset : offset + limit]
    if not page:
        return "No files match."
    lines = list(page)
    if offset + limit < len(files):
        lines.append(
            f"[{len(files)} files in all; continue with offset={offset + limit}]"
        )
    elif truncated:
        lines.append("[the listing is incomplete: narrow it with `path` or `glob`]")
    return "\n".join(lines)


def _smart_case(pattern: str, case_sensitive: bool | None) -> bool:
    if case_sensitive is not None:
        return case_sensitive
    return any(char.isupper() for char in pattern)


async def _ripgrep(
    host: CodeHost,
    pattern: str,
    *,
    regex: bool,
    case_sensitive: bool,
    path: str,
    glob: str | None,
    context_lines: int,
) -> tuple[list[dict], bool] | None:
    argv = [
        "rg",
        "--json",
        "--no-require-git",
        "--hidden",
        "--max-columns",
        "500",
        "--max-count",
        "50",
        "-g",
        "!.git",
        *[
            arg
            for exclude in DEFAULT_EXCLUDES
            for arg in ("-g", f"!{exclude.rstrip('/')}")
        ],
    ]
    if not regex:
        argv.append("--fixed-strings")
    argv.append("--case-sensitive" if case_sensitive else "--ignore-case")
    if context_lines:
        argv += ["--context", str(context_lines)]
    if glob:
        argv += ["-g", glob]
    argv += ["--regexp", pattern, "--", path or "."]
    result = await host.run(argv, timeout=60)
    if result.exit_code == 127:
        return None
    if result.exit_code == 2 and not result.output.lstrip().startswith("{"):
        raise CodeHostError("INVALID_ARGUMENTS", result.output.strip()[:800])
    entries: list[dict] = []
    for line in result.output.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        kind = event.get("type")
        if kind not in ("match", "context"):
            continue
        data = event["data"]
        text = (data.get("lines") or {}).get("text")
        file_path = (data.get("path") or {}).get("text")
        if text is None or file_path is None:
            continue
        submatches = data.get("submatches") or []
        entries.append(
            {
                "path": file_path.removeprefix("./"),
                "line": data.get("line_number"),
                "column": (submatches[0]["start"] + 1) if submatches else None,
                "text": text.rstrip("\n"),
                "match": kind == "match",
            }
        )
    return entries, result.truncated


async def _git_grep(
    host: CodeHost,
    pattern: str,
    *,
    regex: bool,
    case_sensitive: bool,
    path: str,
    glob: str | None,
    context_lines: int,
) -> tuple[list[dict], bool]:
    args = ["grep", "--untracked", "-n", "--column", "-I", "--full-name", "--no-color"]
    args.append("-E" if regex else "-F")
    if not case_sensitive:
        args.append("-i")
    if context_lines:
        args += ["-C", str(context_lines)]
    pathspec = []
    if glob:
        pathspec.append(f":(glob){posixpath.join(path, glob) if path else glob}")
        if "/" not in glob:
            pathspec.append(
                f":(glob){posixpath.join(path, '**', glob) if path else '**/' + glob}"
            )
    elif path:
        pathspec.append(path)
    index = host._scratch_index()
    try:
        result = await host.shadow_git(
            *args, "-e", pattern, "--", *pathspec, index=index
        )
    finally:
        await host._discard(index)
    if result.exit_code not in (0, 1):
        raise CodeHostError("INVALID_ARGUMENTS", result.output.strip()[:800])
    entries: list[dict] = []
    match_line = re.compile(r"^(.+?):(\d+):(\d+):(.*)$")
    context_line = re.compile(r"^(.+?)-(\d+)-(.*)$")
    for line in result.output.splitlines():
        if line == "--":
            continue
        if found := match_line.match(line):
            entries.append(
                {
                    "path": found[1],
                    "line": int(found[2]),
                    "column": int(found[3]),
                    "text": found[4],
                    "match": True,
                }
            )
        elif context_lines and (found := context_line.match(line)):
            entries.append(
                {
                    "path": found[1],
                    "line": int(found[2]),
                    "column": None,
                    "text": found[3],
                    "match": False,
                }
            )
    return entries, result.truncated


@code_mcp.tool(annotations=READS)
async def search_text(
    pattern: str,
    regex: bool = False,
    path: str = "",
    glob: str | None = None,
    case_sensitive: bool | None = None,
    context_lines: int = 0,
    limit: int = 100,
) -> str:
    """Search the codebase's files (ignored ones excluded) for text. By default
    `pattern` is literal; set `regex` for a regular expression (Rust/ERE
    syntax). Case-insensitive unless the pattern has an uppercase letter or
    `case_sensitive` says otherwise. Narrow with `path` (a folder or file)
    and `glob` (e.g. `*.ts`). Returns `path:line:column: text`, grouped by
    file, with `context_lines` around each match."""
    if not pattern:
        raise ToolError("[INVALID_ARGUMENTS] pattern is empty")
    host = await _host()
    sensitive = _smart_case(pattern, case_sensitive)
    context = max(0, min(context_lines, 10))
    with _errors():
        relative = host.relative(path)
        found = None
        if host.has_ripgrep is not False:
            found = await _ripgrep(
                host,
                pattern,
                regex=regex,
                case_sensitive=sensitive,
                path=relative,
                glob=glob,
                context_lines=context,
            )
        if found is None:
            found = await _git_grep(
                host,
                pattern,
                regex=regex,
                case_sensitive=sensitive,
                path=relative,
                glob=glob,
                context_lines=context,
            )
    entries, truncated = found
    limit = max(1, min(limit, MAX_SEARCH_RESULTS))
    lines: list[str] = []
    matches = 0
    files: set[str] = set()
    current = None
    for entry in entries:
        if entry["match"]:
            if matches >= limit:
                truncated = True
                break
            matches += 1
            files.add(entry["path"])
        if entry["path"] != current:
            current = entry["path"]
            lines.append(f"\n{current}")
        text = entry["text"][:MAX_LINE_CHARS]
        if entry["match"]:
            column = f":{entry['column']}" if entry["column"] else ""
            lines.append(f"  {entry['line']}{column}: {text}")
        else:
            lines.append(f"  {entry['line']}- {text}")
    if not matches:
        return "No matches."
    summary = f"{matches} matches in {len(files)} files"
    if truncated:
        summary += (
            " (more exist: narrow the search with `path`, `glob` or a stricter pattern)"
        )
    return summary + "\n" + "\n".join(lines).strip("\n")


@code_mcp.tool(annotations=READS)
async def read_file(path: str, start_line: int = 1, end_line: int | None = None) -> str:
    """Read a text file with line numbers, from `start_line` to `end_line`
    (1-based, inclusive). At most 2000 lines per call: read a large file in
    ranges. The header gives the file's `revision`, to pass to edits."""
    host = await _host()
    with _errors():
        relative = host.relative(path)
        if await host.is_dir(relative):
            raise CodeHostError(
                "INVALID_ARGUMENTS", f"{path} is a folder: use list_files."
            )
        data = await host.read_bytes(relative)
        if data is None:
            raise CodeHostError("NOT_FOUND", f"{path} does not exist.")
        text = _text(data, path)
    lines = text.splitlines()
    total = len(lines)
    start = max(1, start_line)
    end = min(total, end_line if end_line is not None else start + MAX_READ_LINES - 1)
    end = min(end, start + MAX_READ_LINES - 1)
    body: list[str] = []
    size = 0
    for number in range(start, end + 1):
        line = lines[number - 1]
        if len(line) > MAX_LINE_CHARS:
            line = line[:MAX_LINE_CHARS] + " [... line truncated]"
        size += len(line)
        if size > MAX_READ_BYTES:
            end = number - 1
            break
        body.append(f"{number:>6}|{line}")
    header = f"{relative} (revision {revision_of(data)}, {total} lines"
    if total == 0:
        return header + ", empty file)"
    if start > total:
        return header + f"): start_line {start} is past the end."
    header += f", showing {start}-{end})"
    footer = f"\n[continue with start_line={end + 1}]" if end < total else ""
    return header + "\n" + "\n".join(body) + footer


# -- editing -------------------------------------------------------------------


@code_mcp.tool(annotations=EDITS)
async def replace_text(
    path: str,
    old_text: str,
    new_text: str,
    expected_revision: str | None = None,
    replace_all: bool = False,
) -> str:
    """Replace an exact excerpt of a file. `old_text` must appear exactly once
    (include enough surrounding lines to make it unique), unless
    `replace_all`. Pass the `revision` from `read_file` as
    `expected_revision` to refuse editing a file that changed since. Line
    endings follow the file's own."""
    if old_text == new_text:
        raise ToolError("[INVALID_ARGUMENTS] old_text and new_text are the same.")
    if not old_text:
        raise ToolError(
            "[INVALID_ARGUMENTS] old_text is empty: use write_file to create a file."
        )
    host = await _mutating_host()
    with _errors():
        relative = host.relative(path, for_write=True)
        data = await host.read_bytes(relative)
        if data is None:
            raise CodeHostError("NOT_FOUND", f"{path} does not exist.")
        _check_revision(path, data, expected_revision)
        content = _text(data, path)
        if "\r\n" in content:
            old_text = old_text.replace("\r\n", "\n").replace("\n", "\r\n")
            new_text = new_text.replace("\r\n", "\n").replace("\n", "\r\n")
        count = content.count(old_text)
        if count == 0:
            stripped = [line.rstrip() for line in content.splitlines()]
            wanted = [line.rstrip() for line in old_text.splitlines()]
            raise CodeHostError(
                "NOT_FOUND",
                f"old_text is not in {path}"
                + (
                    " (it only differs by whitespace: copy it exactly from read_file)"
                    if wanted and _contains(stripped, wanted)
                    else ""
                )
                + "."
                + _closest_lines(content, old_text),
            )
        if count > 1 and not replace_all:
            raise CodeHostError(
                "AMBIGUOUS_MATCH",
                f"old_text appears {count} times in {path}. Add surrounding lines to "
                "make it unique, or set replace_all.",
            )
        updated = (
            content.replace(old_text, new_text)
            if replace_all
            else content.replace(old_text, new_text, 1)
        )
        encoded = updated.encode("utf-8")
        await host.write_bytes(relative, encoded)
    first_line = content[: content.find(old_text)].count("\n") + 1
    return (
        f"Edited {relative}: {count if replace_all else 1} replacement(s) from line "
        f"{first_line}. New revision {revision_of(encoded)}."
    )


def _contains(lines: list[str], needle: list[str]) -> bool:
    return any(
        lines[i : i + len(needle)] == needle
        for i in range(len(lines) - len(needle) + 1)
    )


@code_mcp.tool(annotations=EDITS)
async def apply_patch(patch: str) -> str:
    """Apply a patch in this format, which can add, update, move and delete
    several files at once:

    *** Begin Patch
    *** Update File: src/app.py
    @@ def handler():
     context line
    -removed line
    +added line
    *** Add File: src/new.py
    +content
    *** Delete File: src/old.py
    *** End Patch

    Each hunk lists unchanged context (leading space), removed (`-`) and
    added (`+`) lines; an optional `@@` line names a nearby line to anchor
    it. Context must match the file exactly. Nothing is written unless
    every hunk applies."""
    host = await _mutating_host()
    with _errors():
        changes = parse_patch(patch)
        planned: list[tuple[str, str, bytes | None]] = []
        summary: list[str] = []
        for change in changes:
            relative = host.relative(change.path, for_write=True)
            current = await host.read_bytes(relative)
            if change.kind == "add":
                if current is not None:
                    raise CodeHostError(
                        "CONFLICT", f"{change.path} already exists: update it instead."
                    )
                planned.append(("write", relative, (change.content or "").encode()))
                summary.append(f"added {relative}")
            elif change.kind == "delete":
                if current is None:
                    raise CodeHostError("NOT_FOUND", f"{change.path} does not exist.")
                planned.append(("delete", relative, None))
                summary.append(f"deleted {relative}")
            else:
                if current is None:
                    raise CodeHostError("NOT_FOUND", f"{change.path} does not exist.")
                updated = apply_hunks(
                    _text(current, change.path), change.hunks, relative
                )
                target = (
                    host.relative(change.move_to, for_write=True)
                    if change.move_to
                    else relative
                )
                if change.move_to and await host.read_bytes(target) is not None:
                    raise CodeHostError("CONFLICT", f"{change.move_to} already exists.")
                planned.append(("write", target, updated.encode("utf-8")))
                if target != relative:
                    planned.append(("delete", relative, None))
                    summary.append(f"moved {relative} to {target}")
                else:
                    summary.append(f"updated {relative} ({len(change.hunks)} hunks)")
        for action, relative, data in planned:
            if action == "write" and data is not None:
                await host.write_bytes(relative, data)
            else:
                await host.delete_file(relative)
    return "Applied: " + "; ".join(summary) + "."


@code_mcp.tool(annotations=EDITS)
async def write_file(
    path: str, content: str, expected_revision: str | None = None
) -> str:
    """Create a file, or replace a whole file. Replacing an existing file
    requires its current `expected_revision` (from `read_file`): prefer
    `replace_text` or `apply_patch` for changes to existing files."""
    host = await _mutating_host()
    with _errors():
        relative = host.relative(path, for_write=True)
        if await host.is_dir(relative):
            raise CodeHostError("INVALID_ARGUMENTS", f"{path} is a folder.")
        current = await host.read_bytes(relative)
        if current is not None and expected_revision is None:
            raise CodeHostError(
                "CONFLICT",
                f"{path} already exists. Pass its expected_revision to replace it, or "
                "edit it with replace_text.",
            )
        _check_revision(path, current, expected_revision)
        encoded = content.encode("utf-8")
        await host.write_bytes(relative, encoded)
    verb = "Replaced" if current is not None else "Created"
    return f"{verb} {relative} ({content.count(chr(10)) + 1} lines, revision {revision_of(encoded)})."


@code_mcp.tool(annotations=EDITS)
async def move_file(source: str, destination: str) -> str:
    """Move or rename a file. Refuses to overwrite an existing destination."""
    host = await _mutating_host()
    with _errors():
        await host.move_file(source, destination)
    return f"Moved {host.relative(source)} to {host.relative(destination)}."


@code_mcp.tool(annotations=EDITS)
async def delete_file(path: str, expected_revision: str | None = None) -> str:
    """Delete a file. The run's checkpoint keeps a copy."""
    host = await _mutating_host()
    with _errors():
        relative = host.relative(path, for_write=True)
        if expected_revision is not None:
            _check_revision(path, await host.read_bytes(relative), expected_revision)
        if not await host.delete_file(relative):
            raise CodeHostError("NOT_FOUND", f"{path} does not exist.")
    return f"Deleted {relative}."


# -- running -------------------------------------------------------------------


@code_mcp.tool(annotations=RUNS)
async def run_command(
    command: str,
    working_directory: str = "",
    timeout_seconds: int = COMMAND_TIMEOUT_SECONDS,
) -> str:
    """Run a shell command in the codebase (or in `working_directory`,
    relative to its root) and return its output and exit code. Use it for
    tests, type checks, linters, builds and Git commands without a tool of
    their own. Servers, watchers and anything that does not exit belong in
    `start_process`."""
    if not command.strip():
        raise ToolError("[INVALID_ARGUMENTS] command is empty")
    host = await _mutating_host()
    timeout = max(1, min(timeout_seconds, MAX_COMMAND_TIMEOUT_SECONDS))
    with _errors():
        result = await host.shell(
            command, cwd=host.relative(working_directory), timeout=timeout
        )
    output = result.output.rstrip() or "(no output)"
    if result.timed_out:
        return (
            f"{output}\n\n[TIMEOUT after {timeout}s: the command was stopped. Use "
            "start_process for long-running commands.]"
        )
    status = (
        f"exit code {result.exit_code}"
        if result.exit_code is not None
        else "exit code unknown"
    )
    suffix = ", output truncated to the first 60 KB" if result.truncated else ""
    return f"{output}\n\n[{status}{suffix}]"


@code_mcp.tool(annotations=RUNS)
async def start_process(command: str, working_directory: str = "") -> str:
    """Start a long-running command (dev server, watcher, slow test suite) in
    the background and return its process ID. Read its output with
    `process_output` and end it with `stop_process`."""
    if not command.strip():
        raise ToolError("[INVALID_ARGUMENTS] command is empty")
    host = await _mutating_host()
    with _errors():
        process_id = await host.start_process(
            command, cwd=host.relative(working_directory)
        )
    return f"Started process {process_id}. Read its output with process_output."


@code_mcp.tool(annotations=READS)
async def process_output(process_id: str, tail_bytes: int = 8_000) -> str:
    """The last output of a background process, and whether it still runs."""
    host = await _host()
    with _errors():
        status = await host.process_status(
            process_id, tail_bytes=max(200, min(tail_bytes, 60_000))
        )
    state = "running" if status.running else f"exited with code {status.exit_code}"
    return f"[process {process_id}: {state}]\n{status.output or '(no output yet)'}"


@code_mcp.tool(annotations=EDITS)
async def stop_process(process_id: str) -> str:
    """Stop a background process and its children."""
    host = await _host()
    with _errors():
        status = await host.stop_process(process_id)
    return f"[process {process_id} stopped]\n{status.output[-4_000:]}"


# -- git -----------------------------------------------------------------------


async def _git_or_refuse(host: CodeHost) -> None:
    if not await host.is_git_repo():
        raise CodeHostError(
            "UNAVAILABLE", "This codebase is not a Git repository. Use the checkpoints."
        )


def _git_output(result, empty: str) -> str:
    if not result.ok:
        raise CodeHostError("INVALID_ARGUMENTS", result.output.strip()[:1_500])
    output = result.output.strip() or empty
    return output + ("\n[output truncated]" if result.truncated else "")


@code_mcp.tool(annotations=READS)
async def git_status() -> str:
    """The branch and the uncommitted changes (`git status --short`)."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        return _git_output(await host.git("status", "--short", "--branch"), "(clean)")


@code_mcp.tool(annotations=READS)
async def git_diff(
    path: str | None = None, staged: bool = False, revision: str | None = None
) -> str:
    """The uncommitted changes as a unified diff, or the staged ones, or the
    changes since `revision` (a commit, branch or tag). Untracked files do not
    appear: `git_status` lists them."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        args = ["diff", "--no-color", "--no-ext-diff"]
        if staged:
            args.append("--staged")
        if revision:
            if revision.startswith("-"):
                raise CodeHostError(
                    "INVALID_ARGUMENTS", "revision cannot start with '-'"
                )
            args.append(revision)
        args.append("--")
        if path:
            args.append(host.relative(path))
        return _git_output(await host.git(*args), "(no changes)")


@code_mcp.tool(annotations=READS)
async def git_log(path: str | None = None, limit: int = 20) -> str:
    """Recent commits, optionally only those touching `path`."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        args = [
            "log",
            f"-n{max(1, min(limit, 100))}",
            "--date=short",
            "--format=%h %ad %an: %s",
            "--",
        ]
        if path:
            args.append(host.relative(path))
        return _git_output(await host.git(*args), "(no commits)")


@code_mcp.tool(annotations=READS)
async def git_show(revision: str, path: str | None = None) -> str:
    """A commit's message and diff, or a file as it was at `revision`."""
    if revision.startswith("-"):
        raise ToolError("[INVALID_ARGUMENTS] revision cannot start with '-'")
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        if path:
            return _git_output(
                await host.git("show", f"{revision}:{host.relative(path)}"),
                "(empty file)",
            )
        return _git_output(
            await host.git("show", "--stat", "--patch", "--no-color", revision), ""
        )


@code_mcp.tool(annotations=READS)
async def git_blame(path: str, start_line: int = 1, end_line: int | None = None) -> str:
    """Who last changed each line of a range, and in which commit."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        start = max(1, start_line)
        end = end_line if end_line is not None else start + 99
        return _git_output(
            await host.git(
                "blame",
                "--date=short",
                "-L",
                f"{start},{max(start, end)}",
                "--",
                host.relative(path),
            ),
            "",
        )


# -- checkpoints ---------------------------------------------------------------


@code_mcp.tool(annotations=READS)
async def list_checkpoints() -> str:
    """The checkpoints of this conversation, oldest first. The first change
    of every run creates one; `create_checkpoint` adds others."""
    host = await _host()
    with _errors():
        checkpoints = await host.list_checkpoints()
    if not checkpoints:
        return "No checkpoints yet."
    return "\n".join(
        f"{checkpoint.id}  {checkpoint.created_at:%Y-%m-%d %H:%M:%S} UTC  {checkpoint.label}"
        for checkpoint in checkpoints
    )


@code_mcp.tool(annotations=EDITS)
async def create_checkpoint(label: str) -> str:
    """Save the whole working tree as a checkpoint you can restore later,
    e.g. before a risky refactor."""
    host = await _host()
    with _errors():
        checkpoint = await host.create_checkpoint(label.strip()[:200] or "Checkpoint")
    return f"Checkpoint {checkpoint.id} created."


@code_mcp.tool(annotations=RUNS)
async def restore_checkpoint(checkpoint_id: str) -> str:
    """Put every file back as it was at a checkpoint, discarding the changes
    made since. The current state is checkpointed first."""
    host = await _host()
    with _errors():
        backup = await host.restore_checkpoint(checkpoint_id.strip())
    return f"Restored checkpoint {checkpoint_id}. The previous state is checkpoint {backup.id}."


@code_mcp.tool(annotations=EDITS)
async def git_commit(message: str, paths: list[str] | None = None) -> str:
    """Commit on the current branch: the given files or folders, or every
    change (new files included) when `paths` is omitted. Only when the user
    asked for a commit."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        if not message.strip():
            raise CodeHostError("INVALID_ARGUMENTS", "Give a commit message.")
        if paths:
            added = await host.git(
                "add", "--", *[host.relative(p) or "." for p in paths]
            )
        else:
            added = await host.git("add", "-A")
        if not added.ok:
            raise CodeHostError("INVALID_ARGUMENTS", added.output.strip()[:1_500])
        committed = await host.git("commit", "--quiet", "-m", message.strip())
        if not committed.ok:
            if (
                "nothing to commit" in committed.output
                or "no changes added" in committed.output
            ):
                raise CodeHostError(
                    "CONFLICT", "Nothing to commit: the files are unchanged."
                )
            raise CodeHostError("INVALID_ARGUMENTS", committed.output.strip()[:1_500])
        head = await host.git("log", "-1", "--format=%h %s")
        return f"Committed {head.output.strip()} on {await host.branch()}."


@code_mcp.tool(annotations=PUBLISHES)
async def git_push(branch: str | None = None) -> str:
    """Push the current commit to `branch` on the remote (the current branch
    by default). Never forced, never to the repository's default branch: to
    land changes there, push a branch and `open_pull_request`."""
    host = await _host()
    with _errors():
        await _git_or_refuse(host)
        target = (branch or await host.branch() or "").strip()
        if target == "HEAD" or not _BRANCH.match(target):
            raise CodeHostError(
                "INVALID_ARGUMENTS",
                f"{target or 'The branch'} is not a valid branch name.",
            )
        if target == await host.default_branch():
            raise CodeHostError(
                "PERMISSION_DENIED",
                f"{target} is the repository's default branch. Push another branch "
                "and open a pull request.",
            )
        pushed = await host.push(target)
        if not pushed.ok:
            raise CodeHostError(
                "UNAVAILABLE", f"git push failed: {pushed.output.strip()[-1_500:]}"
            )
        head = await host.git("rev-parse", "--short", "HEAD")
        return (
            f"Pushed {head.output.strip()} to {target}. "
            "Open a pull request with `open_pull_request` if the user wants one."
        )


@code_mcp.tool(annotations=PUBLISHES)
async def open_pull_request(
    title: str,
    body: str = "",
    base: str | None = None,
    branch: str | None = None,
    draft: bool = False,
) -> str:
    """Open a pull request (a merge request on GitLab) from `branch` (the
    current branch by default, pushed first with `git_push`) into `base` (the
    repository's default branch by default). Write the body in Markdown:
    what changed, why, and how it was checked."""
    host = await _host()
    source = host.git_source
    repository = parse_repository(source.url) if source else None
    if source is None or repository is None:
        raise ToolError(
            "[UNAVAILABLE] Pull requests can be opened for GitHub and GitLab "
            "codebases only."
        )
    if not source.token:
        raise ToolError(
            "[UNAVAILABLE] This codebase has no access token. The user can add one "
            "in the codebase's settings to open pull requests."
        )
    with _errors():
        head = (branch or await host.branch() or "").strip()
        target = (base or await host.default_branch() or "").strip()
    if not head or not target:
        raise ToolError("[INVALID_ARGUMENTS] Pass `branch` and `base`.")
    if not title.strip():
        raise ToolError("[INVALID_ARGUMENTS] Give the pull request a title.")
    try:
        pull = await create_pull_request(
            repository,
            source.token,
            head=head,
            base=target,
            title=title.strip(),
            body=body,
            draft=draft,
        )
    except ForgeError as exc:
        raise ToolError(
            f"[CONFLICT] The forge refused the pull request: {exc}. If the branch "
            "is not on the remote yet, `git_push` it first."
        ) from exc
    except Exception as exc:
        raise ToolError(f"[UNAVAILABLE] Could not reach the forge: {exc}") from exc
    token = get_access_token()
    claims = (token.claims or {}) if token else {}
    if claims.get("workspace_id") and claims.get(THREAD_CLAIM):
        await get_redis().delete(
            cache_key(claims["workspace_id"], str(claims[THREAD_CLAIM]))
        )
    return f"Opened pull request #{pull.number} ({head} into {target}): {pull.url}"


CODE_TOOL_NAMES = (
    "overview",
    "list_files",
    "search_text",
    "read_file",
    "replace_text",
    "apply_patch",
    "write_file",
    "move_file",
    "delete_file",
    "run_command",
    "start_process",
    "process_output",
    "stop_process",
    "git_status",
    "git_diff",
    "git_log",
    "git_show",
    "git_blame",
    "list_checkpoints",
    "create_checkpoint",
    "restore_checkpoint",
    "git_commit",
    "git_push",
    "open_pull_request",
)
