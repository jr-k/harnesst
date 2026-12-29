from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, StringConstraints
from sqlmodel import SQLModel


TagName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
]
TagColor = Annotated[
    str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$"), AfterValidator(str.upper)
]


class ThreadTagCreate(SQLModel):
    name: TagName
    color: TagColor


class ThreadTagCreateDB(ThreadTagCreate):
    workspace_id: UUID
    user_id: UUID


class ThreadTagPatch(SQLModel):
    # Omitted keeps the stored value; neither can be cleared.
    name: TagName = ""
    color: TagColor = ""


class ThreadTagResponse(SQLModel):
    id: UUID
    name: str
    color: str
