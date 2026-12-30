from __future__ import annotations

import asyncio
import base64
from datetime import UTC, datetime
from uuid import UUID

from fastapi import Depends, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.repository import AgentRepository
from app.agents.models import ToolStatus
from app.agents.run_spec import RunSpec
from app.artifacts.files import decode_text, is_text_mime
from app.artifacts.service import ArtifactService, attachment_mime
from app.artifacts.settings import artifact_settings
from app.codebases.access import is_codebase_visible
from app.codebases.repository import CodebaseRepository
from app.database import get_checkpointer, get_db
from app.exceptions import DomainValidationError, NotFoundError
from app.model_providers.service import ModelService
from app.pagination import Page, PageParams, SortDirection
from app.projects.service import ProjectService
from app.realtime.schemas import WorkspaceEventKind
from app.realtime.service import stage_workspace_event
from app.runtime.checkpoint_repository import CheckpointRepository
from app.runtime.checkpoints import checkpoint_thread_id, copy_as_head
from app.runtime.runs.repository import RunRepository
from app.runtime.runs.service import RunService
from app.runtime.turns import find_turn
from app.service import BaseService
from app.skills.repository import SkillRepository
from app.threads.models import ThreadDB, ThreadSource, ThreadToolMode
from app.threads.repository import ThreadRepository
from app.threads.schemas import (
    AgentThreadResponse,
    AgentThreadSort,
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
    ThreadPlacementResult,
    ThreadPlacementUpdate,
    ThreadReadFilter,
    ThreadReadStateResponse,
    ThreadReadStateUpdate,
    ThreadResourcesPatch,
    ThreadResponse,
    ThreadSort,
    ThreadStartCreate,
    ThreadTagUpdate,
)
from app.threads.tags.service import ThreadTagService
from app.usage.repository import UsageRepository
from app.users.models import UserDB
from app.users.repository import UserRepository
from app.workspaces.dependencies import get_active_workspace_id


def _thread_with_agent(
    thread: ThreadDB,
    agent_name: str | None,
    agent_emoji: str | None,
    agent_color: str | None,
    agent_image_revision: UUID | None,
    agent_archived: bool,
    is_unread: bool,
) -> ThreadResponse:
    return ThreadResponse.model_validate(
        thread,
        update={
            "agent_name": agent_name,
            "agent_emoji": agent_emoji,
            "agent_color": agent_color,
            "agent_image_revision": agent_image_revision,
            "agent_archived": agent_archived,
            "is_unread": is_unread,
            "can_undo_rewind": thread.rewind_restore_checkpoint_id is not None,
        },
    )


def _agent_thread(
    thread: ThreadDB,
    agent_name: str | None,
    agent_emoji: str | None,
    agent_color: str | None,
    agent_image_revision: UUID | None,
    agent_archived: bool,
    user_email: str | None,
    user_name: str | None,
    is_unread: bool,
) -> AgentThreadResponse:
    return AgentThreadResponse.model_validate(
        thread,
        update={
            "agent_name": agent_name,
            "agent_emoji": agent_emoji,
            "agent_color": agent_color,
            "agent_image_revision": agent_image_revision,
            "agent_archived": agent_archived,
            "user_email": user_email,
            "user_name": user_name,
            "is_unread": is_unread,
        },
    )


