"""The desktop app's backend process: `python -m app.desktop.serve --port N`.

Migrates, then serves on loopback until the desktop shell closes this
process's stdin. Closing stdin is the stop signal on every platform, including
Windows where there is no SIGTERM to trigger uvicorn's graceful shutdown, and it
also fires when the shell crashes, so the backend never outlives it. The
graceful path matters: the lifespan shutdown writes the final Redis snapshot.
"""

import argparse
import sys
import threading

import uvicorn
from alembic.config import Config

from alembic import command
from app.settings import BACKEND_DIR


def _migrate() -> None:
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")


def _loop() -> str:
    # uvicorn defaults to the ProactorEventLoop on Windows, which psycopg's
    # async mode refuses. Commands run by the Computer server use blocking
    # `subprocess` in a thread, so the selector loop's lack of asyncio
    # subprocess support on Windows does not matter.
    if sys.platform == "win32":
        return "asyncio:SelectorEventLoop"
    return "auto"


def _stop_when_stdin_closes(server: uvicorn.Server) -> None:
    def wait() -> None:
        sys.stdin.read()
        server.should_exit = True

    threading.Thread(target=wait, name="desktop-stdin-watch", daemon=True).start()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()

    _migrate()
    server = uvicorn.Server(
        uvicorn.Config(
            "app.main:app",
            host="127.0.0.1",
            port=args.port,
            loop=_loop(),
            timeout_graceful_shutdown=5,
        )
    )
    _stop_when_stdin_closes(server)
    server.run()


if __name__ == "__main__":
    main()
