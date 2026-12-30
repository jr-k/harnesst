import asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from langchain_core.messages import AIMessage

from app.threads import titles
from app.threads.service import ThreadService
from tests.conftest import TEST_WORKSPACE_ID


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Budget prévisionnel 2027", "Budget prévisionnel 2027"),
        ('"Plan de formation infirmiers."', "Plan de formation infirmiers"),
        ("**Titre : Relecture du contrat**\n\nVoilà !", "Relecture du contrat"),
        (
            "one two three four five six seven eight nine",
            "one two three four five six seven",
        ),
        ("会" * 200, "会" * titles.MAX_TITLE_CHARS),
        ("  \n**\n", None),
        ("", None),
    ],
)
def test_clean_title(raw, expected):
    assert titles.clean_title(raw) == expected


@pytest.fixture
def pipeline():
    """`name_thread` with its database and provider replaced."""
    thread = MagicMock(id="t1", workspace_id=TEST_WORKSPACE_ID)
    thread.first_message_content = "the message"
    model = MagicMock()
    model.ainvoke = AsyncMock(return_value=AIMessage("A short title"))
    service = MagicMock(apply_generated_title=AsyncMock())
    with (
        patch.object(titles, "AsyncSessionLocal") as session,
        patch.object(titles, "ThreadRepository") as repository,
        patch.object(titles, "_title_model", AsyncMock(return_value=model)),
        patch.object(titles.UsageAttribution, "for_thread", AsyncMock()),
        patch.object(titles, "ThreadService", return_value=service),
    ):
        session.return_value.__aenter__ = AsyncMock(return_value=AsyncMock())
        session.return_value.__aexit__ = AsyncMock(return_value=None)
        repository.return_value.get = AsyncMock(return_value=thread)
        yield MagicMock(model=model, service=service, repository=repository)


async def test_names_the_thread_and_records_the_call(pipeline):
    await titles.name_thread("t1", "x" * 10_000)

    messages = pipeline.model.ainvoke.await_args.args[0]
    assert len(messages[1].content) == titles.MAX_PROMPT_CHARS
    config = pipeline.model.ainvoke.await_args.kwargs["config"]
    assert isinstance(config["callbacks"][0], titles.UsageRecorder)
    pipeline.service.apply_generated_title.assert_awaited_once_with(
        "t1", previous="the message", title="A short title"
    )


async def test_an_empty_reply_keeps_the_message(pipeline):
    pipeline.model.ainvoke.return_value = AIMessage("")
    await titles.name_thread("t1", "hello")
    pipeline.service.apply_generated_title.assert_not_awaited()


async def test_a_deleted_thread_calls_no_model(pipeline):
    pipeline.repository.return_value.get.return_value = None
    await titles.name_thread("t1", "hello")
    pipeline.model.ainvoke.assert_not_awaited()


async def test_a_provider_failure_never_escapes_the_task():
    with patch.object(titles, "name_thread", AsyncMock(side_effect=RuntimeError)):
        titles.schedule_thread_title("t1", "hello")
        await asyncio.gather(*titles._tasks)


async def test_schedule_names_from_files_only_without_text():
    with patch.object(titles, "name_thread", AsyncMock()) as name:
        titles.schedule_thread_title("t1", "  ", ["devis.pdf"])
        titles.schedule_thread_title("t2", " hello ", ["devis.pdf"])
        titles.schedule_thread_title("t3", None)
        await asyncio.gather(*titles._tasks)
    assert [call.args for call in name.await_args_list] == [
        ("t1", "Attached files: devis.pdf"),
        ("t2", "hello"),
    ]


async def _title_model(quick, own):
    thread = MagicMock(id="t1", model_id="big", credential_source=None, user_id=uuid4())
    with (
        patch.object(titles, "ModelService") as service,
        patch.object(titles, "ChatModelFactory") as factory,
    ):
        service.return_value.resolve_quick = AsyncMock(return_value=quick)
        service.return_value.ensure_available = AsyncMock(return_value=own)
        await titles._title_model(AsyncMock(), thread)
    return factory.return_value.create.call_args


async def test_prefers_the_quick_model_at_minimal_effort():
    quick = MagicMock(minimal_reasoning_effort="minimal")
    call = await _title_model(quick, MagicMock())
    assert call.args[1] is quick.runtime_model_id
    assert call.kwargs["reasoning_effort"] == "minimal"


async def test_falls_back_to_the_conversation_model():
    own = MagicMock()
    call = await _title_model(None, own)
    assert call.args[1] is own.runtime_model_id


@pytest.mark.parametrize("replaced", [True, False])
async def test_a_renamed_thread_is_left_alone(replaced):
    service = ThreadService(AsyncMock(), TEST_WORKSPACE_ID)
    service.repository = MagicMock(replace_title=AsyncMock(return_value=replaced))
    service.get = AsyncMock()
    service._stage_conversation_changed = AsyncMock()

    await service.apply_generated_title("t1", previous="message", title="Title")

    assert service._stage_conversation_changed.await_count == int(replaced)
