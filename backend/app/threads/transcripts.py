"""Plain-text transcripts of conversations, for searching what was said.

A conversation's messages live in its LangGraph checkpoints, which SQL cannot
search. A transcript keeps only what a reader sees in the chat (the user's
prompts and the agent's text replies, no tool output or reasoning) and is
cached in Redis under a stamp of the thread row: every finished run updates
the row, so a changed conversation is read again from its checkpoints and an
unchanged one costs a single Redis read.
"""

import asyncio
import json
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.database import get_checkpointer
from app.redis_client import get_redis
from app.runtime.checkpoints import checkpoint_thread_id, get_checkpoint_state
from app.threads.models import ThreadDB


logger = logging.getLogger(__name__)

_KEY_PREFIX = "harnesst:thread-transcript:v1:"
_TTL_SECONDS = 7 * 24 * 3600
# Checkpoint reads at once for one search, out of the checkpointer pool.
_CONCURRENT_READS = 4
_MAX_MESSAGE_CHARS = 20_000
_MAX_TRANSCRIPT_CHARS = 400_000


@dataclass(frozen=True, slots=True)
class TranscriptMessage:
    role: Literal["user", "assistant"]
    text: str


def _stamp(thread: ThreadDB) -> str:
    return ":".join(
        [
            thread.updated_at.isoformat() if thread.updated_at else "",
            str(thread.response_version),
            str(thread.last_run_status or ""),
        ]
    )


def _content_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    return "\n".join(
        block["text"]
        for block in content
        if isinstance(block, dict)
        and block.get("type") == "text"
        and isinstance(block.get("text"), str)
    )


def transcript_of(messages: Sequence[Any]) -> list[TranscriptMessage]:
    """The messages a reader sees in the chat, as text."""
    transcript: list[TranscriptMessage] = []
    remaining = _MAX_TRANSCRIPT_CHARS
    for message in messages:
        message_type = getattr(message, "type", None)
        if message_type not in {"human", "ai"}:
            continue
        kwargs = getattr(message, "additional_kwargs", None) or {}
        metadata = getattr(message, "response_metadata", None) or {}
        if metadata.get("structured_output") or (
            getattr(message, "name", None) == "host" and kwargs.get("host_notice")
        ):
            continue
        display_text = kwargs.get("display_text")
        text = (
            display_text
            if message_type == "human" and isinstance(display_text, str)
            else _content_text(getattr(message, "content", ""))
        ).strip()
        if not text or (message_type == "human" and text.startswith("[Host notice]")):
            continue
        text = text[: min(_MAX_MESSAGE_CHARS, remaining)]
        transcript.append(
            TranscriptMessage(
                role="user" if message_type == "human" else "assistant", text=text
            )
        )
        remaining -= len(text)
        if remaining <= 0:
            break
    return transcript


def _decode(raw: str | None, stamp: str) -> list[TranscriptMessage] | None:
    if raw is None:
        return None
    try:
        cached = json.loads(raw)
        if cached["stamp"] != stamp:
            return None
        return [
            TranscriptMessage(role=role, text=text) for role, text in cached["messages"]
        ]
    except ValueError, KeyError, TypeError:
        return None


async def _read(
    thread: ThreadDB, semaphore: asyncio.Semaphore
) -> list[TranscriptMessage] | None:
    async with semaphore:
        try:
            async with get_checkpointer() as checkpointer:
                state = await get_checkpoint_state(
                    checkpointer, checkpoint_thread_id(thread.workspace_id, thread.id)
                )
        except Exception:  # noqa: BLE001 — the search goes on without this conversation's messages
            logger.warning(
                "Could not read the transcript of thread %s", thread.id, exc_info=True
            )
            return None
    return transcript_of(state.messages)


async def load_transcripts(
    threads: Sequence[ThreadDB],
) -> dict[str, list[TranscriptMessage]]:
    """Transcripts of ``threads`` by thread id. A conversation whose
    checkpoints cannot be read is left out rather than failing the caller."""
    if not threads:
        return {}
    redis = get_redis()
    keys = [f"{_KEY_PREFIX}{thread.id}" for thread in threads]
    try:
        cached = await redis.mget(keys)
    except Exception:  # noqa: BLE001 — a cache outage only costs checkpoint reads
        logger.warning("Could not read cached transcripts", exc_info=True)
        cached = [None] * len(threads)

    transcripts: dict[str, list[TranscriptMessage]] = {}
    stale: list[ThreadDB] = []
    for thread, raw in zip(threads, cached, strict=True):
        hit = _decode(raw, _stamp(thread))
        if hit is None:
            stale.append(thread)
        else:
            transcripts[thread.id] = hit
    if not stale:
        return transcripts

    semaphore = asyncio.Semaphore(_CONCURRENT_READS)
    read = await asyncio.gather(*(_read(thread, semaphore) for thread in stale))
    fresh = {
        thread.id: (thread, messages)
        for thread, messages in zip(stale, read, strict=True)
        if messages is not None
    }
    try:
        async with redis.pipeline(transaction=False) as pipe:
            for thread, messages in fresh.values():
                pipe.set(
                    f"{_KEY_PREFIX}{thread.id}",
                    json.dumps(
                        {
                            "stamp": _stamp(thread),
                            "messages": [[m.role, m.text] for m in messages],
                        }
                    ),
                    ex=_TTL_SECONDS,
                )
            await pipe.execute()
    except Exception:  # noqa: BLE001 — the next search reads the checkpoints again
        logger.warning("Could not cache transcripts", exc_info=True)
    transcripts.update(
        {thread_id: messages for thread_id, (_, messages) in fresh.items()}
    )
    return transcripts
