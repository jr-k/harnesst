from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from authlib.integrations.starlette_client import OAuth
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import WorkspaceAuthenticationDB
from app.auth.oidc import (
    DEFAULT_OIDC_SCOPES,
    discovery_url,
    normalize_scopes,
    resolve_issuer,
)
from app.auth.repository import WorkspaceAuthenticationRepository
from app.auth.schemas import (
    OIDCAuthenticationResponse,
    OIDCAuthenticationUpdate,
    WorkspaceAuthenticationResponse,
    WorkspaceAuthenticationUpdate,
)
from app.auth.settings import auth_settings
from app.database import get_db
from app.exceptions import DomainValidationError


SSOProvider = Literal["google", "oidc"]

DEFAULT_OIDC_NAME = "OpenID Connect"


@dataclass(frozen=True)
class GoogleOAuthConfig:
    client_id: str
    client_secret: str


@dataclass(frozen=True)
class OIDCConfig:
    display_name: str
    issuer: str
    scopes: str
    allow_unverified_email: bool
    client_id: str
    client_secret: str


@dataclass(frozen=True)
class SSOClient:
    provider: SSOProvider
    display_name: str
    client: Any
    # `OAuthAccountDB.provider` for identities from this client. OIDC links are
    # scoped to the workspace and the issuer: a subject is only unique within
    # one issuer, and another workspace's admin must not mint links for it.
    link_key: str
    allow_unverified_email: bool


def sso_callback_url(provider: SSOProvider) -> str:
    return f"{auth_settings.FRONTEND_URL}/api/backend/auth/{provider}/callback"


def _google_active(row: WorkspaceAuthenticationDB) -> bool:
    return bool(row.enabled and row.google_client_id_encrypted)


def _oidc_active(row: WorkspaceAuthenticationDB) -> bool:
    return bool(row.oidc_enabled and row.oidc_issuer and row.oidc_client_id_encrypted)


def _credential_pair(
    client_id: str | None, client_secret: str | None, label: str
) -> tuple[str, str] | None:
    client_id = client_id.strip() if client_id is not None else None
    client_secret = client_secret.strip() if client_secret is not None else None
    if client_id is None and client_secret is None:
        return None
    if client_id is None or client_secret is None:
        raise DomainValidationError(
            f"{label} client ID and client secret must be updated together"
        )
    if not client_id or not client_secret:
        raise DomainValidationError(f"{label} credentials cannot be empty")
    return client_id, client_secret


