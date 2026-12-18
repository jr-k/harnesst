import asyncio
import logging
import shutil
from uuid import UUID

from fastapi import APIRouter, Depends, File, Header, Query, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask

from app.auth.dependencies import get_current_user
from app.codebases.build_service import (
    CodebaseBuildService,
    get_codebase_build_service,
)
from app.codebases.preview_proxy import proxy_preview
from app.codebases.pull_requests import ForgeError
from app.codebases.releases import open_github_asset
from app.codebases.runtime import local_data_dir
from app.codebases.schemas import (
    CodebaseBuildRequest,
    CodebaseBuildState,
    CodebaseBuildSuggestions,
    CodebaseChanges,
    CodebaseCreate,
    CodebaseFileContent,
    CodebaseFileList,
    CodebaseFileMove,
    CodebaseFileWrite,
    CodebasePatch,
    CodebasePullRequests,
    CodebaseReleases,
    CodebaseResponse,
    CodebaseRestore,
)
from app.codebases.service import (
    CodebaseService,
    get_codebase_service,
    get_codebase_service_before_response,
)
from app.database import get_db
from app.exceptions import DomainValidationError
from app.users.models import UserDB
from app.utils.images import image_response, process_uploaded_image


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/codebases", tags=["codebases"])

PREVIEW_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]


# No session: the token is the credential (see `preview_proxy.py`).
@router.api_route("/previews/{token}", methods=PREVIEW_METHODS, include_in_schema=False)
@router.api_route(
    "/previews/{token}/{path:path}", methods=PREVIEW_METHODS, include_in_schema=False
)
async def preview(token: str, request: Request, path: str = "") -> Response:
    return await proxy_preview(token, path, request)


