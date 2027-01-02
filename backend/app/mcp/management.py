"""Additional management tools exposed by harnesst's own MCP server."""

from __future__ import annotations

import logging
from typing import Any, Literal
from uuid import UUID

from mcp.server.mcpserver import Context, MCPServer
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field

from app.agents.core.service import AgentService
from app.agents.mcp_servers.service import AgentMCPServerService
from app.agents.models import EffectivePermission, ToolStatus
from app.agents.schemas import (
    AgentMCPServerCreate,
    AgentMCPServerPatch,
    AgentMCPServerResponse,
    AgentPermissionCreate,
    AgentSubagentResponse,
)
from app.appearance.schemas import InstanceAppearancePatch
from app.appearance.service import InstanceAppearanceService
from app.auth.configuration import SSOProvider, WorkspaceAuthenticationService
from app.auth.schemas import WorkspaceAuthenticationUpdate
from app.database import get_checkpointer
from app.database_connections.schemas import (
    DatabaseConnectionCreate,
    DatabaseConnectionDuplicate,
    DatabaseConnectionPatch,
)
from app.database_connections.service import DatabaseConnectionService
from app.exceptions import DomainValidationError, NotFoundError, PermissionDeniedError
from app.integrations.slack.schemas import AgentSlackBotUpdate
from app.integrations.slack.service import AgentSlackBotService
from app.integrations.whatsapp.schemas import (
    WhatsAppConnectionUpdate,
    WhatsAppWorkspaceSettingsUpdate,
)
from app.integrations.whatsapp.service import (
    WhatsAppConnectionService,
    WhatsAppWorkspaceSettingsService,
)
from app.invites.schemas import InviteCreate
from app.invites.service import InviteService
from app.mcp.client.connectivity import test_connection
from app.mcp.client.storage import TokenStorageFactory
from app.mcp.context import current_mcp_client_id, to_json, tool_session
from app.mcp.servers.schemas import MCPServerCreate, MCPServerPatch
from app.mcp.servers.service import MCPServerService
from app.model_providers.service import ModelService
from app.notifications.schemas import SlackNotificationSettingsUpdate
from app.notifications.service import SlackNotificationSettingsService
from app.observability.schemas import WorkspaceObservabilityUpdate
from app.observability.service import WorkspaceObservabilityService
from app.pagination import PageParams
from app.projects.schemas import (
    ProjectArrange,
    ProjectConfigUpdate,
    ProjectContextArrange,
    ProjectContextFileCreate,
    ProjectContextFileUpdate,
    ProjectContextFolderColor,
    ProjectContextFolderCreate,
    ProjectContextFolderMove,
    ProjectContextLinkKind,
    ProjectCreate,
    ProjectFolderCreate,
    ProjectFolderPatch,
    ProjectOrder,
    ProjectPatch,
    ProjectTableOperations,
    ProjectTodoItemCreate,
    ProjectTodoItemMove,
    ProjectTodoItemPatch,
)
from app.projects.service import ProjectService
from app.runtime.hitl import load_interrupt_scopes, pending_approval_requests
from app.runtime.runs.schemas import RunResponse, queued_prompt_input
from app.runtime.runs.service import RunService
from app.sandbox.schemas import SandboxCreate, SandboxPatch
from app.sandbox.service import SandboxService
from app.skills.schemas import SkillSourceCreate, SkillSourcePatch
from app.skills.service import SkillService
from app.skills.sources.service import SkillSourceService
from app.teams.schemas import TeamCreate, TeamPatch
from app.teams.service import TeamService
from app.threads.models import ThreadSource
from app.threads.schemas import (
    ThreadArchiveUpdate,
    ThreadBulkPlacementUpdate,
    ThreadCompletionUpdate,
    ThreadCreate,
    ThreadModelUpdate,
    ThreadPatch,
    ThreadPlacementUpdate,
    ThreadReadStateUpdate,
    ThreadResourcesPatch,
)
from app.threads.service import ThreadService
from app.triggers.schemas import TriggerCreate, TriggerPatch
from app.triggers.service import TriggerService
from app.users.models import UserDB, UserModelAccess, WorkspaceRole
from app.users.schemas import UserPatch, UserRolePatch, UserTeamPatch
from app.users.service import UserService
from app.workspaces.schemas import WorkspacePatch
from app.workspaces.service import WorkspaceService


logger = logging.getLogger(__name__)


class MCPUserPatch(BaseModel):
    """Administrative user fields safe to change through an agent."""

    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    can_create_workspace: bool | None = None
    can_delete_threads: bool | None = None
    model_access: UserModelAccess | None = Field(
        default=None,
        description=(
            "Which credentials pay for the user's models: account (their own "
            "subscription), api_key (the workspace key) or both. Overrides the "
            "workspace's choice; an explicit null follows the workspace again."
        ),
    )


class MCPApprovalDecision(BaseModel):
    """One explicit answer to a pending tool call."""

    tool_call_id: str
    type: Literal["approve", "reject"]


async def _require_agent(
    service: AgentService,
    user: UserDB,
    agent_id: UUID,
    permission: EffectivePermission,
    action: str,
    *,
    include_archived: bool = False,
) -> None:
    await service.require_permission(
        agent_id,
        at_least=permission,
        action=action,
        user_id=user.id,
        user_role=user.role,
        user_team_id=user.team_id,
        include_archived=include_archived,
    )


async def _authorize_conversation(ctx: Context, thread_id: str) -> tuple[UUID, UUID]:
    """Resolve an owned conversation and release its DB transaction."""
    async with tool_session(ctx) as (db, user, workspace_id):
        thread = await ThreadService(db, workspace_id).get(thread_id)
        if thread.user_id != user.id:
            raise NotFoundError("Thread not found")
        await _require_agent(
            AgentService(db, workspace_id),
            user,
            thread.agent_id,
            EffectivePermission.member,
            "use this agent",
            include_archived=True,
        )
        return workspace_id, user.id


def _apply_tool_annotations(mcp: MCPServer) -> None:
    """Attach safety hints after all tools are registered."""
    manager = getattr(mcp, "_tool_manager", None)
    tools = getattr(manager, "_tools", {})
    read_prefixes = (
        "list_",
        "get_",
        "search_",
        "preview_",
        "check_",
        "test_",
        "discover_",
        "is_",
    )
    destructive_prefixes = (
        "delete_",
        "remove_",
        "revoke_",
        "reset_",
        "clear_",
        "archive_",
        "disconnect_",
        "unlink_",
        "cancel_",
    )
    idempotent_prefixes = (
        "arrange_",
        "update_",
        "set_",
        "rename_",
        "enable_",
        "disable_",
        "restore_",
    )
    open_world_names = {
        "add_agent_mcp_server",
        "sync_agent_mcp_server_tools",
        "list_mcp_server_tools",
        "test_mcp_server",
        "preview_skill_source",
        "plan_skill_source_sync",
        "sync_skill_source",
    }
    read_only_names = {"plan_skill_source_sync"}
    destructive_names = {"permanently_delete_agent"}
    for name, tool in tools.items():
        read_only = name.startswith(read_prefixes) or name in read_only_names
        destructive = name.startswith(destructive_prefixes) or name in destructive_names
        tool.annotations = ToolAnnotations(
            readOnlyHint=read_only,
            destructiveHint=destructive,
            idempotentHint=read_only or name.startswith(idempotent_prefixes),
            openWorldHint=name in open_world_names,
        )


