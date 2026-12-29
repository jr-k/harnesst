from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import get_current_user
from app.threads.tags.schemas import (
    ThreadTagCreate,
    ThreadTagPatch,
    ThreadTagResponse,
)
from app.threads.tags.service import ThreadTagService, get_thread_tag_service
from app.users.models import UserDB


# Not under `/threads`, where `/{thread_id}` would catch it.
router = APIRouter(prefix="/thread-tags", tags=["threads"])


@router.get("/")
async def list_thread_tags(
    current_user: UserDB = Depends(get_current_user),
    service: ThreadTagService = Depends(get_thread_tag_service),
) -> list[ThreadTagResponse]:
    return await service.list(current_user.id)


@router.post("/", status_code=201)
async def create_thread_tag(
    data: ThreadTagCreate,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadTagService = Depends(get_thread_tag_service),
) -> ThreadTagResponse:
    return await service.create(data, current_user.id)


@router.patch("/{tag_id}")
async def update_thread_tag(
    tag_id: UUID,
    data: ThreadTagPatch,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadTagService = Depends(get_thread_tag_service),
) -> ThreadTagResponse:
    return await service.update(tag_id, data, current_user.id)


@router.delete("/{tag_id}", status_code=204)
async def delete_thread_tag(
    tag_id: UUID,
    current_user: UserDB = Depends(get_current_user),
    service: ThreadTagService = Depends(get_thread_tag_service),
) -> None:
    await service.delete(tag_id, current_user.id)
