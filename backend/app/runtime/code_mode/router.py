from typing import Annotated, Any

from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse
from sqlmodel import Field, SQLModel

from app.exceptions import InvalidCredentialsError
from app.runtime.code_mode.keys import TOKEN_PREFIX
from app.runtime.code_mode.relay import CodeModeRelay


router = APIRouter(prefix="/code-mode", tags=["code-mode"])


class CodeModeCallRequest(SQLModel):
    tool: str = Field(min_length=1, max_length=256)
    arguments: dict[str, Any] = Field(default_factory=dict)


@router.post("/calls")
async def call_code_mode_tool(
    body: CodeModeCallRequest,
    authorization: Annotated[str | None, Header()] = None,
) -> JSONResponse:
    """Make one tool call for a script in a run's sandbox.

    Authenticated by the run's code mode token rather than a user session:
    the token is only valid while that run executes, and only for the tools
    it offers.
    """
    scheme, _, token = (authorization or "").partition(" ")
    token = token.strip()
    if scheme.lower() != "bearer" or not token.startswith(TOKEN_PREFIX):
        raise InvalidCredentialsError("A code mode token is required.")
    result = await CodeModeRelay().call(token, body.tool, body.arguments)
    return JSONResponse(result)
