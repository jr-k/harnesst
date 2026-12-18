from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.codebases.models import CodebaseDB
from app.codebases.repository import CodebaseRepository
from app.users.models import WorkspaceRole
from app.visibility import ResourceVisibility, is_resource_visible_to_identity
from app.workspaces.repository import WorkspaceRepository


async def is_codebase_visible(
    db: AsyncSession, codebase: CodebaseDB, user_id: UUID
) -> bool:
    membership = await WorkspaceRepository(db).get_membership(
        codebase.workspace_id, user_id
    )
    if membership is None:
        return False
    team_ids = (
        set(
            await CodebaseRepository(db, codebase.workspace_id).list_team_ids(
                codebase.id
            )
        )
        if codebase.visibility == ResourceVisibility.teams
        else set()
    )
    return is_resource_visible_to_identity(
        visibility=codebase.visibility,
        owner_id=codebase.owner_id,
        team_ids=team_ids,
        user_id=user_id,
        is_admin=membership.role == WorkspaceRole.admin,
        team_id=membership.team_id,
    )
