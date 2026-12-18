"""Personal provider subscriptions: sign-in, status, and token refresh.

A subscription belongs to one user and serves its provider's catalog models
for that user's runs only (see `ModelService`). Supported today: ChatGPT
(device-code) and Claude (PKCE).
"""

import json
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

import httpx
from fastapi import Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.database import AsyncSessionLocal, get_db
from app.exceptions import DomainValidationError, NotFoundError
from app.model_providers import chatgpt, claude
from app.model_providers.chatgpt import ChatGPTAuthError, ChatGPTTokens, DeviceCode
from app.model_providers.claude import ClaudeAuthError, ClaudeTokens
from app.model_providers.models import (
    SUBSCRIPTION_SERVED_PROVIDER,
    ModelProviderSubscriptionDB,
    SubscriptionProviderType,
)
from app.model_providers.repository import ModelProviderSubscriptionRepository
from app.model_providers.schemas import (
    DeviceLoginPollResponse,
    DeviceLoginResponse,
    ModelSubscriptionCreateDB,
    ModelSubscriptionResponse,
    PKCECompleteResponse,
    PKCELoginResponse,
    SubscriptionUsageResponse,
)
from app.redis_client import get_redis
from app.service import BaseService
from app.users.models import UserDB
from app.utils.encryption import decrypt_value, encrypt_value
from app.workspaces.service import WorkspaceService


logger = logging.getLogger(__name__)


class SubscriptionTokens(BaseModel):
    """Token bundle stored for every subscription provider."""

    access_token: str
    refresh_token: str
    expires_at: datetime
    account_id: str | None = None
    plan_type: str | None = None
    email: str | None = None


class ResolvedSubscription(BaseModel):
    """A personal subscription serving a run, with tokens fresh enough to
    start it (the chat model refreshes them itself as they near expiry)."""

    id: UUID
    provider: SubscriptionProviderType
    tokens: SubscriptionTokens


def _pending_key(provider: SubscriptionProviderType, user_id: UUID) -> str:
    return f"model-subscriptions:{provider.value}:device:{user_id}"


def _pkce_key(provider: SubscriptionProviderType, user_id: UUID) -> str:
    return f"model-subscriptions:{provider.value}:pkce:{user_id}"


def _usage_key(provider: SubscriptionProviderType, user_id: UUID) -> str:
    return f"model-subscriptions:{provider.value}:usage:{user_id}"


# Short enough that a finished run shows up, long enough that every open
# conversation tab does not poll the provider.
_USAGE_CACHE_SECONDS = 30


def _provider_type(provider: str) -> SubscriptionProviderType:
    try:
        return SubscriptionProviderType(provider)
    except ValueError as exc:
        raise NotFoundError("Subscription provider not found") from exc


def _response(
    provider: SubscriptionProviderType, row: ModelProviderSubscriptionDB | None
) -> ModelSubscriptionResponse:
    return ModelSubscriptionResponse(
        provider=provider,
        serves=SUBSCRIPTION_SERVED_PROVIDER[provider],
        is_connected=row is not None,
        email=row.email if row else None,
        plan_type=row.plan_type if row else None,
        model_ids=row.model_ids if row else None,
        connected_at=row.created_at if row else None,
    )


def tokens_of(row: ModelProviderSubscriptionDB) -> SubscriptionTokens:
    return SubscriptionTokens(
        access_token=decrypt_value(row.access_token_encrypted),
        refresh_token=decrypt_value(row.refresh_token_encrypted),
        expires_at=row.expires_at,
        account_id=row.account_id,
        plan_type=row.plan_type,
        email=row.email,
    )


def _store(row: ModelProviderSubscriptionDB, tokens: SubscriptionTokens) -> None:
    row.access_token_encrypted = encrypt_value(tokens.access_token)
    row.refresh_token_encrypted = encrypt_value(tokens.refresh_token)
    row.expires_at = tokens.expires_at
    row.account_id = tokens.account_id or row.account_id
    row.plan_type = tokens.plan_type or row.plan_type
    row.email = tokens.email or row.email


def _to_subscription_tokens(
    tokens: ChatGPTTokens | ClaudeTokens,
) -> SubscriptionTokens:
    return SubscriptionTokens(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_at=tokens.expires_at,
        account_id=tokens.account_id,
        plan_type=tokens.plan_type,
        email=tokens.email,
    )


def _refresh_skew(provider: str) -> timedelta:
    if provider == SubscriptionProviderType.claude.value:
        return claude.REFRESH_SKEW
    return chatgpt.REFRESH_SKEW


