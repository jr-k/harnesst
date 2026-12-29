from __future__ import annotations

import asyncio
import builtins
import hashlib
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any
from uuid import UUID, uuid4

from fastapi import Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.repository import AgentRepository
from app.artifacts.files import decode_text
from app.database import get_db
from app.exceptions import (
    AlreadyExistsError,
    DomainValidationError,
    NotFoundError,
    PermissionDeniedError,
    StaleRevisionError,
)
from app.projects import documents, links, tables, todos
from app.projects.models import (
    ProjectContextFileDB,
    ProjectContextFileKind,
    ProjectContextFolderDB,
    ProjectDB,
    ProjectFolderDB,
    ProjectImageDB,
)
from app.projects.repository import ProjectRepository
from app.projects.runtime import (
    PROJECT_CONTEXT_ROOT,
    context_file_description,
    context_index_line,
    text_copy_path,
)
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
    ProjectSearchHit,
    ProjectSearchKind,
    ProjectSearchResponse,
    ProjectTableOperations,
    ProjectThreadRow,
    ProjectTodoItem,
    ProjectTodoItemCreate,
    ProjectTodoItemMove,
    ProjectTodoItemPatch,
    ProjectTodoStatus,
    ProjectTreeResponse,
    ProjectTriggerRow,
)
from app.projects.search import SearchField, match, parse_terms
from app.projects.settings import project_settings
from app.realtime.schemas import WorkspaceEventKind
from app.realtime.service import stage_workspace_event
from app.service import BaseService
from app.teams.repository import TeamRepository
from app.threads.models import ThreadDB
from app.threads.transcripts import load_transcripts
from app.triggers.models import TriggerDB
from app.users.models import UserDB, WorkspaceRole
from app.utils.images import ProcessedImage
from app.visibility import (
    ResourceVisibility,
    audience_contains,
    is_resource_visible,
    validate_visibility,
)
from app.workspaces.dependencies import get_active_workspace_id


MAX_CONTEXT_FILE_BYTES = project_settings.upload_max_bytes
MAX_PROJECT_CONTEXT_BYTES = project_settings.upload_max_bytes
MAX_PROJECT_ORIGINAL_BYTES = project_settings.originals_max_bytes
MAX_PROJECT_CONTEXT_FILES = 100
MAX_PROJECT_CONTEXT_FOLDERS = 200
MAX_CONTEXT_PATH_LENGTH = 500


@dataclass(frozen=True)
class ProjectContextOriginal:
    filename: str
    media_type: str
    data: bytes
    sha256: str


def _validate_relative_path(path: str, noun: str) -> str:
    if (
        not path
        or path != path.strip()
        or path.startswith(("/", "\\"))
        or "\\" in path
        or any(unicodedata.category(character) == "Cc" for character in path)
    ):
        raise DomainValidationError(f"{noun} path must be a safe relative path")
    if len(path) > MAX_CONTEXT_PATH_LENGTH:
        raise DomainValidationError(
            f"{noun} path must be at most {MAX_CONTEXT_PATH_LENGTH} characters"
        )
    parts = path.split("/")
    if any(part in {"", ".", ".."} for part in parts):
        raise DomainValidationError(f"{noun} path must be normalized")
    if any(len(part.encode("utf-8")) > 255 for part in parts):
        raise DomainValidationError(
            f"Each {noun.lower()} path component must be at most 255 bytes"
        )
    normalized = PurePosixPath(path).as_posix()
    if normalized != path:
        raise DomainValidationError(f"{noun} path must be normalized")
    return normalized


def _validate_context_path(
    path: str, kind: ProjectContextFileKind = ProjectContextFileKind.markdown
) -> str:
    normalized = _validate_relative_path(path, "Context file")
    if kind == ProjectContextFileKind.document:
        if not documents.is_document_path(normalized):
            raise DomainValidationError(
                "Supported files are PDF, Word (.docx), PowerPoint (.pptx), "
                "Excel (.xlsx), images (PNG, JPEG, GIF, WebP) and text files"
            )
    elif PurePosixPath(normalized).suffix != ".md":
        raise DomainValidationError(
            "Context file path must be normalized and end in .md"
        )
    return normalized


def _occupied_paths(row: ProjectContextFileDB, path: str | None = None) -> list[str]:
    """The paths a file takes in the agent's tree: a converted document's
    text copy sits beside it."""
    path = path or row.path
    copy = text_copy_path(path, row.media_type, row.content)
    return [path, copy] if copy is not None else [path]


def _validate_context_folder_path(path: str) -> str:
    return _validate_relative_path(path.strip().strip("/"), "Context folder")


def _ancestors(path: str) -> list[str]:
    return [
        parent.as_posix()
        for parent in PurePosixPath(path).parents
        if parent.as_posix() != "."
    ]


def _is_within(path: str, folder: str) -> bool:
    return path == folder or path.startswith(f"{folder}/")


def _parent_of(path: str) -> str:
    return path.rpartition("/")[0]


def _child_folders(
    parent: str, file_paths: builtins.list[str], folder_paths: builtins.list[str]
) -> set[str]:
    """Direct subfolders of `parent` ("" for the root), explicit or implied."""
    prefix = f"{parent}/" if parent else ""
    children: set[str] = set()
    for path, is_folder in [
        *((path, False) for path in file_paths),
        *((path, True) for path in folder_paths),
    ]:
        if not path.startswith(prefix) or path == parent:
            continue
        head, nested, _ = path.removeprefix(prefix).partition("/")
        if nested or is_folder:
            children.add(prefix + head)
    return children


def _rank_key(position: int | None, name: str) -> tuple[bool, int, str]:
    return (position is None, position or 0, name.casefold())


def _ensure_context_tree(
    file_paths: builtins.list[str], folder_paths: builtins.list[str]
) -> None:
    """In the sandbox the tree is a real directory: a path cannot be both a
    file and a folder."""
    files = set(file_paths)
    if len(files) != len(file_paths):
        raise AlreadyExistsError("A project context file already uses this path")
    directories = {
        directory
        for path in [*file_paths, *folder_paths]
        for directory in _ancestors(path)
    } | set(folder_paths)
    clash = sorted(files & directories)
    if clash:
        raise DomainValidationError(
            f"`{clash[0]}` cannot be both a context file and a context folder"
        )


def _context_size(content: str) -> int:
    return len(content.encode("utf-8"))


def _context_entry_size(
    path: str,
    content: str,
    kind: ProjectContextFileKind = ProjectContextFileKind.markdown,
    media_type: str | None = None,
    page_count: int | None = None,
) -> int:
    """What a file adds to every run: its index line and its text."""
    absolute_path = f"{PROJECT_CONTEXT_ROOT}/{path}"
    index_line = (
        context_index_line(
            path,
            content,
            kind,
            UUID(int=0),
            media_type=media_type,
            page_count=page_count,
            has_original=documents.keeps_original(media_type),
        )
        + "\n"
    )
    return (
        _context_size(content)
        + len(absolute_path.encode("utf-8"))
        + len(index_line.encode("utf-8"))
    )


def _row_entry_size(row: ProjectContextFileDB, path: str | None = None) -> int:
    return _context_entry_size(
        path or row.path, row.content, row.kind, row.media_type, row.page_count
    )


