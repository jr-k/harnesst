from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from mcp.server.mcpserver import MCPServer

from app.mcp.management import register_management_tools
from app.threads.models import FIRST_PARTY_SOURCES
from app.threads.schemas import ThreadCreate
from tests.conftest import TEST_WORKSPACE_ID


async def test_created_conversation_is_listed_in_the_sidebar(mock_db, current_user):
    server = MCPServer("test")
    register_management_tools(server)
    create_conversation = server._tool_manager._tools["create_conversation"].fn

    @asynccontextmanager
    async def session(_ctx):
        yield mock_db, current_user, TEST_WORKSPACE_ID

    data = ThreadCreate(agent_id=uuid4(), first_message_content="Follow-up")
    with (
        patch("app.mcp.management.tool_session", session),
        patch("app.mcp.management._require_agent", AsyncMock()),
        patch("app.mcp.management.ThreadService") as service_cls,
    ):
        create = service_cls.return_value.create = AsyncMock(return_value={})
        await create_conversation(data=data, ctx=MagicMock())

    create.assert_awaited_once()
    # Positional: data, user id, source.
    assert create.await_args.args[2] in FIRST_PARTY_SOURCES
