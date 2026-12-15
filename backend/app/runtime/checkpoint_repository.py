"""SQL over the LangGraph checkpoint tables for copying a conversation.

langgraph's Postgres saver has no thread copy, and copying through its API
would deserialize and re-serialize every checkpoint. The rows are copied as
they are instead, in the caller's transaction, so a fork's thread row and
its history land together or not at all.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class CheckpointRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list_branch(self, thread_id: str, head: str) -> list[str]:
        """The root checkpoint ids from ``head`` up to the thread's first."""
        stmt = text(
            "WITH RECURSIVE branch AS ("
            " SELECT checkpoint_id, parent_checkpoint_id FROM checkpoints"
            " WHERE thread_id = :thread_id AND checkpoint_ns = ''"
            " AND checkpoint_id = :head"
            " UNION ALL"
            " SELECT c.checkpoint_id, c.parent_checkpoint_id FROM checkpoints c"
            " JOIN branch b ON c.checkpoint_id = b.parent_checkpoint_id"
            " WHERE c.thread_id = :thread_id AND c.checkpoint_ns = ''"
            ") SELECT checkpoint_id FROM branch"
        )
        result = await self.db.execute(stmt, {"thread_id": thread_id, "head": head})
        return list(result.scalars())

    async def copy_branch(self, source: str, target: str, head: str) -> None:
        """Copy ``source`` as of its root checkpoint ``head`` into ``target``.

        The root branch is copied whole, up to the thread's first checkpoint:
        a ``DeltaChannel`` value is rebuilt from the writes of every ancestor
        back to its last snapshot. Nothing newer than ``head`` is copied on
        the root, so it is the target's newest checkpoint. Subagent
        namespaces and channel values are copied whole: only what the branch
        references is ever read.
        """
        branch = await self.list_branch(source, head)
        params = {"source": source, "target": target, "branch": branch}
        copy_checkpoints = text(
            "INSERT INTO checkpoints (thread_id, checkpoint_ns, checkpoint_id,"
            " parent_checkpoint_id, type, checkpoint, metadata)"
            " SELECT :target, checkpoint_ns, checkpoint_id, parent_checkpoint_id,"
            " type, checkpoint, metadata FROM checkpoints"
            " WHERE thread_id = :source"
            " AND (checkpoint_ns <> '' OR checkpoint_id = ANY(:branch))"
        )
        await self.db.execute(copy_checkpoints, params)
        copy_writes = text(
            "INSERT INTO checkpoint_writes (thread_id, checkpoint_ns, checkpoint_id,"
            " task_id, idx, channel, type, blob, task_path)"
            " SELECT :target, checkpoint_ns, checkpoint_id, task_id, idx, channel,"
            " type, blob, task_path FROM checkpoint_writes"
            " WHERE thread_id = :source"
            " AND (checkpoint_ns <> '' OR checkpoint_id = ANY(:branch))"
        )
        await self.db.execute(copy_writes, params)
        copy_blobs = text(
            "INSERT INTO checkpoint_blobs (thread_id, checkpoint_ns, channel,"
            " version, type, blob)"
            " SELECT :target, checkpoint_ns, channel, version, type, blob"
            " FROM checkpoint_blobs WHERE thread_id = :source"
        )
        await self.db.execute(copy_blobs, {"source": source, "target": target})