class ProjectService(BaseService[ProjectDB, ProjectRepository]):
    not_found_message = "Project not found"

    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(db, ProjectRepository(db, workspace_id))
        self.workspace_id = workspace_id
        self.teams = TeamRepository(db)

    @staticmethod
    def _can_manage(project: ProjectDB, user: UserDB) -> bool:
        return project.owner_id == user.id or user.role == WorkspaceRole.admin

    def _ensure_can_manage(self, project: ProjectDB, user: UserDB) -> None:
        if not self._can_manage(project, user):
            raise PermissionDeniedError("Not authorized to manage this project")

    async def _team_ids(self, project: ProjectDB) -> list[UUID]:
        if project.visibility != ResourceVisibility.teams:
            return []
        return await self.repository.list_team_ids(project.id)

    async def ensure_visible(self, project: ProjectDB, user: UserDB) -> None:
        if not is_resource_visible(
            visibility=project.visibility,
            owner_id=project.owner_id,
            team_ids=set(await self._team_ids(project)),
            user=user,
        ):
            raise NotFoundError(self.not_found_message)

    async def get_visible(
        self, project_id: UUID, user: UserDB, *, for_update: bool = False
    ) -> ProjectDB:
        project = (
            await self.repository.get_for_update(project_id)
            if for_update
            else await self.repository.get(project_id)
        )
        if project is None:
            raise NotFoundError(self.not_found_message)
        await self.ensure_visible(project, user)
        return project

    async def validate_placement(
        self,
        project_id: UUID | None,
        folder_id: UUID | None,
        user: UserDB,
        *,
        lock_project: bool = False,
    ) -> tuple[ProjectDB | None, ProjectFolderDB | None]:
        if project_id is None:
            if folder_id is not None:
                raise DomainValidationError("A folder requires a project")
            return None, None
        project = await self.get_visible(project_id, user, for_update=lock_project)
        folder = None
        if folder_id is not None:
            folder = (
                await self.repository.get_folder_for_update(folder_id)
                if lock_project
                else await self.repository.get_folder(folder_id)
            )
            if folder is None or folder.project_id != project.id:
                raise DomainValidationError(
                    "Folder must belong to the selected project"
                )
        return project, folder

    async def _validate_team_ids(self, team_ids: list[UUID]) -> None:
        for team_id in set(team_ids):
            if (
                await self.teams.get_in_workspace_for_key_share(
                    team_id, self.workspace_id
                )
                is None
            ):
                raise NotFoundError("Team not found")

    async def _response(
        self,
        project: ProjectDB,
        user: UserDB,
        team_ids: list[UUID] | None = None,
        favorite_ids: set[UUID] | None = None,
    ) -> ProjectResponse:
        return ProjectResponse.model_validate(
            project,
            update={
                "team_ids": team_ids
                if team_ids is not None
                else await self._team_ids(project),
                "can_manage": self._can_manage(project, user),
                "is_favorite": project.id in favorite_ids
                if favorite_ids is not None
                else await self.repository.is_user_favorite(user.id, project.id),
            },
        )

    @staticmethod
    def _context_fields(row: ProjectContextFileDB) -> dict[str, object]:
        items = todos.parse_items(row.todo_items)
        table = (
            tables.parse_table(row.table_data)
            if row.kind == ProjectContextFileKind.table
            else None
        )
        is_document = row.kind == ProjectContextFileKind.document
        return {
            "description": context_file_description(row.content, document=is_document),
            "size": row.original_size
            if is_document and row.original_size is not None
            else _context_size(row.content),
            "has_original": documents.keeps_original(row.media_type),
            "todo_count": len(row.todo_items),
            "todo_done_count": sum(
                item.status == ProjectTodoStatus.done for item in items
            ),
            "todo_abandoned_count": sum(
                item.status == ProjectTodoStatus.abandoned for item in items
            ),
            "table": table,
            "table_column_count": len(table.columns) if table else 0,
            "table_row_count": len(table.rows) if table else 0,
        }

    @classmethod
    def _context_summary(cls, row: ProjectContextFileDB) -> ProjectContextFileSummary:
        fields = cls._context_fields(row)
        del fields["table"]
        return ProjectContextFileSummary.model_validate(row, update=fields)

    @classmethod
    def _context_response(cls, row: ProjectContextFileDB) -> ProjectContextFileResponse:
        return ProjectContextFileResponse.model_validate(
            row, update=cls._context_fields(row)
        )

    async def _link_catalog(self, project_id: UUID) -> dict[str, ProjectContextLink]:
        return links.build_catalog(await self.repository.list_context_files(project_id))

    async def _file_response(
        self,
        row: ProjectContextFileDB,
        catalog: dict[str, ProjectContextLink] | None = None,
    ) -> ProjectContextFileResponse:
        response = self._context_response(row)
        refs = links.table_refs(response.table) if response.table else []
        if refs:
            if catalog is None:
                catalog = await self._link_catalog(row.project_id)
            response.relation_targets = links.resolve(refs, catalog)
        return response

    @staticmethod
    def _thread_row(
        thread: ThreadDB, is_unread: bool, trigger_name: str | None, user: UserDB
    ) -> ProjectThreadRow:
        assert thread.created_at is not None  # set by the database
        owned = thread.user_id == user.id
        owned_or_admin = owned or user.role == WorkspaceRole.admin
        return ProjectThreadRow(
            id=thread.id,
            agent_id=thread.agent_id,
            title=thread.first_message_content,
            source=thread.source,
            completed_at=thread.completed_at,
            folder_id=thread.folder_id,
            trigger_id=thread.trigger_id,
            trigger_name=trigger_name,
            can_manage=owned,
            can_complete=owned_or_admin,
            can_delete=owned_or_admin,
            is_unread=is_unread,
            tag_id=thread.tag_id if owned else None,
            last_run_status=thread.last_run_status,
            position=thread.project_position,
            created_at=thread.created_at,
        )

    async def _tree_response(
        self, project: ProjectResponse, user: UserDB
    ) -> ProjectTreeResponse:
        folders = await self.repository.list_folders(project.id)
        threads = await self.repository.list_threads(project.id, user.id)
        triggers = await self.repository.list_triggers(project.id)
        return ProjectTreeResponse(
            **project.model_dump(),
            folders=[
                ProjectFolderResponse.model_validate(folder) for folder in folders
            ],
            threads=[
                self._thread_row(thread, is_unread, trigger_name, user)
                for thread, is_unread, trigger_name in threads
            ],
            triggers=[
                ProjectTriggerRow.model_validate(
                    trigger,
                    update={
                        "can_manage": trigger.owner_id == user.id
                        or user.role == WorkspaceRole.admin
                    },
                )
                for trigger in triggers
            ],
        )

    async def list(
        self,
        user: UserDB,
        *,
        query: str | None = None,
        limit: int | None = None,
    ) -> list[ProjectResponse]:
        positions = await self.repository.list_user_positions(user.id)
        projects = sorted(
            await self.repository.list_all(),
            key=lambda project: _rank_key(positions.get(project.id), project.name),
        )
        team_ids = await self.repository.list_team_ids_for_projects(
            [
                project.id
                for project in projects
                if project.visibility == ResourceVisibility.teams
            ]
        )
        visible = [
            project
            for project in projects
            if is_resource_visible(
                visibility=project.visibility,
                owner_id=project.owner_id,
                team_ids=set(team_ids.get(project.id, [])),
                user=user,
            )
        ]
        favorite_ids = await self.repository.list_user_favorite_ids(user.id)
        responses = [
            await self._response(
                project, user, team_ids.get(project.id, []), favorite_ids
            )
            for project in visible
        ]
        if query:
            needle = query.casefold()
            responses = [
                project
                for project in responses
                if needle in project.name.casefold()
                or needle in project.description.casefold()
            ]
        return responses[:limit] if limit is not None else responses

    async def search_folders(
        self,
        project_id: UUID,
        user: UserDB,
        *,
        query: str = "",
        limit: int = 20,
    ) -> builtins.list[ProjectFolderSearchResponse]:
        project = await self.get_visible(project_id, user)
        folders = await self.repository.list_folders(project.id)
        by_id = {folder.id: folder for folder in folders}

        def folder_path(folder: ProjectFolderDB) -> str:
            names: builtins.list[str] = []
            seen: set[UUID] = set()
            current: ProjectFolderDB | None = folder
            while current is not None and current.id not in seen:
                seen.add(current.id)
                names.append(current.name)
                current = (
                    by_id.get(current.parent_id)
                    if current.parent_id is not None
                    else None
                )
            return " / ".join(reversed(names))

        needle = query.casefold().strip()
        options = [
            ProjectFolderSearchResponse(
                id=folder.id,
                name=folder.name,
                path=folder_path(folder),
            )
            for folder in folders
        ]
        if needle:
            options = [option for option in options if needle in option.path.casefold()]
        options.sort(key=lambda option: (option.path.casefold(), option.id))
        return options[:limit]

    async def tree(self, user: UserDB) -> builtins.list[ProjectTreeResponse]:
        projects = await self.list(user)
        return [await self._tree_response(project, user) for project in projects]

    async def archived_threads(
        self, user: UserDB
    ) -> builtins.list[ProjectArchivedThreadRow]:
        """The archived conversations the trees leave out, across the caller's
        visible projects."""
        projects = await self.list(user)
        rows = await self.repository.list_archived_threads(
            [project.id for project in projects], user.id
        )
        return [
            ProjectArchivedThreadRow(
                **self._thread_row(thread, is_unread, trigger_name, user).model_dump(),
                project_id=thread.project_id,
                archived_at=thread.archived_at,
            )
            for thread, is_unread, trigger_name in rows
        ]

    async def order(
        self, data: ProjectOrder, user: UserDB
    ) -> builtins.list[ProjectResponse]:
        """Set the caller's own order of their projects; nobody else's changes."""
        project_ids = list(dict.fromkeys(data.project_ids))
        visible = {project.id for project in await self.list(user)}
        if any(project_id not in visible for project_id in project_ids):
            raise NotFoundError(self.not_found_message)
        await self.repository.set_user_positions(user.id, project_ids)
        await self._stage_events()
        return await self.list(user)

    async def set_favorite(
        self, project_id: UUID, user: UserDB, *, favorite: bool
    ) -> ProjectResponse:
        """Pin or unpin a project in the caller's own list."""
        project = await self.get_visible(project_id, user)
        await self.repository.set_user_favorite(user.id, project.id, favorite)
        await self._stage_events()
        return await self._response(project, user)

    async def set_home(
        self, project_id: UUID, data: ProjectHome, user: UserDB
    ) -> ProjectHome:
        """Set or clear the caller's own home page of a project."""
        project = await self.get_visible(project_id, user)
        if data.context_file_id is not None:
            row = await self.repository.get_context_file(data.context_file_id)
            if row is None or row.project_id != project.id:
                raise NotFoundError("Project context file not found")
        await self.repository.set_user_home(user.id, project.id, data.context_file_id)
        return ProjectHome(context_file_id=data.context_file_id)

    async def get_image(self, project_id: UUID, user: UserDB) -> ProjectImageDB:
        project = await self.get_visible(project_id, user)
        image = await self.repository.get_image(project.id)
        if image is None:
            raise NotFoundError("Project image not found")
        return image

    async def set_image(
        self, project_id: UUID, user: UserDB, image: ProcessedImage
    ) -> UUID:
        project = await self.get_visible(project_id, user)
        self._ensure_can_manage(project, user)
        revision = uuid4()
        await self.repository.set_image(
            project.id,
            data=image.data,
            media_type=image.media_type,
            sha256=image.sha256,
            revision=revision,
        )
        await self._stage_events()
        return revision

    async def delete_image(self, project_id: UUID, user: UserDB) -> None:
        project = await self.get_visible(project_id, user)
        self._ensure_can_manage(project, user)
        await self.repository.delete_image(project.id)
        await self._stage_events()

    async def get(self, project_id: UUID, user: UserDB) -> ProjectResponse:
        project = await self.get_visible(project_id, user)
        return await self._response(project, user)

    async def get_tree(self, project_id: UUID, user: UserDB) -> ProjectTreeResponse:
        project = await self.get_visible(project_id, user)
        return await self._tree_response(await self._response(project, user), user)

    async def detail(self, project_id: UUID, user: UserDB) -> ProjectDetailResponse:
        project = await self.get_visible(project_id, user)
        tree = await self._tree_response(await self._response(project, user), user)
        context_files = await self.repository.list_context_files(project.id)
        context_folders = await self.repository.list_context_folders(project.id)
        return ProjectDetailResponse(
            **tree.model_dump(),
            system_prompt=project.system_prompt,
            revision=project.revision,
            context_files=[self._context_summary(row) for row in context_files],
            context_folders=[
                ProjectContextFolderResponse.model_validate(folder)
                for folder in context_folders
            ],
            home_context_file_id=await self.repository.get_user_home_file_id(
                user.id, project.id
            ),
        )

    async def create(self, data: ProjectCreate, owner: UserDB) -> ProjectResponse:
        await self._validate_team_ids(data.team_ids)
        validate_visibility(data.visibility, data.team_ids)
        project = ProjectDB(
            workspace_id=self.workspace_id,
            owner_id=owner.id,
            name=data.name,
            emoji=data.emoji,
            color=data.color,
            group=data.group,
            description=data.description,
            visibility=data.visibility,
        )
        self.db.add(project)
        await self.db.flush()
        await self.db.refresh(project)
        if data.team_ids:
            await self.repository.set_team_ids(project.id, data.team_ids)
        await self._stage_events()
        return await self._response(project, owner, data.team_ids)

    async def _ensure_trigger_agents_fit(
        self,
        project: ProjectDB,
        visibility: ResourceVisibility,
        team_ids: builtins.list[UUID],
    ) -> None:
        agents = AgentRepository(self.db, self.workspace_id)
        for trigger in await self.repository.list_triggers(project.id):
            await self.ensure_trigger_agent_fits(
                trigger,
                visibility=visibility,
                owner_id=project.owner_id,
                team_ids=team_ids,
                agents=agents,
            )

    async def ensure_trigger_agent_fits(
        self,
        trigger: TriggerDB,
        *,
        visibility: ResourceVisibility,
        owner_id: UUID,
        team_ids: builtins.list[UUID],
        agents: AgentRepository | None = None,
    ) -> None:
        agents = agents or AgentRepository(self.db, self.workspace_id)
        agent = await agents.get_scoped_for_update(trigger.agent_id)
        if agent is None:
            raise NotFoundError("Agent not found")
        agent_team_ids = (
            set(await agents.get_team_ids(agent.id))
            if agent.visibility == ResourceVisibility.teams
            else set()
        )
        if not audience_contains(
            parent_visibility=visibility,
            parent_owner_id=owner_id,
            parent_team_ids=set(team_ids),
            child_visibility=agent.visibility,
            child_owner_id=agent.owner_id,
            child_team_ids=agent_team_ids,
        ):
            raise DomainValidationError(
                f"Agent '{agent.name}' is more private than this project"
            )

    async def update(
        self, project_id: UUID, data: ProjectPatch, user: UserDB
    ) -> ProjectResponse:
        project = await self.repository.get_for_update(project_id)
        if project is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_can_manage(project, user)
        previous_visibility = project.visibility
        previous_team_ids = await self._team_ids(project)
        visibility = data.visibility or project.visibility
        team_ids = data.team_ids if data.team_ids is not None else previous_team_ids
        await self._validate_team_ids(team_ids)
        validate_visibility(visibility, team_ids)
        audience_changed = visibility != previous_visibility or set(team_ids) != set(
            previous_team_ids
        )
        if audience_changed:
            await self._ensure_trigger_agents_fit(project, visibility, team_ids)
        project = await self.repository.update(project, data)
        if data.team_ids is not None or visibility != previous_visibility:
            await self.repository.set_team_ids(project.id, team_ids)
        await self._stage_events(content=audience_changed)
        return await self._response(project, user, team_ids)

    async def update_config(
        self, project_id: UUID, data: ProjectConfigUpdate, user: UserDB
    ) -> ProjectConfigResponse:
        project = await self.repository.get_for_update(project_id)
        if project is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_can_manage(project, user)
        if data.revision != project.revision:
            raise StaleRevisionError(
                "This project changed since you opened it. Reload it before saving."
            )
        project.system_prompt = data.system_prompt
        project.revision += 1
        self.db.add(project)
        await self.db.flush()
        await self.db.refresh(project)
        await self._stage_events()
        return ProjectConfigResponse.model_validate(project)

    async def list_context_files(
        self, project_id: UUID, user: UserDB
    ) -> builtins.list[ProjectContextFileSummary]:
        project = await self.get_visible(project_id, user)
        return [
            self._context_summary(row)
            for row in await self.repository.list_context_files(project.id)
        ]

    async def get_context_file(
        self, file_id: UUID, user: UserDB
    ) -> ProjectContextFileResponse:
        row = await self.repository.get_context_file(file_id)
        if row is None:
            raise NotFoundError("Project context file not found")
        project = await self.get_visible(row.project_id, user)
        if project.id != row.project_id:
            raise NotFoundError("Project context file not found")
        return await self._file_response(row)

    async def search_context_links(
        self,
        project_id: UUID,
        query: str,
        limit: int,
        user: UserDB,
        kind: ProjectContextLinkKind | None = None,
        file: UUID | None = None,
    ) -> builtins.list[ProjectContextLink]:
        project = await self.get_visible(project_id, user)
        return links.search(
            await self._link_catalog(project.id), query, limit, kind, file
        )

    async def search_content(
        self, project_id: UUID, query: str, limit: int, user: UserDB
    ) -> ProjectSearchResponse:
        """Every resource of the project whose title or content holds all the
        query terms, best first, at most ``limit`` of each kind."""
        project = await self.get_visible(project_id, user)
        terms = parse_terms(query)
        if not terms:
            return ProjectSearchResponse(query=query, hits=[], total=0)

        threads = [
            thread
            for thread, _, _ in await self.repository.list_threads(project.id, user.id)
        ]
        transcripts = await load_transcripts(threads)
        candidates: builtins.list[
            tuple[ProjectSearchKind, str, str, builtins.list[SearchField]]
        ] = []
        for thread in threads:
            title = (thread.first_message_content or "").strip()
            candidates.append(
                (
                    ProjectSearchKind.conversation,
                    thread.id,
                    title,
                    [
                        SearchField("message", message.text, message.role)
                        for message in transcripts.get(thread.id, [])
                        # The first prompt is already the title.
                        if message.text != title
                    ],
                )
            )
        candidates.extend(
            (
                ProjectSearchKind.context_file,
                str(row.id),
                row.path,
                [SearchField("content", row.content)],
            )
            for row in await self.repository.list_context_files(project.id)
        )
        candidates.extend(
            (ProjectSearchKind.folder, str(folder.id), folder.name, [])
            for folder in await self.repository.list_folders(project.id)
        )
        candidates.extend(
            (
                ProjectSearchKind.trigger,
                str(trigger.id),
                trigger.name,
                [SearchField("instructions", trigger.instructions)],
            )
            for trigger in await self.repository.list_triggers(project.id)
        )
        if project.system_prompt.strip():
            candidates.append(
                (
                    ProjectSearchKind.instructions,
                    str(project.id),
                    "",
                    [SearchField("instructions", project.system_prompt)],
                )
            )

        found = [
            (kind, resource_id, result)
            for kind, resource_id, title, body in candidates
            if (result := match(title, body, terms)) is not None
        ]
        found.sort(
            key=lambda item: (item[2].title_match_count == 0, -item[2].match_count)
        )
        shown: dict[ProjectSearchKind, int] = {}
        hits: builtins.list[ProjectSearchHit] = []
        for kind, resource_id, result in found:
            shown[kind] = shown.get(kind, 0) + 1
            if shown[kind] > limit:
                continue
            hits.append(
                ProjectSearchHit(
                    kind=kind,
                    id=resource_id,
                    title=result.title,
                    snippets=result.snippets,
                    match_count=result.match_count,
                )
            )
        return ProjectSearchResponse(query=query, hits=hits, total=len(found))

    @staticmethod
    def _ensure_file_size(content: str) -> None:
        if _context_size(content) > MAX_CONTEXT_FILE_BYTES:
            raise DomainValidationError(
                f"Project context files can contain at most "
                f"{MAX_CONTEXT_FILE_BYTES:,} bytes"
            )

    async def _ensure_aggregate_size(
        self,
        project_id: UUID,
        path: str,
        content: str,
        *,
        kind: ProjectContextFileKind = ProjectContextFileKind.markdown,
        replacing_file_id: UUID | None = None,
        media_type: str | None = None,
        page_count: int | None = None,
        original_size: int | None = None,
    ) -> None:
        rows = await self.repository.list_context_files(project_id)
        if replacing_file_id is None and len(rows) >= MAX_PROJECT_CONTEXT_FILES:
            raise DomainValidationError(
                f"A project can contain at most {MAX_PROJECT_CONTEXT_FILES} "
                "context files"
            )
        others = [row for row in rows if row.id != replacing_file_id]
        self._ensure_total_size(
            _context_entry_size(path, content, kind, media_type, page_count)
            + sum(_row_entry_size(row) for row in others)
        )
        if kind != ProjectContextFileKind.document:
            return
        originals = (original_size or 0) + sum(
            row.original_size or 0
            for row in others
            if documents.keeps_original(row.media_type)
        )
        if (
            documents.keeps_original(media_type)
            and originals > MAX_PROJECT_ORIGINAL_BYTES
        ):
            raise DomainValidationError(
                f"A project's uploaded files can contain at most "
                f"{MAX_PROJECT_ORIGINAL_BYTES:,} bytes in total"
            )

    @staticmethod
    def _ensure_total_size(total: int) -> None:
        if total > MAX_PROJECT_CONTEXT_BYTES:
            raise DomainValidationError(
                f"Project context can contain at most "
                f"{MAX_PROJECT_CONTEXT_BYTES:,} bytes in total"
            )

    async def _ensure_context_tree_with_file(
        self,
        project_id: UUID,
        paths: builtins.list[str],
        *,
        replacing_file_id: UUID | None = None,
    ) -> None:
        """`paths`: what the new or renamed file takes (`_occupied_paths`)."""
        files = await self.repository.list_context_files(project_id)
        folders = await self.repository.list_context_folders(project_id)
        _ensure_context_tree(
            [
                occupied
                for row in files
                if row.id != replacing_file_id
                for occupied in _occupied_paths(row)
            ]
            + paths,
            [folder.path for folder in folders],
        )

    async def _lock_context_file(
        self, file_id: UUID, user: UserDB
    ) -> tuple[ProjectDB, ProjectContextFileDB]:
        """Lock the project, then the file, in that order like every writer."""
        existing = await self.repository.get_context_file(file_id)
        if existing is None:
            raise NotFoundError("Project context file not found")
        project = await self.repository.get_for_update(existing.project_id)
        if project is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_can_manage(project, user)
        row = await self.repository.get_context_file(file_id, for_update=True)
        if row is None or row.project_id != project.id:
            raise NotFoundError("Project context file not found")
        return project, row

    async def _lock_managed_project(self, project_id: UUID, user: UserDB) -> ProjectDB:
        project = await self.repository.get_for_update(project_id)
        if project is None:
            raise NotFoundError(self.not_found_message)
        self._ensure_can_manage(project, user)
        return project

    async def create_context_file(
        self,
        project_id: UUID,
        data: ProjectContextFileCreate,
        user: UserDB,
    ) -> ProjectContextFileResponse:
        if data.kind == ProjectContextFileKind.document:
            raise DomainValidationError("A document is created by uploading its file")
        project = await self._lock_managed_project(project_id, user)
        path = _validate_context_path(data.path)
        todo_items: builtins.list[dict[str, Any]] | None = None
        table_data: dict[str, Any] | None = None
        catalog: dict[str, ProjectContextLink] | None = None
        if data.kind != ProjectContextFileKind.todo and data.todo_items:
            raise DomainValidationError("Only a todo list takes `todo_items`")
        if data.kind != ProjectContextFileKind.table and data.table is not None:
            raise DomainValidationError("Only a table takes `table`")
        if data.kind == ProjectContextFileKind.todo:
            if data.content:
                raise DomainValidationError(
                    "A todo list takes `todo_items`, not `content`"
                )
            items = todos.new_items(data.todo_items)
            todo_items = todos.dump_items(items)
            content = todos.render_markdown(path, items)
        elif data.kind == ProjectContextFileKind.table:
            if data.content:
                raise DomainValidationError("A table takes `table`, not `content`")
            catalog = await self._link_catalog(project.id)
            table = tables.build_table(data.table, catalog=catalog)
            table_data = tables.dump_table(table)
            content = tables.render_markdown(
                path, table, links.resolve(links.table_refs(table), catalog)
            )
        else:
            content = data.content
        self._ensure_file_size(content)
        await self._ensure_aggregate_size(project.id, path, content, kind=data.kind)
        await self._ensure_context_tree_with_file(project.id, [path])
        try:
            row = await self.repository.create_context_file(
                project.id,
                path,
                content,
                kind=data.kind,
                todo_items=todo_items,
                table_data=table_data,
            )
        except IntegrityError as exc:
            raise AlreadyExistsError(
                "A project context file already uses this path"
            ) from exc
        await self._stage_events()
        return await self._file_response(row, catalog)

    async def update_context_file(
        self,
        file_id: UUID,
        data: ProjectContextFileUpdate,
        user: UserDB,
    ) -> ProjectContextFileResponse:
        project, row = await self._lock_context_file(file_id, user)
        if data.revision != row.revision:
            raise StaleRevisionError(
                "This context file changed since you opened it. "
                "Reload it before saving."
            )
        path = _validate_context_path(data.path, row.kind)
        todo_items: builtins.list[dict[str, Any]] | None = None
        table_data: dict[str, Any] | None = None
        catalog: dict[str, ProjectContextLink] | None = None
        if row.kind != ProjectContextFileKind.todo and data.todo_items is not None:
            raise DomainValidationError("Only a todo list takes `todo_items`")
        if row.kind != ProjectContextFileKind.table and data.table is not None:
            raise DomainValidationError("Only a table takes `table`")
        if row.kind == ProjectContextFileKind.document:
            if data.content is not None:
                raise DomainValidationError(
                    "An uploaded document cannot be edited; upload a new file instead"
                )
            if (
                PurePosixPath(path).suffix.lower()
                != PurePosixPath(row.path).suffix.lower()
            ):
                raise DomainValidationError("A document keeps its file extension")
            content = row.content
        elif row.kind == ProjectContextFileKind.todo:
            if data.content is not None:
                raise DomainValidationError(
                    "A todo list takes `todo_items`, not `content`"
                )
            items = todos.parse_items(row.todo_items)
            if data.todo_items is not None:
                items = todos.replace_items(items, data.todo_items)
            todo_items = todos.dump_items(items)
            content = todos.render_markdown(path, items)
        elif row.kind == ProjectContextFileKind.table:
            if data.content is not None:
                raise DomainValidationError("A table takes `table`, not `content`")
            catalog = await self._link_catalog(project.id)
            table = (
                tables.build_table(data.table, catalog=catalog)
                if data.table is not None
                else tables.parse_table(row.table_data)
            )
            table_data = tables.dump_table(table)
            catalog = links.with_table(catalog, row.id, path, table)
            content = tables.render_markdown(
                path, table, links.resolve(links.table_refs(table), catalog)
            )
        else:
            content = data.content if data.content is not None else row.content
        if row.kind != ProjectContextFileKind.document:
            self._ensure_file_size(content)
        await self._ensure_aggregate_size(
            project.id,
            path,
            content,
            kind=row.kind,
            replacing_file_id=row.id,
            media_type=row.media_type,
            page_count=row.page_count,
            original_size=row.original_size,
        )
        if path != row.path:
            await self._ensure_context_tree_with_file(
                project.id, _occupied_paths(row, path), replacing_file_id=row.id
            )
        if _parent_of(path) != _parent_of(row.path):
            row.position = None
        try:
            row = await self.repository.update_context_file(
                row,
                path=path,
                content=content,
                todo_items=todo_items,
                table_data=table_data,
            )
        except IntegrityError as exc:
            raise AlreadyExistsError(
                "A project context file already uses this path"
            ) from exc
        await self._stage_events()
        return await self._file_response(row, catalog)

    async def delete_context_file(
        self, file_id: UUID, revision: int, user: UserDB
    ) -> None:
        _, row = await self._lock_context_file(file_id, user)
        if revision != row.revision:
            raise StaleRevisionError(
                "This context file changed since you opened it. "
                "Reload it before deleting."
            )
        await self.repository.delete_context_file(row)
        await self._stage_events()

    async def upload_context_file(
        self, project_id: UUID, path: str, data: bytes, user: UserDB
    ) -> ProjectContextFileResponse:
        """A file from the user's computer. Markdown becomes an editable file;
        anything else a read-only document, converted to text once, here."""
        suffix = PurePosixPath(path).suffix.lower()
        if suffix in {".md", ".markdown"}:
            text = decode_text(data)
            if text is None:
                raise DomainValidationError(
                    f"{PurePosixPath(path).name} is not a valid text file"
                )
            return await self.create_context_file(
                project_id,
                ProjectContextFileCreate(
                    path=PurePosixPath(path).with_suffix(".md").as_posix(),
                    content=text,
                ),
                user,
            )
        path = _validate_context_path(path, ProjectContextFileKind.document)
        self._ensure_can_manage(await self.get_visible(project_id, user), user)
        # Converted before the project is locked: a large file takes seconds.
        document = await asyncio.to_thread(documents.extract, path, data)
        project = await self._lock_managed_project(project_id, user)
        await self._ensure_aggregate_size(
            project.id,
            path,
            document.text,
            kind=ProjectContextFileKind.document,
            media_type=document.media_type,
            page_count=document.page_count,
            original_size=len(data),
        )
        copy = text_copy_path(path, document.media_type, document.text)
        await self._ensure_context_tree_with_file(
            project.id, [path, copy] if copy is not None else [path]
        )
        try:
            row = await self.repository.create_context_file(
                project.id,
                path,
                document.text,
                kind=ProjectContextFileKind.document,
                media_type=document.media_type,
                original_size=len(data),
                page_count=document.page_count,
            )
        except IntegrityError as exc:
            raise AlreadyExistsError(
                "A project context file already uses this path"
            ) from exc
        if document.original is not None:
            await self.repository.create_context_original(
                row.id,
                document.original,
                hashlib.sha256(document.original).hexdigest(),
            )
        await self._stage_events()
        return await self._file_response(row)

    async def get_context_original(
        self, file_id: UUID, user: UserDB
    ) -> ProjectContextOriginal:
        row = await self.repository.get_context_file(file_id)
        if row is None or row.kind != ProjectContextFileKind.document:
            raise NotFoundError("Project context file not found")
        await self.get_visible(row.project_id, user)
        if not documents.keeps_original(row.media_type):
            data = row.content.encode("utf-8")
            return ProjectContextOriginal(
                filename=PurePosixPath(row.path).name,
                # Never its own type: an uploaded HTML file must not run here.
                media_type="text/plain; charset=utf-8",
                data=data,
                sha256=hashlib.sha256(data).hexdigest(),
            )
        original = await self.repository.get_context_original(row.id)
        if original is None:
            raise NotFoundError("Project context file not found")
        return ProjectContextOriginal(
            filename=PurePosixPath(row.path).name,
            media_type=row.media_type or "application/octet-stream",
            data=original.data,
            sha256=original.sha256,
        )

    async def _change_todo_items(
        self,
        file_id: UUID,
        user: UserDB,
        change: Callable[
            [builtins.list[ProjectTodoItem]], builtins.list[ProjectTodoItem]
        ],
    ) -> ProjectContextFileResponse:
        """Item edits apply to the latest list under the row lock, so they take
        no revision: a checkbox ticked while the agent adds an item keeps both."""
        project, row = await self._lock_context_file(file_id, user)
        if row.kind != ProjectContextFileKind.todo:
            raise DomainValidationError("This context file is not a todo list")
        items = change(todos.parse_items(row.todo_items))
        content = todos.render_markdown(row.path, items)
        self._ensure_file_size(content)
        await self._ensure_aggregate_size(
            project.id,
            row.path,
            content,
            kind=row.kind,
            replacing_file_id=row.id,
        )
        row = await self.repository.update_context_file(
            row,
            path=row.path,
            content=content,
            todo_items=todos.dump_items(items),
        )
        await self._stage_events()
        return self._context_response(row)

    async def add_todo_item(
        self, file_id: UUID, data: ProjectTodoItemCreate, user: UserDB
    ) -> ProjectContextFileResponse:
        return await self._change_todo_items(
            file_id, user, lambda items: todos.add_item(items, data)
        )

    async def update_todo_item(
        self,
        file_id: UUID,
        item_id: str,
        data: ProjectTodoItemPatch,
        user: UserDB,
    ) -> ProjectContextFileResponse:
        return await self._change_todo_items(
            file_id, user, lambda items: todos.update_item(items, item_id, data)
        )

    async def move_todo_item(
        self,
        file_id: UUID,
        item_id: str,
        data: ProjectTodoItemMove,
        user: UserDB,
    ) -> ProjectContextFileResponse:
        return await self._change_todo_items(
            file_id, user, lambda items: todos.move_item(items, item_id, data)
        )

    async def delete_todo_item(
        self, file_id: UUID, item_id: str, user: UserDB
    ) -> ProjectContextFileResponse:
        return await self._change_todo_items(
            file_id, user, lambda items: todos.delete_item(items, item_id)
        )

    async def apply_table_operations(
        self, file_id: UUID, data: ProjectTableOperations, user: UserDB
    ) -> ProjectContextFileResponse:
        """Like todo item edits, operations apply to the latest table under the
        row lock and take no revision: a cell typed while the agent adds rows
        keeps both."""
        project, row = await self._lock_context_file(file_id, user)
        if row.kind != ProjectContextFileKind.table:
            raise DomainValidationError("This context file is not a table")
        catalog = await self._link_catalog(project.id)
        table = tables.apply_operations(
            tables.parse_table(row.table_data), data.operations, catalog=catalog
        )
        table_data = tables.dump_table(table)
        catalog = links.with_table(catalog, row.id, row.path, table)
        content = tables.render_markdown(
            row.path, table, links.resolve(links.table_refs(table), catalog)
        )
        self._ensure_file_size(content)
        await self._ensure_aggregate_size(
            project.id,
            row.path,
            content,
            kind=row.kind,
            replacing_file_id=row.id,
        )
        row = await self.repository.update_context_file(
            row, path=row.path, content=content, table_data=table_data
        )
        await self._stage_events()
        return await self._file_response(row, catalog)

    async def list_context_folders(
        self, project_id: UUID, user: UserDB
    ) -> builtins.list[ProjectContextFolderResponse]:
        project = await self.get_visible(project_id, user)
        return [
            ProjectContextFolderResponse.model_validate(folder)
            for folder in await self.repository.list_context_folders(project.id)
        ]

    async def create_context_folder(
        self, project_id: UUID, data: ProjectContextFolderCreate, user: UserDB
    ) -> ProjectContextFolderResponse:
        project = await self._lock_managed_project(project_id, user)
        path = _validate_context_folder_path(data.path)
        files = await self.repository.list_context_files(project.id)
        folders = await self.repository.list_context_folders(project.id)
        if len(folders) >= MAX_PROJECT_CONTEXT_FOLDERS:
            raise DomainValidationError(
                f"A project can contain at most {MAX_PROJECT_CONTEXT_FOLDERS} "
                "context folders"
            )
        if any(folder.path == path for folder in folders):
            raise AlreadyExistsError("A context folder already uses this path")
        _ensure_context_tree(
            [occupied for row in files for occupied in _occupied_paths(row)],
            [*(folder.path for folder in folders), path],
        )
        try:
            folder = await self.repository.create_context_folder(
                project.id, path, data.color
            )
        except IntegrityError as exc:
            raise AlreadyExistsError("A context folder already uses this path") from exc
        await self._stage_events()
        return ProjectContextFolderResponse.model_validate(folder)

    async def set_context_folder_color(
        self, project_id: UUID, data: ProjectContextFolderColor, user: UserDB
    ) -> ProjectContextFolderResponse:
        """Color a context folder. A folder only implied by file paths gets its
        explicit row, which keeps it once it is empty."""
        project = await self._lock_managed_project(project_id, user)
        path = _validate_context_folder_path(data.path)
        folders = await self.repository.list_context_folders(project.id)
        folder = next((row for row in folders if row.path == path), None)
        if folder is None:
            files = await self.repository.list_context_files(project.id)
            implied = any(_is_within(row.path, path) for row in files) or any(
                _is_within(row.path, path) for row in folders
            )
            if not implied:
                raise NotFoundError("Context folder not found")
            if len(folders) >= MAX_PROJECT_CONTEXT_FOLDERS:
                raise DomainValidationError(
                    f"A project can contain at most {MAX_PROJECT_CONTEXT_FOLDERS} "
                    "context folders"
                )
            folder = await self.repository.create_context_folder(project.id, path)
        folder = await self.repository.set_context_folder_color(folder, data.color)
        await self._stage_events()
        return ProjectContextFolderResponse.model_validate(folder)

    async def move_context_folder(
        self, project_id: UUID, data: ProjectContextFolderMove, user: UserDB
    ) -> ProjectContextTreeChange:
        """Rename or move a context folder with everything under it. The folder
        may be explicit, implied by file paths, or both."""
        project = await self._lock_managed_project(project_id, user)
        path = _validate_context_folder_path(data.path)
        new_path = _validate_context_folder_path(data.new_path)
        if _is_within(new_path, path):
            raise DomainValidationError("A context folder cannot move into itself")
        files = await self.repository.list_context_files_for_update(project.id)
        folders = await self.repository.list_context_folders(project.id)
        moving_files = [row for row in files if _is_within(row.path, path)]
        moving_folders = [row for row in folders if _is_within(row.path, path)]
        if not moving_files and not moving_folders:
            raise NotFoundError("Context folder not found")
        staying_files = [row for row in files if not _is_within(row.path, path)]
        staying_folders = [row for row in folders if not _is_within(row.path, path)]
        staying_paths = [row.path for row in staying_files] + [
            folder.path for folder in staying_folders
        ]
        if any(_is_within(staying, new_path) for staying in staying_paths):
            raise AlreadyExistsError(f"`{new_path}` already exists")
        new_paths: dict[UUID, str] = {}
        for row in moving_files:
            new_paths[row.id] = _validate_context_path(
                new_path + row.path.removeprefix(path), row.kind
            )
        for folder in moving_folders:
            new_paths[folder.id] = _validate_context_folder_path(
                new_path + folder.path.removeprefix(path)
            )
        _ensure_context_tree(
            [occupied for row in staying_files for occupied in _occupied_paths(row)]
            + [
                occupied
                for row in moving_files
                for occupied in _occupied_paths(row, new_paths[row.id])
            ],
            [folder.path for folder in staying_folders]
            + [new_paths[folder.id] for folder in moving_folders],
        )
        self._ensure_total_size(
            sum(_row_entry_size(row, new_paths.get(row.id)) for row in files)
        )
        if _parent_of(new_path) != _parent_of(path):
            for folder in moving_folders:
                if folder.path == path:
                    folder.position = None
        await self.repository.move_context_tree(moving_files, moving_folders, new_paths)
        await self._stage_events()
        return ProjectContextTreeChange(
            path=path,
            new_path=new_path,
            file_count=len(moving_files),
            folder_count=len(moving_folders),
        )

    async def arrange_context(
        self, project_id: UUID, data: ProjectContextArrange, user: UserDB
    ) -> ProjectContextLevel:
        """Give one context folder its order after a drag. Ordering never moves
        anything: every listed item must already be directly inside it."""
        project = await self._lock_managed_project(project_id, user)
        parent = data.folder.strip().strip("/")
        if parent:
            parent = _validate_context_folder_path(parent)
        files = await self.repository.list_context_files_for_update(project.id)
        folders = await self.repository.list_context_folders(project.id)
        child_files = [row for row in files if _parent_of(row.path) == parent]
        subfolders = _child_folders(
            parent, [row.path for row in files], [folder.path for folder in folders]
        )
        folder_rows = {folder.path: folder for folder in folders}
        if parent and parent not in folder_rows and not child_files and not subfolders:
            raise NotFoundError("Context folder not found")
        changed: builtins.list[ProjectContextFileDB | ProjectContextFolderDB] = []
        if data.file_ids is not None:
            file_ranks = {
                file_id: index
                for index, file_id in enumerate(dict.fromkeys(data.file_ids))
            }
            if not file_ranks.keys() <= {row.id for row in child_files}:
                raise DomainValidationError(
                    "Only files directly inside this folder can be ordered; "
                    "move a file here first"
                )
            for row in child_files:
                if row.position != file_ranks.get(row.id):
                    row.position = file_ranks.get(row.id)
                    changed.append(row)
        if data.folder_paths is not None:
            paths = [_validate_context_folder_path(path) for path in data.folder_paths]
            folder_ranks = {
                path: index for index, path in enumerate(dict.fromkeys(paths))
            }
            if not folder_ranks.keys() <= subfolders:
                raise DomainValidationError(
                    "Only folders directly inside this folder can be ordered; "
                    "move a folder here first"
                )
            implied = [path for path in folder_ranks if path not in folder_rows]
            if len(folders) + len(implied) > MAX_PROJECT_CONTEXT_FOLDERS:
                raise DomainValidationError(
                    f"A project can contain at most {MAX_PROJECT_CONTEXT_FOLDERS} "
                    "context folders"
                )
            # A ranked folder needs its own row, which keeps it once empty.
            for path in implied:
                folder_rows[path] = await self.repository.create_context_folder(
                    project.id, path
                )
            for path in subfolders:
                folder = folder_rows.get(path)
                if folder is not None and folder.position != folder_ranks.get(path):
                    folder.position = folder_ranks.get(path)
                    changed.append(folder)
        await self.repository.save_context_rows(changed)
        await self._stage_events()
        return ProjectContextLevel(
            folder=parent,
            folder_paths=sorted(
                subfolders,
                key=lambda path: _rank_key(
                    folder_rows[path].position if path in folder_rows else None,
                    path.rpartition("/")[2],
                ),
            ),
            file_ids=[
                row.id
                for row in sorted(
                    child_files,
                    key=lambda row: _rank_key(
                        row.position, row.path.rpartition("/")[2]
                    ),
                )
            ],
        )

    async def delete_context_folder(
        self, project_id: UUID, path: str, user: UserDB
    ) -> ProjectContextTreeChange:
        """Delete a context folder and every file and folder under it."""
        project = await self._lock_managed_project(project_id, user)
        path = _validate_context_folder_path(path)
        files = await self.repository.list_context_files_for_update(project.id)
        folders = await self.repository.list_context_folders(project.id)
        file_ids = [row.id for row in files if _is_within(row.path, path)]
        folder_ids = [row.id for row in folders if _is_within(row.path, path)]
        if not file_ids and not folder_ids:
            raise NotFoundError("Context folder not found")
        await self.repository.delete_context_tree(project.id, file_ids, folder_ids)
        await self._stage_events()
        return ProjectContextTreeChange(
            path=path, file_count=len(file_ids), folder_count=len(folder_ids)
        )

    async def delete(self, project_id: UUID, user: UserDB) -> None:
        project = await self.get_or_404(project_id)
        self._ensure_can_manage(project, user)
        await self.repository.detach_project_content(project.id)
        await self.repository.delete(project)
        await self._stage_events(content=True)

    async def create_folder(
        self, project_id: UUID, data: ProjectFolderCreate, user: UserDB
    ) -> ProjectFolderResponse:
        project = await self.get_or_404(project_id)
        self._ensure_can_manage(project, user)
        await self._validate_parent(project.id, data.parent_id)
        try:
            folder = await self.repository.create_folder(
                project.id, data.name, data.parent_id, data.color
            )
        except IntegrityError as exc:
            raise AlreadyExistsError(
                "A folder with this name already exists at this level"
            ) from exc
        await self._stage_events()
        return ProjectFolderResponse.model_validate(folder)

    async def update_folder(
        self, folder_id: UUID, data: ProjectFolderPatch, user: UserDB
    ) -> ProjectFolderResponse:
        folder = await self.repository.get_folder_for_update(folder_id)
        if folder is None:
            raise NotFoundError("Folder not found")
        project = await self.get_or_404(folder.project_id)
        self._ensure_can_manage(project, user)
        if "parent_id" in data.model_fields_set:
            await self._validate_parent(project.id, data.parent_id, folder.id)
            if data.parent_id != folder.parent_id:
                folder.position = None
        try:
            folder = await self.repository.update_folder(folder, data)
        except IntegrityError as exc:
            raise AlreadyExistsError(
                "A folder with this name already exists at this level"
            ) from exc
        await self._stage_events()
        return ProjectFolderResponse.model_validate(folder)

    async def arrange(
        self, project_id: UUID, data: ProjectArrange, user: UserDB
    ) -> ProjectTreeResponse:
        """Give one level its order after a drag. Listed items from another
        level move into it; a conversation moves only for its owner."""
        project = await self.get_visible(project_id, user, for_update=True)
        self._ensure_can_manage(project, user)
        await self._validate_parent(project.id, data.folder_id)
        moved_threads = False
        if data.folder_ids is not None:
            folder_ids = list(dict.fromkeys(data.folder_ids))
            folders = {
                folder.id: folder
                for folder in await self.repository.list_folders(project.id)
            }
            for position, folder_id in enumerate(folder_ids):
                folder = folders.get(folder_id)
                if folder is None:
                    raise NotFoundError("Folder not found")
                if folder.parent_id != data.folder_id:
                    await self._validate_parent(project.id, data.folder_id, folder.id)
                    folder.parent_id = data.folder_id
                folder.position = position
            try:
                await self.repository.save_folders(
                    [folders[folder_id] for folder_id in folder_ids]
                )
            except IntegrityError as exc:
                raise AlreadyExistsError(
                    "A folder with this name already exists at this level"
                ) from exc
        if data.thread_ids is not None:
            thread_ids = list(dict.fromkeys(data.thread_ids))
            threads = await self.repository.lock_threads(thread_ids)
            if len(threads) != len(thread_ids):
                raise NotFoundError("Conversation not found")
            for thread in threads:
                if (thread.project_id, thread.folder_id) == (
                    project.id,
                    data.folder_id,
                ):
                    continue
                if thread.user_id != user.id:
                    raise PermissionDeniedError(
                        "Only its owner can move a conversation"
                    )
                moved_threads = True
            await self.repository.arrange_threads(
                project.id, data.folder_id, thread_ids
            )
        await self._stage_events(content=moved_threads)
        return await self._tree_response(await self._response(project, user), user)

    async def delete_folder(self, folder_id: UUID, user: UserDB) -> None:
        folder = await self.repository.get_folder(folder_id)
        if folder is None:
            raise NotFoundError("Folder not found")
        project = await self.get_or_404(folder.project_id)
        self._ensure_can_manage(project, user)
        await self.repository.lock_triggers_for_folder(folder.id)
        folder = await self.repository.get_folder_for_update(folder.id)
        if folder is None:
            raise NotFoundError("Folder not found")
        if await self.repository.has_reparent_conflict(folder):
            raise DomainValidationError(
                "Folder cannot be deleted because a child name already exists "
                "at the parent level"
            )
        try:
            await self.repository.reparent_and_delete_folder(folder)
        except IntegrityError as exc:
            raise DomainValidationError(
                "Folder cannot be deleted because its children conflict "
                "at the parent level"
            ) from exc
        await self._stage_events(content=True)

    async def empty_folder(self, folder_id: UUID, user: UserDB) -> builtins.list[str]:
        """Delete everything under the folder, recursively: its conversations,
        triggers and child folders. The folder itself stays.

        Returns the deleted thread ids; the caller purges their LangGraph
        checkpoints once this transaction has committed (``purge_checkpoints``).
        """
        folder = await self.repository.get_folder(folder_id)
        if folder is None:
            raise NotFoundError("Folder not found")
        project = await self.get_or_404(folder.project_id)
        self._ensure_can_manage(project, user)
        if not user.can_delete_threads:
            raise PermissionDeniedError("Conversation deletion is not allowed")
        folder = await self.repository.get_folder_for_update(folder.id)
        if folder is None:
            raise NotFoundError("Folder not found")
        folder_ids = await self.repository.list_folder_subtree_ids(folder.id)
        await self.repository.lock_triggers_in_folders(folder_ids)
        threads = await self.repository.list_threads_in_folders(
            folder.project_id, folder_ids
        )
        await self.repository.delete_folder_content(folder, folder_ids)
        await self._stage_events(content=True)
        if any(trigger_id is not None for _, trigger_id in threads):
            await stage_workspace_event(
                self.db,
                workspace_id=self.workspace_id,
                kind=WorkspaceEventKind.trigger_history,
            )
        return [thread_id for thread_id, _ in threads]

    async def _validate_parent(
        self,
        project_id: UUID,
        parent_id: UUID | None,
        folder_id: UUID | None = None,
    ) -> None:
        if parent_id is None:
            return
        if parent_id == folder_id:
            raise DomainValidationError("A folder cannot be its own parent")
        parent = await self.repository.get_folder_for_update(parent_id)
        if parent is None or parent.project_id != project_id:
            raise DomainValidationError("Parent folder must belong to the project")
        seen: set[UUID] = set()
        current = parent
        while current.parent_id is not None:
            if current.id in seen or current.parent_id == folder_id:
                raise DomainValidationError("Folder ancestry cannot contain a cycle")
            seen.add(current.id)
            ancestor = await self.repository.get_folder_for_update(current.parent_id)
            if ancestor is None or ancestor.project_id != project_id:
                raise DomainValidationError("Folder ancestry is invalid")
            current = ancestor

    async def _stage_events(self, *, content: bool = False) -> None:
        await stage_workspace_event(
            self.db,
            workspace_id=self.workspace_id,
            kind=WorkspaceEventKind.projects,
        )
        if content:
            for kind in (WorkspaceEventKind.threads, WorkspaceEventKind.triggers):
                await stage_workspace_event(
                    self.db,
                    workspace_id=self.workspace_id,
                    kind=kind,
                )


def get_project_service(
    db: AsyncSession = Depends(get_db),
    workspace_id: UUID = Depends(get_active_workspace_id),
) -> ProjectService:
    return ProjectService(db, workspace_id)
