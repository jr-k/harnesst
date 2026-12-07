from uuid import UUID

from fastapi import APIRouter, Depends, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.computers.dependencies import get_current_computer, get_session_user
from app.computers.models import ComputerDB
from app.computers.schemas import (
    ComputerEvents,
    ComputerRegister,
    ComputerRegistered,
    ComputerResponse,
)
from app.computers.service import (
    ComputerService,
    deliver,
    get_computer_service,
    stream_computer,
)
from app.database import get_db
from app.desktop.schemas import (
    SudoAutoApprove,
    SudoPassword,
    SudoPasswordSave,
    SudoStatus,
)
from app.users.models import UserDB


router = APIRouter(prefix="/computers", tags=["computers"])

_SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


@router.get("/", response_model=list[ComputerResponse])
async def list_computers(
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> list[ComputerResponse]:
    return await service.list_for_user(user.id)


@router.post(
    "/", response_model=ComputerRegistered, status_code=status.HTTP_201_CREATED
)
async def register_computer(
    data: ComputerRegister,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> ComputerRegistered:
    return await service.register(user.id, data)


@router.delete("/{computer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_computer(
    computer_id: UUID,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> None:
    await service.delete(computer_id, user.id)


@router.get("/connect")
async def connect_computer(
    computer: ComputerDB = Depends(get_current_computer),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    # The computer is authenticated; do not hold a pooled connection for as
    # long as it stays connected.
    await db.commit()
    return StreamingResponse(
        stream_computer(computer.id, computer.user_id),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@router.post("/connect/events", status_code=status.HTTP_204_NO_CONTENT)
async def post_computer_events(
    data: ComputerEvents,
    computer: ComputerDB = Depends(get_current_computer),
) -> None:
    await deliver(computer.id, data.events)


@router.get("/{computer_id}/sudo", response_model=SudoStatus)
async def get_computer_sudo(
    computer_id: UUID,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> SudoStatus:
    return await service.sudo(computer_id, user.id, "sudo_status")


@router.put("/{computer_id}/sudo/password", response_model=SudoStatus)
async def save_computer_sudo_password(
    computer_id: UUID,
    data: SudoPasswordSave,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> SudoStatus:
    return await service.sudo(
        computer_id,
        user.id,
        "sudo_save",
        {"password": data.password, "auto_approve": data.auto_approve},
    )


@router.delete("/{computer_id}/sudo/password", response_model=SudoStatus)
async def forget_computer_sudo_password(
    computer_id: UUID,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> SudoStatus:
    return await service.sudo(computer_id, user.id, "sudo_forget")


@router.put("/{computer_id}/sudo/auto-approve", response_model=SudoStatus)
async def set_computer_sudo_auto_approve(
    computer_id: UUID,
    data: SudoAutoApprove,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> SudoStatus:
    return await service.sudo(
        computer_id,
        user.id,
        "sudo_auto_approve",
        {"auto_approve": data.auto_approve},
    )


@router.post("/{computer_id}/sudo/once", status_code=status.HTTP_204_NO_CONTENT)
async def give_computer_sudo_password_once(
    computer_id: UUID,
    data: SudoPassword,
    user: UserDB = Depends(get_session_user),
    service: ComputerService = Depends(get_computer_service),
) -> None:
    await service.sudo(computer_id, user.id, "sudo_once", {"password": data.password})