@router.get("/", response_model=list[CodebaseResponse])
async def list_codebases(
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> list[CodebaseResponse]:
    return await service.list(user)


@router.post("/", response_model=CodebaseResponse, status_code=201)
async def create_codebase(
    data: CodebaseCreate,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseResponse:
    return await service.create(data, user)


@router.get("/{codebase_id}", response_model=CodebaseResponse)
async def get_codebase(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseResponse:
    return await service.get(codebase_id, user)


@router.patch("/{codebase_id}", response_model=CodebaseResponse)
async def update_codebase(
    codebase_id: UUID,
    data: CodebasePatch,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseResponse:
    return await service.update(codebase_id, data, user)


@router.get("/{codebase_id}/image", response_class=Response)
async def get_codebase_image(
    codebase_id: UUID,
    if_none_match: str | None = Header(default=None),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> Response:
    image = await service.get_image(codebase_id, user)
    return image_response(
        data=image.data,
        media_type=image.media_type,
        digest=image.sha256,
        if_none_match=if_none_match,
    )


@router.put("/{codebase_id}/image")
async def set_codebase_image(
    codebase_id: UUID,
    file: UploadFile = File(...),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service_before_response),
) -> dict[str, UUID]:
    image = await process_uploaded_image(file)
    revision = await service.set_image(codebase_id, user, image)
    return {"image_revision": revision}


@router.delete("/{codebase_id}/image", status_code=204)
async def delete_codebase_image(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service_before_response),
) -> None:
    await service.delete_image(codebase_id, user)


@router.put("/{codebase_id}/favorite", response_model=CodebaseResponse)
async def favorite_codebase(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseResponse:
    return await service.set_favorite(codebase_id, user, favorite=True)


@router.delete("/{codebase_id}/favorite", response_model=CodebaseResponse)
async def unfavorite_codebase(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseResponse:
    return await service.set_favorite(codebase_id, user, favorite=False)


@router.delete("/{codebase_id}", status_code=204)
async def delete_codebase(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
    db: AsyncSession = Depends(get_db),  # dependency-cached: the service's session
) -> None:
    await service.delete(codebase_id, user)
    # Commit before removing the checkpoint store and clones from disk: a
    # failed commit after the removal would leave a codebase whose history
    # is gone. Past the commit a leftover folder is only wasted space.
    await db.commit()
    try:
        await asyncio.to_thread(shutil.rmtree, local_data_dir(codebase_id), True)
    except Exception:
        logger.exception(
            "Codebase %s was deleted but its data folder remains", codebase_id
        )


@router.get("/{codebase_id}/files", response_model=CodebaseFileList)
async def list_codebase_files(
    codebase_id: UUID,
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseFileList:
    return await service.files(codebase_id, user, thread_id)


@router.get("/{codebase_id}/file", response_model=CodebaseFileContent)
async def read_codebase_file(
    codebase_id: UUID,
    path: str = Query(min_length=1, max_length=4_000),
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseFileContent:
    return await service.file(codebase_id, user, path, thread_id)


@router.put("/{codebase_id}/file", response_model=CodebaseFileContent)
async def write_codebase_file(
    codebase_id: UUID,
    data: CodebaseFileWrite,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseFileContent:
    return await service.write_file(codebase_id, user, data)


@router.delete("/{codebase_id}/file", status_code=204)
async def delete_codebase_entry(
    codebase_id: UUID,
    path: str = Query(min_length=1, max_length=4_000),
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> None:
    await service.delete_entry(codebase_id, user, path, thread_id)


@router.post("/{codebase_id}/file/move", status_code=204)
async def move_codebase_entry(
    codebase_id: UUID,
    data: CodebaseFileMove,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> None:
    await service.move_entry(codebase_id, user, data)


@router.get("/{codebase_id}/changes", response_model=CodebaseChanges)
async def get_codebase_changes(
    codebase_id: UUID,
    thread_id: str = Query(min_length=1, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseChanges:
    return await service.changes(codebase_id, user, thread_id)


@router.get("/{codebase_id}/pull-requests", response_model=CodebasePullRequests)
async def get_codebase_pull_requests(
    codebase_id: UUID,
    thread_id: str = Query(min_length=1, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebasePullRequests:
    return await service.pull_requests(codebase_id, user, thread_id)


@router.post("/{codebase_id}/restore", response_model=CodebaseChanges)
async def restore_codebase_checkpoint(
    codebase_id: UUID,
    data: CodebaseRestore,
    user: UserDB = Depends(get_current_user),
    service: CodebaseService = Depends(get_codebase_service),
) -> CodebaseChanges:
    return await service.restore(codebase_id, user, data.thread_id, data.checkpoint_id)


@router.get("/{codebase_id}/build", response_model=CodebaseBuildState)
async def get_codebase_build(
    codebase_id: UUID,
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildState:
    return await service.state(codebase_id, user, thread_id)


@router.get("/{codebase_id}/build/detected", response_model=CodebaseBuildSuggestions)
async def get_codebase_detected_build(
    codebase_id: UUID,
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildSuggestions:
    return await service.detected(codebase_id, user, thread_id)


@router.post("/{codebase_id}/build", response_model=CodebaseBuildState)
async def start_codebase_build(
    codebase_id: UUID,
    data: CodebaseBuildRequest,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildState:
    return await service.start_build(codebase_id, user, data.thread_id)


@router.post("/{codebase_id}/build/stop", response_model=CodebaseBuildState)
async def stop_codebase_build(
    codebase_id: UUID,
    data: CodebaseBuildRequest,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildState:
    return await service.stop_build(codebase_id, user, data.thread_id)


@router.get("/{codebase_id}/build/output")
async def download_codebase_build_output(
    codebase_id: UUID,
    thread_id: str | None = Query(default=None, max_length=255),
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> Response:
    name, data = await service.output_archive(codebase_id, user, thread_id)
    return Response(
        data,
        media_type="application/gzip",
        headers={"content-disposition": f'attachment; filename="{_safe_name(name)}"'},
    )


@router.post("/{codebase_id}/preview", response_model=CodebaseBuildState)
async def start_codebase_preview(
    codebase_id: UUID,
    data: CodebaseBuildRequest,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildState:
    return await service.start_preview(codebase_id, user, data.thread_id)


@router.post("/{codebase_id}/preview/stop", response_model=CodebaseBuildState)
async def stop_codebase_preview(
    codebase_id: UUID,
    data: CodebaseBuildRequest,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseBuildState:
    return await service.stop_preview(codebase_id, user, data.thread_id)


@router.get("/{codebase_id}/releases", response_model=CodebaseReleases)
async def list_codebase_releases(
    codebase_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> CodebaseReleases:
    return await service.releases(codebase_id, user)


@router.get("/{codebase_id}/releases/assets/{asset_id}")
async def download_codebase_release_asset(
    codebase_id: UUID,
    asset_id: str,
    user: UserDB = Depends(get_current_user),
    service: CodebaseBuildService = Depends(get_codebase_build_service),
) -> StreamingResponse:
    if not asset_id.isdigit():
        raise DomainValidationError("Unknown asset")
    repository, token = await service.release_source(codebase_id, user)
    try:
        download = await open_github_asset(repository, token, asset_id)
    except ForgeError as exc:
        raise DomainValidationError(f"GitHub refused the download: {exc}") from exc
    headers = {
        "content-disposition": f'attachment; filename="{_safe_name(download.name)}"'
    }
    if download.size is not None:
        headers["content-length"] = str(download.size)
    return StreamingResponse(
        download.body,
        media_type="application/octet-stream",
        headers=headers,
        background=BackgroundTask(download.close),
    )


def _safe_name(name: str) -> str:
    return (
        "".join(c if c.isalnum() or c in "._-" else "_" for c in name)[:200]
        or "download"
    )
