import asyncio
import os
import sys
import time

import pytest

from app.desktop.shell import TIMEOUT_EXIT_CODE, run_shell


pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="POSIX shell")


async def run(command: str, tmp_path, *, seconds=10.0, limit=1_000, env=None):
    return await run_shell(
        command,
        cwd=str(tmp_path),
        timeout_seconds=seconds,
        max_output_bytes=limit,
        env=env,
    )


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


async def wait_gone(pid: int) -> bool:
    for _ in range(100):
        if not alive(pid):
            return True
        await asyncio.sleep(0.02)
    return False


async def test_combines_output_and_exit_code(tmp_path):
    result = await run(
        "echo $NAME; pwd; echo bad >&2; exit 3", tmp_path, env={"NAME": "x"}
    )
    assert result.exit_code == 3
    assert result.output.startswith("x\n")
    assert tmp_path.name in result.output
    assert "[stderr] bad" in result.output
    assert not result.background


async def test_returns_while_a_background_process_holds_the_output(tmp_path):
    started = time.monotonic()
    result = await run("(sleep 1; echo later > done) & echo $!", tmp_path)
    assert time.monotonic() - started < 0.8
    assert result.exit_code == 0
    assert result.background
    # It is left running, as asked.
    for _ in range(150):
        if (tmp_path / "done").exists():
            break
        await asyncio.sleep(0.02)
    assert (tmp_path / "done").exists()


async def test_timeout_stops_the_command_and_keeps_its_output(tmp_path):
    result = await run("sleep 30 & echo $!; wait", tmp_path, seconds=0.5)
    assert result.exit_code == TIMEOUT_EXIT_CODE
    assert "timed out after 0.5 seconds" in result.output
    assert await wait_gone(int(result.output.strip().split("\n")[-1]))


async def test_cancelling_stops_the_command(tmp_path):
    task = asyncio.create_task(run("echo $$ > pid; sleep 30", tmp_path))
    await asyncio.sleep(0.5)
    pid = int((tmp_path / "pid").read_text())
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await wait_gone(pid)


async def test_truncates_long_output(tmp_path):
    result = await run("yes | head -c 5000", tmp_path, limit=100)
    assert result.truncated
    assert len(result.output) == 100