class WorkspaceAuthenticationService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repository = WorkspaceAuthenticationRepository(db)

    @property
    def callback_url(self) -> str:
        return sso_callback_url("google")

    async def get_runtime_config(self, workspace_id: UUID) -> GoogleOAuthConfig | None:
        """Google sign-in config, also used by the Google Slides export."""
        row = await self.repository.get_settings(workspace_id)
        if row is None or not row.enabled:
            return None
        credentials = self.repository.google_credentials(row)
        if credentials is None:
            return None
        return GoogleOAuthConfig(client_id=credentials[0], client_secret=credentials[1])

    async def get_oidc_config(self, workspace_id: UUID) -> OIDCConfig | None:
        row = await self.repository.get_settings(workspace_id)
        if row is None or not row.oidc_enabled or not row.oidc_issuer:
            return None
        credentials = self.repository.oidc_credentials(row)
        if credentials is None:
            return None
        return OIDCConfig(
            display_name=row.oidc_display_name or DEFAULT_OIDC_NAME,
            issuer=row.oidc_issuer,
            scopes=row.oidc_scopes or DEFAULT_OIDC_SCOPES,
            allow_unverified_email=row.oidc_allow_unverified_email,
            client_id=credentials[0],
            client_secret=credentials[1],
        )

    async def password_enabled(self, workspace_id: UUID) -> bool:
        row = await self.repository.get_settings(workspace_id)
        if row is None or not row.sso_exclusive:
            return True
        return not (_google_active(row) or _oidc_active(row))

    async def enforces_two_factor(self, workspace_id: UUID) -> bool:
        row = await self.repository.get_settings(workspace_id)
        return bool(row and row.enforce_two_factor)

    def _oidc_response(
        self, row: WorkspaceAuthenticationDB | None
    ) -> OIDCAuthenticationResponse:
        credentials = self.repository.oidc_credentials(row) if row else None
        return OIDCAuthenticationResponse(
            enabled=bool(row and row.oidc_enabled),
            is_configured=bool(credentials and row and row.oidc_issuer),
            display_name=row.oidc_display_name if row else None,
            issuer=row.oidc_issuer if row else None,
            scopes=(row.oidc_scopes if row else None) or DEFAULT_OIDC_SCOPES,
            allow_unverified_email=bool(row and row.oidc_allow_unverified_email),
            client_id_last4=credentials[0][-4:] if credentials else None,
            callback_url=sso_callback_url("oidc"),
        )

    async def get_response(self, workspace_id: UUID) -> WorkspaceAuthenticationResponse:
        row = await self.repository.get_settings(workspace_id)
        credentials = self.repository.google_credentials(row) if row else None
        client_id = credentials[0] if credentials else None
        return WorkspaceAuthenticationResponse(
            enabled=bool(row and row.enabled),
            is_configured=credentials is not None,
            sso_exclusive=bool(row and row.sso_exclusive),
            enforce_two_factor=bool(row and row.enforce_two_factor),
            client_id_last4=client_id[-4:] if client_id else None,
            client_id_length=len(client_id) if client_id else None,
            callback_url=self.callback_url,
            oidc=self._oidc_response(row),
        )

    async def update(
        self, workspace_id: UUID, data: WorkspaceAuthenticationUpdate
    ) -> WorkspaceAuthenticationResponse:
        row = await self.repository.get_or_new(workspace_id)
        if data.enforce_two_factor is not None:
            row.enforce_two_factor = data.enforce_two_factor

        google_pair = _credential_pair(data.client_id, data.client_secret, "Google")
        if google_pair is not None:
            self.repository.set_google_credentials(row, *google_pair)
        if data.enabled is not None:
            row.enabled = data.enabled
        if row.enabled and not row.google_client_id_encrypted:
            raise DomainValidationError(
                "Google client ID and client secret are required"
            )

        if data.oidc is not None:
            await self._apply_oidc(row, data.oidc)

        if data.sso_exclusive is not None:
            row.sso_exclusive = data.sso_exclusive
        if not (_google_active(row) or _oidc_active(row)):
            row.sso_exclusive = False

        await self.repository.save(row)
        return await self.get_response(workspace_id)

    async def _apply_oidc(
        self, row: WorkspaceAuthenticationDB, data: OIDCAuthenticationUpdate
    ) -> None:
        if data.display_name is not None:
            row.oidc_display_name = data.display_name.strip() or None
        if data.scopes is not None:
            row.oidc_scopes = normalize_scopes(data.scopes)
        if data.allow_unverified_email is not None:
            row.oidc_allow_unverified_email = data.allow_unverified_email
        if data.issuer is not None:
            if not data.issuer.strip():
                raise DomainValidationError("The OpenID Connect issuer cannot be empty")
            row.oidc_issuer = await resolve_issuer(data.issuer)
        pair = _credential_pair(data.client_id, data.client_secret, "OpenID Connect")
        if pair is not None:
            self.repository.set_oidc_credentials(row, *pair)
        if data.enabled is not None:
            row.oidc_enabled = data.enabled
        if row.oidc_enabled and not (row.oidc_issuer and row.oidc_client_id_encrypted):
            raise DomainValidationError(
                "OpenID Connect needs an issuer, a client ID and a client secret"
            )

    async def clear(
        self, workspace_id: UUID, provider: SSOProvider = "google"
    ) -> WorkspaceAuthenticationResponse:
        row = await self.repository.get_settings(workspace_id)
        if row is not None:
            if provider == "google":
                row.enabled = False
                row.google_client_id_encrypted = None
                row.google_client_secret_encrypted = None
            else:
                row.oidc_enabled = False
                row.oidc_display_name = None
                row.oidc_issuer = None
                row.oidc_scopes = None
                row.oidc_allow_unverified_email = False
                row.oidc_client_id_encrypted = None
                row.oidc_client_secret_encrypted = None
            if not (_google_active(row) or _oidc_active(row)):
                row.sso_exclusive = False
            await self.repository.save(row)
        return await self.get_response(workspace_id)

    async def build_sso_client(
        self, workspace_id: UUID, provider: SSOProvider
    ) -> SSOClient | None:
        oauth = OAuth()
        if provider == "google":
            google = await self.get_runtime_config(workspace_id)
            if google is None:
                return None
            oauth.register(
                name="google",
                client_id=google.client_id,
                client_secret=google.client_secret,
                server_metadata_url=(
                    "https://accounts.google.com/.well-known/openid-configuration"
                ),
                client_kwargs={"scope": "openid email profile"},
            )
            return SSOClient(
                provider="google",
                display_name="Google",
                client=oauth.create_client("google"),
                link_key="google",
                allow_unverified_email=False,
            )
        oidc = await self.get_oidc_config(workspace_id)
        if oidc is None:
            return None
        oauth.register(
            name="oidc",
            client_id=oidc.client_id,
            client_secret=oidc.client_secret,
            server_metadata_url=discovery_url(oidc.issuer),
            client_kwargs={"scope": oidc.scopes, "code_challenge_method": "S256"},
        )
        return SSOClient(
            provider="oidc",
            display_name=oidc.display_name,
            client=oauth.create_client("oidc"),
            link_key=f"oidc:{workspace_id}:{oidc.issuer}",
            allow_unverified_email=oidc.allow_unverified_email,
        )


def get_workspace_authentication_service(
    db: AsyncSession = Depends(get_db),
) -> WorkspaceAuthenticationService:
    return WorkspaceAuthenticationService(db)
