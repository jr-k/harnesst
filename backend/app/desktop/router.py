from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.auth.dependencies import get_current_user
from app.auth.responses import auth_response
from app.desktop.dependencies import require_bootstrap_token
from app.desktop.schemas import (
    DesktopSessionResponse,
    SudoAutoApprove,
    SudoPassword,
    SudoPasswordSave,
    SudoStatus,
)
from app.desktop.service import DesktopService, get_desktop_service
from app.users.models import UserDB


router = APIRouter(prefix="/desktop", tags=["desktop"])


@router.post(
    "/session",
    response_model=DesktopSessionResponse,
    dependencies=[Depends(require_bootstrap_token)],
)
async def open_session(
    service: DesktopService = Depends(get_desktop_service),
) -> JSONResponse:
    user, token, needs_model_setup = await service.open_session()
    return auth_response(
        user,
        token,
        schema=DesktopSessionResponse,
        needs_model_setup=needs_model_setup,
    )


@router.get("/computer/sudo", response_model=SudoStatus)
async def get_sudo_status(
    current_user: UserDB = Depends(get_current_user),
    service: DesktopService = Depends(get_desktop_service),
) -> SudoStatus:
    return service.sudo_status(current_user)


@router.put("/computer/sudo/password", response_model=SudoStatus)
async def save_sudo_password(
    data: SudoPasswordSave,
    current_user: UserDB = Depends(get_current_user),
    service: DesktopService = Depends(get_desktop_service),
) -> SudoStatus:
    return await service.save_sudo_password(
        current_user, data.password, auto_approve=data.auto_approve
    )


@router.delete("/computer/sudo/password", response_model=SudoStatus)
async def forget_sudo_password(
    current_user: UserDB = Depends(get_current_user),
    service: DesktopService = Depends(get_desktop_service),
) -> SudoStatus:
    return await service.forget_sudo_password(current_user)


@router.put("/computer/sudo/auto-approve", response_model=SudoStatus)
async def set_sudo_auto_approve(
    data: SudoAutoApprove,
    current_user: UserDB = Depends(get_current_user),
    service: DesktopService = Depends(get_desktop_service),
) -> SudoStatus:
    return await service.set_sudo_auto_approve(current_user, data.auto_approve)


@router.post("/computer/sudo/once", status_code=204)
async def give_sudo_password_once(
    data: SudoPassword,
    current_user: UserDB = Depends(get_current_user),
    service: DesktopService = Depends(get_desktop_service),
) -> None:
    await service.give_sudo_password_once(current_user, data.password)
