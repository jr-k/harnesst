from fastapi import Depends, HTTPException, Request, status

from app.auth.dependencies import get_current_user
from app.computers.models import ComputerDB
from app.computers.service import ComputerService, get_computer_service
from app.exceptions import PermissionDeniedError
from app.users.models import UserDB


async def get_current_computer(
    request: Request,
    service: ComputerService = Depends(get_computer_service),
) -> ComputerDB:
    """The computer authenticated by the Bearer token its desktop app holds."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    computer = (
        await service.authenticate(token.strip())
        if scheme.lower() == "bearer" and token.strip()
        else None
    )
    if computer is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unknown computer",
        )
    return computer


async def get_session_user(
    request: Request,
    user: UserDB = Depends(get_current_user),
) -> UserDB:
    """The signed-in user, not someone supervising them: a computer only ever
    joins its own owner's runs."""
    if getattr(request.state, "supervision_actor", None) is not None:
        raise PermissionDeniedError("Computers cannot be managed while supervising")
    return user
