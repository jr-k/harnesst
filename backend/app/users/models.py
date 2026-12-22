from enum import Enum
from typing import TYPE_CHECKING, TypeVar, cast
from uuid import UUID

from pydantic import PrivateAttr
from sqlalchemy import JSON, Column, LargeBinary, String
from sqlmodel import Field, Relationship, SQLModel, UniqueConstraint

from app.model_providers.models import ModelCredentialSource
from app.models import BaseDBModel
from app.workspaces.models import WorkspaceRole


if TYPE_CHECKING:
    from app.workspaces.models import WorkspaceMembershipDB

T = TypeVar("T")


class NewConversationAgent(str, Enum):
    """Which agent a new conversation opens with."""

    default = "default"
    last_used = "last_used"


class UserModelAccess(str, Enum):
    """Which credentials may pay for a user's models. Set by an admin, it wins
    over the workspace's choice; None on the user follows the workspace."""

    account = "account"
    api_key = "api_key"
    both = "both"

    @property
    def api_keys(self) -> bool:
        return self is not UserModelAccess.account

    @property
    def subscriptions(self) -> bool:
        return self is not UserModelAccess.api_key


class Language(str, Enum):
    """Interface languages, as ISO 639-1 codes."""

    en = "en"
    fr = "fr"
    es = "es"
    it = "it"
    de = "de"
    pt = "pt"
    ru = "ru"
    pl = "pl"
    tr = "tr"
    el = "el"
    ar = "ar"
    hi = "hi"
    zh = "zh"
    ja = "ja"
    ko = "ko"
    th = "th"
    vi = "vi"
    da = "da"
    fi = "fi"
    nb = "nb"
    sv = "sv"


class UserBase(SQLModel):
    name: str | None = Field(default=None, max_length=255)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    email: str | None = Field(default=None, max_length=255, unique=True, index=True)
    password_hash: str | None = Field(default=None)
    can_create_workspace: bool = Field(default=False, nullable=False)
    can_delete_threads: bool = Field(default=True, nullable=False)
    picture_url: str | None = Field(default=None, max_length=1024)
    image_revision: UUID | None = Field(default=None, nullable=True)
    two_factor_enabled: bool = Field(default=False, nullable=False)


class UserDB(UserBase, BaseDBModel, table=True):
    __tablename__ = "users"

    is_instance_owner: bool = Field(default=False, nullable=False)
    preferences_onboarding_version: int = Field(default=0, nullable=False)
    # Account-wide mute, checked before any device subscription is notified.
    notifications_enabled: bool = Field(default=True, nullable=False)
    # Desktop only: the Computer server's write tools run without approval.
    auto_approve_computer_tools: bool = Field(default=False, nullable=False)
    # Desktop only: the user's session password, encrypted (app.utils.
    # encryption), answering sudo for the Computer server's commands.
    computer_sudo_password_encrypted: str | None = Field(default=None, nullable=True)
    # Desktop only: commands use sudo with the saved password without asking.
    auto_approve_computer_sudo: bool = Field(default=False, nullable=False)
    # A run whose subscription hits its plan limit continues on the workspace
    # API key, and one whose API key is out of credit on the subscription.
    model_credential_fallback: bool = Field(default=False, nullable=False)
    # Stamped on the conversations Slack, Telegram and WhatsApp start for this
    # user, which have no billing switch. None = the subscription.
    side_channel_credential_source: ModelCredentialSource | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )
    # Where a new web conversation's billing switch starts; the conversation
    # can still change it. None = the subscription.
    web_credential_source: ModelCredentialSource | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )
    model_access: UserModelAccess | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )
    new_conversation_agent: NewConversationAgent = Field(
        default=NewConversationAgent.default,
        sa_column=Column(
            String(16),
            nullable=False,
            server_default=NewConversationAgent.default.value,
        ),
    )
    # IANA name synced from the browser; dates webhook trigger conversations,
    # which have no schedule timezone of their own.
    timezone: str | None = Field(default=None, max_length=64, nullable=True)
    # None follows the browser's language.
    language: Language | None = Field(
        default=None, sa_column=Column(String(8), nullable=True)
    )

    _workspace_role: WorkspaceRole = PrivateAttr(default=WorkspaceRole.member)
    _workspace_team_id: UUID | None = PrivateAttr(default=None)
    _active_workspace_id: UUID | None = PrivateAttr(default=None)

    oauth_accounts: list[OAuthAccountDB] = Relationship(back_populates="user")

    def _private(self, name: str, default: T) -> T:
        # Rows loaded by SQLAlchemy bypass pydantic's ``__init__``, so
        # ``__pydantic_private__`` stays ``None`` until the first private
        # assignment; reading a PrivateAttr before that raises TypeError.
        private = self.__pydantic_private__
        if private is None:
            return default
        return cast(T, private.get(name, default))

    @property
    def role(self) -> WorkspaceRole:
        return self._private("_workspace_role", WorkspaceRole.member)

    @property
    def team_id(self) -> UUID | None:
        return self._private("_workspace_team_id", None)

    @property
    def active_workspace_id(self) -> UUID | None:
        return self._private("_active_workspace_id", None)

    def set_workspace_membership(self, membership: WorkspaceMembershipDB) -> None:
        self._workspace_role = membership.role
        self._workspace_team_id = membership.team_id
        self._active_workspace_id = membership.workspace_id


class UserImageDB(BaseDBModel, table=True):
    __tablename__ = "user_images"
    __table_args__ = (UniqueConstraint("user_id", name="uq_user_image_user_id"),)

    user_id: UUID = Field(
        foreign_key="users.id", ondelete="CASCADE", nullable=False, index=True
    )
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    media_type: str = Field(max_length=50, nullable=False)
    sha256: str = Field(max_length=64, nullable=False)


class UserTwoFactorDB(BaseDBModel, table=True):
    __tablename__ = "user_two_factors"
    __table_args__ = (UniqueConstraint("user_id", name="uq_user_two_factor_user_id"),)

    user_id: UUID = Field(
        foreign_key="users.id", ondelete="CASCADE", nullable=False, index=True
    )
    secret_encrypted: str = Field(sa_column=Column(String, nullable=False))
    backup_code_hashes: list[str] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    last_used_totp_counter: int | None = Field(default=None, nullable=True)


class OAuthAccountBase(SQLModel):
    provider: str = Field(index=True)
    sub_id: str = Field(index=True)


class OAuthAccountDB(OAuthAccountBase, BaseDBModel, table=True):
    __tablename__ = "oauth_accounts"
    __table_args__ = (UniqueConstraint("provider", "sub_id"),)

    user_id: UUID = Field(foreign_key="users.id", nullable=False)

    user: UserDB = Relationship(back_populates="oauth_accounts")
