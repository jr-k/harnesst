import logging
from datetime import datetime
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Query,
    Request,
    UploadFile,
)
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.service import AgentService, get_agent_service
from app.agents.models import EffectivePermission
from app.auth.dependencies import detect_auth_method, get_current_user
from app.codebases.runtime import discard_working_copy
from app.database import get_db
from app.exceptions import PermissionDeniedError
from app.pagination import Page, PageParams, SortDirection
from app.threads.dependencies import resolve_viewer_role
from app.threads.models import ThreadSource
from app.threads.schemas import (
    ThreadArchiveFilter,
    ThreadArchiveUpdate,
    ThreadBulkPlacementResponse,
    ThreadBulkPlacementUpdate,
    ThreadCodeModeUpdate,
    ThreadCompletionFilter,
    ThreadCompletionUpdate,
    ThreadCreate,
    ThreadMemoriesUpdate,
    ThreadModelUpdate,
    ThreadNotificationsUpdate,
    ThreadOrder,
    ThreadPatch,
    ThreadPlacementFilter,
    ThreadPlacementUpdate,
    ThreadReadFilter,
    ThreadReadStateResponse,
    ThreadReadStateUpdate,
    ThreadResourcesPatch,
    ThreadResponse,
    ThreadSort,
    ThreadStartCreate,
    ThreadTagUpdate,
    ThreadTurnAction,
)
from app.threads.service import (
    ThreadService,
    get_thread_service,
    get_thread_service_before_response,
)
from app.threads.titles import schedule_thread_title
from app.users.models import UserDB, WorkspaceRole


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/threads", tags=["threads"])


@router.post("/start")
async def start_thread(
    request: Request,
    payload: str = Form(),
    files: list[UploadFile] | None = File(default=None),
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
    agent_service: AgentService = Depends(get_agent_service),
) -> ThreadResponse:
    """Create a thread and its first durable run as one operation."""
    try:
        data = ThreadStartCreate.model_validate_json(payload)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc
    source = (
        ThreadSource.web
        if detect_auth_method(request, current_user) == "cookie"
        else ThreadSource.api
    )
    await agent_service.require_permission(
        data.thread.agent_id,
        at_least=EffectivePermission.member,
        action="use this agent",
        user_id=current_user.id,
        user_role=current_user.role,
        user_team_id=current_user.team_id,
    )
    thread = await service.create_with_initial_run(
        data,
        files or [],
        current_user.id,
        source,
        placement_user=current_user,
    )
    # Committed by the service, so the background task can read it.
    schedule_thread_title(
        thread.id,
        data.message_text,
        [upload.filename for upload in files or [] if upload.filename],
    )
    return thread


@router.get("/{thread_id}")
async def read_thread(
    thread_id: str,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
    agent_service: AgentService = Depends(get_agent_service),
) -> dict:
    """Thread metadata (`thread`, with its agent), the caller's viewer role and
    the first message as it was sent (the title no longer holds it).

    The conversation is not here. The client hydrates it from the protocol
    snapshot (`GET /threads/{id}/state`), and this endpoint used to ship the
    same messages a second time — for a heavy thread, 16 MB twice per page
    load — so it no longer opens the checkpoint at all. Interrupt state comes
    from the snapshot's `next` / `tasks`.
    """
    thread = await service.get(thread_id)
    viewer_role = await resolve_viewer_role(thread, current_user, agent_service)
    thread_read = await service.get_with_agent(thread_id, current_user.id)
    return {
        "thread": thread_read,
        "viewer_role": viewer_role,
        "initial_prompt": thread.initial_prompt,
    }


