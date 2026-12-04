import re
from datetime import datetime
from uuid import UUID

from pydantic import field_validator
from sqlmodel import Field, SQLModel


TEAM_COLOR_DESCRIPTION = (
    "Hex color shown next to the team, as #RRGGBB (for example, #0984E3). "
    "Null removes it."
)


def _validate_color(v: str | None) -> str | None:
    if v is not None and re.fullmatch(r"#[0-9A-Fa-f]{6}", v) is None:
        raise ValueError("color must be a valid hex color (for example, #0984E3)")
    return v.upper() if v is not None else None


class TeamCreate(SQLModel):
    name: str
    color: str | None = Field(default=None, description=TEAM_COLOR_DESCRIPTION)

    @field_validator("color")
    @classmethod
    def validate_color(cls, v: str | None) -> str | None:
        return _validate_color(v)


class TeamCreateDB(TeamCreate):
    workspace_id: UUID


class TeamPatch(SQLModel):
    name: str | None = None
    color: str | None = Field(default=None, description=TEAM_COLOR_DESCRIPTION)

    @field_validator("color")
    @classmethod
    def validate_color(cls, v: str | None) -> str | None:
        return _validate_color(v)


class TeamResponse(SQLModel):
    id: UUID
    name: str
    color: str | None
    # Populated by TeamService.list; endpoints returning a single team leave
    # it at 0 (create/update responses don't need it).
    member_count: int = 0
    created_at: datetime
    updated_at: datetime
