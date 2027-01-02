"""Archiving a trigger: always paused, never fired, brought back paused."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest

import app.triggers.service as triggers_mod
from app.exceptions import DomainValidationError
from app.triggers.models import TriggerDB, TriggerType
from app.triggers.schemas import TriggerPatch
from app.triggers.service import TriggerService
from app.users.models import UserDB, WorkspaceRole
from tests.conftest import TEST_WORKSPACE_ID


NEXT_RUN = datetime(2030, 1, 1, tzinfo=UTC)


@pytest.fixture
def owner() -> UserDB:
    user = MagicMock(spec=UserDB)
    user.id = uuid4()
    user.role = WorkspaceRole.editor
    return user


def _trigger(owner_id, **overrides) -> TriggerDB:
    fields = {
        "id": uuid4(),
        "workspace_id": TEST_WORKSPACE_ID,
        "owner_id": owner_id,
        "name": "Digest",
        "instructions": "Summarize",
        "agent_id": uuid4(),
        "trigger_type": TriggerType.schedule,
        "cron_expression": "0 9 * * *",
        "timezone": "UTC",
        "is_active": True,
        "next_run_at": NEXT_RUN,
    }
    return TriggerDB(**(fields | overrides))


@pytest.fixture
def service(monkeypatch):
    def build(trigger: TriggerDB) -> TriggerService:
        svc = TriggerService(AsyncMock(add=MagicMock()), TEST_WORKSPACE_ID)
        svc.repository.get_for_update = AsyncMock(return_value=trigger)
        svc._validate_team_ids = AsyncMock()
        svc._ensure_agent_scope = AsyncMock()
        svc._ensure_agent_usable = AsyncMock()
        svc._to_responses = AsyncMock(return_value=[MagicMock()])
        return svc

    monkeypatch.setattr(
        triggers_mod,
        "ProjectService",
        MagicMock(
            return_value=MagicMock(
                validate_placement=AsyncMock(return_value=(None, None))
            )
        ),
    )
    monkeypatch.setattr(triggers_mod, "stage_workspace_event", AsyncMock())
    return build


async def test_archiving_pauses_and_clears_the_schedule(service, owner):
    trigger = _trigger(owner.id)

    await service(trigger).update(trigger.id, TriggerPatch(archived=True), owner)

    assert trigger.archived_at is not None
    assert trigger.is_active is False
    assert trigger.next_run_at is None


async def test_unarchiving_leaves_the_trigger_paused(service, owner):
    trigger = _trigger(
        owner.id, is_active=False, next_run_at=None, archived_at=datetime.now(UTC)
    )

    await service(trigger).update(trigger.id, TriggerPatch(archived=False), owner)

    assert trigger.archived_at is None
    assert trigger.is_active is False
    assert trigger.next_run_at is None


async def test_resuming_an_archived_trigger_unarchives_it(service, owner):
    trigger = _trigger(
        owner.id, is_active=False, next_run_at=None, archived_at=datetime.now(UTC)
    )

    await service(trigger).update(trigger.id, TriggerPatch(is_active=True), owner)

    assert trigger.archived_at is None
    assert trigger.is_active is True
    assert trigger.next_run_at is not None


async def test_other_edits_keep_the_trigger_archived(service, owner):
    archived_at = datetime.now(UTC)
    trigger = _trigger(
        owner.id, is_active=False, next_run_at=None, archived_at=archived_at
    )

    await service(trigger).update(trigger.id, TriggerPatch(name="Renamed"), owner)

    assert trigger.name == "Renamed"
    assert trigger.archived_at == archived_at


async def test_archiving_and_activating_together_is_refused(service, owner):
    trigger = _trigger(owner.id)

    with pytest.raises(DomainValidationError):
        await service(trigger).update(
            trigger.id, TriggerPatch(archived=True, is_active=True), owner
        )


async def test_an_archived_trigger_cannot_be_run_by_hand(service, owner):
    trigger = _trigger(
        owner.id, is_active=False, next_run_at=None, archived_at=datetime.now(UTC)
    )

    with pytest.raises(DomainValidationError, match="Unarchive"):
        await service(trigger).run_now(trigger.id, owner)