@router.get("/")
async def get_threads(
    page: PageParams = Depends(),
    q: str | None = Query(default=None, max_length=255),
    project_id: UUID | None = None,
    folder_id: UUID | None = None,
    codebase_id: UUID | None = None,
    placement: ThreadPlacementFilter = "all",
    read_status: ThreadReadFilter = "all",
    completion: ThreadCompletionFilter = "all",
    archived: ThreadArchiveFilter = "unarchived",
    source: ThreadSource | None = None,
    exclude_source: ThreadSource | None = None,
    has_codebase: bool | None = None,
    tag_id: UUID | None = None,
    tagged: bool | None = None,
    created_from: datetime | None = None,
    created_before: datetime | None = None,
    order: ThreadOrder = "created",
    sort: ThreadSort | None = None,
    direction: SortDirection = "asc",
    include_api: bool = False,
    ids: list[UUID] | None = Query(default=None, max_length=200),
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> Page[ThreadResponse]:
    return await service.list(
        current_user.id,
        page,
        query=q,
        thread_ids=ids,
        project_id=project_id,
        folder_id=folder_id,
        codebase_id=codebase_id,
        placement=placement,
        read_status=read_status,
        completion=completion,
        archived=archived,
        source=source,
        exclude_source=exclude_source,
        has_codebase=has_codebase,
        tag_id=tag_id,
        tagged=tagged,
        created_from=created_from,
        created_before=created_before,
        order=order,
        sort=sort,
        direction=direction,
        include_api=include_api,
    )


@router.put("/placement/bulk")
async def update_thread_placements(
    data: ThreadBulkPlacementUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadBulkPlacementResponse:
    return await service.update_placements(data, current_user)


@router.post("/")
async def create_thread(
    thread_data: ThreadCreate,
    request: Request,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
    agent_service: AgentService = Depends(get_agent_service),
) -> ThreadResponse:
    source = (
        ThreadSource.web
        if detect_auth_method(request, current_user) == "cookie"
        else ThreadSource.api
    )
    await agent_service.require_permission(
        thread_data.agent_id,
        at_least=EffectivePermission.member,
        action="use this agent",
        user_id=current_user.id,
        user_role=current_user.role,
        user_team_id=current_user.team_id,
    )
    return await service.create(
        thread_data,
        current_user.id,
        source,
        placement_user=current_user,
    )


@router.patch("/{thread_id}")
async def update_thread(
    thread_id: str,
    data: ThreadPatch,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update(thread_id, data)


@router.put("/{thread_id}/model")
async def update_thread_model(
    thread_id: str,
    data: ThreadModelUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_model(thread_id, data)


@router.put("/{thread_id}/memories")
async def update_thread_memories(
    thread_id: str,
    data: ThreadMemoriesUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_memories(thread_id, data)


@router.put("/{thread_id}/code-mode")
async def update_thread_code_mode(
    thread_id: str,
    data: ThreadCodeModeUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_code_mode(thread_id, data)


@router.put("/{thread_id}/tag")
async def update_thread_tag(
    thread_id: str,
    data: ThreadTagUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_tag(thread_id, data)


@router.put("/{thread_id}/notifications")
async def update_thread_notifications(
    thread_id: str,
    data: ThreadNotificationsUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_notifications(thread_id, data)


@router.put("/{thread_id}/resources")
async def update_thread_resources(
    thread_id: str,
    data: ThreadResourcesPatch,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_resources(thread_id, data)


@router.post("/{thread_id}/rewind")
async def rewind_thread(
    thread_id: str,
    data: ThreadTurnAction,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    """Take a user message and everything after it out of the conversation."""
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.rewind(thread_id, data.message_id)


@router.post("/{thread_id}/rewind/undo")
async def undo_thread_rewind(
    thread_id: str,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.undo_rewind(thread_id)


@router.post("/{thread_id}/fork")
async def fork_thread(
    thread_id: str,
    data: ThreadTurnAction,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service_before_response),
    agent_service: AgentService = Depends(get_agent_service),
) -> ThreadResponse:
    """A new conversation holding this one up to the given user message's
    answer. The source conversation is left as it is."""
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to fork this thread")
    await agent_service.require_permission(
        thread.agent_id,
        at_least=EffectivePermission.member,
        action="use this agent",
        user_id=current_user.id,
        user_role=current_user.role,
        user_team_id=current_user.team_id,
    )
    return await service.fork(thread_id, data.message_id)


@router.put("/{thread_id}/placement")
async def update_thread_placement(
    thread_id: str,
    data: ThreadPlacementUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_placement(thread_id, data, current_user)


@router.put("/{thread_id}/completion")
async def update_thread_completion(
    thread_id: str,
    data: ThreadCompletionUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    if thread.user_id != current_user.id and current_user.role != WorkspaceRole.admin:
        raise PermissionDeniedError("Not authorized to edit this thread")
    return await service.update_completion(thread_id, data)


@router.put("/{thread_id}/archive")
async def update_thread_archive(
    thread_id: str,
    data: ThreadArchiveUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
) -> ThreadResponse:
    thread = await service.get(thread_id)
    # Same reach as deletion, without the deletion permission: archiving is
    # how a user who may not delete conversations puts them away.
    if thread.user_id != current_user.id and current_user.role != WorkspaceRole.admin:
        raise PermissionDeniedError("Not authorized to archive this thread")
    return await service.update_archive(thread_id, data)


@router.put("/{thread_id}/read-state")
async def update_thread_read_state(
    thread_id: str,
    data: ThreadReadStateUpdate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
    agent_service: AgentService = Depends(get_agent_service),
) -> ThreadReadStateResponse:
    thread = await service.get(thread_id)
    await resolve_viewer_role(thread, current_user, agent_service)
    return await service.update_read_state(thread_id, current_user.id, data)


@router.delete("/{thread_id}", status_code=204)
async def delete_thread(
    thread_id: str,
    background_tasks: BackgroundTasks,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadService = Depends(get_thread_service),
    db: AsyncSession = Depends(get_db),  # dependency-cached: the service's session
) -> None:
    if not current_user.can_delete_threads:
        raise PermissionDeniedError("Conversation deletion is not allowed")
    thread = await service.get(thread_id)
    # The service is scoped to the active workspace, where admins may delete
    # any conversation.
    if thread.user_id != current_user.id and current_user.role != WorkspaceRole.admin:
        raise PermissionDeniedError("Not authorized to delete this thread")
    # Read before the delete: the committed row can no longer be loaded.
    background_tasks.add_task(
        discard_working_copy,
        thread.workspace_id,
        thread.id,
        codebase_id=thread.codebase_id,
        sandbox_id=thread.sandbox_id,
        sandbox_source_id=thread.sandbox_source_id,
    )
    await service.delete(thread_id)
    # Commit the row delete BEFORE purging checkpoints — the order
    # `purge_checkpoints` documents, and the reverse of what this endpoint used
    # to do. Checkpoints live on a separate auto-committed connection and cannot
    # be rolled back, so purging first meant a failed commit left a thread whose
    # entire history was irrecoverably gone (design review §5.5). The other
    # direction fails safe: a purge that errors leaves a deleted thread's
    # checkpoints orphaned, which is invisible and reclaimable.
    await db.commit()
    # Past the commit the delete has happened, so a purge failure must not turn
    # into a 500: the client would retry and get a 404 for a thread that really
    # is gone. Orphaned checkpoints are invisible and reclaimable; a confusing
    # error on a successful operation is not. Logged loudly so they can be.
    try:
        await service.purge_checkpoints([thread_id])
    except Exception:
        logger.exception(
            "Thread %s was deleted but its checkpoints could not be purged; "
            "they are now orphaned",
            thread_id,
        )
