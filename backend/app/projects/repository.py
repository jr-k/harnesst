from typing import Any
from uuid import UUID

from sqlalchemy import and_, case, delete, func, or_, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import SQLModel, col, select

from app.projects.models import (
    ProjectContextFileDB,
    ProjectContextFileKind,
    ProjectContextFolderDB,
    ProjectContextOriginalDB,
    ProjectDB,
    ProjectFolderDB,
    ProjectImageDB,
    ProjectTeamDB,
    ProjectUserFavoriteDB,
    ProjectUserHomeDB,
    ProjectUserPositionDB,
)
from app.repository import BaseRepository
from app.threads.models import ThreadDB, ThreadReadStateDB
from app.triggers.models import TriggerDB


class ProjectRepository(BaseRepository[ProjectDB]):
    def __init__(self, db: AsyncSession, workspace_id: UUID):
        super().__init__(ProjectDB, db)
        self.workspace_id = workspace_id

    async def get(self, project_id: UUID | str) -> ProjectDB | None:
        stmt = select(ProjectDB).where(
            col(ProjectDB.id) == project_id,
            col(ProjectDB.workspace_id) == self.workspace_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_for_update(self, project_id: UUID) -> ProjectDB | None:
        stmt = (
            select(ProjectDB)
            .where(
                col(ProjectDB.id) == project_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_all(self) -> list[ProjectDB]:
        stmt = (
            select(ProjectDB)
            .where(col(ProjectDB.workspace_id) == self.workspace_id)
            .order_by(col(ProjectDB.name), col(ProjectDB.id))
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_user_positions(self, user_id: UUID) -> dict[UUID, int]:
        stmt = (
            select(ProjectUserPositionDB.project_id, ProjectUserPositionDB.position)
            .join(ProjectDB, col(ProjectDB.id) == col(ProjectUserPositionDB.project_id))
            .where(
                col(ProjectUserPositionDB.user_id) == user_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
        )
        result = await self.db.execute(stmt)
        return dict(result.tuples().all())

    async def set_user_positions(self, user_id: UUID, project_ids: list[UUID]) -> None:
        """Replace the user's ranks in this workspace with `project_ids`, in order.

        An upsert rather than delete-then-insert, so two overlapping drags wait
        on each other's rows instead of colliding on the primary key."""
        workspace_projects = select(ProjectDB.id).where(
            col(ProjectDB.workspace_id) == self.workspace_id
        )
        delete_stmt = delete(ProjectUserPositionDB).where(
            col(ProjectUserPositionDB.user_id) == user_id,
            col(ProjectUserPositionDB.project_id).in_(workspace_projects),
            col(ProjectUserPositionDB.project_id).not_in(project_ids),
        )
        await self.db.execute(delete_stmt)
        if not project_ids:
            return
        insert_stmt = pg_insert(ProjectUserPositionDB).values(
            [
                {"user_id": user_id, "project_id": project_id, "position": position}
                for position, project_id in enumerate(project_ids)
            ]
        )
        upsert_stmt = insert_stmt.on_conflict_do_update(
            index_elements=["user_id", "project_id"],
            set_={"position": insert_stmt.excluded.position, "updated_at": func.now()},
        )
        await self.db.execute(upsert_stmt)

    async def get_image(self, project_id: UUID) -> ProjectImageDB | None:
        stmt = select(ProjectImageDB).where(
            col(ProjectImageDB.project_id) == project_id
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def set_image(
        self,
        project_id: UUID,
        *,
        data: bytes,
        media_type: str,
        sha256: str,
        revision: UUID,
    ) -> None:
        await self.get_for_update(project_id)
        image = await self.get_image(project_id)
        if image is None:
            image = ProjectImageDB(
                project_id=project_id,
                data=data,
                media_type=media_type,
                sha256=sha256,
            )
        else:
            image.data = data
            image.media_type = media_type
            image.sha256 = sha256
        self.db.add(image)
        stmt = (
            update(ProjectDB)
            .where(col(ProjectDB.id) == project_id)
            .values(image_revision=revision)
        )
        await self.db.execute(stmt)
        await self.db.flush()

    async def delete_image(self, project_id: UUID) -> None:
        await self.get_for_update(project_id)
        delete_stmt = delete(ProjectImageDB).where(
            col(ProjectImageDB.project_id) == project_id
        )
        await self.db.execute(delete_stmt)
        update_stmt = (
            update(ProjectDB)
            .where(col(ProjectDB.id) == project_id)
            .values(image_revision=None)
        )
        await self.db.execute(update_stmt)
        await self.db.flush()

    async def list_user_favorite_ids(self, user_id: UUID) -> set[UUID]:
        stmt = (
            select(ProjectUserFavoriteDB.project_id)
            .join(ProjectDB, col(ProjectDB.id) == col(ProjectUserFavoriteDB.project_id))
            .where(
                col(ProjectUserFavoriteDB.user_id) == user_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
        )
        result = await self.db.execute(stmt)
        return set(result.scalars().all())

    async def is_user_favorite(self, user_id: UUID, project_id: UUID) -> bool:
        stmt = select(ProjectUserFavoriteDB.project_id).where(
            col(ProjectUserFavoriteDB.user_id) == user_id,
            col(ProjectUserFavoriteDB.project_id) == project_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def set_user_favorite(
        self, user_id: UUID, project_id: UUID, favorite: bool
    ) -> None:
        if favorite:
            insert_stmt = (
                pg_insert(ProjectUserFavoriteDB)
                .values(user_id=user_id, project_id=project_id)
                .on_conflict_do_nothing(index_elements=["user_id", "project_id"])
            )
            await self.db.execute(insert_stmt)
            return
        delete_stmt = delete(ProjectUserFavoriteDB).where(
            col(ProjectUserFavoriteDB.user_id) == user_id,
            col(ProjectUserFavoriteDB.project_id) == project_id,
        )
        await self.db.execute(delete_stmt)

    async def get_user_home_file_id(
        self, user_id: UUID, project_id: UUID
    ) -> UUID | None:
        stmt = select(ProjectUserHomeDB.context_file_id).where(
            col(ProjectUserHomeDB.user_id) == user_id,
            col(ProjectUserHomeDB.project_id) == project_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def set_user_home(
        self, user_id: UUID, project_id: UUID, context_file_id: UUID | None
    ) -> None:
        if context_file_id is None:
            delete_stmt = delete(ProjectUserHomeDB).where(
                col(ProjectUserHomeDB.user_id) == user_id,
                col(ProjectUserHomeDB.project_id) == project_id,
            )
            await self.db.execute(delete_stmt)
            return
        insert_stmt = pg_insert(ProjectUserHomeDB).values(
            user_id=user_id, project_id=project_id, context_file_id=context_file_id
        )
        upsert_stmt = insert_stmt.on_conflict_do_update(
            index_elements=["user_id", "project_id"],
            set_={
                "context_file_id": insert_stmt.excluded.context_file_id,
                "updated_at": func.now(),
            },
        )
        await self.db.execute(upsert_stmt)

    async def list_team_ids(self, project_id: UUID) -> list[UUID]:
        stmt = select(ProjectTeamDB.team_id).where(
            col(ProjectTeamDB.project_id) == project_id
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_team_ids_for_projects(
        self, project_ids: list[UUID]
    ) -> dict[UUID, list[UUID]]:
        if not project_ids:
            return {}
        stmt = select(ProjectTeamDB.project_id, ProjectTeamDB.team_id).where(
            col(ProjectTeamDB.project_id).in_(project_ids)
        )
        grouped: dict[UUID, list[UUID]] = {}
        for project_id, team_id in (await self.db.execute(stmt)).all():
            grouped.setdefault(project_id, []).append(team_id)
        return grouped

    async def set_team_ids(self, project_id: UUID, team_ids: list[UUID]) -> None:
        stmt = delete(ProjectTeamDB).where(col(ProjectTeamDB.project_id) == project_id)
        await self.db.execute(stmt)
        self.db.add_all(
            [
                ProjectTeamDB(project_id=project_id, team_id=team_id)
                for team_id in dict.fromkeys(team_ids)
            ]
        )
        await self.db.flush()

    async def list_context_files(self, project_id: UUID) -> list[ProjectContextFileDB]:
        stmt = (
            select(ProjectContextFileDB)
            .where(col(ProjectContextFileDB.project_id) == project_id)
            .order_by(col(ProjectContextFileDB.path), col(ProjectContextFileDB.id))
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_context_file(
        self, file_id: UUID, *, for_update: bool = False
    ) -> ProjectContextFileDB | None:
        stmt = (
            select(ProjectContextFileDB)
            .join(ProjectDB, col(ProjectContextFileDB.project_id) == col(ProjectDB.id))
            .where(
                col(ProjectContextFileDB.id) == file_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
        )
        if for_update:
            stmt = stmt.with_for_update()
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_context_file(
        self,
        project_id: UUID,
        path: str,
        content: str,
        *,
        kind: ProjectContextFileKind = ProjectContextFileKind.markdown,
        todo_items: list[dict[str, Any]] | None = None,
        table_data: dict[str, Any] | None = None,
        media_type: str | None = None,
        original_size: int | None = None,
        page_count: int | None = None,
    ) -> ProjectContextFileDB:
        row = ProjectContextFileDB(
            project_id=project_id,
            path=path,
            kind=kind,
            todo_items=todo_items or [],
            table_data=table_data or {},
            content=content,
            media_type=media_type,
            original_size=original_size,
            page_count=page_count,
        )
        self.db.add(row)
        await self.db.flush()
        await self.db.refresh(row)
        return row

    async def create_context_original(
        self, file_id: UUID, data: bytes, sha256: str
    ) -> None:
        self.db.add(ProjectContextOriginalDB(file_id=file_id, data=data, sha256=sha256))
        await self.db.flush()

    async def get_context_original(
        self, file_id: UUID
    ) -> ProjectContextOriginalDB | None:
        stmt = (
            select(ProjectContextOriginalDB)
            .join(
                ProjectContextFileDB,
                col(ProjectContextFileDB.id) == col(ProjectContextOriginalDB.file_id),
            )
            .join(ProjectDB, col(ProjectContextFileDB.project_id) == col(ProjectDB.id))
            .where(
                col(ProjectContextOriginalDB.file_id) == file_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_context_original_digests(self, project_id: UUID) -> dict[UUID, str]:
        """The sha256 of every original of the project, by file; not the bytes."""
        stmt = (
            select(ProjectContextOriginalDB.file_id, ProjectContextOriginalDB.sha256)
            .join(
                ProjectContextFileDB,
                col(ProjectContextFileDB.id) == col(ProjectContextOriginalDB.file_id),
            )
            .where(col(ProjectContextFileDB.project_id) == project_id)
        )
        result = await self.db.execute(stmt)
        return dict(result.tuples().all())

    async def list_context_original_data(
        self, project_id: UUID, file_ids: list[UUID]
    ) -> dict[UUID, bytes]:
        if not file_ids:
            return {}
        stmt = (
            select(ProjectContextOriginalDB.file_id, ProjectContextOriginalDB.data)
            .join(
                ProjectContextFileDB,
                col(ProjectContextFileDB.id) == col(ProjectContextOriginalDB.file_id),
            )
            .where(
                col(ProjectContextFileDB.project_id) == project_id,
                col(ProjectContextOriginalDB.file_id).in_(file_ids),
            )
        )
        result = await self.db.execute(stmt)
        return dict(result.tuples().all())

    async def update_context_file(
        self,
        row: ProjectContextFileDB,
        *,
        path: str,
        content: str,
        todo_items: list[dict[str, Any]] | None = None,
        table_data: dict[str, Any] | None = None,
    ) -> ProjectContextFileDB:
        row.path = path
        row.content = content
        if todo_items is not None:
            row.todo_items = todo_items
        if table_data is not None:
            row.table_data = table_data
        row.revision += 1
        self.db.add(row)
        await self.db.flush()
        await self.db.refresh(row)
        return row

    async def delete_context_file(self, row: ProjectContextFileDB) -> None:
        await self.db.delete(row)
        await self.db.flush()

    async def list_context_files_for_update(
        self, project_id: UUID
    ) -> list[ProjectContextFileDB]:
        stmt = (
            select(ProjectContextFileDB)
            .where(col(ProjectContextFileDB.project_id) == project_id)
            .order_by(col(ProjectContextFileDB.id))
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_context_folders(
        self, project_id: UUID
    ) -> list[ProjectContextFolderDB]:
        stmt = (
            select(ProjectContextFolderDB)
            .where(col(ProjectContextFolderDB.project_id) == project_id)
            .order_by(col(ProjectContextFolderDB.path), col(ProjectContextFolderDB.id))
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def create_context_folder(
        self, project_id: UUID, path: str, color: str | None = None
    ) -> ProjectContextFolderDB:
        folder = ProjectContextFolderDB(project_id=project_id, path=path, color=color)
        self.db.add(folder)
        await self.db.flush()
        await self.db.refresh(folder)
        return folder

    async def set_context_folder_color(
        self, folder: ProjectContextFolderDB, color: str | None
    ) -> ProjectContextFolderDB:
        folder.color = color
        self.db.add(folder)
        await self.db.flush()
        await self.db.refresh(folder)
        return folder

    async def save_context_rows(
        self, rows: list[ProjectContextFileDB | ProjectContextFolderDB]
    ) -> None:
        for row in rows:
            self.db.add(row)
        await self.db.flush()

    async def move_context_tree(
        self,
        files: list[ProjectContextFileDB],
        folders: list[ProjectContextFolderDB],
        new_paths: dict[UUID, str],
    ) -> None:
        """Give every listed file and folder its path from ``new_paths``.

        Two passes through placeholders (absolute, so never a valid stored
        path), so a move whose new paths overlap the old ones never trips the
        per-project unique constraints.
        """
        for row in [*files, *folders]:
            row.path = f"/moving/{row.id}"
            self.db.add(row)
        await self.db.flush()
        for row in files:
            row.path = new_paths[row.id]
            row.revision += 1
            self.db.add(row)
        for folder in folders:
            folder.path = new_paths[folder.id]
            self.db.add(folder)
        await self.db.flush()

    async def delete_context_tree(
        self, project_id: UUID, file_ids: list[UUID], folder_ids: list[UUID]
    ) -> None:
        if file_ids:
            await self.db.execute(
                delete(ProjectContextFileDB).where(
                    col(ProjectContextFileDB.project_id) == project_id,
                    col(ProjectContextFileDB.id).in_(file_ids),
                )
            )
        if folder_ids:
            await self.db.execute(
                delete(ProjectContextFolderDB).where(
                    col(ProjectContextFolderDB.project_id) == project_id,
                    col(ProjectContextFolderDB.id).in_(folder_ids),
                )
            )
        await self.db.flush()

    async def get_folder(self, folder_id: UUID) -> ProjectFolderDB | None:
        stmt = (
            select(ProjectFolderDB)
            .join(ProjectDB, col(ProjectFolderDB.project_id) == col(ProjectDB.id))
            .where(
                col(ProjectFolderDB.id) == folder_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_folder_for_update(self, folder_id: UUID) -> ProjectFolderDB | None:
        stmt = (
            select(ProjectFolderDB)
            .join(ProjectDB, col(ProjectFolderDB.project_id) == col(ProjectDB.id))
            .where(
                col(ProjectFolderDB.id) == folder_id,
                col(ProjectDB.workspace_id) == self.workspace_id,
            )
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_folders(self, project_id: UUID) -> list[ProjectFolderDB]:
        stmt = (
            select(ProjectFolderDB)
            .where(col(ProjectFolderDB.project_id) == project_id)
            .order_by(
                col(ProjectFolderDB.position).asc().nulls_last(),
                col(ProjectFolderDB.name),
                col(ProjectFolderDB.id),
            )
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def create_folder(
        self,
        project_id: UUID,
        name: str,
        parent_id: UUID | None,
        color: str | None = None,
    ) -> ProjectFolderDB:
        folder = ProjectFolderDB(
            project_id=project_id,
            name=name,
            parent_id=parent_id,
            color=color,
        )
        self.db.add(folder)
        await self.db.flush()
        await self.db.refresh(folder)
        return folder

    async def save_folders(self, folders: list[ProjectFolderDB]) -> None:
        self.db.add_all(folders)
        await self.db.flush()

    async def update_folder(
        self, folder: ProjectFolderDB, data: SQLModel
    ) -> ProjectFolderDB:
        folder.sqlmodel_update(data.model_dump(exclude_unset=True))
        self.db.add(folder)
        await self.db.flush()
        await self.db.refresh(folder)
        return folder

    def _threads_stmt(self, viewer_id: UUID):
        is_unread = and_(
            col(ThreadDB.completed_at).is_(None),
            or_(
                ThreadDB.response_version
                > func.coalesce(ThreadReadStateDB.last_read_version, 0),
                func.coalesce(ThreadReadStateDB.manually_unread, False).is_(True),
            ),
        )
        return (
            select(
                ThreadDB,
                is_unread.label("is_unread"),
                col(TriggerDB.name).label("trigger_name"),
            )
            .outerjoin(
                ThreadReadStateDB,
                and_(
                    col(ThreadReadStateDB.thread_id) == col(ThreadDB.id),
                    col(ThreadReadStateDB.user_id) == viewer_id,
                ),
            )
            .outerjoin(TriggerDB, col(TriggerDB.id) == col(ThreadDB.trigger_id))
            .where(col(ThreadDB.workspace_id) == self.workspace_id)
            .order_by(
                col(ThreadDB.project_position).asc().nulls_first(),
                col(ThreadDB.created_at).desc(),
                col(ThreadDB.id),
            )
        )

    async def list_threads(self, project_id: UUID, viewer_id: UUID):
        stmt = self._threads_stmt(viewer_id).where(
            col(ThreadDB.project_id) == project_id,
            col(ThreadDB.archived_at).is_(None),
        )
        result = await self.db.execute(stmt)
        return result.all()

    async def list_archived_threads(self, project_ids: list[UUID], viewer_id: UUID):
        stmt = self._threads_stmt(viewer_id).where(
            col(ThreadDB.project_id).in_(project_ids),
            col(ThreadDB.archived_at).is_not(None),
        )
        result = await self.db.execute(stmt)
        return result.all()

    async def lock_threads(self, thread_ids: list[str]) -> list[ThreadDB]:
        stmt = (
            select(ThreadDB)
            .where(
                col(ThreadDB.workspace_id) == self.workspace_id,
                col(ThreadDB.id).in_(thread_ids),
            )
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def arrange_threads(
        self, project_id: UUID, folder_id: UUID | None, thread_ids: list[str]
    ) -> None:
        """Place the threads in this folder, ranked in list order."""
        stmt = (
            update(ThreadDB)
            .where(
                col(ThreadDB.workspace_id) == self.workspace_id,
                col(ThreadDB.id).in_(thread_ids),
            )
            .values(
                project_id=project_id,
                folder_id=folder_id,
                project_position=case(
                    {thread_id: index for index, thread_id in enumerate(thread_ids)},
                    value=ThreadDB.id,
                ),
            )
        )
        await self.db.execute(stmt)

    async def list_triggers(self, project_id: UUID) -> list[TriggerDB]:
        stmt = (
            select(TriggerDB)
            .where(
                col(TriggerDB.workspace_id) == self.workspace_id,
                col(TriggerDB.project_id) == project_id,
            )
            .order_by(col(TriggerDB.created_at).desc(), col(TriggerDB.id))
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def detach_project_content(self, project_id: UUID) -> None:
        await self.lock_triggers_for_project(project_id)
        thread_stmt = (
            update(ThreadDB)
            .where(
                col(ThreadDB.workspace_id) == self.workspace_id,
                col(ThreadDB.project_id) == project_id,
            )
            .values(project_id=None, folder_id=None)
        )
        trigger_stmt = (
            update(TriggerDB)
            .where(
                col(TriggerDB.workspace_id) == self.workspace_id,
                col(TriggerDB.project_id) == project_id,
            )
            .values(project_id=None, folder_id=None)
        )
        await self.db.execute(trigger_stmt)
        await self.db.execute(thread_stmt)

    async def lock_triggers_for_project(self, project_id: UUID) -> None:
        stmt = (
            select(TriggerDB.id)
            .where(
                col(TriggerDB.workspace_id) == self.workspace_id,
                col(TriggerDB.project_id) == project_id,
            )
            .order_by(col(TriggerDB.id))
            .with_for_update()
        )
        await self.db.execute(stmt)

    async def lock_triggers_for_folder(self, folder_id: UUID) -> None:
        stmt = (
            select(TriggerDB.id)
            .where(
                col(TriggerDB.workspace_id) == self.workspace_id,
                col(TriggerDB.folder_id) == folder_id,
            )
            .order_by(col(TriggerDB.id))
            .with_for_update()
        )
        await self.db.execute(stmt)

    async def reparent_and_delete_folder(self, folder: ProjectFolderDB) -> None:
        child_stmt = (
            update(ProjectFolderDB)
            .where(col(ProjectFolderDB.parent_id) == folder.id)
            .values(parent_id=folder.parent_id)
        )
        thread_stmt = (
            update(ThreadDB)
            .where(
                col(ThreadDB.project_id) == folder.project_id,
                col(ThreadDB.folder_id) == folder.id,
            )
            .values(folder_id=folder.parent_id)
        )
        trigger_stmt = (
            update(TriggerDB)
            .where(
                col(TriggerDB.project_id) == folder.project_id,
                col(TriggerDB.folder_id) == folder.id,
            )
            .values(folder_id=folder.parent_id)
        )
        await self.db.execute(trigger_stmt)
        await self.db.execute(child_stmt)
        await self.db.execute(thread_stmt)
        await self.db.delete(folder)
        await self.db.flush()

    async def list_folder_subtree_ids(self, folder_id: UUID) -> list[UUID]:
        """The folder and all its descendants. UNION (not UNION ALL) so a
        corrupted parent cycle terminates instead of recursing forever."""
        tree = (
            select(col(ProjectFolderDB.id).label("id"))
            .where(col(ProjectFolderDB.id) == folder_id)
            .cte("folder_tree", recursive=True)
        )
        tree = tree.union(
            select(col(ProjectFolderDB.id)).where(
                col(ProjectFolderDB.parent_id) == tree.c.id
            )
        )
        stmt = select(tree.c.id)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def lock_triggers_in_folders(self, folder_ids: list[UUID]) -> None:
        stmt = (
            select(TriggerDB.id)
            .where(
                col(TriggerDB.workspace_id) == self.workspace_id,
                col(TriggerDB.folder_id).in_(folder_ids),
            )
            .order_by(col(TriggerDB.id))
            .with_for_update()
        )
        await self.db.execute(stmt)

    async def list_threads_in_folders(
        self, project_id: UUID, folder_ids: list[UUID]
    ) -> list[tuple[str, UUID | None]]:
        """``(thread_id, trigger_id)`` of every thread placed in ``folder_ids``."""
        stmt = select(ThreadDB.id, ThreadDB.trigger_id).where(
            col(ThreadDB.workspace_id) == self.workspace_id,
            col(ThreadDB.project_id) == project_id,
            col(ThreadDB.folder_id).in_(folder_ids),
        )
        result = await self.db.execute(stmt)
        return [(str(thread_id), trigger_id) for thread_id, trigger_id in result.all()]

    async def delete_folder_content(
        self, folder: ProjectFolderDB, folder_ids: list[UUID]
    ) -> None:
        """Delete every thread, trigger and descendant folder under ``folder``
        (``folder_ids`` is its subtree, itself included); the folder stays."""
        thread_stmt = delete(ThreadDB).where(
            col(ThreadDB.workspace_id) == self.workspace_id,
            col(ThreadDB.project_id) == folder.project_id,
            col(ThreadDB.folder_id).in_(folder_ids),
        )
        trigger_stmt = delete(TriggerDB).where(
            col(TriggerDB.workspace_id) == self.workspace_id,
            col(TriggerDB.project_id) == folder.project_id,
            col(TriggerDB.folder_id).in_(folder_ids),
        )
        folder_stmt = delete(ProjectFolderDB).where(
            col(ProjectFolderDB.project_id) == folder.project_id,
            col(ProjectFolderDB.id).in_(
                [folder_id for folder_id in folder_ids if folder_id != folder.id]
            ),
        )
        await self.db.execute(thread_stmt)
        await self.db.execute(trigger_stmt)
        await self.db.execute(folder_stmt)
        await self.db.flush()

    async def has_reparent_conflict(self, folder: ProjectFolderDB) -> bool:
        child_names_stmt = select(ProjectFolderDB.name).where(
            col(ProjectFolderDB.parent_id) == folder.id
        )
        child_names = list((await self.db.execute(child_names_stmt)).scalars().all())
        if not child_names:
            return False
        parent_filter = (
            col(ProjectFolderDB.parent_id).is_(None)
            if folder.parent_id is None
            else col(ProjectFolderDB.parent_id) == folder.parent_id
        )
        conflict_stmt = select(ProjectFolderDB.id).where(
            col(ProjectFolderDB.project_id) == folder.project_id,
            parent_filter,
            col(ProjectFolderDB.id) != folder.id,
            col(ProjectFolderDB.name).in_(child_names),
        )
        return (await self.db.execute(conflict_stmt)).first() is not None