class ThreadService(BaseService[ThreadDB, ThreadRepository]):
    not_found_message = "Thread not found"

    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(db, ThreadRepository(db, workspace_id))
        self.workspace_id = workspace_id

    async def get(self, thread_id: str) -> ThreadDB:
        return await self.get_or_404(thread_id)

    async def _resolve_agent_defaults(
        self,
        model_id: str | None,
        reasoning_effort: str | None,
        user_id: UUID,
    ) -> tuple[str | None, str | None]:
        model_service = ModelService(self.db, self.workspace_id, user_id)
        if model_id is not None and await model_service.is_available(model_id):
            if reasoning_effort is not None and not (
                await ModelService.is_reasoning_effort_declared(
                    model_id, reasoning_effort
                )
            ):
                reasoning_effort = None
            return model_id, reasoning_effort
        return await model_service.get_default_model_id(), None

    async def get_with_agent(
        self,
        thread_id: str,
        viewer_id: UUID,
    ) -> ThreadResponse:
        row = await self.repository.get_with_agent(thread_id, viewer_id)
        if not row:
            raise NotFoundError(self.not_found_message)
        response = _thread_with_agent(*row)
        if response.user_id != viewer_id:
            response.tag_id = None
        response.model_available = await ModelService(
            self.db, self.workspace_id, row[0].user_id
        ).is_available(response.model_id)
        return response

    async def list(
        self,
        user_id: UUID,
        page: PageParams,
        query: str | None = None,
        *,
        thread_ids: list[UUID] | None = None,
        project_id: UUID | None = None,
        folder_id: UUID | None = None,
        codebase_id: UUID | None = None,
        placement: ThreadPlacementFilter = "all",
        include_api: bool = False,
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
    ) -> Page[ThreadResponse]:
        if placement == "unassigned" and (
            project_id is not None or folder_id is not None
        ):
            raise DomainValidationError(
                "Unassigned conversations cannot be filtered by project or folder"
            )
        if (
            created_from is not None
            and created_before is not None
            and created_before <= created_from
        ):
            raise DomainValidationError(
                "created_before must be later than created_from"
            )
        rows, total = await self.repository.list_for_user(
            user_id,
            page,
            query=query,
            thread_ids=thread_ids,
            project_id=project_id,
            folder_id=folder_id,
            codebase_id=codebase_id,
            placement=placement,
            include_api=include_api,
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
        )
        threads = [_thread_with_agent(*row) for row in rows]
        used_sources = await UsageRepository(self.db).credential_sources_by_thread(
            [thread.id for thread in threads]
        )
        for thread in threads:
            thread.used_credential_sources = used_sources.get(thread.id, [])
        return Page.build(threads, total, page)

    async def list_for_agent(
        self,
        agent_id: UUID,
        page: PageParams,
        viewer_id: UUID,
        sort: AgentThreadSort | None = None,
        direction: SortDirection = "asc",
        *,
        tag_id: UUID | None = None,
        tagged: bool | None = None,
    ) -> Page[AgentThreadResponse]:
        rows, total = await self.repository.list_for_agent(
            agent_id,
            page,
            viewer_id,
            sort=sort,
            direction=direction,
            tag_id=tag_id,
            tagged=tagged,
        )
        threads = [_agent_thread(*row) for row in rows]
        for thread in threads:
            if thread.user_id != viewer_id:
                thread.tag_id = None
        return Page.build(threads, total, page)

    async def update_read_state(
        self,
        thread_id: str,
        user_id: UUID,
        data: ThreadReadStateUpdate,
    ) -> ThreadReadStateResponse:
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_not_completed(thread)
        await self.repository.set_read_state(
            thread,
            user_id,
            unread=data.is_unread,
        )
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=user_id,
            thread_id=thread_id,
        )
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
                target_user_id=user_id,
            )
        return ThreadReadStateResponse(is_unread=data.is_unread)

    async def list_for_trigger(
        self, trigger_id: UUID, since: datetime | None = None
    ) -> list[ThreadDB]:
        return await self.repository.list_for_trigger(trigger_id, since=since)

    async def _default_disabled_resource_ids(
        self, spec: RunSpec
    ) -> tuple[list[UUID], list[UUID], list[UUID], list[UUID]]:
        return (
            [
                binding.mcp_server_id
                for binding in spec.all_mcp_bindings
                if not binding.enabled_by_default
            ],
            list(
                await SkillRepository(
                    self.db, self.workspace_id
                ).list_disabled_by_default_ids_for_agents(spec.all_agent_ids)
            ),
            list(
                {
                    agent_spec.sandbox.row.id
                    for agent_spec in [spec.agent, *spec.subagents]
                    if agent_spec.sandbox is not None
                    and not agent_spec.sandbox.enabled_by_default
                }
            ),
            [
                subagent.id
                for subagent in spec.subagents
                if not subagent.enabled_by_default
            ],
        )

    async def create(
        self,
        data: ThreadCreate,
        user_id: UUID,
        source: ThreadSource,
        trigger_id: UUID | None = None,
        placement_user: UserDB | None = None,
        complete_on_success: bool = False,
        notifications_allowed: bool = True,
    ) -> ThreadResponse:
        if placement_user is not None:
            await ProjectService(self.db, self.workspace_id).validate_placement(
                data.project_id,
                data.folder_id,
                placement_user,
                lock_project=data.project_id is not None,
            )
        elif data.folder_id is not None and data.project_id is None:
            raise DomainValidationError("A folder requires a project")
        if data.codebase_id is not None:
            codebase = await CodebaseRepository(self.db, self.workspace_id).get_scoped(
                data.codebase_id
            )
            if codebase is None or not await is_codebase_visible(
                self.db, codebase, user_id
            ):
                raise NotFoundError("Codebase not found")
        spec = await AgentRepository(self.db, self.workspace_id).get_run_spec(
            data.agent_id
        )
        if spec is None:
            raise NotFoundError("Agent not found")
        model_id = data.model_id
        reasoning_effort = data.reasoning_effort
        if model_id is None:
            model_id, default_effort = await self._resolve_agent_defaults(
                spec.agent.default_model_id,
                spec.agent.default_reasoning_effort,
                user_id,
            )
            if reasoning_effort is None:
                reasoning_effort = default_effort
        elif (
            model_id == spec.agent.default_model_id
            and reasoning_effort is None
            and "reasoning_effort" not in data.model_fields_set
        ):
            default_effort = spec.agent.default_reasoning_effort
            if default_effort is None or (
                await ModelService.is_reasoning_effort_declared(
                    model_id, default_effort
                )
            ):
                reasoning_effort = default_effort
        (
            default_disabled_mcp_server_ids,
            default_disabled_skill_ids,
            default_disabled_sandbox_ids,
            default_disabled_subagent_ids,
        ) = await self._default_disabled_resource_ids(spec)
        (
            disabled_mcp_server_ids,
            disabled_skill_ids,
            disabled_sandbox_ids,
            disabled_subagent_ids,
        ) = await self.normalize_resource_ids(
            spec,
            (
                data.disabled_mcp_server_ids
                if "disabled_mcp_server_ids" in data.model_fields_set
                else default_disabled_mcp_server_ids
            ),
            (
                data.disabled_skill_ids
                if "disabled_skill_ids" in data.model_fields_set
                else default_disabled_skill_ids
            ),
            (
                data.disabled_sandbox_ids
                if "disabled_sandbox_ids" in data.model_fields_set
                else default_disabled_sandbox_ids
            ),
            (
                data.disabled_subagent_ids
                if "disabled_subagent_ids" in data.model_fields_set
                else default_disabled_subagent_ids
            ),
            tolerated_mcp_ids=(
                set(data.disabled_mcp_server_ids)
                if source == ThreadSource.trigger
                and "disabled_mcp_server_ids" in data.model_fields_set
                else None
            ),
            tolerated_skill_ids=(
                set(data.disabled_skill_ids)
                if source == ThreadSource.trigger
                and "disabled_skill_ids" in data.model_fields_set
                else None
            ),
            tolerated_sandbox_ids=(
                set(data.disabled_sandbox_ids)
                if source == ThreadSource.trigger
                and "disabled_sandbox_ids" in data.model_fields_set
                else None
            ),
            tolerated_subagent_ids=(
                set(data.disabled_subagent_ids)
                if source == ThreadSource.trigger
                and "disabled_subagent_ids" in data.model_fields_set
                else None
            ),
        )
        # Strict at selection time (unlike model availability, which is only
        # flagged): an undeclared effort level is a client bug, and letting it
        # persist would silently degrade to the model default on every run.
        # Trigger firings are exempt — their effort was validated when the
        # trigger was saved, and a later catalog edit must skip nothing worse
        # than the effort (ensure_available clamps it at run time), not the
        # whole scheduled firing.
        if reasoning_effort is not None and source != ThreadSource.trigger:
            await ModelService.validate_reasoning_effort(model_id, reasoning_effort)
        if "disabled_mcp_tools" in data.model_fields_set:
            disabled_mcp_tools = {
                str(server_id): list(dict.fromkeys(tool_names))
                for server_id, tool_names in data.disabled_mcp_tools.items()
            }
        elif source == ThreadSource.trigger:
            disabled_mcp_tools: dict[str, list[str]] = {}
            for binding in spec.all_mcp_bindings:
                rejected = disabled_mcp_tools.setdefault(str(binding.mcp_server_id), [])
                rejected.extend(
                    name
                    for name, status in (binding.tools or {}).items()
                    if status == ToolStatus.needs_approval and name not in rejected
                )
        else:
            disabled_mcp_tools = {}
        owner = await UserRepository(self.db).get(user_id)
        credential_source = data.credential_source
        if (
            "credential_source" not in data.model_fields_set
            and source == ThreadSource.web
            and owner is not None
        ):
            credential_source = owner.web_credential_source
        # `trigger_id` and `complete_on_success` are keywords (not ThreadCreate
        # fields) so API clients can't set them; only trigger firings do.
        thread = ThreadDB(
            **data.model_dump(
                exclude_none=True,
                exclude={
                    "model_id",
                    "reasoning_effort",
                    "credential_source",
                    "disabled_mcp_server_ids",
                    "disabled_skill_ids",
                    "disabled_sandbox_ids",
                    "disabled_subagent_ids",
                    "disabled_mcp_tools",
                    "disabled_mcp_account_ids",
                },
            ),
            model_id=model_id,
            reasoning_effort=reasoning_effort,
            credential_source=credential_source,
            workspace_id=self.workspace_id,
            user_id=user_id,
            source=source,
            trigger_id=trigger_id,
            complete_on_success=complete_on_success,
            notifications_enabled=notifications_allowed
            and owner is not None
            and owner.notifications_enabled,
            disabled_mcp_server_ids=disabled_mcp_server_ids,
            disabled_skill_ids=disabled_skill_ids,
            disabled_sandbox_ids=disabled_sandbox_ids,
            disabled_subagent_ids=disabled_subagent_ids,
            disabled_mcp_tools=disabled_mcp_tools,
            disabled_mcp_account_ids=[
                str(account_id)
                for account_id in dict.fromkeys(data.disabled_mcp_account_ids)
            ],
        )
        self.db.add(thread)
        await self.db.flush()
        await self.db.refresh(thread)
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=user_id,
            thread_id=thread.id,
        )
        if source == ThreadSource.trigger:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.trigger_history,
            )
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        if thread.codebase_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.codebases,
                target_user_id=user_id,
            )
        # Compute (not default) the availability flag: creating a thread on a
        # disabled model is possible via the API, and the schema default
        # (True) must not masquerade as a runnable thread.
        return ThreadResponse.model_validate(
            thread,
            update={
                "model_available": await ModelService(
                    self.db, self.workspace_id, thread.user_id
                ).is_available(thread.model_id)
            },
        )

    async def create_with_initial_run(
        self,
        data: ThreadStartCreate,
        files: list[UploadFile],
        user_id: UUID,
        source: ThreadSource,
        placement_user: UserDB | None = None,
    ) -> ThreadResponse:
        """Persist the thread, its attachments and first run atomically."""
        text = data.message_text if data.message_text.strip() else ""
        if not text and not files:
            raise DomainValidationError("The first message cannot be empty")
        if len(files) > 10:
            raise DomainValidationError("A message can contain at most 10 files")

        placement = {}
        if "project_id" in data.model_fields_set:
            placement["project_id"] = data.project_id
        if "folder_id" in data.model_fields_set:
            placement["folder_id"] = data.folder_id
        thread_data = data.thread.model_copy(
            update={"first_message_content": text or None, **placement}
        )
        artifacts = ArtifactService(self.db, self.workspace_id)
        committed = False
        try:
            thread = await self.create(
                thread_data,
                user_id,
                source,
                placement_user=placement_user,
            )
            if text:
                await self.repository.set_initial_prompt(thread.id, text)
            attachment_metadata: list[dict[str, str]] = []
            image_parts: list[dict] = []
            inline_text_parts: list[dict] = []
            inline_text_files: list[dict[str, str]] = []
            inline_text_chars = 0
            for upload in files:
                raw = await upload.read(artifact_settings.max_bytes + 1)
                if len(raw) > artifact_settings.max_bytes:
                    raise DomainValidationError("Attachment exceeds the size limit")
                filename = upload.filename or "file"
                inline_filename = filename
                mime_type = await asyncio.to_thread(attachment_mime, filename, raw)
                decoded = await asyncio.to_thread(
                    decode_text,
                    raw,
                    allow_legacy=is_text_mime(mime_type),
                )
                is_text = decoded is not None
                if is_text and not is_text_mime(mime_type):
                    mime_type = "text/plain"
                if not is_text and artifact_settings.provider and data.store_files:
                    item = await artifacts.attach(thread.id, filename, raw)
                    mime_type = item.mime_type
                    inline_filename = item.filename
                    attachment_metadata.append(
                        {
                            "id": str(item.id),
                            "filename": item.filename,
                            "media_type": mime_type,
                        }
                    )
                elif not is_text and not (
                    data.include_images and mime_type.startswith("image/")
                ):
                    if artifact_settings.provider and not data.store_files:
                        raise DomainValidationError(
                            "Binary attachments need an enabled sandbox"
                        )
                    raise DomainValidationError(
                        "Binary attachments need a configured object store"
                    )
                if is_text:
                    if decoded is None:  # narrowed above; keeps mypy explicit
                        raise DomainValidationError(
                            f"{filename} is not a valid text file"
                        )
                    inline_text_chars += len(decoded)
                    if inline_text_chars > 100_000:
                        raise DomainValidationError(
                            "Text attachments can contain at most 100,000 characters per message"
                        )
                    inline_text_parts.append(
                        {
                            "type": "text",
                            "text": (
                                f'Attached text file "{inline_filename}":\n\n{decoded}'
                            ),
                        }
                    )
                    inline_text_files.append(
                        {"filename": inline_filename, "media_type": mime_type}
                    )
                if data.include_images and mime_type.startswith("image/"):
                    encoded = base64.b64encode(raw).decode("ascii")
                    image_parts.append(
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:{mime_type};base64,{encoded}",
                                "detail": "auto",
                            },
                        }
                    )

            content: str | list[dict]
            if image_parts or inline_text_parts:
                content = (
                    ([{"type": "text", "text": text}] if text else [])
                    + image_parts
                    + inline_text_parts
                )
            else:
                content = text
            message: dict = {"type": "human", "content": content}
            additional_kwargs = {
                **({"attachments": attachment_metadata} if attachment_metadata else {}),
                **({"display_text": text} if inline_text_parts else {}),
                **(
                    {"skills": [skill.model_dump(mode="json") for skill in data.skills]}
                    if data.skills
                    else {}
                ),
                **(
                    {
                        "inline_text_files": [
                            {
                                "block_index": (
                                    (1 if text else 0) + len(image_parts) + index
                                ),
                                **inline_file,
                            }
                            for index, inline_file in enumerate(inline_text_files)
                        ]
                    }
                    if inline_text_parts
                    else {}
                ),
            }
            if additional_kwargs:
                message["additional_kwargs"] = additional_kwargs
            runs = RunService()
            record = await runs.create_in_session(
                self.db,
                thread_id=thread.id,
                user_id=str(user_id),
                input={"messages": [message]},
                multitask_strategy="enqueue",
                text_only_when_queued=True,
            )
            # Commit before waking a dispatcher: the worker opens its own
            # session and must never observe a half-created thread.
            await self.db.commit()
            committed = True
            await runs.signal_created(record)
            return thread
        except BaseException:
            if not committed:
                await artifacts.discard_uploads()
            raise

    async def update(self, thread_id: str, data: ThreadPatch) -> ThreadResponse:
        # Not `_lock_editable`: the title is not part of the read-only
        # conversation, so a completed thread can still be renamed.
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        await self.repository.update(thread, data)
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        return await self.get_with_agent(thread_id, thread.user_id)

    async def apply_generated_title(
        self, thread_id: str, *, previous: str | None, title: str
    ) -> None:
        """Title the thread, unless it was renamed since `previous` was read."""
        if not await self.repository.replace_title(thread_id, previous, title):
            return
        await self._stage_conversation_changed(await self.get(thread_id))

    async def update_model(
        self, thread_id: str, data: ThreadModelUpdate
    ) -> ThreadResponse:
        thread = await self._lock_editable(thread_id)
        await ModelService(self.db, self.workspace_id, thread.user_id).ensure_available(
            data.model_id, resolve_credentials=False
        )
        await ModelService.validate_reasoning_effort(
            data.model_id, data.reasoning_effort
        )
        credential_source = (
            data.credential_source
            if "credential_source" in data.model_fields_set
            else thread.credential_source
        )
        await self.repository.set_model(
            thread_id, data.model_id, data.reasoning_effort, credential_source
        )
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_memories(
        self, thread_id: str, data: ThreadMemoriesUpdate
    ) -> ThreadResponse:
        thread = await self._lock_editable(thread_id)
        await self.repository.set_memories_enabled(thread_id, data.memories_enabled)
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_code_mode(
        self, thread_id: str, data: ThreadCodeModeUpdate
    ) -> ThreadResponse:
        thread = await self._lock_editable(thread_id)
        await self.repository.set_code_mode_enabled(thread_id, data.code_mode_enabled)
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_notifications(
        self, thread_id: str, data: ThreadNotificationsUpdate
    ) -> ThreadResponse:
        # Not `_lock_editable`: a completed thread can still be reopened, and
        # its notification choice is not part of the read-only conversation.
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        await self.repository.set_notifications_enabled(thread_id, data.enabled)
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_resources(
        self, thread_id: str, data: ThreadResourcesPatch
    ) -> ThreadResponse:
        thread = await self._lock_editable(thread_id)
        spec = await AgentRepository(self.db, self.workspace_id).get_run_spec(
            thread.agent_id
        )
        if spec is None:
            raise NotFoundError("Agent not found")
        (
            disabled_mcp_server_ids,
            disabled_skill_ids,
            disabled_sandbox_ids,
            disabled_subagent_ids,
        ) = await self.normalize_resource_ids(
            spec,
            data.disabled_mcp_server_ids,
            data.disabled_skill_ids,
            data.disabled_sandbox_ids,
            data.disabled_subagent_ids,
            tolerated_mcp_ids={
                UUID(resource_id) for resource_id in thread.disabled_mcp_server_ids
            },
            tolerated_skill_ids={
                UUID(resource_id) for resource_id in thread.disabled_skill_ids
            },
            tolerated_sandbox_ids={
                UUID(resource_id) for resource_id in thread.disabled_sandbox_ids
            },
            tolerated_subagent_ids={
                UUID(resource_id) for resource_id in thread.disabled_subagent_ids
            },
        )
        await self.repository.set_resources(
            thread_id,
            disabled_mcp_server_ids,
            disabled_skill_ids,
            disabled_sandbox_ids,
            disabled_subagent_ids,
            data.tool_mode,
            (
                [
                    str(account_id)
                    for account_id in dict.fromkeys(data.disabled_mcp_account_ids)
                ]
                if data.disabled_mcp_account_ids is not None
                else thread.disabled_mcp_account_ids
            ),
        )
        return await self.get_with_agent(thread_id, thread.user_id)

    @staticmethod
    def _ensure_not_completed(thread: ThreadDB) -> None:
        if thread.completed_at is not None:
            raise DomainValidationError("Completed threads are read-only")

    async def _lock_editable(self, thread_id: str) -> ThreadDB:
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_not_completed(thread)
        return thread

    async def update_placement(
        self,
        thread_id: str,
        data: ThreadPlacementUpdate,
        user: UserDB,
    ) -> ThreadResponse:
        await ProjectService(self.db, self.workspace_id).validate_placement(
            data.project_id,
            data.folder_id,
            user,
            lock_project=data.project_id is not None,
        )
        thread = await self.repository.lock_owned(thread_id, user.id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        previous_project_id = thread.project_id
        await self.repository.set_placement(thread_id, data.project_id, data.folder_id)
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=thread.user_id,
            thread_id=thread.id,
        )
        if previous_project_id is not None or data.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        return await self.get_with_agent(thread_id, user.id)

    async def update_placements(
        self,
        data: ThreadBulkPlacementUpdate,
        user: UserDB,
    ) -> ThreadBulkPlacementResponse:
        thread_ids = list(dict.fromkeys(data.thread_ids))
        await ProjectService(self.db, self.workspace_id).validate_placement(
            data.project_id,
            data.folder_id,
            user,
            lock_project=data.project_id is not None,
        )
        threads = await self.repository.lock_owned_many(thread_ids, user.id)
        if len(threads) != len(thread_ids):
            raise NotFoundError(self.not_found_message)

        by_id = {thread.id: thread for thread in threads}
        items = [
            ThreadPlacementResult(
                thread_id=thread_id,
                previous_project_id=by_id[thread_id].project_id,
                previous_folder_id=by_id[thread_id].folder_id,
                project_id=data.project_id,
                folder_id=data.folder_id,
            )
            for thread_id in thread_ids
        ]
        await self.repository.set_placement_many(
            thread_ids,
            user.id,
            data.project_id,
            data.folder_id,
        )
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=user.id,
        )
        if data.project_id is not None or any(
            item.previous_project_id is not None for item in items
        ):
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        return ThreadBulkPlacementResponse(items=items)

    async def update_completion(
        self,
        thread_id: str,
        data: ThreadCompletionUpdate,
    ) -> ThreadResponse:
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        if data.completed and thread.completed_at is None:
            active = await RunRepository(
                self.db, self.workspace_id
            ).get_active_for_thread(thread_id)
            queued = await RunRepository(
                self.db, self.workspace_id
            ).list_queued_prompts(thread_id)
            if active is not None or queued or thread.awaiting_input:
                raise DomainValidationError(
                    "A thread with active or queued work cannot be completed"
                )
        await self.repository.set_completed_at(
            thread_id, datetime.now(UTC) if data.completed else None
        )
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=thread.user_id,
            thread_id=thread.id,
        )
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_archive(
        self,
        thread_id: str,
        data: ThreadArchiveUpdate,
    ) -> ThreadResponse:
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        if data.archived != (thread.archived_at is not None):
            await self.repository.set_archived_at(
                thread_id, datetime.now(UTC) if data.archived else None
            )
        await self._stage_conversation_changed(thread)
        if thread.codebase_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.codebases,
                target_user_id=thread.user_id,
            )
        return await self.get_with_agent(thread_id, thread.user_id)

    async def update_tag(self, thread_id: str, data: ThreadTagUpdate) -> ThreadResponse:
        # Not `_lock_editable`: like the title, a tag also applies to a
        # completed conversation.
        thread = await self.repository.lock(thread_id)
        if thread is None:
            raise NotFoundError(self.not_found_message)
        if data.tag_id is not None:
            await ThreadTagService(self.db, self.workspace_id).get_owned(
                data.tag_id, thread.user_id
            )
        await self.repository.set_tag_id(thread_id, data.tag_id)
        # Tags are personal: only the owner's lists change.
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=thread.user_id,
            thread_id=thread.id,
        )
        return await self.get_with_agent(thread_id, thread.user_id)

    async def _ensure_idle(self, thread: ThreadDB, action: str) -> None:
        runs = RunRepository(self.db, self.workspace_id)
        if (
            thread.awaiting_input
            or await runs.get_active_for_thread(thread.id) is not None
            or await runs.list_queued_prompts(thread.id)
        ):
            raise DomainValidationError(
                f"Wait for the conversation to finish before you {action}."
            )

    async def rewind(self, thread_id: str, message_id: str) -> ThreadResponse:
        """Take ``message_id``'s turn and everything after it out of the
        conversation, without running anything.

        The conversation it replaces stays in the checkpoints, and its head
        is kept so the rewind can be undone until the next run. The
        checkpoint write cannot be rolled back, so it goes first: a failure
        afterwards loses the undo, never the rewind's consistency.
        """
        thread = await self._lock_editable(thread_id)
        await self._ensure_idle(thread, "rewind it")
        checkpoint_id = checkpoint_thread_id(self.workspace_id, thread_id)
        async with get_checkpointer() as checkpointer:
            point = await find_turn(checkpointer, checkpoint_id, message_id)
            if point is None:
                raise DomainValidationError(
                    "This message is no longer part of the conversation."
                )
            await copy_as_head(checkpointer, checkpoint_id, point.before)
        await self.repository.set_rewind_restore(thread_id, point.head)
        await self._stage_conversation_changed(thread)
        return await self.get_with_agent(thread_id, thread.user_id)

    async def undo_rewind(self, thread_id: str) -> ThreadResponse:
        thread = await self._lock_editable(thread_id)
        if thread.rewind_restore_checkpoint_id is None:
            raise DomainValidationError("There is no rewind to undo.")
        await self._ensure_idle(thread, "undo the rewind")
        async with get_checkpointer() as checkpointer:
            await copy_as_head(
                checkpointer,
                checkpoint_thread_id(self.workspace_id, thread_id),
                thread.rewind_restore_checkpoint_id,
            )
        await self.repository.set_rewind_restore(thread_id, None)
        await self._stage_conversation_changed(thread)
        return await self.get_with_agent(thread_id, thread.user_id)

    async def fork(self, thread_id: str, message_id: str) -> ThreadResponse:
        """A new conversation holding this one up to the end of
        ``message_id``'s turn, with the same agent and settings. The source
        is untouched; the fork starts without a sandbox."""
        source = await self.get(thread_id)
        source_checkpoint_id = checkpoint_thread_id(self.workspace_id, thread_id)
        async with get_checkpointer() as checkpointer:
            point = await find_turn(checkpointer, source_checkpoint_id, message_id)
        if point is None:
            raise DomainValidationError(
                "This message is no longer part of the conversation."
            )
        if point.is_last:
            await self._ensure_idle(source, "fork from its last message")
        fork = ThreadDB(
            workspace_id=self.workspace_id,
            user_id=source.user_id,
            agent_id=source.agent_id,
            model_id=source.model_id,
            reasoning_effort=source.reasoning_effort,
            credential_source=source.credential_source,
            first_message_content=source.first_message_content,
            source=ThreadSource.web,
            tool_mode=source.tool_mode,
            memories_enabled=source.memories_enabled,
            code_mode_enabled=source.code_mode_enabled,
            project_id=source.project_id,
            folder_id=source.folder_id,
            codebase_id=source.codebase_id,
            notifications_enabled=source.notifications_enabled,
            disabled_mcp_server_ids=list(source.disabled_mcp_server_ids),
            disabled_skill_ids=list(source.disabled_skill_ids),
            disabled_sandbox_ids=list(source.disabled_sandbox_ids),
            disabled_subagent_ids=list(source.disabled_subagent_ids),
            disabled_mcp_tools=dict(source.disabled_mcp_tools),
            disabled_mcp_account_ids=list(source.disabled_mcp_account_ids),
        )
        self.db.add(fork)
        await self.db.flush()
        await CheckpointRepository(self.db).copy_branch(
            source_checkpoint_id,
            checkpoint_thread_id(self.workspace_id, fork.id),
            point.after,
        )
        await self._stage_conversation_changed(fork)
        return await self.get_with_agent(fork.id, fork.user_id)

    async def _stage_conversation_changed(self, thread: ThreadDB) -> None:
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=thread.user_id,
            thread_id=thread.id,
        )
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )

    async def normalize_resource_ids(
        self,
        spec: RunSpec,
        disabled_mcp_server_ids: list[UUID],
        disabled_skill_ids: list[UUID],
        disabled_sandbox_ids: list[UUID],
        disabled_subagent_ids: list[UUID],
        *,
        tolerated_mcp_ids: set[UUID] | None = None,
        tolerated_skill_ids: set[UUID] | None = None,
        tolerated_sandbox_ids: set[UUID] | None = None,
        tolerated_subagent_ids: set[UUID] | None = None,
    ) -> tuple[list[str], list[str], list[str], list[str]]:
        mcp_ids = list(dict.fromkeys(disabled_mcp_server_ids))
        skill_ids = list(dict.fromkeys(disabled_skill_ids))
        sandbox_ids = list(dict.fromkeys(disabled_sandbox_ids))
        subagent_ids = list(dict.fromkeys(disabled_subagent_ids))
        available_mcp_ids = {binding.mcp_server_id for binding in spec.all_mcp_bindings}
        available_skill_ids = await SkillRepository(
            self.db, self.workspace_id
        ).list_attached_ids_for_agents(spec.all_agent_ids)
        available_sandbox_ids = {sandbox.id for sandbox in spec.all_sandbox_rows}
        available_subagent_ids = {subagent.id for subagent in spec.subagents}
        unknown_mcp_ids = (
            set(mcp_ids) - available_mcp_ids - (tolerated_mcp_ids or set())
        )
        unknown_skill_ids = (
            set(skill_ids) - available_skill_ids - (tolerated_skill_ids or set())
        )
        unknown_sandbox_ids = (
            set(sandbox_ids) - available_sandbox_ids - (tolerated_sandbox_ids or set())
        )
        unknown_subagent_ids = (
            set(subagent_ids)
            - available_subagent_ids
            - (tolerated_subagent_ids or set())
        )
        unknown = [
            f"{kind} {resource_id}"
            for kind, ids in (
                ("MCP server", unknown_mcp_ids),
                ("skill", unknown_skill_ids),
                ("sandbox", unknown_sandbox_ids),
                ("subagent", unknown_subagent_ids),
            )
            for resource_id in sorted(ids, key=str)
        ]
        if unknown:
            raise DomainValidationError(
                "Thread resources must belong to the agent or one of its "
                f"subagents. Not attached: {', '.join(unknown)}."
            )
        return (
            [str(resource_id) for resource_id in mcp_ids],
            [str(resource_id) for resource_id in skill_ids],
            [str(resource_id) for resource_id in sandbox_ids],
            [str(resource_id) for resource_id in subagent_ids],
        )

    async def delete(self, thread_id: str) -> ThreadDB:
        thread = await self.get_or_404(thread_id)
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.threads,
            target_user_id=thread.user_id,
            thread_id=thread.id,
        )
        if thread.trigger_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.trigger_history,
            )
        if thread.project_id is not None:
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.projects,
            )
        await self.db.delete(thread)
        return thread

    async def list_ids(self) -> list[str]:
        return await self.repository.list_ids()

    async def delete_rows_for_agent(self, agent_id: UUID) -> list[str]:
        """Bulk-delete an agent's thread rows (one statement) and return their
        ids so the caller can purge LangGraph checkpoints afterwards.

        Checkpoint deletion is intentionally NOT done here: it is an external,
        non-transactional side effect and must run only after all DB deletes
        have succeeded — see ``purge_checkpoints``."""
        thread_ids = await self.repository.list_ids_for_agent(agent_id)
        if thread_ids:
            await self.repository.delete_for_agent(agent_id)
            await self.db.flush()
        return thread_ids

    async def purge_checkpoints(self, thread_ids: list[str]) -> None:
        """Delete the LangGraph checkpoints for the given threads.

        This writes to a separate, auto-committed connection (the checkpointer),
        so it cannot be rolled back with the request transaction. Callers must
        run it last — once every DB delete has succeeded — to avoid leaving
        threads in Postgres without their checkpoints."""
        if not thread_ids:
            return
        async with get_checkpointer() as checkpointer:
            for thread_id in thread_ids:
                await checkpointer.adelete_thread(
                    thread_id=f"{self.workspace_id}:{thread_id}"
                )

    async def clear_sandbox(self, sandbox_id: UUID) -> None:
        """Forget the sandbox of every thread this sandbox row stamped — run
        by the sandbox delete endpoint before the row goes (see the
        repository method for why a stale id must not survive)."""
        await self.repository.clear_sandbox(sandbox_id)

    async def get_or_create(
        self,
        ts: str,
        agent_id: str,
        question: str | None,
        user_id: str,
        source: ThreadSource = ThreadSource.slack,
        tool_mode: ThreadToolMode | None = None,
    ) -> ThreadDB:
        """Return the existing thread or create a side-channel thread.

        The side-channel caller owns the session lifecycle and final commit.
        """
        thread = await self.repository.get(ts)
        if thread is None:
            spec = await AgentRepository(self.db, self.workspace_id).get_run_spec(
                UUID(agent_id)
            )
            if spec is None:
                raise NotFoundError("Agent not found")
            # Side channels have no model picker, so new threads use the
            # workspace default unless the agent defines an available override.
            model_id, reasoning_effort = await self._resolve_agent_defaults(
                spec.agent.default_model_id,
                spec.agent.default_reasoning_effort,
                UUID(user_id),
            )
            (
                default_disabled_mcp_server_ids,
                default_disabled_skill_ids,
                default_disabled_sandbox_ids,
                default_disabled_subagent_ids,
            ) = await self._default_disabled_resource_ids(spec)
            (
                disabled_mcp_server_ids,
                disabled_skill_ids,
                disabled_sandbox_ids,
                disabled_subagent_ids,
            ) = await self.normalize_resource_ids(
                spec,
                default_disabled_mcp_server_ids,
                default_disabled_skill_ids,
                default_disabled_sandbox_ids,
                default_disabled_subagent_ids,
            )
            owner = await UserRepository(self.db).get(UUID(user_id))
            thread = ThreadDB(
                id=ts,
                workspace_id=self.workspace_id,
                agent_id=agent_id,
                model_id=model_id,
                reasoning_effort=reasoning_effort,
                credential_source=(
                    owner.side_channel_credential_source if owner else None
                ),
                first_message_content=question,
                user_id=user_id,
                source=source,
                tool_mode=tool_mode,
                disabled_mcp_server_ids=disabled_mcp_server_ids,
                disabled_skill_ids=disabled_skill_ids,
                disabled_sandbox_ids=disabled_sandbox_ids,
                disabled_subagent_ids=disabled_subagent_ids,
            )
            self.db.add(thread)
            await self.db.flush()
            await self.db.refresh(thread)
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.threads,
                target_user_id=UUID(user_id),
                thread_id=thread.id,
            )
        return thread


def get_thread_service(
    db: AsyncSession = Depends(get_db),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> ThreadService:
    return ThreadService(db, workspace_id)


def get_thread_service_before_response(
    # The next request acts on the result at once (a queued run reads a memory
    # toggle, the client works in a thread it just created). Close the
    # transaction before responding so it cannot read the old state.
    db: AsyncSession = Depends(get_db, scope="function"),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> ThreadService:
    return ThreadService(db, workspace_id)
