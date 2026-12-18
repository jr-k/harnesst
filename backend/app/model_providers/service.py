"""ModelService — the single definition of "is this model usable right now".

A model is available iff it is in the whitelist AND its serving provider has
an API key configured (or the user has a personal subscription serving it)
AND a workspace admin has enabled it (row in `models` with is_enabled=true;
row absent = disabled). Every consumer goes through this service: the
run-creation gate, Agent.build's backstop, trigger create/update, the picker
endpoint, and the thread response's `model_available` flag.

Availability is per user once subscriptions exist: callers acting for a user
(the run's thread owner, the trigger owner, the requester) pass `user_id`.
Without it only workspace credentials count.
"""

import logging
from collections.abc import Callable
from typing import Literal
from uuid import UUID

from fastapi import Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.database import get_db
from app.exceptions import (
    DomainValidationError,
    ModelUnavailableError,
    NotFoundError,
)
from app.model_providers.catalog import GOOGLE_ADC_SENTINEL, provider_api_keys
from app.model_providers.models import (
    SUBSCRIPTION_SERVED_PROVIDER,
    ModelCredentialSource,
    ModelDB,
    ModelProviderCatalogEntryDB,
    ModelProviderSubscriptionDB,
    ModelProviderType,
    SubscriptionProviderType,
)
from app.model_providers.ollama import (
    DiscoveredOllamaModel,
    discover_ollama_models,
    validate_ollama_url,
)
from app.model_providers.repository import (
    ModelProviderCatalogRepository,
    ModelProviderCredentialRepository,
    ModelProviderSubscriptionRepository,
    ModelRepository,
)
from app.model_providers.schemas import (
    ManagedModelResponse,
    ModelCreateDB,
    ModelProviderConfigResponse,
    OllamaDiscoveryResponse,
    ProviderConfigurationType,
    ProviderCredentialSource,
    WhitelistSyncResponse,
)
from app.model_providers.subscriptions import ResolvedSubscription, fresh_tokens
from app.model_providers.whitelist import (
    SupportedModel,
    get_whitelist,
    sync_whitelist,
)
from app.service import BaseService
from app.users.models import UserDB, UserModelAccess
from app.workspaces.dependencies import get_active_workspace_id
from app.workspaces.service import WorkspaceService


logger = logging.getLogger(__name__)

SUBSCRIPTION_CAPABLE_PROVIDERS: frozenset[str] = frozenset(
    provider.value for provider in SUBSCRIPTION_SERVED_PROVIDER.values()
)


class ResolvedModel(BaseModel):
    """An available model plus what Agent.build needs to instantiate it."""

    provider: str
    model_id: str
    runtime_model_id: str
    api_key: str | None = None
    base_url: str | None = None
    # Set when the user's subscription serves the model instead of the
    # workspace API key.
    subscription: ResolvedSubscription | None = None
    # The effort to send: the thread's choice clamped to the whitelist
    # entry's declared levels, else the entry's applied default. None = the
    # model declares no default — send nothing, provider default applies.
    reasoning_effort: str | None = None
    # The cheapest declared level (the ladder's first entry), for internal
    # routing calls that need speed over depth. None = no effort knob.
    minimal_reasoning_effort: str | None = None
    supports_web_search: bool = False
    supports_tool_search: bool = False
    context_window: int | None = None


def _managed(entry: SupportedModel | None, row: ModelDB) -> ManagedModelResponse:
    """Project an enablement row (plus its whitelist entry, if it still has
    one) into the admin Settings shape."""
    return ManagedModelResponse(
        prices=entry.prices if entry else None,
        provider=row.provider,
        model_id=row.model_id,
        display_name=entry.display_name if entry else row.model_id,
        chef=entry.chef if entry else row.provider.capitalize(),
        chef_slug=entry.chef_slug if entry else row.provider,
        multimodal=entry.multimodal if entry else False,
        supports_structured_output=(
            entry.supports_structured_output if entry else False
        ),
        supports_tools=entry.supports_tools if entry else False,
        is_available=entry.is_available if entry else False,
        is_enabled=row.is_enabled,
        is_default=row.is_default,
        is_quick=row.is_quick,
        deprecated=entry is None or not entry.is_available,
    )