async def refresh_subscription(subscription_id: UUID) -> SubscriptionTokens:
    """Refresh one subscription's tokens under a row lock, in a session of its
    own: refresh tokens rotate, so two runs refreshing at once would revoke
    each other, and the lock must not outlive this exchange (a run's session
    lasts as long as the run).

    Raises ChatGPTAuthError or ClaudeAuthError when the grant is gone; the row
    is deleted so the user is shown as disconnected and asked to sign in again.
    """
    async with AsyncSessionLocal() as db:
        repository = ModelProviderSubscriptionRepository(db)
        row = await repository.lock(subscription_id)
        if row is None:
            raise ChatGPTAuthError("The subscription was disconnected")
        current = tokens_of(row)
        skew = _refresh_skew(row.provider)
        if datetime.now(UTC) < current.expires_at - skew:
            # Another process refreshed while this one waited for the lock.
            return current
        try:
            if row.provider == SubscriptionProviderType.claude.value:
                fresh = await claude.refresh_tokens(current.refresh_token)
            else:
                fresh = await chatgpt.refresh_tokens(current.refresh_token)
            tokens = _to_subscription_tokens(fresh)
        except ChatGPTAuthError, ClaudeAuthError:
            logger.warning(
                "Subscription %s (%s) was revoked; disconnecting it",
                subscription_id,
                row.provider,
            )
            await repository.delete(row)
            await db.commit()
            raise
        _store(row, tokens)
        db.add(row)
        await db.commit()
        return tokens


async def fresh_tokens(row: ModelProviderSubscriptionDB) -> SubscriptionTokens | None:
    """The row's tokens, refreshed first when they are about to expire. None
    when the grant was revoked (the subscription is then disconnected) or the
    provider could not be reached to refresh it."""
    tokens = tokens_of(row)
    skew = _refresh_skew(row.provider)
    if datetime.now(UTC) < tokens.expires_at - skew:
        return tokens
    try:
        return await refresh_subscription(row.id)
    except ChatGPTAuthError, ClaudeAuthError:
        return None
    except httpx.HTTPError:
        logger.warning(
            "Could not refresh subscription %s (%s)",
            row.id,
            row.provider,
            exc_info=True,
        )
        return None


