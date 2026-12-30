"""Run one shell command on this computer, for the Computer server.

The result comes back as soon as the command's own shell exits. Reading its
output through pipes would instead wait for everything it left in the
background: a server started with ``&`` keeps the pipes open, so the call
lasted until its timeout. The output goes to files here, which a background
process can keep writing to without holding anyone up.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import signal
import subprocess
import tempfile
from dataclasses import dataclass
from typing import IO


TIMEOUT_EXIT_CODE = 124
_KILL_GRACE_SECONDS = 5
_REAP_SECONDS = 0.5
_FIRST_POLL_SECONDS = 0.01
_MAX_POLL_SECONDS = 0.2


@dataclass(frozen=True)
class ShellResult:
    output: str
    exit_code: int
    truncated: bool = False
    # The shell exited but left processes running.
    background: bool = False


def _signal_group(process: subprocess.Popen[bytes], sig: int) -> bool:
    """Signal everything the command started; False when nothing is left."""
    try:
        os.killpg(process.pid, sig)
    except ProcessLookupError, PermissionError:
        return False
    return True


def _kill(process: subprocess.Popen[bytes]) -> None:
    if os.name == "nt":
        process.kill()
    else:
        _signal_group(process, signal.SIGKILL)


async def _wait(process: subprocess.Popen[bytes]) -> int:
    # Polled rather than waited for in a thread: a cancelled call stops
    # here, and long commands do not fill the shared thread pool.
    delay = _FIRST_POLL_SECONDS
    while (code := process.poll()) is None:
        await asyncio.sleep(delay)
        delay = min(delay * 2, _MAX_POLL_SECONDS)
    return code


def _read(stream: IO[bytes], limit: int) -> tuple[str, bool]:
    # The child shares this file's offset, so it is read by position on
    # POSIX: seeking would move where a background process writes next.
    if os.name == "nt":
        stream.seek(0)
        data = stream.read(limit + 1)
    else:
        data = os.pread(stream.fileno(), limit + 1, 0)
    return data[:limit].decode("utf-8", errors="replace"), len(data) > limit


def _combine(stdout: IO[bytes], stderr: IO[bytes], limit: int) -> tuple[str, bool]:
    out, out_cut = _read(stdout, limit)
    err, err_cut = _read(stderr, limit)
    parts = [out] if out else []
    if err.strip():
        parts.extend(f"[stderr] {line}" for line in err.strip().split("\n"))
    combined = "\n".join(parts).encode()
    return (
        combined[:limit].decode("utf-8", errors="ignore"),
        out_cut or err_cut or len(combined) > limit,
    )


async def run_shell(
    command: str,
    *,
    cwd: str,
    timeout_seconds: float,
    max_output_bytes: int,
    env: dict[str, str] | None = None,
) -> ShellResult:
    """Run ``command``; past ``timeout_seconds``, or when cancelled, it is
    killed with everything it started (on Windows, only its shell is)."""
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        process = subprocess.Popen(  # noqa: ASYNC220 — the user's own shell
            command,
            shell=True,
            stdin=subprocess.DEVNULL,
            stdout=stdout,
            stderr=stderr,
            env={**os.environ, **(env or {})},
            cwd=cwd,
            start_new_session=os.name != "nt",
        )
        try:
            async with asyncio.timeout(timeout_seconds):
                code = await _wait(process)
        except TimeoutError:
            _kill(process)
            try:
                async with asyncio.timeout(_KILL_GRACE_SECONDS):
                    await _wait(process)
            except TimeoutError:
                pass
            partial, truncated = _combine(stdout, stderr, max_output_bytes)
            message = (
                f"Error: Command timed out after {timeout_seconds:g} seconds and "
                "was stopped. It may be stuck or need a longer timeout_seconds."
            )
            if partial:
                message += f"\n\nOutput before the timeout:\n{partial}"
            return ShellResult(message, TIMEOUT_EXIT_CODE, truncated)
        except BaseException:
            # Cancelled: awaiting anything here could be cancelled again, and a
            # killed shell takes milliseconds to reap.
            _kill(process)
            with contextlib.suppress(subprocess.TimeoutExpired):
                process.wait(timeout=_REAP_SECONDS)
            raise
        output, truncated = _combine(stdout, stderr, max_output_bytes)
        return ShellResult(
            output,
            code,
            truncated,
            background=os.name != "nt" and _signal_group(process, 0),
        )
