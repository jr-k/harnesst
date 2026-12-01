from fastapi.responses import JSONResponse

from app.auth.utils import attach_auth_cookie
from app.users.models import UserDB
from app.users.schemas import CurrentUserResponse
from app.workspaces.cookies import (
    clear_active_workspace_cookie,
    set_active_workspace_cookie,
)


def auth_response(user: UserDB, token: str, status_code: int = 200) -> JSONResponse:
    """The signed-in user, with the session and active-workspace cookies set."""
    user_read = CurrentUserResponse.model_validate(
        user, update={"workspace_id": user.active_workspace_id}
    )
    response = JSONResponse(
        status_code=status_code,
        content=user_read.model_dump(mode="json"),
    )
    attach_auth_cookie(response, token)
    if user.active_workspace_id is not None:
        set_active_workspace_cookie(response, user.active_workspace_id)
    else:
        clear_active_workspace_cookie(response)
    return response
