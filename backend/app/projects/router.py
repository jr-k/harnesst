import logging
import re
from urllib.parse import quote
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    Query,
    Response,
    UploadFile,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.database import get_db
from app.projects.documents import MAX_DOCUMENT_BYTES
from app.projects.schemas import (
    ProjectArchivedThreadRow,
    ProjectArrange,
    ProjectConfigResponse,
    ProjectConfigUpdate,
    ProjectContextArrange,
    ProjectContextFileCreate,
    ProjectContextFileResponse,
    ProjectContextFileSummary,
    ProjectContextFileUpdate,
    ProjectContextFolderColor,
    ProjectContextFolderCreate,
    ProjectContextFolderMove,
    ProjectContextFolderResponse,
    ProjectContextLevel,
    ProjectContextLink,
    ProjectContextLinkKind,
    ProjectContextTreeChange,
    ProjectCreate,
    ProjectDetailResponse,
    ProjectFolderCreate,
    ProjectFolderPatch,
    ProjectFolderResponse,
    ProjectFolderSearchResponse,
    ProjectHome,
    ProjectOrder,
    ProjectPatch,
    ProjectResponse,
    ProjectSearchResponse,
    ProjectTableOperations,
    ProjectTodoItemCreate,
    ProjectTodoItemMove,
    ProjectTodoItemPatch,
    ProjectTreeResponse,
)
from app.projects.service import ProjectService, get_project_service
from app.threads.service import ThreadService, get_thread_service
from app.users.models import UserDB
from app.utils.images import image_response, process_uploaded_image


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("/tree", response_model=list[ProjectTreeResponse])
async def get_project_tree(
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectTreeResponse]:
    return await service.tree(user)


@router.get("/archived-threads", response_model=list[ProjectArchivedThreadRow])
async def list_archived_project_threads(
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectArchivedThreadRow]:
    return await service.archived_threads(user)


@router.get("/", response_model=list[ProjectResponse])
async def list_projects(
    query: str | None = Query(default=None, max_length=255),
    limit: int | None = Query(default=None, ge=1, le=50),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectResponse]:
    return await service.list(user, query=query, limit=limit)


@router.put("/order", response_model=list[ProjectResponse])
async def order_projects(
    data: ProjectOrder,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectResponse]:
    return await service.order(data, user)