def _catalog_entry(row: ModelProviderCatalogEntryDB) -> SupportedModel:
    # Early Ollama discovery stored Qwen under Alibaba's vendor slug. Keep
    # existing rows visually correct without requiring a fresh discovery.
    chef_slug = "qwen" if row.chef.lower() == "qwen" else row.chef_slug
    return SupportedModel(
        provider=row.provider,
        model_id=row.model_id,
        runtime_model_id=row.runtime_model_id,
        display_name=row.display_name,
        chef=row.chef,
        chef_slug=chef_slug,
        multimodal=row.multimodal,
        supports_structured_output=row.supports_structured_output,
        supports_tools=row.supports_tools,
        is_available=row.is_available,
        supports_web_search=False,
        supports_tool_search=False,
    )


def _subscription_serves(
    row: ModelProviderSubscriptionDB | None, entry: SupportedModel
) -> bool:
    if row is None:
        return False
    if row.model_ids is None:
        return True
    return (entry.runtime_model_id or entry.model_id) in row.model_ids


class ModelService(BaseService[ModelDB, ModelRepository]):
    not_found_message = "Model not found"

    def __init__(
        self,
        db: AsyncSession,
        workspace_id: UUID | None = None,
        user_id: UUID | None = None,
    ):
        super().__init__(db, ModelRepository(db, workspace_id))
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.credential_repository = ModelProviderCredentialRepository(db, workspace_id)
        self.catalog_repository = ModelProviderCatalogRepository(db, workspace_id)
        self.subscription_repository = ModelProviderSubscriptionRepository(db)
        self._subscription_rows: dict[str, ModelProviderSubscriptionDB] | None = None
        self._workspace_access: tuple[bool, bool] | None = None
        self._user_access: tuple[UserModelAccess | None] | None = None

    async def workspace_access(self) -> tuple[bool, bool]:
        """Whether API keys, then subscriptions, may pay for models in this
        workspace. A mode turned off keeps its credentials, unused."""
        if self.workspace_id is None:
            return True, True
        if self._workspace_access is None:
            self._workspace_access = await WorkspaceService(self.db).get_model_access(
                self.workspace_id
            )
        return self._workspace_access

    async def _user_override(self) -> UserModelAccess | None:
        if self.user_id is None:
            return None
        if self._user_access is None:
            self._user_access = (
                await WorkspaceService(self.db).get_user_model_access(self.user_id),
            )
        return self._user_access[0]

    async def model_access(self) -> tuple[bool, bool]:
        """Whether API keys, then subscriptions, may pay for this user's
        models: the admin's per-user choice when set, else the workspace's."""
        override = await self._user_override()
        if override is not None:
            return override.api_keys, override.subscriptions
        return await self.workspace_access()

    async def _api_keys_off_reason(self) -> str:
        if await self._user_override() is not None:
            return "API keys are not allowed for your account"
        return "API keys are turned off for this workspace"

    async def _require_api_keys_enabled(self) -> None:
        if not (await self.workspace_access())[0]:
            raise DomainValidationError("API keys are turned off for this workspace")

    async def _subscriptions(self) -> dict[str, ModelProviderSubscriptionDB]:
        """The user's subscriptions keyed by the model provider they serve."""
        if self.user_id is None or not (await self.model_access())[1]:
            return {}
        if self._subscription_rows is None:
            served = {
                kind.value: provider.value
                for kind, provider in SUBSCRIPTION_SERVED_PROVIDER.items()
            }
            self._subscription_rows = {
                served[row.provider]: row
                for row in await self.subscription_repository.list_for_user(
                    self.user_id
                )
                if row.provider in served
            }
        return self._subscription_rows

    async def _api_keys_allowed(self, *, workspace: bool) -> bool:
        """`workspace=True` asks the workspace's policy alone, for admin
        configuration; otherwise the user's own access applies."""
        access = (
            await self.workspace_access() if workspace else await self.model_access()
        )
        return access[0]

    async def _provider_api_keys(self, *, workspace: bool = False) -> dict[str, str]:
        """Resolve credentials with encrypted DB values taking precedence.

        Environment values remain a deployment migration fallback. Google ADC
        is not an API key and remains available when the runtime identity has
        Vertex AI access.
        """
        if not await self._api_keys_allowed(workspace=workspace):
            return {}
        keys = provider_api_keys()
        keys.update(await self.credential_repository.list_api_keys())
        return keys

    async def _base_urls(self, *, workspace: bool = False) -> dict[str, str]:
        if not await self._api_keys_allowed(workspace=workspace):
            return {}
        return await self.credential_repository.list_base_urls()

    async def _enabled_keys(self) -> set[tuple[str, str]]:
        rows = await self.repository.list_all()
        return {(r.provider, r.model_id) for r in rows if r.is_enabled}

    async def _effective_catalog(self) -> list[SupportedModel]:
        curated = await get_whitelist()
        discovered = [
            _catalog_entry(row) for row in await self.catalog_repository.list_all()
        ]
        return [*curated, *discovered]

    async def _provider_connection(
        self, provider: str, *, workspace: bool = False
    ) -> tuple[str | None, str | None]:
        if provider == ModelProviderType.ollama.value:
            return None, (await self._base_urls(workspace=workspace)).get(provider)
        return (await self._provider_api_keys(workspace=workspace)).get(provider), None

    async def list_available(self) -> list[SupportedModel]:
        """The models users may pick: whitelist ∧ (provider key ∨ the user's
        subscription) ∧ admin-enabled."""
        catalog = await self._effective_catalog()
        keys = await self._provider_api_keys()
        base_urls = await self._base_urls()
        subscriptions = await self._subscriptions()
        enabled = await self._enabled_keys()
        return [
            m
            for m in catalog
            if m.is_available
            and m.supports_tools
            and (
                m.provider in keys
                or m.provider in base_urls
                or _subscription_serves(subscriptions.get(m.provider), m)
            )
            and (m.provider, m.model_id) in enabled
        ]

    async def credential_sources(
        self, models: list[SupportedModel]
    ) -> dict[str, list[ModelCredentialSource]]:
        """Per model id, the credentials able to pay for it. The composer
        offers the key/account switch only where both are listed."""
        keys = await self._provider_api_keys()
        base_urls = await self._base_urls()
        subscriptions = await self._subscriptions()
        sources: dict[str, list[ModelCredentialSource]] = {}
        for m in models:
            served: list[ModelCredentialSource] = []
            if m.provider in keys or m.provider in base_urls:
                served.append(ModelCredentialSource.api_key)
            if _subscription_serves(subscriptions.get(m.provider), m):
                served.append(ModelCredentialSource.account)
            sources[m.model_id] = served
        return sources

    async def supports_attachments(
        self, model_id: str | None, *, documents: bool = False
    ) -> bool:
        """Whether this model accepts this attachment kind on our serving path."""
        if model_id is None:
            return False
        return any(
            model.model_id == model_id
            and model.multimodal
            and (
                not documents
                or model.provider
                in {
                    ModelProviderType.openai.value,
                    ModelProviderType.anthropic.value,
                    ModelProviderType.google.value,
                }
            )
            for model in await self._effective_catalog()
        )

    async def ensure_available(
        self,
        model_id: str | None,
        reasoning_effort: str | None = None,
        *,
        credential_source: ModelCredentialSource | None = None,
        resolve_credentials: bool = True,
    ) -> ResolvedModel:
        """The chokepoint: raise ModelUnavailableError with the precise reason,
        or return what ChatModelFactory needs. Called by RunService.create
        (the pre-stream gate), Agent.build (the backstop) and TriggerService.

        `reasoning_effort` (a thread/trigger's stored choice) is clamped, not
        rejected: a level the whitelist no longer declares is discarded so a
        catalog edit can never strand an existing thread. With no (surviving)
        choice, the whitelist entry's `reasoning_effort_default` applies —
        the CDN file is the policy knob for what unset means — and a model
        with no default falls through to its provider-default path. Strict
        validation of *new* choices happens at selection time via
        `validate_reasoning_effort`.

        A user subscription serving the model wins over the workspace key,
        unless `credential_source` (the thread's choice) asks for the key.
        That choice is clamped too: when the chosen credential is gone the
        other one serves. Choosing the account also disables the silent
        fallback to the key when its refresh fails. Its tokens are refreshed
        here when about to expire, which can reach the provider;
        `resolve_credentials=False` skips that for pure availability checks
        (the subscription's presence is then enough)."""
        if not model_id:
            raise ModelUnavailableError("", "no model is set")
        catalog = await self._effective_catalog()
        entry = next((m for m in catalog if m.model_id == model_id), None)
        if entry is None:
            raise ModelUnavailableError(
                model_id, "it is not in the supported model catalog"
            )
        if not entry.is_available:
            raise ModelUnavailableError(
                model_id, "it is no longer available from its provider"
            )
        if not entry.supports_tools:
            raise ModelUnavailableError(
                model_id, "it does not advertise the tool support Harnesst requires"
            )
        subscription_row = (await self._subscriptions()).get(entry.provider)
        if not _subscription_serves(subscription_row, entry):
            subscription_row = None
        api_key, base_url = await self._provider_connection(entry.provider)
        has_key = bool(api_key or base_url)
        if credential_source is ModelCredentialSource.api_key and has_key:
            subscription_row = None
        account_chosen = (
            credential_source is ModelCredentialSource.account
            and subscription_row is not None
        )
        if subscription_row is None and not has_key:
            raise ModelUnavailableError(
                model_id,
                f"provider '{entry.provider}' is not configured"
                if (await self.model_access())[0]
                else await self._api_keys_off_reason(),
            )
        row = await self.repository.get_by_provider_and_model_id(
            entry.provider, entry.model_id
        )
        if row is None or not row.is_enabled:
            raise ModelUnavailableError(
                model_id, "it has been disabled by a workspace admin"
            )
        subscription: ResolvedSubscription | None = None
        if subscription_row is not None and resolve_credentials:
            tokens = await fresh_tokens(subscription_row)
            if tokens is not None:
                subscription = ResolvedSubscription(
                    id=subscription_row.id,
                    provider=SubscriptionProviderType(subscription_row.provider),
                    tokens=tokens,
                )
            elif account_chosen or not has_key:
                kind = (
                    "Claude"
                    if subscription_row.provider
                    == SubscriptionProviderType.claude.value
                    else "ChatGPT"
                )
                raise ModelUnavailableError(
                    model_id,
                    f"your {kind} subscription could not be refreshed, "
                    "reconnect it from your profile",
                )
        # `is not None` (not truthiness): an empty string must clamp like any
        # other undeclared value, never slip through to the factory.
        if (
            reasoning_effort is not None
            and reasoning_effort not in entry.reasoning_effort_levels
        ):
            logger.warning(
                "Stored reasoning_effort %r is not declared for model %s; "
                "falling back to the model's default",
                reasoning_effort,
                model_id,
            )
            reasoning_effort = None
        if reasoning_effort is None:
            reasoning_effort = entry.reasoning_effort_default
        return ResolvedModel(
            provider=entry.provider,
            model_id=entry.model_id,
            runtime_model_id=entry.runtime_model_id or entry.model_id,
            api_key=None if subscription else api_key,
            base_url=None if subscription else base_url,
            subscription=subscription,
            reasoning_effort=reasoning_effort,
            minimal_reasoning_effort=(
                entry.reasoning_effort_levels[0]
                if entry.reasoning_effort_levels
                else None
            ),
            supports_web_search=bool(entry.supports_web_search),
            supports_tool_search=entry.supports_tool_search,
            context_window=entry.context_window,
        )

    async def ensure_alternate(
        self, resolved: ResolvedModel, reasoning_effort: str | None = None
    ) -> ResolvedModel | None:
        """The same model paid by the other credential: the workspace key when
        `resolved` runs on the user's subscription, the subscription when it
        runs on the key. None when that credential cannot serve it."""
        other = (
            ModelCredentialSource.api_key
            if resolved.subscription is not None
            else ModelCredentialSource.account
        )
        try:
            alternate = await self.ensure_available(
                resolved.model_id, reasoning_effort, credential_source=other
            )
        except ModelUnavailableError:
            return None
        # The choice is clamped: a credential that is missing yields the same one.
        if (alternate.subscription is None) == (resolved.subscription is None):
            return None
        return alternate

    @staticmethod
    async def _declared_effort_levels(model_id: str | None) -> list[str]:
        whitelist = await get_whitelist()
        entry = next((m for m in whitelist if m.model_id == model_id), None)
        return list(entry.reasoning_effort_levels) if entry else []

    @staticmethod
    async def is_reasoning_effort_declared(
        model_id: str | None, reasoning_effort: str
    ) -> bool:
        """Whether the whitelist declares this level for the model — for
        callers that clamp a *stored* value instead of rejecting it (e.g.
        re-pointing a trigger's model with a stale carried-over effort)."""
        return reasoning_effort in await ModelService._declared_effort_levels(model_id)

    @staticmethod
    async def validate_reasoning_effort(
        model_id: str | None, reasoning_effort: str | None
    ) -> None:
        """Strict gate for user-supplied effort choices (thread and trigger
        creation): the value must be one of the model's declared levels.
        None always passes — it means "the model's default"."""
        if reasoning_effort is None:
            return
        levels = await ModelService._declared_effort_levels(model_id)
        if reasoning_effort not in levels:
            raise DomainValidationError(
                f"Model '{model_id}' does not support reasoning effort "
                f"'{reasoning_effort}'"
                + (f" (supported: {', '.join(levels)})" if levels else "")
            )

    @staticmethod
    async def list_whitelisted() -> list[SupportedModel]:
        """The full whitelist, ignoring availability — for labeling models
        that are disabled or keyless (e.g. a trigger pinned to a model an
        admin turned off). Models that left the whitelist entirely appear
        nowhere; callers fall back to the raw id."""
        return await get_whitelist()

    async def list_catalog(self) -> list[SupportedModel]:
        """Curated models plus this workspace's discovered provider models."""
        return await self._effective_catalog()

    async def is_available(self, model_id: str | None) -> bool:
        try:
            await self.ensure_available(model_id, resolve_credentials=False)
        except ModelUnavailableError:
            return False
        return True

    async def list_manage(self) -> list[ManagedModelResponse]:
        """Every whitelist model with its enablement state, plus orphan rows.

        Providers without credentials are included so Settings can always show
        the complete catalog and let an admin configure them.
        """
        catalog = await self._effective_catalog()
        rows = {(r.provider, r.model_id): r for r in await self.repository.list_all()}

        managed = [
            ManagedModelResponse(
                provider=m.provider,
                model_id=m.model_id,
                display_name=m.display_name,
                chef=m.chef,
                chef_slug=m.chef_slug,
                multimodal=m.multimodal,
                supports_structured_output=m.supports_structured_output,
                prices=m.prices,
                supports_tools=m.supports_tools,
                is_available=m.is_available,
                is_enabled=(row := rows.get((m.provider, m.model_id))) is not None
                and row.is_enabled,
                is_default=row is not None and row.is_default,
                is_quick=row is not None and row.is_quick,
                deprecated=not m.is_available,
            )
            for m in catalog
        ]
        catalog_keys = {(m.provider, m.model_id) for m in catalog}
        managed.extend(
            _managed(None, row)
            for key, row in sorted(rows.items())
            if key not in catalog_keys
        )
        return managed

    async def set_enabled(
        self, provider: str, model_id: str, is_enabled: bool
    ) -> ManagedModelResponse:
        catalog = await self._effective_catalog()
        entry = next(
            (m for m in catalog if m.provider == provider and m.model_id == model_id),
            None,
        )
        if entry is None:
            # Orphan rows (model left the whitelist) may still be toggled off,
            # never on — re-enabling something unservable makes no sense.
            row = await self.repository.get_by_provider_and_model_id(provider, model_id)
            if row is None or is_enabled:
                raise NotFoundError("Model not found in the supported catalog")
        if is_enabled:
            if entry is not None and not entry.is_available:
                raise DomainValidationError(
                    "Refresh Ollama before enabling a model that is no longer present."
                )
            if entry is not None and not entry.supports_tools:
                raise DomainValidationError(
                    "This model does not advertise tool support, which Harnesst requires."
                )
            api_key, base_url = await self._provider_connection(
                provider, workspace=True
            )
            api_keys_enabled, subscriptions_enabled = await self.workspace_access()
            if (
                not api_key
                and not base_url
                and not (
                    subscriptions_enabled and provider in SUBSCRIPTION_CAPABLE_PROVIDERS
                )
            ):
                raise DomainValidationError(
                    f"Configure provider '{provider}' before enabling models."
                    if api_keys_enabled
                    else "API keys are turned off for this workspace."
                )
        if not is_enabled:
            available = await self.list_available()
            target_is_available = any(
                m.provider == provider and m.model_id == model_id for m in available
            )
            remaining = [
                m
                for m in available
                if not (m.provider == provider and m.model_id == model_id)
            ]
            if target_is_available and not remaining:
                raise DomainValidationError(
                    "Cannot disable the last available model in the workspace."
                )

        # Locked so a concurrent set_default can't re-flag the row between
        # this read and the auto-unset below.
        row = await self.repository.get_by_provider_and_model_id(
            provider, model_id, for_update=True
        )
        if row is None:
            if self.workspace_id is None:
                raise RuntimeError("workspace_id is required to configure models")
            row = await self.repository.create(
                ModelCreateDB(
                    workspace_id=self.workspace_id,
                    provider=provider,
                    model_id=model_id,
                    is_enabled=is_enabled,
                )
            )
        else:
            changed = row.is_enabled != is_enabled
            row.is_enabled = is_enabled
            # Disabling the workspace default silently returns the workspace
            # to "automatic" — the default must always be a usable model.
            if not is_enabled and row.is_default:
                row.is_default = False
                changed = True
            if not is_enabled and row.is_quick:
                row.is_quick = False
                changed = True
            if changed:
                self.db.add(row)
                await self.db.flush()
                await self.db.refresh(row)

        return _managed(entry, row)

    async def set_default(self, provider: str, model_id: str) -> ManagedModelResponse:
        """Flag one model as the workspace default. It must be available right
        now (whitelist ∧ provider key ∧ enabled) — ensure_available raises the
        precise reason otherwise."""
        return await self._set_role(provider, model_id, "is_default")

    async def set_quick(self, provider: str, model_id: str) -> ManagedModelResponse:
        """Flag one model as the workspace quick model — the one the runtime
        uses for its short intermediate calls (lazy tool-discovery routing).
        Same availability contract as `set_default`."""
        return await self._set_role(provider, model_id, "is_quick")

    async def _set_role(
        self, provider: str, model_id: str, flag: Literal["is_default", "is_quick"]
    ) -> ManagedModelResponse:
        resolved = await self.ensure_available(model_id)
        if resolved.provider != provider:
            raise NotFoundError("Model not found in the supported catalog")

        # Lock the target row and revalidate under the lock: concurrent admin
        # mutations could otherwise persist a disabled model in the role
        # (racing set_enabled) or trip the single-row unique index with a
        # raw 500 (racing another set).
        row = await self.repository.get_by_provider_and_model_id(
            provider, model_id, for_update=True
        )
        if row is None or not row.is_enabled:
            raise ModelUnavailableError(
                model_id, "it has been disabled by a workspace admin"
            )

        current = await self._role_row(flag, for_update=True)
        if current and (current.provider, current.model_id) != (provider, model_id):
            setattr(current, flag, False)
            self.db.add(current)
            # Flush the unset before the set so the partial unique index never
            # sees two flagged rows.
            await self.db.flush()

        if not getattr(row, flag):
            setattr(row, flag, True)
            self.db.add(row)
            await self.db.flush()
            await self.db.refresh(row)

        catalog = await self._effective_catalog()
        entry = next(
            (m for m in catalog if m.provider == provider and m.model_id == model_id),
            None,
        )
        return _managed(entry, row)

    async def _role_row(
        self, flag: Literal["is_default", "is_quick"], *, for_update: bool = False
    ) -> ModelDB | None:
        if flag == "is_default":
            return await self.repository.get_default(for_update=for_update)
        return await self.repository.get_quick(for_update=for_update)

    async def clear_default(self) -> None:
        """Back to automatic: consumers fall back to the first available model."""
        await self._clear_role("is_default")

    async def clear_quick(self) -> None:
        """Unset the quick model: the runtime falls back to the thread's model
        at its lowest reasoning effort."""
        await self._clear_role("is_quick")

    async def _clear_role(self, flag: Literal["is_default", "is_quick"]) -> None:
        row = await self._role_row(flag, for_update=True)
        if row is not None:
            setattr(row, flag, False)
            self.db.add(row)
            await self.db.flush()

    async def _unset_roles_where(self, predicate: Callable[[ModelDB], bool]) -> None:
        """Drop the default/quick flags from rows `predicate` rejects — the
        admin mutations that can make a flagged model unservable (provider
        key removed, Ollama model gone) call this so a role never points at
        a model the runtime cannot build."""
        flags: tuple[Literal["is_default", "is_quick"], ...] = (
            "is_default",
            "is_quick",
        )
        for flag in flags:
            row = await self._role_row(flag, for_update=True)
            if row is not None and predicate(row):
                setattr(row, flag, False)
                self.db.add(row)
                await self.db.flush()

    async def resolve_quick(
        self, credential_source: ModelCredentialSource | None = None
    ) -> ResolvedModel | None:
        """The quick model, resolved for `ChatModelFactory`, or None when
        unset or no longer available — callers fall back, never fail, since
        the quick model is an optimisation and not a dependency."""
        row = await self.repository.get_quick()
        if row is None:
            return None
        try:
            return await self.ensure_available(
                row.model_id, credential_source=credential_source
            )
        except ModelUnavailableError:
            logger.warning(
                "Quick model %s is flagged but unavailable; falling back",
                row.model_id,
            )
            return None

    async def get_default_model_id(
        self, available: list[SupportedModel] | None = None
    ) -> str | None:
        """The effective workspace default: the admin-flagged model while it is
        still available, else the first available model, else None. Every
        consumer that needs a model without the user picking one (Slack
        threads, picker preselection) resolves through here. Callers that
        already hold ``list_available()``'s result pass it in to skip a second
        resolution."""
        if available is None:
            available = await self.list_available()
        if not available:
            return None
        row = await self.repository.get_default()
        if row and any(
            m.provider == row.provider and m.model_id == row.model_id for m in available
        ):
            return row.model_id
        return available[0].model_id

    @staticmethod
    def _provider_type(provider: str) -> ModelProviderType:
        try:
            return ModelProviderType(provider)
        except ValueError as exc:
            raise NotFoundError("Model provider not found") from exc

    async def list_provider_configs(self) -> list[ModelProviderConfigResponse]:
        stored = await self.credential_repository.list_api_keys()
        fallback = provider_api_keys()
        base_urls = await self.credential_repository.list_base_urls()
        configs: list[ModelProviderConfigResponse] = []
        for provider_type in ModelProviderType:
            provider = provider_type.value
            if provider_type is ModelProviderType.ollama:
                base_url = base_urls.get(provider)
                configs.append(
                    ModelProviderConfigResponse(
                        name=provider_type,
                        is_configured=bool(base_url),
                        source=(
                            ProviderCredentialSource.database
                            if base_url
                            else ProviderCredentialSource.none
                        ),
                        configuration_type=ProviderConfigurationType.base_url,
                        base_url=base_url,
                    )
                )
                continue
            key = stored.get(provider) or fallback.get(provider)
            if provider in stored:
                source = ProviderCredentialSource.database
            elif key == GOOGLE_ADC_SENTINEL:
                source = ProviderCredentialSource.adc
            elif key:
                source = ProviderCredentialSource.environment
            else:
                source = ProviderCredentialSource.none
            configs.append(
                ModelProviderConfigResponse(
                    name=provider_type,
                    is_configured=bool(key),
                    supports_subscription=provider in SUBSCRIPTION_CAPABLE_PROVIDERS,
                    source=source,
                    last4=key[-4:]
                    if key and len(key) >= 10 and source != ProviderCredentialSource.adc
                    else None,
                    key_length=(
                        len(key)
                        if key and source != ProviderCredentialSource.adc
                        else None
                    ),
                )
            )
        return configs

    async def set_provider_api_key(
        self, provider: str, api_key: str
    ) -> ModelProviderConfigResponse:
        provider_type = self._provider_type(provider)
        if provider_type is ModelProviderType.ollama:
            raise DomainValidationError("Ollama is configured with a base URL")
        await self._require_api_keys_enabled()
        api_key = api_key.strip()
        if not api_key:
            raise DomainValidationError("API key cannot be empty")
        if provider_type is ModelProviderType.google and api_key == GOOGLE_ADC_SENTINEL:
            raise DomainValidationError("'adc' is reserved for Google ADC discovery")
        await self.credential_repository.set_api_key(provider_type.value, api_key)
        return ModelProviderConfigResponse(
            name=provider_type,
            is_configured=True,
            supports_subscription=provider_type.value in SUBSCRIPTION_CAPABLE_PROVIDERS,
            source=ProviderCredentialSource.database,
            last4=api_key[-4:] if len(api_key) >= 10 else None,
            key_length=len(api_key),
        )

    async def delete_provider_api_key(
        self, provider: str
    ) -> ModelProviderConfigResponse:
        provider_type = self._provider_type(provider)
        if provider_type is ModelProviderType.ollama:
            raise DomainValidationError("Ollama is configured with a base URL")
        await self.credential_repository.delete_api_key(provider_type.value)
        configs = await self.list_provider_configs()
        config = next(config for config in configs if config.name == provider_type)
        if not config.is_configured:
            await self._unset_roles_where(
                lambda row: row.provider == provider_type.value
            )
        return config

    async def connect_ollama(self, base_url: str) -> OllamaDiscoveryResponse:
        if self.workspace_id is None:
            raise RuntimeError("workspace_id is required to configure Ollama")
        await self._require_api_keys_enabled()
        normalized = await validate_ollama_url(base_url)
        discovered = await discover_ollama_models(normalized)
        await self.credential_repository.set_base_url(
            ModelProviderType.ollama.value, normalized
        )
        return await self._persist_ollama_discovery(normalized, discovered)

    async def refresh_ollama(self) -> OllamaDiscoveryResponse:
        await self._require_api_keys_enabled()
        base_url = await self.credential_repository.get_base_url(
            ModelProviderType.ollama.value
        )
        if not base_url:
            raise DomainValidationError("Configure the Ollama base URL first")
        discovered = await discover_ollama_models(base_url)
        return await self._persist_ollama_discovery(base_url, discovered)

    async def _persist_ollama_discovery(
        self, base_url: str, discovered: list[DiscoveredOllamaModel]
    ) -> OllamaDiscoveryResponse:
        provider = ModelProviderType.ollama.value
        await self.catalog_repository.mark_all_unavailable(provider)
        for model in discovered:
            await self.catalog_repository.upsert(
                provider=provider,
                **model.model_dump(),
            )
        usable_model_ids = {
            model.model_id for model in discovered if model.supports_tools
        }
        await self._unset_roles_where(
            lambda row: (
                row.provider == provider and row.model_id not in usable_model_ids
            )
        )
        config = ModelProviderConfigResponse(
            name=ModelProviderType.ollama,
            is_configured=True,
            source=ProviderCredentialSource.database,
            configuration_type=ProviderConfigurationType.base_url,
            base_url=base_url,
        )
        return OllamaDiscoveryResponse(
            config=config,
            discovered_count=len(discovered),
            available_count=sum(model.supports_tools for model in discovered),
        )

    async def disconnect_ollama(self) -> ModelProviderConfigResponse:
        provider = ModelProviderType.ollama.value
        await self.credential_repository.delete_provider_config(provider)
        await self.catalog_repository.delete_by_provider(provider)
        await self.repository.delete_by_provider(provider)
        return ModelProviderConfigResponse(
            name=ModelProviderType.ollama,
            is_configured=False,
            source=ProviderCredentialSource.none,
            configuration_type=ProviderConfigurationType.base_url,
        )

    @staticmethod
    async def sync() -> WhitelistSyncResponse:
        return WhitelistSyncResponse(**await sync_whitelist())


def get_model_service(
    db: AsyncSession = Depends(get_db),
    workspace_id: UUID = Depends(get_active_workspace_id),
    current_user: UserDB = Depends(get_current_user),
) -> ModelService:
    return ModelService(db, workspace_id, current_user.id)
