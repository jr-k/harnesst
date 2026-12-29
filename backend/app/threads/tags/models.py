from uuid import UUID

from sqlalchemy import Index, func
from sqlmodel import Field, col

from app.models import BaseDBModel


class ThreadTagDB(BaseDBModel, table=True):
    """A user's own label for conversations: a name and a color. A thread
    carries at most one (`ThreadDB.tag_id`), always one of its owner's."""

    __tablename__ = "thread_tags"

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", nullable=False
    )
    user_id: UUID = Field(
        foreign_key="users.id", ondelete="CASCADE", nullable=False, index=True
    )
    name: str = Field(max_length=40, nullable=False)
    # `#RRGGBB`
    color: str = Field(max_length=7, nullable=False)


Index(
    "uq_thread_tags_owner_name",
    col(ThreadTagDB.workspace_id),
    col(ThreadTagDB.user_id),
    func.lower(col(ThreadTagDB.name)),
    unique=True,
)
