from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.auth.responses import auth_response
from app.desktop.dependencies import require_bootstrap_token
from app.desktop.schemas import DesktopSessionResponse
from app.desktop.service import DesktopService, get_desktop_service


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
