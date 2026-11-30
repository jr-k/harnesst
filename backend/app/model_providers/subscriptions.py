"""Personal provider subscriptions: sign-in, status, and token refresh.

A subscription belongs to one user and serves its provider's catalog models
for that user's runs only (see `ModelService`). Only ChatGPT exists today.
"""

import logging
from datetime import UTC, datetime
from uuid import UUID

import httpx
from fastapi import Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.database import AsyncSessionLocal, get_db
from app.exceptions import DomainValidationError, NotFoundError
from app.model_providers import chatgpt
from app.model_providers.chatgpt import ChatGPTAuthError, ChatGPTTokens, DeviceCode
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
)
from app.redis_client import get_redis
from app.service import BaseService
from app.users.models import UserDB
from app.utils.encryption import decrypt_value, encrypt_value


logger = logging.getLogger(__name__)


class ResolvedSubscription(BaseModel):
    """A personal subscription serving a run, with tokens fresh enough to
    start it (the chat model refreshes them itself as they near expiry)."""

    id: UUID
    provider: SubscriptionProviderType
    tokens: ChatGPTTokens


def _pending_key(provider: SubscriptionProviderType, user_id: UUID) -> str:
    return f"model-subscriptions:{provider.value}:device:{user_id}"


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


def tokens_of(row: ModelProviderSubscriptionDB) -> ChatGPTTokens:
    return ChatGPTTokens(
        access_token=decrypt_value(row.access_token_encrypted),
        refresh_token=decrypt_value(row.refresh_token_encrypted),
        expires_at=row.expires_at,
        account_id=row.account_id,
        plan_type=row.plan_type,
        email=row.email,
    )


def _store(row: ModelProviderSubscriptionDB, tokens: ChatGPTTokens) -> None:
    row.access_token_encrypted = encrypt_value(tokens.access_token)
    row.refresh_token_encrypted = encrypt_value(tokens.refresh_token)
    row.expires_at = tokens.expires_at
    row.account_id = tokens.account_id or row.account_id
    row.plan_type = tokens.plan_type or row.plan_type
    row.email = tokens.email or row.email


async def refresh_subscription(subscription_id: UUID) -> ChatGPTTokens:
    """Refresh one subscription's tokens under a row lock, in a session of its
    own: refresh tokens rotate, so two runs refreshing at once would revoke
    each other, and the lock must not outlive this exchange (a run's session
    lasts as long as the run).

    Raises ChatGPTAuthError when the grant is gone; the row is deleted so the
    user is shown as disconnected and asked to sign in again."""
    async with AsyncSessionLocal() as db:
        repository = ModelProviderSubscriptionRepository(db)
        row = await repository.lock(subscription_id)
        if row is None:
            raise ChatGPTAuthError("The ChatGPT subscription was disconnected")
        current = tokens_of(row)
        if datetime.now(UTC) < current.expires_at - chatgpt.REFRESH_SKEW:
            # Another process refreshed while this one waited for the lock.
            return current
        try:
            tokens = await chatgpt.refresh_tokens(current.refresh_token)
        except ChatGPTAuthError:
            logger.warning(
                "ChatGPT subscription %s was revoked; disconnecting it",
                subscription_id,
            )
            await repository.delete(row)
            await db.commit()
            raise
        _store(row, tokens)
        db.add(row)
        await db.commit()
        return tokens


async def fresh_tokens(row: ModelProviderSubscriptionDB) -> ChatGPTTokens | None:
    """The row's tokens, refreshed first when they are about to expire. None
    when the grant was revoked (the subscription is then disconnected) or
    OpenAI could not be reached to refresh it."""
    tokens = tokens_of(row)
    if datetime.now(UTC) < tokens.expires_at - chatgpt.REFRESH_SKEW:
        return tokens
    try:
        return await refresh_subscription(row.id)
    except ChatGPTAuthError:
        return None
    except httpx.HTTPError:
        logger.warning(
            "Could not refresh ChatGPT subscription %s", row.id, exc_info=True
        )
        return None


class ModelSubscriptionService(
    BaseService[ModelProviderSubscriptionDB, ModelProviderSubscriptionRepository]
):
    not_found_message = "Subscription not found"

    def __init__(self, db: AsyncSession, user_id: UUID):
        super().__init__(db, ModelProviderSubscriptionRepository(db))
        self.user_id = user_id

    async def list_subscriptions(self) -> list[ModelSubscriptionResponse]:
        rows = {
            row.provider: row
            for row in await self.repository.list_for_user(self.user_id)
        }
        return [
            _response(provider, rows.get(provider.value))
            for provider in SubscriptionProviderType
        ]

    async def start_login(self, provider: str) -> DeviceLoginResponse:
        provider_type = _provider_type(provider)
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
        row = await self._save(provider_type, tokens, model_ids)
        return DeviceLoginPollResponse(
            status="connected", subscription=_response(provider_type, row)
        )

    async def _save(
        self,
        provider: SubscriptionProviderType,
        tokens: ChatGPTTokens,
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
        await get_redis().delete(_pending_key(provider_type, self.user_id))
        await self.repository.delete_for_user(self.user_id, provider_type.value)
        return _response(provider_type, None)


def get_model_subscription_service(
    db: AsyncSession = Depends(get_db),
    current_user: UserDB = Depends(get_current_user),
) -> ModelSubscriptionService:
    return ModelSubscriptionService(db, current_user.id)
