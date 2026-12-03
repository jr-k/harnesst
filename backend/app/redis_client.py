"""The app-wide async Redis client.

A single shared connection pool, built from `app_settings`, used by the durable
run runtime (and anything else that needs Redis outside an HTTP request, where
`request.app.state` isn't available). Created lazily so importing this module
doesn't open a connection at import time; closed once in the FastAPI lifespan.

With `redis_mode = "memory"` the client talks to an in-process fakeredis server
instead; `get_raw_redis` exposes the same server without response decoding, for
the binary `DUMP` payloads `app.redis_snapshot` persists.
"""

from typing import TYPE_CHECKING, Any

from redis.asyncio import Redis

from app.settings import app_settings


if TYPE_CHECKING:
    from fakeredis import FakeServer


_redis: Redis | None = None
_memory_server: FakeServer | None = None


def _memory_connection_class() -> type:
    """fakeredis's connection, closed when a read is interrupted, as redis-py's is.

    fakeredis overrides `read_response` without that close: a blocking XREAD
    cancelled mid-wait (an SSE stream whose client went away) leaves the
    connection in the pool with the read still pending, and its late answer is
    read by the next command on it. Every reply after that is shifted by one,
    until the process restarts.
    """
    from fakeredis.aioredis import FakeAsyncRedisConnection
    from redis.exceptions import ResponseError

    class MemoryConnection(FakeAsyncRedisConnection):
        async def read_response(self, *args: Any, **kwargs: Any) -> Any:
            try:
                return await super().read_response(*args, **kwargs)
            except ResponseError:
                raise
            except BaseException:
                if kwargs.get("disconnect_on_error", True):
                    await self.disconnect(nowait=True)
                raise

    return MemoryConnection


def _get_memory_server() -> FakeServer:
    global _memory_server
    if _memory_server is None:
        # Imported lazily: fakeredis ships with the `desktop` extra only.
        from fakeredis import FakeServer

        _memory_server = FakeServer()
    return _memory_server


def _build_client(*, decode_responses: bool) -> Redis:
    if app_settings.redis_mode == "memory":
        from fakeredis import FakeAsyncRedis

        return FakeAsyncRedis(
            server=_get_memory_server(),
            decode_responses=decode_responses,
            connection_class=_memory_connection_class(),
        )
    return Redis(
        host=app_settings.redis_host,
        port=app_settings.redis_port,
        db=app_settings.redis_db,
        password=app_settings.redis_password,
        decode_responses=decode_responses,
    )


def get_redis() -> Redis:
    """Return the shared async Redis client, creating it on first use."""
    global _redis
    if _redis is None:
        _redis = _build_client(decode_responses=True)
    return _redis


def get_raw_redis() -> Redis:
    """A new client on the same Redis that returns bytes. The caller closes it."""
    return _build_client(decode_responses=False)


async def close_redis() -> None:
    """Close the shared client. Called once on app shutdown."""
    global _redis
    if _redis is not None:
        await _redis.aclose()
        _redis = None
