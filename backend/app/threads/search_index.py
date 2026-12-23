"""ThreadSearchIndexer: keeps `thread_search_texts` up to date.

A sibling of `RunReaper` and `TriggerScanner` (same lifecycle, started in
`lifespan` where the dispatcher runs). Each tick indexes the threads whose
search text is missing or older than their last response: once for every
existing conversation, then again after each reply. Running it on several
instances at once only repeats work, since writes are upserts of the version
they read.
"""

import asyncio
import logging

from sqlalchemy.exc import IntegrityError

from app.background import PeriodicLoop
from app.database import AsyncSessionLocal
from app.threads.repository import ThreadRepository
from app.threads.search_text import fold
from app.threads.transcripts import load_transcripts


logger = logging.getLogger(__name__)

_INTERVAL_SECONDS = 15.0
_BATCH_SIZE = 50
# A backlog (the first start) drains a few batches per tick.
_BATCHES_PER_TICK = 4


class ThreadSearchIndexer:
    def __init__(self) -> None:
        self._loop = PeriodicLoop(
            "thread-search-indexer", _INTERVAL_SECONDS, self._tick
        )

    async def run(self) -> None:
        await self._loop.run()

    def stop(self) -> None:
        self._loop.stop()

    async def _tick(self) -> None:
        for _ in range(_BATCHES_PER_TICK):
            if await self._index_batch() < _BATCH_SIZE:
                return

    async def _index_batch(self) -> int:
        async with AsyncSessionLocal() as db:
            threads = await ThreadRepository(db).list_search_stale(_BATCH_SIZE)
        if not threads:
            return 0
        transcripts = await load_transcripts(threads)
        # Not one could be read: the checkpointer is down, and indexing the
        # batch as empty would hide those conversations until their next reply.
        if not transcripts:
            raise RuntimeError("No transcript of the batch could be read")
        # A conversation that cannot be read is indexed as what is known of it,
        # so it does not hold its place in every batch.
        contents = await asyncio.to_thread(
            lambda: {
                thread.id: fold(
                    "\n".join(
                        message.text for message in transcripts.get(thread.id, [])
                    )
                )
                for thread in threads
            }
        )
        async with AsyncSessionLocal() as db:
            repository = ThreadRepository(db)
            for thread in threads:
                try:
                    async with db.begin_nested():
                        await repository.save_search_text(
                            thread.id, thread.response_version, contents[thread.id]
                        )
                except IntegrityError:
                    logger.debug("Thread %s was deleted while indexing", thread.id)
            await db.commit()
        logger.info("Indexed %d conversation(s) for search", len(threads))
        return len(threads)
