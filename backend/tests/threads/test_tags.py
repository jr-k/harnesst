from datetime import datetime
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.exceptions import AlreadyExistsError, NotFoundError
from app.threads.models import ThreadDB
from app.threads.repository import ThreadRepository
from app.threads.schemas import ThreadTagUpdate
from app.threads.service import ThreadService
from app.threads.tags.models import ThreadTagDB
from app.threads.tags.schemas import ThreadTagCreate, ThreadTagPatch
from app.threads.tags.service import ThreadTagService
from tests.conftest import TEST_WORKSPACE_ID


def make_tag(user_id, name="Later", color="#0984E3") -> ThreadTagDB:
    return ThreadTagDB(
        workspace_id=TEST_WORKSPACE_ID, user_id=user_id, name=name, color=color
    )


@pytest.fixture
def service(mock_db, monkeypatch) -> ThreadTagService:
    monkeypatch.setattr("app.threads.tags.service.stage_workspace_event", AsyncMock())
    service = ThreadTagService(mock_db, TEST_WORKSPACE_ID)
    service.repository = AsyncMock()
    return service


def test_payload_is_normalized():
    tag = ThreadTagCreate.model_validate({"name": "  Later ", "color": "#0984e3"})
    assert (tag.name, tag.color) == ("Later", "#0984E3")


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "   ", "color": "#0984E3"},
        {"name": "x" * 41, "color": "#0984E3"},
        {"name": "Later", "color": "blue"},
        {"name": "Later", "color": "#0984E3;x"},
    ],
)
def test_invalid_payload_is_rejected(payload):
    with pytest.raises(ValidationError):
        ThreadTagCreate.model_validate(payload)


def test_patch_cannot_clear_a_field():
    with pytest.raises(ValidationError):
        ThreadTagPatch.model_validate({"name": None})


async def test_create_refuses_a_name_already_used(service):
    user_id = uuid4()
    service.repository.get_by_name.return_value = make_tag(user_id)
    with pytest.raises(AlreadyExistsError):
        await service.create(ThreadTagCreate(name="later", color="#0984E3"), user_id)
    service.repository.create.assert_not_called()


async def test_a_tag_can_change_the_case_of_its_own_name(service):
    tag = make_tag(uuid4())
    service.repository.get_owned.return_value = tag
    service.repository.get_by_name.return_value = tag
    service.repository.update.return_value = tag
    await service.update(tag.id, ThreadTagPatch(name="LATER"), tag.user_id)
    service.repository.update.assert_awaited_once()


async def test_someone_elses_tag_is_not_found(service):
    service.repository.get_owned.return_value = None
    with pytest.raises(NotFoundError):
        await service.delete(uuid4(), uuid4())
    service.repository.delete.assert_not_called()


async def test_a_thread_only_takes_its_owners_tags(mock_db, monkeypatch):
    thread = ThreadDB(workspace_id=TEST_WORKSPACE_ID, user_id=uuid4(), agent_id=uuid4())
    service = ThreadService(mock_db, TEST_WORKSPACE_ID)
    service.repository = AsyncMock()
    service.repository.lock.return_value = thread
    get_owned = AsyncMock(return_value=None)
    monkeypatch.setattr(
        "app.threads.tags.repository.ThreadTagRepository.get_owned", get_owned
    )
    tag_id = uuid4()
    with pytest.raises(NotFoundError):
        await service.update_tag(thread.id, ThreadTagUpdate(tag_id=tag_id))
    get_owned.assert_awaited_once_with(tag_id, thread.user_id)
    service.repository.set_tag_id.assert_not_called()


async def test_tagging_keeps_the_last_activity(mock_db):
    await ThreadRepository(mock_db, TEST_WORKSPACE_ID).set_tag_id("t1", uuid4())
    sql = str(mock_db.execute.await_args.args[0])
    assert "updated_at=threads.updated_at" in sql


def test_only_the_owner_tags_a_thread(client: TestClient, mock_db, current_user):
    thread = ThreadDB(
        workspace_id=TEST_WORKSPACE_ID,
        user_id=uuid4(),
        agent_id=uuid4(),
        created_at=datetime.now(),
    )
    result = MagicMock()
    result.scalar_one_or_none.return_value = thread
    mock_db.execute.return_value = result
    response = client.put(f"/threads/{thread.id}/tag", json={"tag_id": None})
    assert response.status_code == 403
    assert thread.user_id != current_user.id


@pytest.mark.parametrize(
    ("params", "clause"),
    [
        ({"tag_id": str(uuid4())}, "threads.tag_id = "),
        ({"tagged": "true"}, "threads.tag_id IS NOT NULL"),
        ({"tagged": "false"}, "threads.tag_id IS NULL"),
    ],
)
@pytest.mark.usefixtures("current_user")
def test_threads_are_filtered_by_tag(client: TestClient, mock_db, params, clause):
    count = MagicMock()
    count.scalar_one.return_value = 0
    rows = MagicMock()
    rows.all.return_value = []
    mock_db.execute.side_effect = [count, rows]
    assert client.get("/threads/", params=params).status_code == 200
    assert clause in str(mock_db.execute.await_args_list[1].args[0])
