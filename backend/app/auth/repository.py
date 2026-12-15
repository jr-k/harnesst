from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.auth.models import PasswordResetTokenDB, WorkspaceAuthenticationDB
from app.repository import BaseRepository
from app.users.models import UserDB
from app.utils.encryption import decrypt_value, encrypt_value


class WorkspaceAuthenticationRepository(BaseRepository[WorkspaceAuthenticationDB]):
    def __init__(self, db: AsyncSession):
        super().__init__(WorkspaceAuthenticationDB, db)

    async def get_settings(
        self, workspace_id: UUID
    ) -> WorkspaceAuthenticationDB | None:
        stmt = select(WorkspaceAuthenticationDB).where(
            WorkspaceAuthenticationDB.workspace_id == workspace_id,
            WorkspaceAuthenticationDB.key == "default",
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    @staticmethod
    def google_credentials(row: WorkspaceAuthenticationDB) -> tuple[str, str] | None:
        if not row.google_client_id_encrypted or not row.google_client_secret_encrypted:
            return None
        return (
            decrypt_value(row.google_client_id_encrypted),
            decrypt_value(row.google_client_secret_encrypted),
        )

    @staticmethod
    def oidc_credentials(row: WorkspaceAuthenticationDB) -> tuple[str, str] | None:
        if not row.oidc_client_id_encrypted or not row.oidc_client_secret_encrypted:
            return None
        return (
            decrypt_value(row.oidc_client_id_encrypted),
            decrypt_value(row.oidc_client_secret_encrypted),
        )

    async def get_or_new(self, workspace_id: UUID) -> WorkspaceAuthenticationDB:
        row = await self.get_settings(workspace_id)
        return row or WorkspaceAuthenticationDB(workspace_id=workspace_id)

    @staticmethod
    def set_google_credentials(
        row: WorkspaceAuthenticationDB, client_id: str, client_secret: str
    ) -> None:
        row.google_client_id_encrypted = encrypt_value(client_id)
        row.google_client_secret_encrypted = encrypt_value(client_secret)

    @staticmethod
    def set_oidc_credentials(
        row: WorkspaceAuthenticationDB, client_id: str, client_secret: str
    ) -> None:
        row.oidc_client_id_encrypted = encrypt_value(client_id)
        row.oidc_client_secret_encrypted = encrypt_value(client_secret)

    async def save(self, row: WorkspaceAuthenticationDB) -> WorkspaceAuthenticationDB:
        self.db.add(row)
        await self.db.flush()
        await self.db.refresh(row)
        return row


class PasswordResetTokenRepository(BaseRepository[PasswordResetTokenDB]):
    def __init__(self, db: AsyncSession):
        super().__init__(PasswordResetTokenDB, db)

    async def get_user_by_email(self, email: str) -> UserDB | None:
        stmt = (
            select(UserDB)
            .where(func.lower(UserDB.email) == email.lower())
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_user(self, user_id: UUID) -> UserDB | None:
        stmt = select(UserDB).where(UserDB.id == user_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def replace_for_user(
        self, token: PasswordResetTokenDB
    ) -> PasswordResetTokenDB:
        await self.delete_for_user(token.user_id)
        self.db.add(token)
        await self.db.flush()
        await self.db.refresh(token)
        return token

    async def has_recent_for_user(self, user_id: UUID, since: datetime) -> bool:
        stmt = (
            select(PasswordResetTokenDB)
            .where(
                col(PasswordResetTokenDB.user_id) == user_id,
                col(PasswordResetTokenDB.created_at) >= since,
            )
            .limit(1)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def get_valid_for_update(
        self, token_hash: str
    ) -> PasswordResetTokenDB | None:
        stmt = (
            select(PasswordResetTokenDB)
            .where(
                PasswordResetTokenDB.token_hash == token_hash,
                PasswordResetTokenDB.expires_at > datetime.now(UTC),
            )
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def delete_for_user(self, user_id: UUID) -> None:
        stmt = delete(PasswordResetTokenDB).where(
            col(PasswordResetTokenDB.user_id) == user_id
        )
        await self.db.execute(stmt)
        await self.db.flush()
