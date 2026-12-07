from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime
from sqlmodel import Field

from app.models import BaseDBModel


class ComputerDB(BaseDBModel, table=True):
    """A user's computer, connected through the desktop app to this server.

    The desktop app registers it once with the user's session and keeps the
    token; its Computer server then joins the user's runs while it is online.
    """

    __tablename__ = "computers"

    user_id: UUID = Field(
        foreign_key="users.id", nullable=False, index=True, ondelete="CASCADE"
    )
    name: str = Field(max_length=255, nullable=False)
    platform: str = Field(max_length=32, nullable=False)
    token_hash: str = Field(max_length=64, nullable=False, unique=True)
    last_seen_at: datetime | None = Field(
        default=None, sa_type=DateTime(timezone=True), nullable=True
    )
