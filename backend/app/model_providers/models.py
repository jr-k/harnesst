from datetime import datetime
from enum import Enum
from uuid import UUID

from sqlalchemy import Column, DateTime, Index, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, UniqueConstraint

from app.models import BaseDBModel


class ModelProviderType(str, Enum):
    openai = "openai"
    deepseek = "deepseek"
    anthropic = "anthropic"
    google = "google"
    xiaomi = "xiaomi"
    openrouter = "openrouter"
    meta = "meta"
    ollama = "ollama"


class SubscriptionProviderType(str, Enum):
    """Personal subscriptions a user can connect instead of an API key."""

    chatgpt = "chatgpt"
    claude = "claude"


class ModelCredentialSource(str, Enum):
    """Which credential pays for a model's tokens when both could serve it:
    the workspace API key or the user's personal subscription."""

    api_key = "api_key"
    account = "account"


# The model provider whose catalog entries each subscription can serve.
SUBSCRIPTION_SERVED_PROVIDER: dict[SubscriptionProviderType, ModelProviderType] = {
    SubscriptionProviderType.chatgpt: ModelProviderType.openai,
    SubscriptionProviderType.claude: ModelProviderType.anthropic,
}


class ModelDB(BaseDBModel, table=True):
    """A workspace admin's enablement decision for one whitelisted model.

    The DB stores only the decision — model metadata (display name,
    capabilities) lives in the whitelist and is never copied here. Row absent
    = disabled (enablement is explicit opt-in); a row whose model has left
    the whitelist is kept and surfaced as deprecated, never required to be
    deleted.
    """

    __tablename__ = "models"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "provider",
            "model_id",
            name="uq_models_workspace_provider_model",
        ),
        # At most one workspace default, enforced by the database itself.
        Index(
            "uq_models_single_default",
            "workspace_id",
            unique=True,
            postgresql_where=text("is_default"),
            sqlite_where=text("is_default"),
        ),
        # Likewise at most one quick model per workspace.
        Index(
            "uq_models_single_quick",
            "workspace_id",
            unique=True,
            postgresql_where=text("is_quick"),
            sqlite_where=text("is_quick"),
        ),
    )

    workspace_id: UUID = Field(foreign_key="workspaces.id", index=True)
    provider: str = Field(nullable=False)
    model_id: str = Field(nullable=False)
    is_enabled: bool = Field(default=True, nullable=False)
    # The workspace default model (unset allowed — consumers fall back to the
    # first available model). Only meaningful on an enabled row: disabling a
    # model clears its flag.
    is_default: bool = Field(default=False, nullable=False)
    # The workspace quick model: a fast, cheap model for short intermediate
    # calls the runtime makes on its own (the lazy tool-discovery router).
    # Unset allowed — the runtime falls back to the thread's model at its
    # lowest reasoning effort. Same enabled-only rule as `is_default`.
    is_quick: bool = Field(default=False, nullable=False)


class ModelProviderCredentialDB(BaseDBModel, table=True):
    """Workspace-level connection settings for one model provider."""

    __tablename__ = "model_provider_credentials"

    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "provider",
            name="uq_model_credentials_workspace_provider",
        ),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", index=True
    )
    provider: str = Field(nullable=False, index=True)
    api_key_encrypted: str | None = Field(
        default=None, sa_column=Column(Text, nullable=True)
    )
    base_url: str | None = Field(default=None, sa_column=Column(Text, nullable=True))


class ModelProviderSubscriptionDB(BaseDBModel, table=True):
    """One user's personal provider subscription (e.g. ChatGPT Plus), connected
    over OAuth. It serves its provider's models for that user's runs only, so a
    subscription is never shared across the workspace."""

    __tablename__ = "model_provider_subscriptions"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "provider",
            name="uq_model_provider_subscriptions_user_provider",
        ),
    )

    user_id: UUID = Field(foreign_key="users.id", ondelete="CASCADE", index=True)
    provider: str = Field(nullable=False)
    access_token_encrypted: str = Field(sa_column=Column(Text, nullable=False))
    refresh_token_encrypted: str = Field(sa_column=Column(Text, nullable=False))
    expires_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    account_id: str | None = Field(default=None)
    plan_type: str | None = Field(default=None)
    email: str | None = Field(default=None)
    # Model ids the provider reports for this subscription. None = unknown:
    # every catalog model of the served provider is attempted.
    model_ids: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )


class ModelProviderCatalogEntryDB(BaseDBModel, table=True):
    """A model discovered from a workspace-specific provider such as Ollama."""

    __tablename__ = "model_provider_catalog_entries"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "provider",
            "model_id",
            name="uq_model_provider_catalog_workspace_provider_model",
        ),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", index=True
    )
    provider: str = Field(nullable=False, index=True)
    # Harnesst-facing, globally unique id persisted on agents/threads/triggers.
    model_id: str = Field(nullable=False)
    # Provider-native id sent over the wire (for example ``qwen3:8b``).
    runtime_model_id: str = Field(nullable=False)
    display_name: str = Field(nullable=False)
    chef: str = Field(nullable=False)
    chef_slug: str = Field(nullable=False)
    multimodal: bool = Field(default=False, nullable=False)
    supports_structured_output: bool = Field(default=False, nullable=False)
    supports_tools: bool = Field(default=False, nullable=False)
    is_available: bool = Field(default=True, nullable=False)