@router.post("/", response_model=ProjectResponse, status_code=201)
async def create_project(
    data: ProjectCreate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectResponse:
    return await service.create(data, user)


@router.patch("/folders/{folder_id}", response_model=ProjectFolderResponse)
async def update_project_folder(
    folder_id: UUID,
    data: ProjectFolderPatch,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectFolderResponse:
    return await service.update_folder(folder_id, data, user)


@router.delete("/folders/{folder_id}", status_code=204)
async def delete_project_folder(
    folder_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> None:
    await service.delete_folder(folder_id, user)


@router.post("/folders/{folder_id}/empty", status_code=204)
async def empty_project_folder(
    folder_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
    thread_service: ThreadService = Depends(get_thread_service),
    db: AsyncSession = Depends(get_db),  # dependency-cached: the services' session
) -> None:
    thread_ids = await service.empty_folder(folder_id, user)
    # Commit the row deletes BEFORE purging checkpoints, as `DELETE /threads/{id}`
    # does: checkpoints live on a separate auto-committed connection, so purging
    # first and then failing to commit would leave rows whose history is gone.
    await db.commit()
    # Past the commit the content is gone; a purge failure only orphans
    # checkpoints, which are invisible and reclaimable.
    try:
        await thread_service.purge_checkpoints(thread_ids)
    except Exception:
        logger.exception(
            "Folder %s was emptied but the checkpoints of its %d thread(s) could "
            "not be purged; they are now orphaned",
            folder_id,
            len(thread_ids),
        )


@router.get(
    "/context-files/{file_id}",
    response_model=ProjectContextFileResponse,
)
async def get_project_context_file(
    file_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.get_context_file(file_id, user)


@router.get(
    "/context-files/{file_id}/original",
    response_class=Response,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
async def get_project_context_original(
    file_id: UUID,
    if_none_match: str | None = Header(default=None),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> Response:
    original = await service.get_context_original(file_id, user)
    # Browsers show PDFs, images and text themselves; Office files download.
    inline = original.media_type.startswith(("application/pdf", "image/", "text/"))
    fallback = re.sub(r"[^A-Za-z0-9._ -]", "_", original.filename).strip() or "file"
    headers = {
        "Content-Disposition": (
            f'{"inline" if inline else "attachment"}; filename="{fallback}"; '
            f"filename*=UTF-8''{quote(original.filename, safe='')}"
        ),
        "Cache-Control": "private, no-cache",
        "ETag": f'"{original.sha256}"',
        "X-Content-Type-Options": "nosniff",
    }
    # Chrome refuses to render a PDF under a sandboxing CSP.
    if not original.media_type.startswith("application/pdf"):
        headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    if if_none_match and headers["ETag"] in {
        candidate.strip().removeprefix("W/") for candidate in if_none_match.split(",")
    }:
        return Response(status_code=304, headers=headers)
    return Response(original.data, media_type=original.media_type, headers=headers)


@router.put(
    "/context-files/{file_id}",
    response_model=ProjectContextFileResponse,
)
async def update_project_context_file(
    file_id: UUID,
    data: ProjectContextFileUpdate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.update_context_file(file_id, data, user)


@router.delete("/context-files/{file_id}", status_code=204)
async def delete_project_context_file(
    file_id: UUID,
    revision: int = Query(ge=1),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> None:
    await service.delete_context_file(file_id, revision, user)


@router.post(
    "/context-files/{file_id}/todo-items",
    response_model=ProjectContextFileResponse,
    status_code=201,
)
async def add_project_todo_item(
    file_id: UUID,
    data: ProjectTodoItemCreate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.add_todo_item(file_id, data, user)


@router.patch(
    "/context-files/{file_id}/todo-items/{item_id}",
    response_model=ProjectContextFileResponse,
)
async def update_project_todo_item(
    file_id: UUID,
    item_id: str,
    data: ProjectTodoItemPatch,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.update_todo_item(file_id, item_id, data, user)


@router.post(
    "/context-files/{file_id}/todo-items/{item_id}/move",
    response_model=ProjectContextFileResponse,
)
async def move_project_todo_item(
    file_id: UUID,
    item_id: str,
    data: ProjectTodoItemMove,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.move_todo_item(file_id, item_id, data, user)


@router.delete(
    "/context-files/{file_id}/todo-items/{item_id}",
    response_model=ProjectContextFileResponse,
)
async def delete_project_todo_item(
    file_id: UUID,
    item_id: str,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.delete_todo_item(file_id, item_id, user)


@router.post(
    "/context-files/{file_id}/table/operations",
    response_model=ProjectContextFileResponse,
)
async def apply_project_table_operations(
    file_id: UUID,
    data: ProjectTableOperations,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.apply_table_operations(file_id, data, user)


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectResponse:
    return await service.get(project_id, user)


@router.get("/{project_id}/detail", response_model=ProjectDetailResponse)
async def get_project_detail(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectDetailResponse:
    return await service.detail(project_id, user)


@router.get("/{project_id}/tree", response_model=ProjectTreeResponse)
async def get_single_project_tree(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectTreeResponse:
    return await service.get_tree(project_id, user)


@router.put("/{project_id}/config", response_model=ProjectConfigResponse)
@router.patch("/{project_id}/config", response_model=ProjectConfigResponse)
async def update_project_config(
    project_id: UUID,
    data: ProjectConfigUpdate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectConfigResponse:
    return await service.update_config(project_id, data, user)


@router.get(
    "/{project_id}/context-files",
    response_model=list[ProjectContextFileSummary],
)
async def list_project_context_files(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectContextFileSummary]:
    return await service.list_context_files(project_id, user)


@router.get(
    "/{project_id}/context-links",
    response_model=list[ProjectContextLink],
)
async def search_project_context_links(
    project_id: UUID,
    query: str = Query(default="", max_length=255),
    limit: int = Query(default=20, ge=1, le=50),
    kind: ProjectContextLinkKind | None = None,
    # Only what lives in this file: a table's rows, a todo list's items.
    file: UUID | None = None,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectContextLink]:
    return await service.search_context_links(
        project_id, query, limit, user, kind, file
    )


@router.get("/{project_id}/search", response_model=ProjectSearchResponse)
async def search_project(
    project_id: UUID,
    query: str = Query(min_length=1, max_length=255),
    # Per kind of resource.
    limit: int = Query(default=20, ge=1, le=50),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectSearchResponse:
    return await service.search_content(project_id, query, limit, user)


@router.post(
    "/{project_id}/context-files",
    response_model=ProjectContextFileResponse,
    status_code=201,
)
async def create_project_context_file(
    project_id: UUID,
    data: ProjectContextFileCreate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    return await service.create_context_file(project_id, data, user)


@router.post(
    "/{project_id}/context-files/upload",
    response_model=ProjectContextFileResponse,
    status_code=201,
)
async def upload_project_context_file(
    project_id: UUID,
    file: UploadFile = File(...),
    # Where it goes in the context tree, its name included.
    path: str = Form(min_length=1, max_length=500),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFileResponse:
    # One byte over the limit is enough for the service to refuse it.
    data = await file.read(MAX_DOCUMENT_BYTES + 1)
    return await service.upload_context_file(project_id, path, data, user)


@router.get(
    "/{project_id}/context-folders",
    response_model=list[ProjectContextFolderResponse],
)
async def list_project_context_folders(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectContextFolderResponse]:
    return await service.list_context_folders(project_id, user)


@router.post(
    "/{project_id}/context-folders",
    response_model=ProjectContextFolderResponse,
    status_code=201,
)
async def create_project_context_folder(
    project_id: UUID,
    data: ProjectContextFolderCreate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFolderResponse:
    return await service.create_context_folder(project_id, data, user)


@router.patch(
    "/{project_id}/context-folders",
    response_model=ProjectContextTreeChange,
)
async def move_project_context_folder(
    project_id: UUID,
    data: ProjectContextFolderMove,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextTreeChange:
    return await service.move_context_folder(project_id, data, user)


@router.put(
    "/{project_id}/context-folders/arrange",
    response_model=ProjectContextLevel,
)
async def arrange_project_context(
    project_id: UUID,
    data: ProjectContextArrange,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextLevel:
    return await service.arrange_context(project_id, data, user)


@router.put(
    "/{project_id}/context-folders/color",
    response_model=ProjectContextFolderResponse,
)
async def set_project_context_folder_color(
    project_id: UUID,
    data: ProjectContextFolderColor,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextFolderResponse:
    return await service.set_context_folder_color(project_id, data, user)


@router.delete(
    "/{project_id}/context-folders",
    response_model=ProjectContextTreeChange,
)
async def delete_project_context_folder(
    project_id: UUID,
    path: str = Query(min_length=1, max_length=500),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectContextTreeChange:
    return await service.delete_context_folder(project_id, path, user)


@router.get("/{project_id}/image", response_class=Response)
async def get_project_image(
    project_id: UUID,
    if_none_match: str | None = Header(default=None),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> Response:
    image = await service.get_image(project_id, user)
    return image_response(
        data=image.data,
        media_type=image.media_type,
        digest=image.sha256,
        if_none_match=if_none_match,
    )


@router.put("/{project_id}/image")
async def set_project_image(
    project_id: UUID,
    file: UploadFile = File(...),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> dict[str, UUID]:
    image = await process_uploaded_image(file)
    revision = await service.set_image(project_id, user, image)
    return {"image_revision": revision}


@router.delete("/{project_id}/image", status_code=204)
async def delete_project_image(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> None:
    await service.delete_image(project_id, user)


@router.put("/{project_id}/favorite", response_model=ProjectResponse)
async def favorite_project(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectResponse:
    return await service.set_favorite(project_id, user, favorite=True)


@router.delete("/{project_id}/favorite", response_model=ProjectResponse)
async def unfavorite_project(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectResponse:
    return await service.set_favorite(project_id, user, favorite=False)


@router.put("/{project_id}/home", response_model=ProjectHome)
async def set_project_home(
    project_id: UUID,
    data: ProjectHome,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectHome:
    return await service.set_home(project_id, data, user)


@router.patch("/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: UUID,
    data: ProjectPatch,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectResponse:
    return await service.update(project_id, data, user)


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: UUID,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> None:
    await service.delete(project_id, user)


@router.post(
    "/{project_id}/folders",
    response_model=ProjectFolderResponse,
    status_code=201,
)
async def create_project_folder(
    project_id: UUID,
    data: ProjectFolderCreate,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectFolderResponse:
    return await service.create_folder(project_id, data, user)


@router.put("/{project_id}/arrange", response_model=ProjectTreeResponse)
async def arrange_project(
    project_id: UUID,
    data: ProjectArrange,
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> ProjectTreeResponse:
    return await service.arrange(project_id, data, user)


@router.get(
    "/{project_id}/folders",
    response_model=list[ProjectFolderSearchResponse],
)
async def search_project_folders(
    project_id: UUID,
    query: str = Query(default="", max_length=255),
    limit: int = Query(default=20, ge=1, le=50),
    user: UserDB = Depends(get_current_user),
    service: ProjectService = Depends(get_project_service),
) -> list[ProjectFolderSearchResponse]:
    return await service.search_folders(
        project_id,
        user,
        query=query,
        limit=limit,
    )
