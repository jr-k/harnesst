from fastapi import APIRouter, Depends

from app.auth.dependencies import require_admin
from app.model_providers.models import ModelProviderType
from app.model_providers.schemas import (
    DeviceLoginPollResponse,
    DeviceLoginResponse,
    ManagedModelResponse,
    ModelDefaultUpdate,
    ModelEnabledUpdate,
    ModelProviderAPIKeyUpdate,
    ModelProviderConfigResponse,
    ModelProviderResponse,
    ModelResponse,
    ModelSubscriptionResponse,
    OllamaConnectionUpdate,
    OllamaDiscoveryResponse,
    PKCECompleteRequest,
    PKCECompleteResponse,
    PKCELoginResponse,
    SubscriptionUsageResponse,
    WhitelistSyncResponse,
)
from app.model_providers.service import ModelService, get_model_service
from app.model_providers.subscriptions import (
    ModelSubscriptionService,
    get_model_subscription_service,
)
from app.users.models import UserDB


router = APIRouter(prefix="/model-providers", tags=["model-providers"])


@router.get("/subscriptions", response_model=list[ModelSubscriptionResponse])
async def list_model_subscriptions(
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> list[ModelSubscriptionResponse]:
    """The current user's personal subscriptions (connected or not)."""
    return await service.list_subscriptions()


@router.get("/subscriptions/{provider}/usage", response_model=SubscriptionUsageResponse)
async def get_model_subscription_usage(
    provider: str,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> SubscriptionUsageResponse:
    """The current user's quota windows on this subscription (5-hour, weekly…)."""
    return await service.get_usage(provider)


@router.post("/subscriptions/{provider}/device", response_model=DeviceLoginResponse)
async def start_model_subscription_login(
    provider: str,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> DeviceLoginResponse:
    """Start a device-code sign-in: the user enters the returned code at the
    verification URL, then the client polls `/device/poll`."""
    return await service.start_login(provider)


@router.post(
    "/subscriptions/{provider}/device/poll", response_model=DeviceLoginPollResponse
)
async def poll_model_subscription_login(
    provider: str,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> DeviceLoginPollResponse:
    return await service.poll_login(provider)


@router.post("/subscriptions/{provider}/pkce", response_model=PKCELoginResponse)
async def start_model_subscription_pkce(
    provider: str,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> PKCELoginResponse:
    """Start a PKCE sign-in (Claude): open the returned authorize_url, then
    complete with the code pasted from the callback page."""
    return await service.start_pkce_login(provider)


@router.post(
    "/subscriptions/{provider}/pkce/complete", response_model=PKCECompleteResponse
)
async def complete_model_subscription_pkce(
    provider: str,
    body: PKCECompleteRequest,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> PKCECompleteResponse:
    return await service.complete_pkce_login(provider, body.code, body.state)


@router.delete("/subscriptions/{provider}", response_model=ModelSubscriptionResponse)
async def disconnect_model_subscription(
    provider: str,
    service: ModelSubscriptionService = Depends(get_model_subscription_service),
) -> ModelSubscriptionResponse:
    return await service.disconnect(provider)


@router.get("/", response_model=list[ModelProviderResponse])
async def get_model_providers(
    service: ModelService = Depends(get_model_service),
) -> list[ModelProviderResponse]:
    """List all model providers with a configured API key."""
    return [
        ModelProviderResponse(name=config.name)
        for config in await service.list_provider_configs()
        if config.is_configured
    ]


@router.get("/manage", response_model=list[ModelProviderConfigResponse])
async def list_model_provider_configs(
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> list[ModelProviderConfigResponse]:
    return await service.list_provider_configs()


@router.put("/manage/ollama", response_model=OllamaDiscoveryResponse)
async def connect_ollama(
    update: OllamaConnectionUpdate,
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> OllamaDiscoveryResponse:
    """Validate an Ollama endpoint, store it, and discover its local models."""
    return await service.connect_ollama(update.base_url)


@router.post("/manage/ollama/discover", response_model=OllamaDiscoveryResponse)
async def refresh_ollama_models(
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> OllamaDiscoveryResponse:
    return await service.refresh_ollama()


@router.delete("/manage/ollama", response_model=ModelProviderConfigResponse)
async def disconnect_ollama(
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> ModelProviderConfigResponse:
    return await service.disconnect_ollama()


@router.put(
    "/manage/{provider}/api-key",
    response_model=ModelProviderConfigResponse,
)
async def set_model_provider_api_key(
    provider: str,
    update: ModelProviderAPIKeyUpdate,
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> ModelProviderConfigResponse:
    return await service.set_provider_api_key(provider, update.api_key)


@router.delete(
    "/manage/{provider}/api-key",
    response_model=ModelProviderConfigResponse,
)
async def delete_model_provider_api_key(
    provider: str,
    _: UserDB = Depends(require_admin),
    service: ModelService = Depends(get_model_service),
) -> ModelProviderConfigResponse:
    return await service.delete_provider_api_key(provider)


@router.get("/models", response_model=list[ModelResponse])
async def get_models(
    service: ModelService = Depends(get_model_service),
) -> list[ModelResponse]:
    """The model picker source: whitelist ∧ provider key ∧ admin-enabled.
    Exactly one row carries isDefault (the effective workspace default) —
    unless no model is available at all."""
    available = await service.list_available()
    default_model_id = await service.get_default_model_id(available)
    credential_sources = await service.credential_sources(available)
    return [
        ModelResponse(
            prices=m.prices,
            name=m.display_name,
            id=m.model_id,
            chef=m.chef,
            chefSlug=m.chef_slug,
            providers=[ModelProviderType(m.provider)],
            isDefault=m.model_id == default_model_id,
            multimodal=m.multimodal,
            contextWindow=m.context_window,
            reasoningEffortLevels=list(m.reasoning_effort_levels),
            reasoningEffortDefault=m.reasoning_effort_default,
            credentialSources=credential_sources.get(m.model_id, []),
        )
        for m in available
    ]


@router.get("/models/manage", response_model=list[ManagedModelResponse])
async def list_managed_models(
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> list[ManagedModelResponse]:
    """Admin Settings view: every offerable model with its enablement state."""
    return await service.list_manage()


@router.put("/models/default", response_model=ManagedModelResponse)
async def set_default_model(
    update: ModelDefaultUpdate,
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> ManagedModelResponse:
    """Flag one model as the workspace default (must be available). Pickers
    preselect it and Slack threads start on it."""
    return await service.set_default(update.provider, update.model_id)


@router.delete("/models/default", status_code=204)
async def clear_default_model(
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> None:
    """Unset the workspace default — back to automatic (first available)."""
    await service.clear_default()


@router.put("/models/quick", response_model=ManagedModelResponse)
async def set_quick_model(
    update: ModelDefaultUpdate,
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> ManagedModelResponse:
    """Flag one model as the workspace quick model (must be available): the
    runtime's short intermediate calls — lazy tool-discovery routing — run
    on it instead of the thread's model."""
    return await service.set_quick(update.provider, update.model_id)


@router.delete("/models/quick", status_code=204)
async def clear_quick_model(
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> None:
    """Unset the quick model — the thread's model at minimal effort is used."""
    await service.clear_quick()


@router.put("/models/{provider}/{model_id:path}", response_model=ManagedModelResponse)
async def set_model_enabled(
    provider: str,
    model_id: str,
    update: ModelEnabledUpdate,
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> ManagedModelResponse:
    return await service.set_enabled(provider, model_id, update.is_enabled)


@router.post("/whitelist/sync", response_model=WhitelistSyncResponse)
async def sync_model_whitelist(
    _: UserDB = Depends(require_admin),  # side-effect auth check
    service: ModelService = Depends(get_model_service),
) -> WhitelistSyncResponse:
    """Force-fetch the CDN whitelist now. Raises 400 (instead of silently
    falling back) when the fetch or validation fails — the admin pressed the
    button and needs to know."""
    return await service.sync()
