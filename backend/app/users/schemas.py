from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field as PydanticField, field_validator
from sqlmodel import Field, SQLModel

from app.model_providers.models import ModelCredentialSource
from app.users.models import (
    Language,
    NewConversationAgent,
    OAuthAccountBase,
    UserModelAccess,
    WorkspaceRole,
)


UserSort = Literal[
    "name",
    "email",
    "role",
    "team",
    "last_prompt",
    "usage",
    "workspaces",
    "can_create_workspace",
    "can_delete_threads",
    "model_access",
]
# Prompt activity and spend are only shown to admins.
ADMIN_USER_SORTS: frozenset[UserSort] = frozenset({"last_prompt", "usage"})


class UserCreate(SQLModel):
    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    password_hash: str | None = None
    role: WorkspaceRole = WorkspaceRole.member


class UserCreateDB(SQLModel):
    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    password_hash: str | None = None


class UserPatch(SQLModel):
    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    password_hash: str | None = None
    can_create_workspace: bool | None = None
    can_delete_threads: bool | None = None
    # An explicit null hands the choice back to the workspace.
    model_access: UserModelAccess | None = None


class UserRolePatch(SQLModel):
    role: WorkspaceRole


class UserTeamPatch(SQLModel):
    team_id: UUID | None = None


class UserResponse(SQLModel):
    id: UUID
    name: str | None
    first_name: str | None = None
    last_name: str | None = None
    email: str | None
    is_instance_owner: bool = False
    role: WorkspaceRole
    team_id: UUID | None = None
    can_create_workspace: bool = False
    can_delete_threads: bool = True
    model_access: UserModelAccess | None = None
    picture_url: str | None = None
    image_revision: UUID | None = None
    created_at: datetime
    updated_at: datetime


class UserPromptActivityResponse(SQLModel):
    user_id: UUID
    last_prompt_at: datetime | None = None
    has_active_prompt: bool = False


class InstanceUserMembershipResponse(SQLModel):
    workspace_id: UUID
    workspace_name: str
    role: WorkspaceRole
    team_id: UUID | None = None


class InstanceUserResponse(SQLModel):
    id: UUID
    name: str | None
    first_name: str | None = None
    last_name: str | None = None
    email: str | None
    is_instance_owner: bool = False
    can_create_workspace: bool = False
    can_delete_threads: bool = True
    model_access: UserModelAccess | None = None
    picture_url: str | None = None
    image_revision: UUID | None = None
    created_at: datetime
    updated_at: datetime
    memberships: list[InstanceUserMembershipResponse]


class SupervisionInfo(SQLModel):
    actor_id: UUID
    actor_name: str | None = None
    actor_email: str | None = None
    workspace_id: UUID


class CurrentUserResponse(UserResponse):
    workspace_id: UUID | None = None
    two_factor_enabled: bool = False
    two_factor_enforced: bool = False
    two_factor_required: bool = False
    preferences_onboarding_version: int = 0
    notifications_enabled: bool = True
    new_conversation_agent: NewConversationAgent = NewConversationAgent.default
    auto_approve_computer_tools: bool = False
    model_credential_fallback: bool = False
    side_channel_credential_source: ModelCredentialSource | None = None
    web_credential_source: ModelCredentialSource | None = None
    timezone: str | None = None
    language: Language | None = None
    supervision: SupervisionInfo | None = None


class ProfilePatch(SQLModel):
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)


class PreferencesOnboardingPatch(SQLModel):
    version: int = Field(ge=0)


class PreferencesOnboardingResponse(SQLModel):
    version: int


MAX_THREAD_TABS = 50


class ThreadTab(SQLModel):
    """An open conversation tab. Everything but the ids is a display
    snapshot the client refreshes whenever it reads the thread."""

    thread_id: str = Field(min_length=1, max_length=255)
    agent_id: UUID
    title: str | None = Field(default=None, max_length=500)
    agent_name: str | None = Field(default=None, max_length=255)
    agent_emoji: str | None = Field(default=None, max_length=32)
    agent_color: str | None = Field(default=None, max_length=32)
    agent_image_revision: str | None = Field(default=None, max_length=64)


class ThreadTabs(SQLModel):
    tabs: list[ThreadTab] = PydanticField(
        default_factory=list, max_length=MAX_THREAD_TABS
    )

    @field_validator("tabs")
    @classmethod
    def unique_threads(cls, tabs: list[ThreadTab]) -> list[ThreadTab]:
        if len({tab.thread_id for tab in tabs}) != len(tabs):
            raise ValueError("tabs contains duplicate thread_id entries")
        return tabs


class NotificationPreference(SQLModel):
    enabled: bool


class NewConversationAgentPreference(SQLModel):
    agent: NewConversationAgent


class ComputerApprovalPreference(SQLModel):
    auto_approve: bool


class ModelCredentialFallbackPreference(SQLModel):
    enabled: bool


class CredentialSourcePreference(SQLModel):
    source: ModelCredentialSource | None


class TimezonePreference(SQLModel):
    timezone: str = Field(min_length=1, max_length=64)


class LanguagePreference(SQLModel):
    language: Language | None = None


class PasswordChange(SQLModel):
    current_password: str | None = None
    new_password: str = PydanticField(min_length=8, max_length=128)


class TwoFactorStatus(SQLModel):
    enabled: bool
    backup_codes_remaining: int = 0


class TwoFactorSetupRequest(SQLModel):
    current_password: str | None = None


class TwoFactorSetupResponse(SQLModel):
    secret: str
    otpauth_uri: str
    qr_code_data_url: str
    setup_token: str


class TwoFactorConfirmRequest(SQLModel):
    setup_token: str
    code: str


class TwoFactorDisableRequest(SQLModel):
    current_password: str | None = None
    code: str


class TwoFactorRegenerateRequest(SQLModel):
    current_password: str | None = None
    code: str


class BackupCodesResponse(SQLModel):
    backup_codes: list[str]


class UserRoleCounts(SQLModel):
    """Workspace-wide user counts, total and per role (drives filter chips)."""

    total: int
    member: int = 0
    editor: int = 0
    admin: int = 0


class OAuthAccountCreate(SQLModel):
    provider: str
    sub_id: str
    user_id: UUID


class OAuthAccountResponse(OAuthAccountBase):
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime
