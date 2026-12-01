"""Disk persistence for the in-memory Redis (`redis_mode = "memory"`).

Redis is the source of truth for MCP OAuth tokens, client registrations and
disconnect markers, none of which expire. A real server persists them; the
in-process one would lose them on every restart and force the user to
reconnect each MCP server. Only keys without a TTL are kept: everything with
one (run event logs, locks, caches, OAuth states) is ephemeral by design.
"""

import asyncio
import base64
import hashlib
import json
import logging
import os
from pathlib import Path

from redis.asyncio import Redis

from app.background import PeriodicLoop
from app.redis_client import get_raw_redis


logger = logging.getLogger(__name__)

SNAPSHOT_INTERVAL_SECONDS = 5.0


def _write_atomically(path: Path, payload: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(payload)
    os.replace(tmp, path)


class RedisSnapshot:
    def __init__(self, path: Path, redis: Redis | None = None):
        self.path = path
        self.redis = redis if redis is not None else get_raw_redis()
        self._last_digest: str | None = None
        self._loop = PeriodicLoop(
            "redis-snapshot", SNAPSHOT_INTERVAL_SECONDS, self.save
        )

    async def restore(self) -> int:
        """Load the snapshot into Redis. A corrupt file is set aside, not fatal:
        losing it costs MCP reconnections, refusing to boot costs the app."""
        if not await asyncio.to_thread(self.path.exists):
            return 0
        payload = await asyncio.to_thread(self.path.read_bytes)
        try:
            entries: dict[str, str] = json.loads(payload)
            pipe = self.redis.pipeline(transaction=False)
            for key, dump in entries.items():
                pipe.restore(
                    base64.b64decode(key), 0, base64.b64decode(dump), replace=True
                )
            await pipe.execute()
        except Exception:
            corrupt = self.path.with_suffix(self.path.suffix + ".corrupt")
            logger.exception("Unreadable Redis snapshot, moved to %s", corrupt)
            await asyncio.to_thread(os.replace, self.path, corrupt)
            return 0
        self._last_digest = hashlib.sha256(payload).hexdigest()
        logger.info("Restored %d Redis keys from %s", len(entries), self.path)
        return len(entries)

    async def save(self) -> None:
        entries: dict[str, str] = {}
        async for key in self.redis.scan_iter(count=1000):
            if await self.redis.pttl(key) != -1:
                continue
            dump = await self.redis.dump(key)
            if dump is None:
                continue
            entries[base64.b64encode(key).decode()] = base64.b64encode(dump).decode()
        payload = json.dumps(entries, sort_keys=True).encode()
        digest = hashlib.sha256(payload).hexdigest()
        if digest == self._last_digest:
            return
        await asyncio.to_thread(_write_atomically, self.path, payload)
        self._last_digest = digest

    async def run(self) -> None:
        await self._loop.run()

    def stop(self) -> None:
        self._loop.stop()

    async def close(self) -> None:
        await self.redis.aclose()