class ModelSubscriptionService(
    BaseService[ModelProviderSubscriptionDB, ModelProviderSubscriptionRepository]
):
    not_found_message = "Subscription not found"

    def __init__(
        self, db: AsyncSession, user_id: UUID, workspace_id: UUID | None = None
    ):
        super().__init__(db, ModelProviderSubscriptionRepository(db))
        self.user_id = user_id
        self.workspace_id = workspace_id

    async def _require_enabled(self) -> None:
        """New sign-ins follow the user's access as an admin set it, else the
        active workspace's policy; existing subscriptions stay connected and
        are only ignored where it is off."""
        workspaces = WorkspaceService(self.db)
        override = await workspaces.get_user_model_access(self.user_id)
        if override is not None:
            if not override.subscriptions:
                raise DomainValidationError(
                    "Subscriptions are not allowed for your account"
                )
            return
        if self.workspace_id is None:
            return
        _, enabled = await workspaces.get_model_access(self.workspace_id)
        if not enabled:
            raise DomainValidationError(
                "Subscriptions are turned off for this workspace"
            )

    async def list_subscriptions(self) -> list[ModelSubscriptionResponse]:
        rows = {
            row.provider: row
            for row in await self.repository.list_for_user(self.user_id)
        }
        return [
            _response(provider, rows.get(provider.value))
            for provider in SubscriptionProviderType
        ]

    async def get_usage(self, provider: str) -> SubscriptionUsageResponse:
        """The plan's quota windows as the provider reports them. A provider
        that cannot be reached yields `available=False`, never an error: the
        quota is informative and must not break the conversation view."""
        provider_type = _provider_type(provider)
        key = _usage_key(provider_type, self.user_id)
        cached = await get_redis().get(key)
        if cached is not None:
            return SubscriptionUsageResponse.model_validate_json(cached)
        row = await self.repository.get_for_user(self.user_id, provider_type.value)
        if row is None:
            raise NotFoundError("Subscription not connected")
        unavailable = SubscriptionUsageResponse(
            provider=provider_type, plan_type=row.plan_type, available=False
        )
        tokens = await fresh_tokens(row)
        if tokens is None:
            return unavailable
        if provider_type is SubscriptionProviderType.claude:
            usage = await claude.fetch_usage(tokens.access_token, tokens.plan_type)
        else:
            usage = await chatgpt.fetch_usage(tokens.access_token, tokens.account_id)
        if usage is None:
            return unavailable
        if usage.plan_type is None:
            usage.plan_type = tokens.plan_type
        await get_redis().set(key, usage.model_dump_json(), ex=_USAGE_CACHE_SECONDS)
        return usage

    async def start_login(self, provider: str) -> DeviceLoginResponse:
        provider_type = _provider_type(provider)
        if provider_type is not SubscriptionProviderType.chatgpt:
            raise DomainValidationError(
                f"Provider {provider} does not use device-code login."
            )
        await self._require_enabled()
        code = await chatgpt.request_device_code()
        ttl = max(int((code.expires_at - datetime.now(UTC)).total_seconds()), 60)
        await get_redis().set(
            _pending_key(provider_type, self.user_id),
            code.model_dump_json(),
            ex=ttl,
        )
        return DeviceLoginResponse(
            user_code=code.user_code,
            verification_url=chatgpt.VERIFICATION_URL,
            interval=code.interval,
            expires_at=code.expires_at,
        )

    async def poll_login(self, provider: str) -> DeviceLoginPollResponse:
        provider_type = _provider_type(provider)
        if provider_type is not SubscriptionProviderType.chatgpt:
            raise DomainValidationError(
                f"Provider {provider} does not use device-code login."
            )
        key = _pending_key(provider_type, self.user_id)
        raw = await get_redis().get(key)
        if raw is None:
            return DeviceLoginPollResponse(status="expired")
        code = DeviceCode.model_validate_json(raw)
        if datetime.now(UTC) >= code.expires_at:
            await get_redis().delete(key)
            return DeviceLoginPollResponse(status="expired")
        tokens = await chatgpt.poll_device_code(code)
        if tokens is None:
            return DeviceLoginPollResponse(status="pending")
        # The authorization code is single-use: drop the pending sign-in
        # before anything else can fail and invite a retry with it.
        await get_redis().delete(key)
        if tokens.account_id is None:
            raise DomainValidationError(
                "This OpenAI account has no ChatGPT workspace attached."
            )
        model_ids = await chatgpt.list_codex_models(
            tokens.access_token, tokens.account_id
        )
        row = await self._save(
            provider_type, _to_subscription_tokens(tokens), model_ids
        )
        return DeviceLoginPollResponse(
            status="connected", subscription=_response(provider_type, row)
        )

    async def start_pkce_login(self, provider: str) -> PKCELoginResponse:
        provider_type = _provider_type(provider)
        if provider_type is not SubscriptionProviderType.claude:
            raise DomainValidationError(f"Provider {provider} does not use PKCE login.")
        await self._require_enabled()
        challenge = claude.start_pkce_login()
        ttl = max(int((challenge.expires_at - datetime.now(UTC)).total_seconds()), 60)
        pending = {
            "code_verifier": challenge.code_verifier,
            "state": challenge.state,
            "expires_at": challenge.expires_at.isoformat(),
        }
        await get_redis().set(
            _pkce_key(provider_type, self.user_id),
            json.dumps(pending),
            ex=ttl,
        )
        return PKCELoginResponse(
            authorize_url=challenge.authorize_url,
            expires_at=challenge.expires_at,
        )

    async def complete_pkce_login(
        self, provider: str, code: str, state: str | None
    ) -> PKCECompleteResponse:
        provider_type = _provider_type(provider)
        if provider_type is not SubscriptionProviderType.claude:
            raise DomainValidationError(f"Provider {provider} does not use PKCE login.")
        key = _pkce_key(provider_type, self.user_id)
        raw = await get_redis().get(key)
        if raw is None:
            raise DomainValidationError(
                "Sign-in expired or was never started. Start again."
            )
        pending = json.loads(raw)
        expires_at = datetime.fromisoformat(pending["expires_at"])
        if datetime.now(UTC) >= expires_at:
            await get_redis().delete(key)
            raise DomainValidationError("Sign-in expired. Start again.")

        tokens = await claude.exchange_code(
            code=code,
            state=state or "",
            expected_state=pending["state"],
            code_verifier=pending["code_verifier"],
        )
        await get_redis().delete(key)
        model_ids = await claude.list_subscription_models(tokens.access_token)
        row = await self._save(
            provider_type, _to_subscription_tokens(tokens), model_ids
        )
        return PKCECompleteResponse(
            status="connected", subscription=_response(provider_type, row)
        )

    async def _save(
        self,
        provider: SubscriptionProviderType,
        tokens: SubscriptionTokens,
        model_ids: list[str] | None,
    ) -> ModelProviderSubscriptionDB:
        row = await self.repository.get_for_user(
            self.user_id, provider.value, for_update=True
        )
        if row is None:
            return await self.repository.create(
                ModelSubscriptionCreateDB(
                    user_id=self.user_id,
                    provider=provider.value,
                    access_token_encrypted=encrypt_value(tokens.access_token),
                    refresh_token_encrypted=encrypt_value(tokens.refresh_token),
                    expires_at=tokens.expires_at,
                    account_id=tokens.account_id,
                    plan_type=tokens.plan_type,
                    email=tokens.email,
                    model_ids=model_ids,
                )
            )
        _store(row, tokens)
        row.model_ids = model_ids
        self.db.add(row)
        await self.db.flush()
        await self.db.refresh(row)
        return row

    async def disconnect(self, provider: str) -> ModelSubscriptionResponse:
        provider_type = _provider_type(provider)
        await get_redis().delete(
            _pending_key(provider_type, self.user_id),
            _pkce_key(provider_type, self.user_id),
        )
        await self.repository.delete_for_user(self.user_id, provider_type.value)
        return _response(provider_type, None)


def get_model_subscription_service(
    db: AsyncSession = Depends(get_db),
    current_user: UserDB = Depends(get_current_user),
) -> ModelSubscriptionService:
    return ModelSubscriptionService(
        db, current_user.id, current_user.active_workspace_id
    )
