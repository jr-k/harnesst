"""Finding a user turn on a thread's current branch.

A thread's checkpoints form a tree: regenerating, editing and rewinding each
continue from an earlier checkpoint, and the newest checkpoint is the
conversation. A ``source="input"`` checkpoint whose input carries a user
message opens a turn; that message sits in its pending writes. Turns are
found by walking up from the newest checkpoint, never by listing input
checkpoints: a listing also returns abandoned branches, and those carry the
same message ids (a regeneration re-sends the question under its id).
"""

from dataclasses import dataclass

from langchain_core.messages import HumanMessage
from langgraph.checkpoint.base import BaseCheckpointSaver, CheckpointTuple

from app.runtime.checkpoints import get_checkpoint_state


def is_host_notice(message) -> bool:
    return (
        isinstance(message, HumanMessage)
        and message.name == "host"
        and "host_notice" in message.additional_kwargs
    )


@dataclass(frozen=True)
class TurnPoint:
    """One user turn of the current branch.

    ``before`` is the checkpoint the turn started from, the end of the
    previous turn: ``None`` when the turn was the thread's first. It is the
    parent of the turn's input checkpoint, never that checkpoint itself:
    langgraph copies a loaded checkpoint's pending writes onto the fork it
    creates, and the ``DeltaChannel`` replay would then see the user's message
    twice. ``after`` is the turn's last checkpoint, where the next turn
    starts, and ``head`` the conversation's newest. ``message`` is the user
    message that opened the turn and ``notices`` the host notices ahead of it.
    """

    before: str | None
    after: str
    head: str
    message: HumanMessage
    notices: tuple[HumanMessage, ...] = ()

    @property
    def is_last(self) -> bool:
        return self.after == self.head


def _checkpoint_id(config) -> str | None:
    return config["configurable"]["checkpoint_id"] if config else None


def _turn_messages(saved: CheckpointTuple) -> list[HumanMessage]:
    """The user messages a checkpoint's input wrote, if it is an input."""
    if saved.metadata.get("source") != "input":
        return []
    written = []
    for _, channel, value in saved.pending_writes or ():
        if channel != "messages":
            continue
        for message in value if isinstance(value, list) else [value]:
            if isinstance(message, HumanMessage) and not is_host_notice(message):
                written.append(message)
    return written


async def find_turn(
    checkpointer: BaseCheckpointSaver, thread_id: str, message_id: str | None = None
) -> TurnPoint | None:
    """The turn ``message_id`` opened, or the last turn when ``None``.
    ``None`` when the message is not a user message of the conversation.

    The message is read off the latest state, so it keeps the id and content
    the reader sees. Its input checkpoint is matched by id, or by counting
    turns back from the end: an input written without an id got one only
    when the reducer applied it.
    """
    state = await get_checkpoint_state(checkpointer, thread_id)
    if state.saved is None:
        return None
    messages = state.messages
    turns = [
        i
        for i, message in enumerate(messages)
        if isinstance(message, HumanMessage) and not is_host_notice(message)
    ]
    if message_id is None:
        at = turns[-1] if turns else None
    else:
        at = next((i for i in turns if messages[i].id == message_id), None)
    if at is None:
        return None
    message = messages[at]
    start = at
    while start > 0 and is_host_notice(messages[start - 1]):
        start -= 1
    remaining = len(turns) - turns.index(at)

    head = state.saved.config["configurable"]["checkpoint_id"]
    after = head
    saved: CheckpointTuple | None = state.saved
    while saved is not None:
        if written := _turn_messages(saved):
            before = _checkpoint_id(saved.parent_config)
            remaining -= 1
            if remaining == 0 or any(m.id == message.id for m in written):
                return TurnPoint(
                    before=before,
                    after=after,
                    head=head,
                    message=message,
                    notices=tuple(messages[start:at]),
                )
            if before is None:
                return None
            after = before
        saved = (
            await checkpointer.aget_tuple(saved.parent_config)
            if saved.parent_config
            else None
        )
    return None
