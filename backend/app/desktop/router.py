from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.auth.responses import auth_response
from app.desktop.dependencies import require_bootstrap_token
from app.desktop.service import DesktopService, get_desktop_service
from app.users.schemas import CurrentUserResponse


router = APIRouter(prefix="/desktop", tags=["desktop"])


@router.post(
    "/session",
    response_model=CurrentUserResponse,
    dependencies=[Depends(require_bootstrap_token)],
)
async def open_session(
    service: DesktopService = Depends(get_desktop_service),
) -> JSONResponse:
    user, token = await service.open_session()
    return auth_response(user, token)
