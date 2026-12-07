"""What code mode puts on a sandbox's disk, and the prompt that tells the
model about it.

    /tmp/harnesst-tools/harnesst_tools.py   the client (CLI and Python module)
    /tmp/harnesst-tools/manifest.json       the run's tools and their schemas
    /tmp/harnesst-tools/bin/harnesst-tools  list / search / help / call
    /tmp/harnesst-tools/bin/<tool>          one program per tool
    /tmp/harnesst-tools/session.json        this run's endpoint and token
"""

import json
import shlex
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from deepagents.backends.sandbox import BaseSandbox

from skillkit.digest import bundle_digest


# ``/tmp`` for the reason skills live there: writable without root in every
# sandbox image.
CODE_MODE_ROOT = "/tmp/harnesst-tools"  # nosec B108 - deliberate, see above
BIN_DIR = f"{CODE_MODE_ROOT}/bin"
CLIENT_PATH = f"{CODE_MODE_ROOT}/harnesst_tools.py"
MANIFEST_PATH = f"{CODE_MODE_ROOT}/manifest.json"
SESSION_PATH = f"{CODE_MODE_ROOT}/session.json"
DIGEST_MARKER = f"{CODE_MODE_ROOT}/.harnesst-digest"

_CLIENT_SOURCE = (Path(__file__).parent / "client" / "harnesst_tools.py").read_bytes()

CODE_MODE_PROMPT = f"""## Code mode

Your MCP tools that need no approval are also programs in your sandbox. Use \
them from scripts to chain calls, loop over items and process large results \
in code, so that only what you print comes back into this conversation.

- `{BIN_DIR}/harnesst-tools list` lists them, `search <words>` finds them and \
`help <tool>` prints a tool's description and input schema. Tool names are \
the ones you know as tools.
- `{BIN_DIR}/<tool> --field value` calls a tool. String fields take their \
text as is; numbers, booleans, arrays and objects are JSON \
(`--ids '[1,2]'`). The whole input can also be one JSON object. It prints \
the tool's JSON result, or the text it returned, and exits 1 on error.
- In Python: `sys.path.insert(0, "{CODE_MODE_ROOT}")`, then \
`from harnesst_tools import ToolError, call` and \
`call("<tool>", field=value)` returns the parsed result or raises \
`ToolError`. `call` is thread-safe, so independent calls can run in parallel.

Prefer code mode when a task takes many calls or the results are large: do \
the work in one script and print only what you need. Use a direct tool call \
for a single small lookup, and for any tool that needs approval, which code \
mode does not offer. Code mode works only during this turn; a call that times \
out may still have taken effect."""


def _program(*arguments: str) -> bytes:
    command = " ".join(shlex.quote(argument) for argument in arguments)
    return (
        f'#!/bin/sh\nexec python3 {shlex.quote(CLIENT_PATH)} {command} "$@"\n'.encode()
    )


def sandbox_files(manifest: Sequence[dict[str, Any]]) -> dict[str, bytes]:
    """Every code mode file but the session, keyed by absolute path."""
    files = {
        CLIENT_PATH: _CLIENT_SOURCE,
        MANIFEST_PATH: json.dumps(
            {"tools": list(manifest)}, ensure_ascii=False, indent=1
        ).encode(),
        f"{BIN_DIR}/harnesst-tools": f'#!/bin/sh\nexec python3 {shlex.quote(CLIENT_PATH)} "$@"\n'.encode(),
    }
    for entry in manifest:
        files[f"{BIN_DIR}/{entry['name']}"] = _program("call", entry["name"])
    return files


def upload_code_mode(
    backend: BaseSandbox, files: dict[str, bytes], session: bytes
) -> None:
    """Put code mode on the sandbox disk for this run.

    The tools rarely change between runs of a thread, so the programs are
    rewritten only when their digest differs from the marker (the pattern of
    `upload_skills`); the session changes every run and is always written.
    The marker is written last, once every program is there and executable.
    Any failure raises: the prompt promises these programs.
    """
    # `backend` is a sandbox and `execute` runs a shell command (see
    # `upload_skills` for why semgrep needs telling). Every interpolation is a
    # module constant or passed through `shlex.quote`.
    root = shlex.quote(CODE_MODE_ROOT)
    digest = bundle_digest(files)
    current = backend.execute(
        f"cat {shlex.quote(DIGEST_MARKER)} 2>/dev/null"
    )  # nosemgrep
    changed = not (current.exit_code == 0 and current.output.strip() == digest)
    if changed:
        created = backend.execute(  # nosemgrep
            f"rm -rf {root} && mkdir -p {shlex.quote(BIN_DIR)}"
        )
        if created.exit_code != 0:
            raise RuntimeError(
                f"Failed to create the code mode directory in the sandbox: {created.output[:2000]}"
            )
        _upload_or_raise(backend, list(files.items()), "the code mode programs")
    _upload_or_raise(backend, [(SESSION_PATH, session)], "the code mode session")
    modes = f"chmod 600 {shlex.quote(SESSION_PATH)}"
    if changed:
        modes += f" && chmod 755 {shlex.quote(BIN_DIR)}/*"
    chmod = backend.execute(modes)  # nosemgrep
    if chmod.exit_code != 0:
        raise RuntimeError(
            f"Failed to set code mode file modes in the sandbox: {chmod.output[:2000]}"
        )
    if changed:
        _upload_or_raise(
            backend, [(DIGEST_MARKER, digest.encode())], "the code mode digest marker"
        )


def _upload_or_raise(
    backend: BaseSandbox, uploads: list[tuple[str, bytes]], what: str
) -> None:
    results = backend.upload_files(uploads)
    failed = [result.path for result in results if result.error]
    if failed or len(results) != len(uploads):
        raise RuntimeError(
            f"Failed to upload {what} to the sandbox: "
            + (", ".join(failed) or "incomplete upload")
        )