def register_management_tools(mcp: MCPServer) -> None:
    # Conversations

    @mcp.tool()
    async def create_conversation(data: ThreadCreate, ctx: Context) -> dict[str, Any]:
        """Create a conversation owned by the caller, listed in their sidebar."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                data.agent_id,
                EffectivePermission.member,
                "use this agent",
            )
            return to_json(
                await ThreadService(db, workspace_id).create(
                    data,
                    user.id,
                    ThreadSource.api,
                    placement_user=user,
                )
            )

    @mcp.tool()
    async def rename_conversation(
        thread_id: str, data: ThreadPatch, ctx: Context
    ) -> dict[str, Any]:
        """Rename one conversation owned by the caller.

        Pass the new title in `data.first_message_content`. Use
        `search_conversations` to find the `thread_id` from a title.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(await service.update(thread_id, data))

    @mcp.tool()
    async def set_conversation_model(
        thread_id: str, data: ThreadModelUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Change the model used by one conversation owned by the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(await service.update_model(thread_id, data))

    @mcp.tool()
    async def set_conversation_resources(
        thread_id: str, data: ThreadResourcesPatch, ctx: Context
    ) -> dict[str, Any]:
        """Enable or disable this conversation's agent resources."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(await service.update_resources(thread_id, data))

    @mcp.tool()
    async def set_conversation_read_state(
        thread_id: str, is_unread: bool, ctx: Context
    ) -> dict[str, Any]:
        """Mark one owned conversation as unread or read for the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(
                await service.update_read_state(
                    thread_id,
                    user.id,
                    ThreadReadStateUpdate(is_unread=is_unread),
                )
            )

    @mcp.tool()
    async def set_conversation_completion(
        thread_id: str, completed: bool, ctx: Context
    ) -> dict[str, Any]:
        """Complete or reopen one conversation owned by the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(
                await service.update_completion(
                    thread_id,
                    ThreadCompletionUpdate(completed=completed),
                )
            )

    @mcp.tool()
    async def set_conversation_archived(
        thread_id: str, archived: bool, ctx: Context
    ) -> dict[str, Any]:
        """Archive or unarchive one conversation owned by the caller.

        Archived conversations are hidden from the sidebar, projects and
        codebases but kept intact; search_conversations finds them with
        `archived="archived"`.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            return to_json(
                await service.update_archive(
                    thread_id,
                    ThreadArchiveUpdate(archived=archived),
                )
            )

    @mcp.tool()
    async def set_conversation_placement(
        thread_id: str, data: ThreadPlacementUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Move one owned conversation into a visible project and folder.

        Set both project_id and folder_id to null to remove it from a project.
        Moving into a shared project makes the conversation visible to that
        project's audience.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ThreadService(db, workspace_id).update_placement(
                    thread_id, data, user
                )
            )

    @mcp.tool()
    async def set_conversations_placement(
        data: ThreadBulkPlacementUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Atomically move up to 200 owned conversations to one placement.

        Use search_conversations first to select explicit conversation IDs.
        Set both project_id and folder_id to null to remove them from projects.
        Moving into a shared project makes them visible to that project's audience.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ThreadService(db, workspace_id).update_placements(data, user)
            )

    @mcp.tool()
    async def delete_conversation(thread_id: str, ctx: Context) -> dict[str, bool]:
        """Permanently delete one conversation owned by the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            if not user.can_delete_threads:
                raise PermissionDeniedError("Conversation deletion is not allowed")
            service = ThreadService(db, workspace_id)
            thread = await service.get(thread_id)
            if thread.user_id != user.id:
                raise NotFoundError("Thread not found")
            await service.delete(thread_id)
            # Checkpoints are an external side effect: commit the row first.
            await db.commit()
            try:
                await service.purge_checkpoints([thread_id])
            except Exception:  # noqa: BLE001
                logger.warning(
                    "Conversation %s was deleted but its checkpoints remain",
                    thread_id,
                    exc_info=True,
                )
            return {"deleted": True}

    @mcp.tool()
    async def send_conversation_message(
        thread_id: str, message: str, ctx: Context
    ) -> dict[str, Any]:
        """Start a durable conversation run and return immediately with its run id."""
        message = message.strip()
        if not message:
            raise DomainValidationError("A conversation message cannot be empty.")
        if len(message) > 100_000:
            raise DomainValidationError(
                "A conversation message cannot exceed 100000 characters."
            )
        workspace_id, user_id = await _authorize_conversation(ctx, thread_id)
        record = await RunService().create(
            thread_id=thread_id,
            user_id=str(user_id),
            input=queued_prompt_input(message),
        )
        if record.workspace_id != workspace_id:
            raise NotFoundError("Run not found")
        return to_json(RunResponse.from_record(record))

    @mcp.tool()
    async def list_conversation_runs(
        thread_id: str, ctx: Context
    ) -> list[dict[str, Any]]:
        """List durable runs for a conversation owned by the caller."""
        workspace_id, _ = await _authorize_conversation(ctx, thread_id)
        records = await RunService().list_for_thread(thread_id, workspace_id)
        return to_json([RunResponse.from_record(record) for record in records])

    @mcp.tool()
    async def get_conversation_run(
        thread_id: str, run_id: str, ctx: Context
    ) -> dict[str, Any]:
        """Read the operational status of one conversation run."""
        workspace_id, _ = await _authorize_conversation(ctx, thread_id)
        record = await RunService().get(run_id, workspace_id)
        if record.thread_id != thread_id:
            raise NotFoundError("Run not found")
        return to_json(RunResponse.from_record(record))

    @mcp.tool()
    async def list_active_conversation_runs(ctx: Context) -> list[dict[str, Any]]:
        """List the caller's currently pending or running conversation runs."""
        async with tool_session(ctx) as (db, user, workspace_id):
            user_id = str(user.id)
            await db.commit()
            records = await RunService().list_active_for_user(user_id, workspace_id)
        return to_json([RunResponse.from_record(record) for record in records])

    @mcp.tool()
    async def cancel_conversation_run(
        thread_id: str, run_id: str, ctx: Context
    ) -> dict[str, Any]:
        """Cancel one pending or running conversation run."""
        workspace_id, _ = await _authorize_conversation(ctx, thread_id)
        runs = RunService()
        record = await runs.get(run_id, workspace_id)
        if record.thread_id != thread_id:
            raise NotFoundError("Run not found")
        return to_json(RunResponse.from_record(await runs.cancel(run_id)))

    @mcp.tool()
    async def list_pending_conversation_approvals(
        thread_id: str, ctx: Context
    ) -> list[dict[str, Any]]:
        """List every pending tool-approval batch for a conversation."""
        await _authorize_conversation(ctx, thread_id)
        async with get_checkpointer() as checkpointer:
            scopes = await load_interrupt_scopes(checkpointer, thread_id)
        return [
            {
                "interrupt_id": scope.interrupt.id,
                "namespace": scope.namespace_path,
                "subagent_type": scope.subagent_type,
                "requests": pending_approval_requests(
                    scope.root,
                    scope.state,
                    interrupt_id=scope.interrupt.id,
                ),
            }
            for scope in scopes
        ]

    @mcp.tool()
    async def respond_to_conversation_approvals(
        thread_id: str,
        decisions: list[MCPApprovalDecision],
        ctx: Context,
        interrupt_id: str | None = None,
    ) -> dict[str, Any]:
        """Approve or reject all tool calls in one pending approval batch."""
        workspace_id, user_id = await _authorize_conversation(ctx, thread_id)
        serialized = [decision.model_dump() for decision in decisions]
        response = {
            "decisions": (
                serialized
                if interrupt_id is not None
                else [{"type": decision.type} for decision in decisions]
            )
        }
        resume = (
            {"interrupt_id": interrupt_id, **response}
            if interrupt_id is not None
            else response
        )
        record = await RunService().create(
            thread_id=thread_id,
            user_id=str(user_id),
            command={"resume": resume},
            multitask_strategy="enqueue",
        )
        if record.workspace_id != workspace_id:
            raise NotFoundError("Run not found")
        return to_json(RunResponse.from_record(record))

    # Projects

    @mcp.tool()
    async def list_projects(
        ctx: Context,
        query: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List visible projects in the caller's own order, optionally matching
        their name or description."""
        if not 1 <= limit <= 50:
            raise DomainValidationError("limit must be between 1 and 50")
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).list(
                    user, query=query, limit=limit
                )
            )

    @mcp.tool()
    async def order_projects(data: ProjectOrder, ctx: Context) -> list[dict[str, Any]]:
        """Set the order of the caller's projects, as a drag in the sidebar or
        on the projects page does.

        `project_ids` is the complete ordered list. The order is the caller's
        own: other users keep theirs. A visible project left out loses its rank
        and follows, by name. Returns every visible project in the new order.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await ProjectService(db, workspace_id).order(data, user))

    @mcp.tool()
    async def get_project(project_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read a visible project with its configuration, folders, and content."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).detail(project_id, user)
            )

    @mcp.tool()
    async def create_project(data: ProjectCreate, ctx: Context) -> dict[str, Any]:
        """Create a project owned by the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await ProjectService(db, workspace_id).create(data, user))

    @mcp.tool()
    async def update_project(
        project_id: UUID, data: ProjectPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update a managed project's name, emoji, group, description, or audience."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).update(project_id, data, user)
            )

    @mcp.tool()
    async def update_project_config(
        project_id: UUID, data: ProjectConfigUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Replace a managed project's system prompt at its current revision."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).update_config(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def delete_project(project_id: UUID, ctx: Context) -> dict[str, bool]:
        """Delete a managed project and detach its conversations and triggers."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await ProjectService(db, workspace_id).delete(project_id, user)
            return {"deleted": True}

    @mcp.tool()
    async def list_project_context_files(
        project_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List context files in a visible project.

        Each file is `markdown`, a `todo` list (see `kind`, and
        `todo_count`, `todo_done_count` and `todo_abandoned_count` for lists)
        or a `table` (`table_column_count`, `table_row_count`). Folders are the `/`
        segments of `path`; `list_project_context_folders` adds empty ones.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).list_context_files(
                    project_id, user
                )
            )

    @mcp.tool()
    async def get_project_context_file(file_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read one visible project context file, including its content.

        A todo list also returns `todo_items`, each with the `id` the todo
        item tools take. A table also returns `table`: its `columns` (`id`,
        `name`, `type`, and `target`, the table a relation column links to)
        and `rows` (`id`, `cells` keyed by column id), and `relation_targets`:
        what its reference cells and relation columns point to, by reference.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).get_context_file(file_id, user)
            )

    @mcp.tool()
    async def create_project_context_file(
        project_id: UUID,
        data: ProjectContextFileCreate,
        ctx: Context,
    ) -> dict[str, Any]:
        """Create a context file in a managed project.

        `path` is relative, ends in `.md`, and may contain folders
        (`specs/api.md`); missing folders are implied. Set `kind` to
        `markdown` (default) with `content`, or to `todo` with optional
        `todo_items` (`{text, status}`) to start a todo list the user can tick.
        An item `status` is `open` (default), `done`, or `abandoned`. Or set it
        to `table` with an optional `table`: `{columns: [{name, type}], rows:
        [{cells: {<column name or id>: value}}]}`, a spreadsheet the user edits.
        A column `type` is `text` (default), `number`, `percent` (`42.5` for
        42.5 %), `date` (`YYYY-MM-DD`), `checkbox`, `url`, `relation` (with
        `target`) or a reference type (see `edit_project_table`).
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).create_context_file(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def update_project_context_file(
        file_id: UUID,
        data: ProjectContextFileUpdate,
        ctx: Context,
    ) -> dict[str, Any]:
        """Rename, move, or rewrite a project context file at its current revision.

        Change `path` to rename or move it into another folder. Omit
        `content` (Markdown), `todo_items` (todo list) or `table` (table) to
        keep them. For a todo list, `todo_items` replaces the whole list: give
        an item its current `id` to keep it. To change one item, prefer the todo
        item tools. `table` replaces the whole table; to change part of it,
        prefer `edit_project_table`.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).update_context_file(
                    file_id, data, user
                )
            )

    @mcp.tool()
    async def delete_project_context_file(
        file_id: UUID, revision: int, ctx: Context
    ) -> dict[str, bool]:
        """Delete a managed project context file at its current revision."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await ProjectService(db, workspace_id).delete_context_file(
                file_id, revision, user
            )
            return {"deleted": True}

    @mcp.tool()
    async def add_project_todo_item(
        file_id: UUID, data: ProjectTodoItemCreate, ctx: Context
    ) -> dict[str, Any]:
        """Append one item to a project todo list. Its `text` is Markdown and
        may span several lines: keep the first line a short title. Returns the
        updated list."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).add_todo_item(
                    file_id, data, user
                )
            )

    @mcp.tool()
    async def update_project_todo_item(
        file_id: UUID, item_id: str, data: ProjectTodoItemPatch, ctx: Context
    ) -> dict[str, Any]:
        """Edit one todo item's text, or set its `status`: `done` when it is
        finished, `abandoned` when it was considered and deliberately dropped,
        `open` to reopen it. A done or abandoned item can carry a short
        `comment` saying how or why (shown under it); reopening clears it, and
        `comment: null` removes it.

        Returns the updated list.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).update_todo_item(
                    file_id, item_id, data, user
                )
            )

    @mcp.tool()
    async def move_project_todo_item(
        file_id: UUID, item_id: str, data: ProjectTodoItemMove, ctx: Context
    ) -> dict[str, Any]:
        """Reorder a project todo list: put one item right before `before_id`,
        or last when `before_id` is omitted. Open items come first, in this
        order; done and abandoned ones are always shown after them.

        Returns the updated list.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).move_todo_item(
                    file_id, item_id, data, user
                )
            )

    @mcp.tool()
    async def delete_project_todo_item(
        file_id: UUID, item_id: str, ctx: Context
    ) -> dict[str, Any]:
        """Remove one item from a project todo list. Returns the updated list."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).delete_todo_item(
                    file_id, item_id, user
                )
            )

    @mcp.tool()
    async def edit_project_table(
        file_id: UUID, data: ProjectTableOperations, ctx: Context
    ) -> dict[str, Any]:
        """Edit a project table with `operations`, applied in order, all or
        nothing, to its latest version (no revision needed):

        - `add_column` `{name, type, target?, before_column?}`; `type` is
          `text` (default), `number`, `percent` (`42.5` for 42.5 %), `date`
          (`YYYY-MM-DD`), `checkbox`, `url`, `relation`, `markdown_ref`,
          `todo_list_ref` or `todo_item_ref`
        - `update_column` `{column, name?, type?, target?}`: a new type or
          target converts every cell, or fails naming one that does not fit
        - `move_column` `{column, before_column?}`, `delete_column` `{column}`
        - `add_rows` `{rows: [{cells: {<column>: value}}], before_row_id?}`
        - `update_cells` `{updates: [{row_id, column, value}]}`; `null` empties
          a cell
        - `move_row` `{row_id, before_row_id?}`, `delete_rows` `{row_ids}`

        A column is named by its id or its name. Without `before_*` an item
        goes last. Reference cells hold lists of references within the project:

        - `relation`: rows of one other table (or this one), the column's
          `target` (its file id or path, required). A cell takes row ids of
          that table, stored as `row:<file id>:<row id>`.
        - `markdown_ref`: Markdown files, `file:<file id>`.
        - `todo_list_ref`: todo lists, `file:<file id>`.
        - `todo_item_ref`: todo items, `todo:<file id>:<item id>`.

        `search_project_context_links` finds them. Returns the updated table.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).apply_table_operations(
                    file_id, data, user
                )
            )

    @mcp.tool()
    async def search_project_context_links(
        project_id: UUID,
        ctx: Context,
        query: str = "",
        limit: int = 20,
        kind: ProjectContextLinkKind | None = None,
        file_id: UUID | None = None,
    ) -> list[dict[str, Any]]:
        """Find what a table reference cell can point to in a visible project:
        context files, todo items and table rows whose label or file path
        contains `query` (all of them, files first, when empty). `kind`
        narrows them to `markdown`, `todo` (lists), `table`, `todo_item` or
        `table_row`; `file_id` to the rows or items of one file, e.g. a
        relation column's `target`. Each result has the `ref` to put in the
        cell, its `kind` and `label`, and `detail`, the file a todo item or
        row belongs to. `limit` is at most 50.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).search_context_links(
                    project_id, query, limit, user, kind, file_id
                )
            )

    @mcp.tool()
    async def list_project_context_folders(
        project_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List the explicit context folders of a visible project.

        Folders implied by file paths are not listed here.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).list_context_folders(
                    project_id, user
                )
            )

    @mcp.tool()
    async def create_project_context_folder(
        project_id: UUID, data: ProjectContextFolderCreate, ctx: Context
    ) -> dict[str, Any]:
        """Create a context folder, nested with `/` (`specs/backend`), optionally
        colored (`#RRGGBB`)."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).create_context_folder(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def move_project_context_folder(
        project_id: UUID, data: ProjectContextFolderMove, ctx: Context
    ) -> dict[str, Any]:
        """Rename or move a context folder with all its files and subfolders.

        `new_path` must not exist yet.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).move_context_folder(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def arrange_project_context(
        project_id: UUID, data: ProjectContextArrange, ctx: Context
    ) -> dict[str, Any]:
        """Set the order of one context folder, as a drag in the app does.

        `folder` is the folder path ("" for the root). `folder_paths` (full
        paths of its direct subfolders) and `file_ids` (files directly inside
        it) are its complete ordered content, by kind; a kind left out keeps its
        order, and an item left out of a given list loses its rank and follows,
        by name. Subfolders are always shown before files. Ordering never moves
        anything: move a file with update_project_context_file or a folder with
        move_project_context_folder first. Returns the folder's resulting order.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).arrange_context(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def set_project_context_folder_color(
        project_id: UUID, data: ProjectContextFolderColor, ctx: Context
    ) -> dict[str, Any]:
        """Color a context folder (`#RRGGBB`), or restore its default color with
        null.

        A folder only implied by file paths becomes explicit, so it stays once
        empty.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).set_context_folder_color(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def delete_project_context_folder(
        project_id: UUID, path: str, ctx: Context
    ) -> dict[str, Any]:
        """Permanently delete a context folder with all its files and subfolders."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).delete_context_folder(
                    project_id, path, user
                )
            )

    @mcp.tool()
    async def search_project_folders(
        project_id: UUID,
        ctx: Context,
        query: str = "",
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """Search folder paths in one visible project."""
        if not 1 <= limit <= 50:
            raise DomainValidationError("limit must be between 1 and 50")
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).search_folders(
                    project_id, user, query=query, limit=limit
                )
            )

    @mcp.tool()
    async def create_project_folder(
        project_id: UUID,
        data: ProjectFolderCreate,
        ctx: Context,
    ) -> dict[str, Any]:
        """Create a project folder, optionally nested under another one and colored
        (`#RRGGBB`)."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).create_folder(
                    project_id, data, user
                )
            )

    @mcp.tool()
    async def update_project_folder(
        folder_id: UUID,
        data: ProjectFolderPatch,
        ctx: Context,
    ) -> dict[str, Any]:
        """Rename, move or recolor a managed project folder.

        `color` is `#RRGGBB`; null restores the default color.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).update_folder(
                    folder_id, data, user
                )
            )

    @mcp.tool()
    async def arrange_project(
        project_id: UUID, data: ProjectArrange, ctx: Context
    ) -> dict[str, Any]:
        """Set the order of one level of a managed project, as a drag in the app does.

        `folder_id` is the level (null for the project root). `folder_ids` and
        `thread_ids` are the complete ordered content of that level, by kind; a
        kind left out keeps its order. A listed folder or conversation from
        another level moves into this one (a conversation only for its owner).
        Read the current order with get_project first. Returns the project tree.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await ProjectService(db, workspace_id).arrange(project_id, data, user)
            )

    @mcp.tool()
    async def delete_project_folder(folder_id: UUID, ctx: Context) -> dict[str, bool]:
        """Delete a managed project folder and reparent its contents."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await ProjectService(db, workspace_id).delete_folder(folder_id, user)
            return {"deleted": True}

    # Triggers

    @mcp.tool()
    async def list_triggers(ctx: Context) -> list[dict[str, Any]]:
        """List scheduled and webhook triggers visible to the caller.

        Use this first when the user refers to an existing recurring
        automation by its purpose rather than by trigger ID.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await TriggerService(db, workspace_id).list(user))

    @mcp.tool()
    async def get_trigger(trigger_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read a trigger and its current schedule or webhook configuration."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await TriggerService(db, workspace_id).get(trigger_id, user))

    @mcp.tool()
    async def create_trigger(data: TriggerCreate, ctx: Context) -> dict[str, Any]:
        """Create a scheduled or webhook trigger for an agent.

        This is the primary tool when the user asks to schedule or automate
        recurring agent work, for example every day at 08:00. For a one-off
        reminder that must not repeat, set run_once to true: the trigger pauses
        itself as soon as it fires and keeps its history. Set auto_complete to
        true when the user wants each firing's conversation marked as
        completed once its run succeeds. Leave model_id and reasoning_effort
        null to follow the agent's default model, or the workspace default;
        set model_id (and optionally reasoning_effort) from list_models only
        when the user asks for a specific model or effort. Do not claim the
        automation is active until this tool returns the created trigger.
        Call get_agent_resources first when choosing resources. Put every
        unchosen resource ID in its matching disabled list and every rejected
        tool name in disabled_mcp_tools under its MCP server ID. Trigger tools
        are binary: tools not rejected under an explicit server key run without
        approval. A null map or omitted server key rejects tools whose agent
        setting requires approval.
        """
        async with tool_session(ctx, minimum_role=WorkspaceRole.editor) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await TriggerService(db, workspace_id).create(data, owner=user)
            )

    @mcp.tool()
    async def update_trigger(
        trigger_id: UUID, data: TriggerPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update an existing trigger's instructions, model, schedule, state, or resources.

        Set run_once to switch between one-shot and recurring firing, and
        is_active to true to re-arm a one-shot trigger that already fired.
        Set auto_complete to complete later firings' conversations on success.
        Set archived to true to put away a trigger that is no longer needed: it
        stops firing and leaves the lists, and its conversations are kept.
        Set model_id and reasoning_effort from list_models to pin a model and
        effort; set both to null to go back to the agent or workspace default.
        A trigger without model_id in get_trigger follows that default.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await TriggerService(db, workspace_id).update(trigger_id, data, user)
            )

    @mcp.tool()
    async def delete_trigger(trigger_id: UUID, ctx: Context) -> dict[str, bool]:
        """Permanently delete a trigger managed by the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await TriggerService(db, workspace_id).delete(trigger_id, user)
            return {"deleted": True}

    @mcp.tool()
    async def run_trigger_now(trigger_id: UUID, ctx: Context) -> dict[str, Any]:
        """Run a trigger immediately without changing its schedule.

        This is a manual test: it does not consume a run_once trigger.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await TriggerService(db, workspace_id).run_now(trigger_id, user)
            )

    @mcp.tool()
    async def list_trigger_runs(trigger_id: UUID, ctx: Context) -> list[dict[str, Any]]:
        """List the last 30 days of runs for a trigger."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await TriggerService(db, workspace_id).list_threads(trigger_id, user)
            )

    # Agent permissions and readiness

    @mcp.tool()
    async def get_agent_permissions(
        agent_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List explicit user permissions for an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.admin,
                "view this agent's permissions",
            )
            return to_json(await service.get_permissions(agent_id))

    @mcp.tool()
    async def set_agent_permissions(
        agent_id: UUID,
        permissions: list[AgentPermissionCreate],
        ctx: Context,
    ) -> list[dict[str, Any]]:
        """Replace all explicit user permissions for an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.admin,
                "manage this agent's permissions",
            )
            return to_json(await service.set_permissions(agent_id, permissions))

    @mcp.tool()
    async def check_agent_readiness(agent_id: UUID, ctx: Context) -> dict[str, Any]:
        """Check whether the caller can run an agent and what needs attention."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.member,
                "use this agent",
            )
            return await service.describe_readiness(agent_id, str(user.id))

    # Agent MCP server bindings

    @mcp.tool()
    async def add_agent_mcp_server(
        agent_id: UUID,
        mcp_server_id: UUID,
        ctx: Context,
        data: AgentMCPServerCreate | None = None,
    ) -> dict[str, Any]:
        """Bind one MCP server to an agent, leaving its other bindings untouched.

        The server's tools are discovered and default to always_allow; statuses
        given in `data.tools` take precedence. On a server already bound, a sent
        `tools` map replaces that binding's map.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's MCP servers",
            )
            link = await service.attach_mcp_server(
                agent_id, mcp_server_id, data or AgentMCPServerCreate(), user.id
            )
            return to_json(AgentMCPServerResponse.model_validate(link))

    @mcp.tool()
    async def update_agent_mcp_server(
        agent_id: UUID,
        mcp_server_id: UUID,
        data: AgentMCPServerPatch,
        ctx: Context,
    ) -> dict[str, Any]:
        """Change one MCP server binding of an agent.

        `tools` is merged into the stored map: only the tools sent change
        status, the others keep theirs.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's MCP servers",
            )
            link = await AgentMCPServerService(db, workspace_id).update(
                agent_id, mcp_server_id, data
            )
            return to_json(AgentMCPServerResponse.model_validate(link))

    @mcp.tool()
    async def remove_agent_mcp_server(
        agent_id: UUID, mcp_server_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Unbind one MCP server from an agent, leaving its other bindings untouched."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's MCP servers",
            )
            await AgentMCPServerService(db, workspace_id).delete(
                agent_id, mcp_server_id
            )
            return {"removed": True}

    @mcp.tool()
    async def set_agent_mcp_tool_status(
        agent_id: UUID,
        mcp_server_id: UUID,
        tool_name: str,
        status: ToolStatus,
        ctx: Context,
    ) -> dict[str, Any]:
        """Set one tool of an agent's MCP server binding to always_allow,
        needs_approval or disabled. The tool must already be in the binding;
        sync_agent_mcp_server_tools picks up tools the server added since."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's MCP servers",
            )
            link = await AgentMCPServerService(db, workspace_id).set_tool_status(
                agent_id, mcp_server_id, tool_name, status
            )
            return to_json(AgentMCPServerResponse.model_validate(link))

    @mcp.tool()
    async def sync_agent_mcp_server_tools(
        agent_id: UUID, mcp_server_id: UUID, ctx: Context
    ) -> dict[str, Any]:
        """Refresh a binding's tools from the live MCP server: new tools are
        always allowed, removed ones dropped, existing statuses kept."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's MCP servers",
            )
            link = await AgentMCPServerService(db, workspace_id).sync_tools(
                agent_id, mcp_server_id, str(user.id)
            )
            return to_json(AgentMCPServerResponse.model_validate(link))

    # Agent skill and subagent bindings

    @mcp.tool()
    async def add_agent_skill(
        agent_id: UUID,
        skill_id: UUID,
        ctx: Context,
        enabled_by_default: bool = True,
    ) -> dict[str, Any]:
        """Enable one skill on an agent, leaving its other skills untouched.
        An already-enabled skill keeps its current default."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's skills",
            )
            return to_json(
                await service.attach_skill(
                    agent_id, skill_id, enabled_by_default=enabled_by_default
                )
            )

    @mcp.tool()
    async def remove_agent_skill(
        agent_id: UUID, skill_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Disable one skill on an agent, leaving its other skills untouched."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's skills",
            )
            await service.detach_skill(agent_id, skill_id)
            return {"removed": True}

    @mcp.tool()
    async def add_agent_subagent(
        agent_id: UUID,
        subagent_id: UUID,
        ctx: Context,
        enabled_by_default: bool = True,
    ) -> dict[str, Any]:
        """Add one subagent to an agent, leaving its other subagents untouched."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's subagents",
            )
            link = await service.attach_subagent(
                agent_id,
                subagent_id,
                enabled_by_default=enabled_by_default,
                user_id=user.id,
                user_role=user.role,
                user_team_id=user.team_id,
            )
            return to_json(AgentSubagentResponse.model_validate(link))

    @mcp.tool()
    async def remove_agent_subagent(
        agent_id: UUID, subagent_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Remove one subagent from an agent, leaving its other subagents untouched."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = AgentService(db, workspace_id)
            await _require_agent(
                service,
                user,
                agent_id,
                EffectivePermission.editor,
                "edit this agent's subagents",
            )
            await service.delete_subagent(agent_id, subagent_id)
            return {"removed": True}

    # MCP servers

    @mcp.tool()
    async def list_official_mcp_servers(
        ctx: Context,
    ) -> list[dict[str, Any]]:
        """List templates from the official MCP server catalog."""
        async with tool_session(ctx) as (db, _user, workspace_id):
            return to_json(await MCPServerService(db, workspace_id).list_official())

    @mcp.tool()
    async def get_mcp_server(server_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read one MCP server visible to the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = MCPServerService(db, workspace_id)
            server = await service.get_visible(server_id, user)
            return to_json(await service.to_response(server))

    @mcp.tool()
    async def create_mcp_server(data: MCPServerCreate, ctx: Context) -> dict[str, Any]:
        """Create and configure an MCP server in the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            service = MCPServerService(db, workspace_id)
            return to_json(
                await service.to_response(await service.create(data, user.id))
            )

    @mcp.tool()
    async def update_mcp_server(
        server_id: UUID, data: MCPServerPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update an MCP server, including write-only credentials."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = MCPServerService(db, workspace_id)
            before = await service.get_scoped_for_update(server_id)
            previous_auth_type = before.auth_type
            previous_url = before.url
            oauth_credentials_changed = await service.changes_oauth_credentials(
                server_id, data
            )
            updated = await service.update(server_id, data)
            # Redis OAuth state cannot roll back, so persist the row first.
            await db.commit()
            await service.purge_invalidated_state(
                server_id,
                updated,
                previous_auth_type,
                previous_url,
                oauth_credentials_changed=oauth_credentials_changed,
            )
            return to_json(await service.to_response(updated))

    @mcp.tool()
    async def delete_mcp_server(
        server_id: UUID,
        ctx: Context,
        detach_agents: bool = False,
    ) -> dict[str, bool]:
        """Delete an MCP server, optionally detaching it from every agent."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = MCPServerService(db, workspace_id)
            if detach_agents:
                await AgentMCPServerService(db, workspace_id).detach_server(server_id)
            await service.delete(server_id)
            await db.commit()
            await service.purge_server_data(server_id)
            return {"deleted": True}

    # Database connections

    @mcp.tool()
    async def list_database_connections(ctx: Context) -> list[dict[str, Any]]:
        """List the workspace's database connections. Each one is served as a
        managed MCP server (``mcp_server_id``) to bind to agents; ``readonly``
        false adds a separate write SQL tool next to the read one."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await DatabaseConnectionService(db, workspace_id).list_responses()
            )

    @mcp.tool()
    async def get_database_connection(
        connection_id: UUID, ctx: Context
    ) -> dict[str, Any]:
        """Read one database connection without exposing its password."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = DatabaseConnectionService(db, workspace_id)
            return to_json(
                await service.to_response(await service.get_scoped(connection_id))
            )

    @mcp.tool()
    async def create_database_connection(
        data: DatabaseConnectionCreate, ctx: Context
    ) -> dict[str, Any]:
        """Create a database connection and its managed MCP server. The
        password is write-only. Set ``readonly`` to false to add a write SQL
        tool; the database user must hold the matching privileges."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await DatabaseConnectionService(db, workspace_id).create(data, user)
            )

    @mcp.tool()
    async def duplicate_database_connection(
        connection_id: UUID, data: DatabaseConnectionDuplicate, ctx: Context
    ) -> dict[str, Any]:
        """Copy a database connection, stored password included, into a new
        connection with its own managed MCP server. Omitted fields keep the
        source's values; set ``readonly`` to false for a write-capable copy."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await DatabaseConnectionService(db, workspace_id).duplicate(
                    connection_id, data, user
                )
            )

    @mcp.tool()
    async def update_database_connection(
        connection_id: UUID, data: DatabaseConnectionPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update a database connection; an omitted password keeps the stored
        one. Changing ``readonly`` adds or removes the write SQL tool."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = DatabaseConnectionService(db, workspace_id)
            result = await service.update(connection_id, data)
            if result.replaced_file is not None:
                # Commit the new file reference before deleting the old file, a
                # non-rollbackable filesystem side effect.
                await db.commit()
                await service.cleanup_replaced_file(result.replaced_file)
            return to_json(result.response)

    @mcp.tool()
    async def delete_database_connection(
        connection_id: UUID,
        ctx: Context,
        detach_agents: bool = False,
    ) -> dict[str, bool]:
        """Delete a database connection and its managed MCP server, optionally
        detaching it from every agent first."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            await DatabaseConnectionService(db, workspace_id).delete(
                connection_id, detach_agents=detach_agents
            )
            return {"deleted": True}

    @mcp.tool()
    async def list_mcp_server_tools(server_id: UUID, ctx: Context) -> dict[str, Any]:
        """Discover a server's tools or return an OAuth authorization URL."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = MCPServerService(db, workspace_id)
            server = await service.get_visible(server_id, user)
            return to_json(await service.list_tools(server, str(user.id)))

    @mcp.tool()
    async def test_mcp_server(server_id: UUID, ctx: Context) -> dict[str, Any]:
        """Test a saved MCP server connection as the caller."""
        async with tool_session(ctx) as (db, user, workspace_id):
            service = MCPServerService(db, workspace_id)
            server = await service.get_visible(server_id, user)
            return to_json(
                await test_connection(server, str(user.id), workspace_id, db)
            )

    @mcp.tool()
    async def disconnect_my_mcp_connection(
        server_id: UUID, ctx: Context
    ) -> dict[str, Any]:
        """Disconnect only your personal account from one MCP server.

        This does not affect any other user, server configuration, API key,
        service account, or other shared workspace credential.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            result = await MCPServerService(db, workspace_id).disconnect_my_connection(
                server_id, user
            )
            return to_json(result)

    @mcp.tool()
    async def disconnect_all_my_mcp_connections(ctx: Context) -> dict[str, Any]:
        """Disconnect all of your personal MCP accounts in this workspace.

        Other users and all shared workspace credentials remain connected. The
        Harnesst MCP connection carrying this action is processed last.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            result = await MCPServerService(
                db, workspace_id
            ).disconnect_all_my_connections(
                user,
                current_client_id=current_mcp_client_id(),
            )
            return to_json(result)

    @mcp.tool()
    async def reset_mcp_server_connections(
        server_id: UUID, ctx: Context
    ) -> dict[str, Any]:
        """Revoke every user's OAuth connection to an MCP server."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return await MCPServerService(db, workspace_id).reset(server_id)

    @mcp.tool()
    async def list_mcp_server_connections(
        server_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List the users connected to a personal MCP server, with whether you
        can disconnect each of them. Admins and the instance owner only."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await MCPServerService(db, workspace_id).list_connections(
                    server_id, user
                )
            )

    @mcp.tool()
    async def disconnect_user_mcp_connections(
        user_id: UUID, ctx: Context, server_id: UUID | None = None
    ) -> dict[str, Any]:
        """Disconnect one user's personal MCP accounts: on one server when
        `server_id` is given, otherwise on every server of the workspace.

        Other users and shared workspace credentials are not affected. Admins
        can do it for members and editors; only the instance owner can do it
        for an admin.
        """
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await MCPServerService(db, workspace_id).disconnect_user_connections(
                    user, user_id, server_id
                )
            )

    # Models and providers

    @mcp.tool()
    async def list_model_configuration(
        ctx: Context,
    ) -> dict[str, Any]:
        """List all managed models and provider credential status."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = ModelService(db, workspace_id)
            return {
                "providers": to_json(await service.list_provider_configs()),
                "models": to_json(await service.list_manage()),
            }

    @mcp.tool()
    async def set_model_provider_api_key(
        provider: str, api_key: str, ctx: Context
    ) -> dict[str, Any]:
        """Set a workspace model-provider API key. The value is write-only."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await ModelService(db, workspace_id).set_provider_api_key(
                    provider, api_key
                )
            )

    @mcp.tool()
    async def delete_model_provider_api_key(
        provider: str, ctx: Context
    ) -> dict[str, Any]:
        """Delete a workspace model-provider API key."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await ModelService(db, workspace_id).delete_provider_api_key(provider)
            )

    @mcp.tool()
    async def set_model_enabled(
        provider: str,
        model_id: str,
        is_enabled: bool,
        ctx: Context,
    ) -> dict[str, Any]:
        """Enable or disable one model for the workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await ModelService(db, workspace_id).set_enabled(
                    provider, model_id, is_enabled
                )
            )

    @mcp.tool()
    async def set_default_model(
        provider: str, model_id: str, ctx: Context
    ) -> dict[str, Any]:
        """Set the workspace default model."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await ModelService(db, workspace_id).set_default(provider, model_id)
            )

    @mcp.tool()
    async def clear_default_model(ctx: Context) -> dict[str, bool]:
        """Return workspace model selection to automatic mode."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            await ModelService(db, workspace_id).clear_default()
            return {"cleared": True}

    # Sandboxes

    @mcp.tool()
    async def list_sandboxes(ctx: Context) -> list[dict[str, Any]]:
        """List code-execution sandboxes in the workspace."""
        async with tool_session(ctx) as (db, _user, workspace_id):
            return to_json(await SandboxService(db, workspace_id).list_responses())

    @mcp.tool()
    async def get_sandbox(sandbox_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read one sandbox configuration without exposing its secret."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await SandboxService(db, workspace_id).get_response(sandbox_id)
            )

    @mcp.tool()
    async def create_sandbox(data: SandboxCreate, ctx: Context) -> dict[str, Any]:
        """Create a code-execution sandbox with a write-only secret."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(await SandboxService(db, workspace_id).create(data))

    @mcp.tool()
    async def update_sandbox(
        sandbox_id: UUID, data: SandboxPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update a sandbox; an omitted secret preserves the stored value."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await SandboxService(db, workspace_id).update(sandbox_id, data)
            )

    @mcp.tool()
    async def delete_sandbox(
        sandbox_id: UUID,
        ctx: Context,
        detach_agents: bool = False,
    ) -> dict[str, bool]:
        """Delete a sandbox, optionally detaching all bound agents."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            if detach_agents:
                await AgentService(db, workspace_id).detach_sandbox(sandbox_id)
            await ThreadService(db, workspace_id).clear_sandbox(sandbox_id)
            await SandboxService(db, workspace_id).delete(sandbox_id)
            return {"deleted": True}

    # Teams and workspace membership

    @mcp.tool()
    async def list_teams(ctx: Context) -> list[dict[str, Any]]:
        """List teams in the selected workspace."""
        async with tool_session(ctx) as (db, _user, workspace_id):
            return to_json(await TeamService(db).list(workspace_id))

    @mcp.tool()
    async def create_team(data: TeamCreate, ctx: Context) -> dict[str, Any]:
        """Create a workspace team, optionally with a hex color (#RRGGBB)."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(await TeamService(db).create(data, workspace_id))

    @mcp.tool()
    async def update_team(
        team_id: UUID, data: TeamPatch, ctx: Context
    ) -> dict[str, Any]:
        """Rename a workspace team or change its color.

        Only the fields sent are changed: `color` takes a hex color (#RRGGBB),
        or null to remove it.
        """
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(await TeamService(db).update(team_id, workspace_id, data))

    @mcp.tool()
    async def delete_team(team_id: UUID, ctx: Context) -> dict[str, bool]:
        """Delete a workspace team."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            await TeamService(db).delete(team_id, workspace_id)
            return {"deleted": True}

    @mcp.tool()
    async def list_users(
        ctx: Context,
        role: WorkspaceRole | None = None,
        search: str | None = None,
        team_id: UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        """List and search members of the selected workspace."""
        async with tool_session(ctx) as (db, _user, workspace_id):
            return to_json(
                await UserService(db).list(
                    workspace_id,
                    PageParams(limit=limit, offset=offset),
                    role=role,
                    search=search,
                    team_id=team_id,
                )
            )

    @mcp.tool()
    async def update_user(
        user_id: UUID, data: MCPUserPatch, ctx: Context
    ) -> dict[str, Any]:
        """Update a workspace user's administrative profile fields."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            patch = UserPatch.model_validate(data.model_dump(exclude_unset=True))
            return to_json(await UserService(db).update(user_id, workspace_id, patch))

    @mcp.tool()
    async def set_user_role(
        user_id: UUID, data: UserRolePatch, ctx: Context
    ) -> dict[str, Any]:
        """Change a user's role in the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await UserService(db).update_role(user_id, workspace_id, data)
            )

    @mcp.tool()
    async def set_user_team(
        user_id: UUID, data: UserTeamPatch, ctx: Context
    ) -> dict[str, Any]:
        """Assign or remove a user's team in the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await UserService(db).update_team(user_id, workspace_id, data)
            )

    @mcp.tool()
    async def remove_user_from_workspace(
        user_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Remove a user from the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            await UserService(db).delete(user_id, workspace_id)
            await db.commit()
            try:
                await TokenStorageFactory().clear_user_data(
                    str(workspace_id), str(user_id)
                )
            except Exception:  # noqa: BLE001
                logger.warning(
                    "Could not purge MCP state for removed workspace user %s",
                    user_id,
                    exc_info=True,
                )
            return {"removed": True}

    @mcp.tool()
    async def list_invites(ctx: Context) -> list[dict[str, Any]]:
        """List pending invitations for the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            service = InviteService(db)
            rows = await service.list_pending_with_inviters(workspace_id)
            return [
                to_json(
                    service._to_response(
                        invite,
                        include_url=True,
                        invited_by_name=inviter_name,
                    )
                )
                for invite, inviter_name in rows
            ]

    @mcp.tool()
    async def create_invite(data: InviteCreate, ctx: Context) -> dict[str, Any]:
        """Invite a user to the selected workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            if data.workspace_id not in (None, workspace_id):
                raise PermissionDeniedError(
                    "OAuth tokens can only manage their selected workspace"
                )
            service = InviteService(db)
            invite = await service.create(
                email=str(data.email),
                role=data.role.value,
                invited_by=user.id,
                workspace_id=workspace_id,
                team_id=data.team_id,
            )
            return to_json(service._to_response(invite, include_url=True))

    @mcp.tool()
    async def revoke_invite(invite_id: UUID, ctx: Context) -> dict[str, bool]:
        """Revoke a pending workspace invitation."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            invite = await InviteService(db).revoke(invite_id, workspace_id)
            if invite is None:
                raise NotFoundError("Invite not found")
            return {"revoked": True}

    # Skill repository sources

    @mcp.tool()
    async def list_skill_sources(ctx: Context) -> list[dict[str, Any]]:
        """List repositories connected to the workspace skill library."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await SkillSourceService(db, workspace_id).list(user))

    @mcp.tool()
    async def get_skill_source(source_id: UUID, ctx: Context) -> dict[str, Any]:
        """Read a skill repository and its last synchronization report."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await SkillSourceService(db, workspace_id).get(source_id, user)
            )

    @mcp.tool()
    async def preview_skill_source(
        data: SkillSourceCreate, ctx: Context
    ) -> dict[str, Any]:
        """Inspect and validate a skill repository before connecting it."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(await SkillSourceService(db, workspace_id).preview(data))

    @mcp.tool()
    async def create_skill_source(
        data: SkillSourceCreate, ctx: Context
    ) -> dict[str, Any]:
        """Connect a GitHub or GitLab skill repository."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await SkillSourceService(db, workspace_id).create(data, user)
            )

    @mcp.tool()
    async def update_skill_source(
        source_id: UUID, data: SkillSourcePatch, ctx: Context
    ) -> dict[str, Any]:
        """Update a skill repository reference, path, or write-only token."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await SkillSourceService(db, workspace_id).update(source_id, data, user)
            )

    @mcp.tool()
    async def plan_skill_source_sync(source_id: UUID, ctx: Context) -> dict[str, Any]:
        """Preview the changes that syncing a skill repository would make."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await SkillSourceService(db, workspace_id).plan(source_id, user)
            )

    @mcp.tool()
    async def sync_skill_source(source_id: UUID, ctx: Context) -> dict[str, Any]:
        """Fetch and synchronize a connected skill repository."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            return to_json(
                await SkillSourceService(db, workspace_id).sync(source_id, user)
            )

    @mcp.tool()
    async def delete_skill_source(source_id: UUID, ctx: Context) -> dict[str, bool]:
        """Disconnect a skill repository without deleting adopted skills."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            user,
            workspace_id,
        ):
            await SkillSourceService(db, workspace_id).delete(source_id, user)
            return {"deleted": True}

    # Workspace-wide integrations and settings

    @mcp.tool()
    async def get_workspace_authentication(ctx: Context) -> dict[str, Any]:
        """Read password, Google and OpenID Connect sign-in settings for the workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WorkspaceAuthenticationService(db).get_response(workspace_id)
            )

    @mcp.tool()
    async def set_workspace_authentication(
        data: WorkspaceAuthenticationUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Configure Google or OpenID Connect (Authentik, Zitadel, Keycloak…) sign-in.

        Client credentials are write-only. The OIDC issuer is checked against
        its discovery document before it is saved.
        """
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WorkspaceAuthenticationService(db).update(workspace_id, data)
            )

    @mcp.tool()
    async def clear_workspace_authentication(
        ctx: Context, provider: SSOProvider = "google"
    ) -> dict[str, Any]:
        """Remove the workspace's Google or OpenID Connect sign-in configuration."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WorkspaceAuthenticationService(db).clear(workspace_id, provider)
            )

    @mcp.tool()
    async def get_observability_settings(ctx: Context) -> dict[str, Any]:
        """Read the workspace's Langfuse observability settings."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WorkspaceObservabilityService(db).get_response(workspace_id)
            )

    @mcp.tool()
    async def set_observability_settings(
        data: WorkspaceObservabilityUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Configure Langfuse with write-only credentials."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WorkspaceObservabilityService(db).update(workspace_id, data)
            )

    @mcp.tool()
    async def clear_observability_settings(ctx: Context) -> dict[str, Any]:
        """Remove the workspace's Langfuse configuration."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(await WorkspaceObservabilityService(db).clear(workspace_id))

    @mcp.tool()
    async def get_slack_notification_settings(ctx: Context) -> dict[str, Any]:
        """Read whether agent-specific Slack bots are enabled in the workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await SlackNotificationSettingsService(db).get_response(workspace_id)
            )

    @mcp.tool()
    async def set_slack_notification_settings(
        data: SlackNotificationSettingsUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Enable or disable all agent-specific Slack bots in the workspace."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await SlackNotificationSettingsService(db).update(workspace_id, data)
            )

    @mcp.tool()
    async def get_whatsapp_notification_settings(ctx: Context) -> dict[str, Any]:
        """Read whether agent-specific WhatsApp numbers are enabled."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WhatsAppWorkspaceSettingsService(db, workspace_id).get_response()
            )

    @mcp.tool()
    async def set_whatsapp_notification_settings(
        data: WhatsAppWorkspaceSettingsUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Enable or disable all agent-specific WhatsApp numbers."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            workspace_id,
        ):
            return to_json(
                await WhatsAppWorkspaceSettingsService(db, workspace_id).update(
                    data.enabled
                )
            )

    @mcp.tool()
    async def get_instance_appearance(ctx: Context) -> dict[str, Any]:
        """Read the application name and logo revision."""
        async with tool_session(ctx) as (db, _user, _workspace_id):
            return to_json(await InstanceAppearanceService(db).get_settings())

    @mcp.tool()
    async def set_instance_appearance(
        data: InstanceAppearancePatch, ctx: Context
    ) -> dict[str, Any]:
        """Change the application display name. An empty name restores the default."""
        async with tool_session(ctx, minimum_role=WorkspaceRole.admin) as (
            db,
            _user,
            _workspace_id,
        ):
            return to_json(
                await InstanceAppearanceService(db).update_name(data.app_name)
            )

    # Per-agent Slack apps

    @mcp.tool()
    async def list_agent_slack_bots(
        agent_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List Slack apps connected to an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.member,
                "view this agent's Slack bots",
            )
            return to_json(
                await AgentSlackBotService(db, workspace_id).list_connections(agent_id)
            )

    @mcp.tool()
    async def create_agent_slack_bot(
        agent_id: UUID, data: AgentSlackBotUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Connect a Slack app to an agent using write-only credentials."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's Slack bots",
            )
            return to_json(
                await AgentSlackBotService(db, workspace_id).create(agent_id, data)
            )

    @mcp.tool()
    async def update_agent_slack_bot(
        agent_id: UUID,
        bot_id: UUID,
        data: AgentSlackBotUpdate,
        ctx: Context,
    ) -> dict[str, Any]:
        """Update an agent's Slack app configuration."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's Slack bots",
            )
            return to_json(
                await AgentSlackBotService(db, workspace_id).update(
                    agent_id, bot_id, data
                )
            )

    @mcp.tool()
    async def delete_agent_slack_bot(
        agent_id: UUID, bot_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Disconnect a Slack app from an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's Slack bots",
            )
            await AgentSlackBotService(db, workspace_id).delete(agent_id, bot_id)
            return {"deleted": True}

    # Per-agent WhatsApp connections

    @mcp.tool()
    async def list_agent_whatsapp_connections(
        agent_id: UUID, ctx: Context
    ) -> list[dict[str, Any]]:
        """List WhatsApp Cloud API connections for an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.member,
                "view this agent's WhatsApp connections",
            )
            return to_json(
                await WhatsAppConnectionService(db, workspace_id).list_connections(
                    agent_id
                )
            )

    @mcp.tool()
    async def create_agent_whatsapp_connection(
        agent_id: UUID, data: WhatsAppConnectionUpdate, ctx: Context
    ) -> dict[str, Any]:
        """Connect a WhatsApp Cloud API number to an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's WhatsApp connections",
            )
            return to_json(
                await WhatsAppConnectionService(db, workspace_id).create(agent_id, data)
            )

    @mcp.tool()
    async def update_agent_whatsapp_connection(
        agent_id: UUID,
        connection_id: UUID,
        data: WhatsAppConnectionUpdate,
        ctx: Context,
    ) -> dict[str, Any]:
        """Update an agent's WhatsApp Cloud API connection."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's WhatsApp connections",
            )
            return to_json(
                await WhatsAppConnectionService(db, workspace_id).update(
                    agent_id, connection_id, data
                )
            )

    @mcp.tool()
    async def delete_agent_whatsapp_connection(
        agent_id: UUID, connection_id: UUID, ctx: Context
    ) -> dict[str, bool]:
        """Disconnect a WhatsApp Cloud API number from an agent."""
        async with tool_session(ctx) as (db, user, workspace_id):
            await _require_agent(
                AgentService(db, workspace_id),
                user,
                agent_id,
                EffectivePermission.admin,
                "configure this agent's WhatsApp connections",
            )
            await WhatsAppConnectionService(db, workspace_id).delete(
                agent_id, connection_id
            )
            return {"deleted": True}

    # Remaining skill and workspace operations

    @mcp.tool()
    async def list_skill_agents(skill_id: UUID, ctx: Context) -> list[dict[str, Any]]:
        """List visible agents currently using a skill."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(
                await SkillService(db, workspace_id).list_bound_agents(skill_id, user)
            )

    @mcp.tool()
    async def get_current_workspace(ctx: Context) -> dict[str, Any]:
        """Read the workspace selected when this OAuth grant was approved."""
        async with tool_session(ctx) as (db, user, workspace_id):
            workspaces = await WorkspaceService(db).list_for_user(user.id)
            workspace = next(
                (item for item in workspaces if item.id == workspace_id), None
            )
            if workspace is None:
                raise NotFoundError("Workspace not found")
            return to_json(workspace)

    @mcp.tool()
    async def update_current_workspace(
        data: WorkspacePatch, ctx: Context
    ) -> dict[str, Any]:
        """Update the name, emoji, or color of the selected workspace, or
        whether members' computers connected from the desktop app join their
        runs (`computers_enabled`). The instance owner can also turn API keys
        or subscriptions on and off as ways to pay for models (stored
        credentials are kept)."""
        async with tool_session(ctx) as (db, user, workspace_id):
            return to_json(await WorkspaceService(db).update(workspace_id, user, data))

    @mcp.tool()
    async def list_agent_conversations(
        agent_id: UUID,
        ctx: Context,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        """List conversations across users for an agent owner or admin."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.admin,
                "view this agent's conversations",
            )
            return to_json(
                await ThreadService(db, workspace_id).list_for_agent(
                    agent_id,
                    PageParams(limit=limit, offset=offset),
                    user.id,
                )
            )

    @mcp.tool()
    async def permanently_delete_agent(agent_id: UUID, ctx: Context) -> dict[str, bool]:
        """Permanently delete an archived agent and all of its conversations."""
        async with tool_session(ctx) as (db, user, workspace_id):
            agents = AgentService(db, workspace_id)
            await _require_agent(
                agents,
                user,
                agent_id,
                EffectivePermission.admin,
                "permanently delete this agent",
                include_archived=True,
            )
            threads = ThreadService(db, workspace_id)
            thread_ids = await threads.delete_rows_for_agent(agent_id)
            await agents.delete_permanently(agent_id)
            await db.commit()
            try:
                await threads.purge_checkpoints(thread_ids)
            except Exception:  # noqa: BLE001
                logger.warning(
                    "Agent %s was deleted but its checkpoints remain",
                    agent_id,
                    exc_info=True,
                )
            return {"deleted": True}

    _apply_tool_annotations(mcp)
