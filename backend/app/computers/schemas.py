from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from sqlmodel import Field, SQLModel

from app.desktop.schemas import SudoStatus


class ComputerRegister(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    platform: str = Field(min_length=1, max_length=32)


class ComputerCreateDB(ComputerRegister):
    user_id: UUID
    token_hash: str


class ComputerRegistered(SQLModel):
    """Answer to a registration: the token is shown this once."""

    id: UUID
    user_id: UUID
    name: str
    token: str


class ComputerResponse(SQLModel):
    id: UUID
    name: str
    platform: str
    online: bool
    # Reported by the computer while online; None when offline.
    sudo: SudoStatus | None = None
    last_seen_at: datetime | None = None
    created_at: datetime


class ComputerEvent(SQLModel):
    """One message a computer posts back (see `app.computers.relay`)."""

    type: Literal["message", "closed", "control_result", "status"]
    session: str | None = Field(default=None, max_length=64)
    id: str | None = Field(default=None, max_length=64)
    message: dict[str, Any] | None = None
    result: dict[str, Any] | None = None
    error: str | None = Field(default=None, max_length=2000)
    status: dict[str, Any] | None = None


class ComputerEvents(SQLModel):
    events: list[ComputerEvent] = Field(max_length=500)
