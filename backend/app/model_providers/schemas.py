from datetime import datetime
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field
from sqlmodel import SQLModel

from app.model_providers.models import (
    ModelCredentialSource,
    ModelProviderType,
    SubscriptionProviderType,
)
from app.model_providers.pricing import TokenPrices


class ModelProviderResponse(SQLModel):
    name: ModelProviderType


class ProviderCredentialSource(str, Enum):
    database = "database"
    environment = "environment"
    adc = "adc"
    none = "none"


class ProviderConfigurationType(str, Enum):
    api_key = "api_key"
    base_url = "base_url"


class ModelProviderConfigResponse(BaseModel):
    name: ModelProviderType
    is_configured: bool
    source: ProviderCredentialSource
    configuration_type: ProviderConfigurationType = ProviderConfigurationType.api_key
    base_url: str | None = None
    last4: str | None = None
    key_length: int | None = None
    # Members can serve this provider's models with a personal subscription,
    # so its models may be enabled without a workspace API key.
    supports_subscription: bool = False


class ModelSubscriptionCreateDB(SQLModel):
    user_id: UUID
    provider: str
    access_token_encrypted: str
    refresh_token_encrypted: str
    expires_at: datetime
    account_id: str | None = None
    plan_type: str | None = None
    email: str | None = None
    model_ids: list[str] | None = None


class ModelSubscriptionResponse(BaseModel):
    provider: SubscriptionProviderType
    # The model provider whose catalog this subscription serves.
    serves: ModelProviderType
    is_connected: bool
    email: str | None = None
    plan_type: str | None = None
    # None = the provider did not report its model list.
    model_ids: list[str] | None = None
    connected_at: datetime | None = None


class SubscriptionQuotaWindow(BaseModel):
    """One rolling usage limit of a subscription plan (e.g. 5-hour, weekly)."""

    label: str
    # Share of the window's allowance already used, 0 to 100.
    used_percent: float
    resets_at: datetime | None = None
    # Set when the window only throttles one model family (e.g. "sonnet").
    model_family: str | None = None


class SubscriptionUsageResponse(BaseModel):
    provider: SubscriptionProviderType
    plan_type: str | None = None
    # False when the provider could not be asked or did not answer.
    available: bool
    # A window that throttles every model is full; family windows are left
    # to the client, which knows the thread's model.
    limit_reached: bool = False
    # The provider keeps serving past the plan's limits, billed separately.
    extra_usage: bool = False
    windows: list[SubscriptionQuotaWindow] = []


class DeviceLoginResponse(BaseModel):
    user_code: str
    verification_url: str
    interval: int
    expires_at: datetime


class DeviceLoginPollResponse(BaseModel):
    status: Literal["pending", "connected", "expired"]
    subscription: ModelSubscriptionResponse | None = None


class PKCELoginResponse(BaseModel):
    """Start a Claude (or other PKCE) subscription sign-in."""

    authorize_url: str
    expires_at: datetime


class PKCECompleteRequest(BaseModel):
    """The code (or `code#state`) pasted from Anthropic's callback page."""

    code: str = Field(min_length=1, max_length=2048)
    state: str | None = None


class PKCECompleteResponse(BaseModel):
    status: Literal["connected"]
    subscription: ModelSubscriptionResponse


class ModelProviderAPIKeyUpdate(BaseModel):
    api_key: str = Field(min_length=1, max_length=4096)


class OllamaConnectionUpdate(BaseModel):
    base_url: str = Field(min_length=1, max_length=2048)


class OllamaDiscoveryResponse(BaseModel):
    config: ModelProviderConfigResponse
    discovered_count: int
    available_count: int


class ModelResponse(BaseModel):
    prices: TokenPrices | None = None
    name: str
    id: str
    chef: str
    chefSlug: str
    providers: list[ModelProviderType]
    # The *effective* workspace default (admin-flagged model when available,
    # else the first available one) — pickers preselect this row.
    isDefault: bool = False
    # Whether the model accepts non-text input on our serving path — the
    # composer gates attachments on this (per model, not per chef: e.g. GLM
    # 5.3 Flash takes images while plain GLM 5.3 does not).
    multimodal: bool = False
    # Maximum input tokens, None when the catalog doesn't know it.
    contextWindow: int | None = None
    # The reasoning-effort values the user may pick for this model (empty =
    # no effort knob) and the level in effect when they pick nothing (None =
    # provider-managed/dynamic, shown as Auto).
    reasoningEffortLevels: list[str] = []
    reasoningEffortDefault: str | None = None
    # The credentials able to pay for this model for the requesting user:
    # the workspace API key, their personal subscription, or both.
    credentialSources: list[ModelCredentialSource] = []


class ModelCreateDB(SQLModel):
    """Server-side create payload for an enablement row (timestamps are
    server-generated — passing a full ModelDB through BaseRepository.create
    would fail validation on its None timestamps)."""

    workspace_id: UUID
    provider: str
    model_id: str
    is_enabled: bool


class ManagedModelResponse(BaseModel):
    """One row of the admin Settings view: a whitelist model (with its
    enablement state) or an orphan enablement row flagged deprecated."""

    prices: TokenPrices | None = None
    provider: str
    model_id: str
    display_name: str
    chef: str
    chef_slug: str
    multimodal: bool = False
    supports_structured_output: bool = False
    supports_tools: bool = True
    is_available: bool = True
    is_enabled: bool
    # The explicit admin choice only — no fallback here, so the Settings UI
    # shows an unset default as unset.
    is_default: bool = False
    # The workspace quick model (explicit admin choice, unset shown as unset):
    # used for the runtime's short intermediate calls such as the lazy
    # tool-discovery router.
    is_quick: bool = False
    deprecated: bool = False


class ModelEnabledUpdate(BaseModel):
    is_enabled: bool


class ModelDefaultUpdate(BaseModel):
    """Body of PUT /models/default and PUT /models/quick — which model takes
    the role."""

    provider: str
    model_id: str


class WhitelistSyncResponse(BaseModel):
    added: list[str]
    removed: list[str]
    model_count: int
    fetched_at: datetime
