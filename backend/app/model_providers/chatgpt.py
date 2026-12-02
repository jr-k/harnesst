"""ChatGPT subscription access: device-code sign-in, tokens, Codex models.

A user signs in with their ChatGPT account (Plus, Pro, Business, Enterprise,
Edu) through OpenAI's device-code flow, the one the Codex CLI uses for
headless machines: the server asks for a user code, the user enters it on
auth.openai.com, and the server polls until it receives an authorization
code to exchange for tokens. Requests are then served by the ChatGPT Codex
backend through langchain's `_ChatOpenAICodex`.

Pure HTTP helpers: no database, no service. Persistence and refresh locking
live in `subscriptions.py`.
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from langchain_openai.chat_models.codex import CHATGPT_CODEX_BASE_URL
from langchain_openai.chatgpt_oauth import _ChatGPTToken, decode_jwt_claims
from pydantic import BaseModel

from app.exceptions import DomainValidationError
from app.model_providers.models import SubscriptionProviderType
from app.model_providers.schemas import (
    SubscriptionQuotaWindow,
    SubscriptionUsageResponse,
)
from app.model_providers.settings import model_provider_settings


logger = logging.getLogger(__name__)

ISSUER = "https://auth.openai.com"
DEVICE_USER_CODE_URL = f"{ISSUER}/api/accounts/deviceauth/usercode"
DEVICE_TOKEN_URL = f"{ISSUER}/api/accounts/deviceauth/token"
DEVICE_REDIRECT_URI = f"{ISSUER}/deviceauth/callback"
VERIFICATION_URL = f"{ISSUER}/codex/device"
TOKEN_URL = f"{ISSUER}/oauth/token"
# The endpoint behind the Codex CLI's /status rate-limit view.
USAGE_URL = CHATGPT_CODEX_BASE_URL.removesuffix("/codex") + "/wham/usage"
_AUTH_CLAIMS = "https://api.openai.com/auth"
_TIMEOUT = httpx.Timeout(30.0)
# Refreshed this long before expiry, so a run never starts on a token that
# lapses mid-turn.
REFRESH_SKEW = timedelta(minutes=10)
_PERMANENT_REFRESH_ERRORS = frozenset(
    {
        "invalid_grant",
        "refresh_token_expired",
        "refresh_token_reused",
        "refresh_token_invalidated",
    }
)


class ChatGPTAuthError(Exception):
    """The stored grant is no longer valid: the user must sign in again."""


class DeviceCode(BaseModel):
    device_auth_id: str
    user_code: str
    interval: int
    expires_at: datetime


class ChatGPTTokens(BaseModel):
    access_token: str
    refresh_token: str
    expires_at: datetime
    account_id: str | None = None
    plan_type: str | None = None
    email: str | None = None


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    error = body.get("error")
    if isinstance(error, dict):
        code = error.get("code")
        return code if isinstance(code, str) else None
    return error if isinstance(error, str) else None


def _expires_at(payload: dict[str, Any], access_token: str) -> datetime:
    expires_in = payload.get("expires_in")
    if isinstance(expires_in, int | float) and expires_in > 0:
        return datetime.now(UTC) + timedelta(seconds=expires_in)
    exp = decode_jwt_claims(access_token).get("exp")
    if isinstance(exp, int | float):
        return datetime.fromtimestamp(exp, tz=UTC)
    return datetime.now(UTC) + timedelta(hours=1)


def _tokens_from_response(
    payload: dict[str, Any], *, previous_refresh_token: str | None = None
) -> ChatGPTTokens:
    access_token = payload.get("access_token")
    refresh_token = payload.get("refresh_token") or previous_refresh_token
    if not isinstance(access_token, str) or not isinstance(refresh_token, str):
        raise ChatGPTAuthError("OpenAI returned an incomplete token response")
    id_claims = decode_jwt_claims(payload.get("id_token") or "")
    access_claims = decode_jwt_claims(access_token)
    auth = id_claims.get(_AUTH_CLAIMS) or access_claims.get(_AUTH_CLAIMS) or {}
    if not isinstance(auth, dict):
        auth = {}
    email = id_claims.get("email")
    return ChatGPTTokens(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=_expires_at(payload, access_token),
        account_id=auth.get("chatgpt_account_id"),
        plan_type=auth.get("chatgpt_plan_type"),
        email=email if isinstance(email, str) else None,
    )


async def request_device_code() -> DeviceCode:
    """Start a device-code sign-in; the user enters `user_code` at
    `VERIFICATION_URL`."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.post(
                DEVICE_USER_CODE_URL,
                json={"client_id": model_provider_settings.chatgpt_oauth_client_id},
            )
    except httpx.HTTPError as exc:
        raise DomainValidationError("Could not reach OpenAI to start sign-in") from exc
    if response.status_code >= 400:
        logger.warning(
            "ChatGPT device code request failed: %s %s",
            response.status_code,
            response.text[:300],
        )
        raise DomainValidationError(
            "OpenAI refused to start the sign-in. Device code sign-in may be "
            "disabled for this ChatGPT workspace."
        )
    body = response.json()
    try:
        interval = int(body.get("interval") or 5)
    except TypeError, ValueError:
        interval = 5
    expires_at = body.get("expires_at")
    return DeviceCode(
        device_auth_id=body["device_auth_id"],
        user_code=body.get("user_code") or body["usercode"],
        interval=max(interval, 1),
        expires_at=(
            datetime.fromisoformat(expires_at)
            if isinstance(expires_at, str)
            else datetime.now(UTC) + timedelta(minutes=15)
        ),
    )


async def poll_device_code(code: DeviceCode) -> ChatGPTTokens | None:
    """One poll of a pending sign-in: the tokens once the user approved,
    None while they have not."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.post(
                DEVICE_TOKEN_URL,
                json={
                    "device_auth_id": code.device_auth_id,
                    "user_code": code.user_code,
                },
            )
            if response.status_code in (403, 404):
                return None
            if response.status_code >= 400:
                logger.warning(
                    "ChatGPT device code poll failed: %s %s",
                    response.status_code,
                    response.text[:300],
                )
                raise DomainValidationError("OpenAI rejected the sign-in. Start again.")
            grant = response.json()
            exchange = await client.post(
                TOKEN_URL,
                data={
                    "grant_type": "authorization_code",
                    "code": grant["authorization_code"],
                    "redirect_uri": DEVICE_REDIRECT_URI,
                    "client_id": model_provider_settings.chatgpt_oauth_client_id,
                    "code_verifier": grant["code_verifier"],
                },
            )
    except httpx.HTTPError as exc:
        raise DomainValidationError("Could not reach OpenAI to finish sign-in") from exc
    if exchange.status_code >= 400:
        logger.warning(
            "ChatGPT token exchange failed: %s %s",
            exchange.status_code,
            exchange.text[:300],
        )
        raise DomainValidationError("OpenAI rejected the sign-in. Start again.")
    try:
        return _tokens_from_response(exchange.json())
    except ChatGPTAuthError as exc:
        raise DomainValidationError(str(exc)) from exc


async def refresh_tokens(refresh_token: str) -> ChatGPTTokens:
    """Trade a refresh token for a new bundle. Raises ChatGPTAuthError when
    the grant is revoked or expired; transport errors propagate as httpx's."""
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        response = await client.post(
            TOKEN_URL,
            json={
                "client_id": model_provider_settings.chatgpt_oauth_client_id,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "scope": "openid profile email",
            },
        )
    if response.status_code >= 400:
        code = _error_code(response)
        if response.status_code == 401 or code in _PERMANENT_REFRESH_ERRORS:
            raise ChatGPTAuthError(
                f"ChatGPT refresh rejected ({code or response.status_code})"
            )
        response.raise_for_status()
    return _tokens_from_response(response.json(), previous_refresh_token=refresh_token)


def codex_headers(account_id: str | None) -> dict[str, str]:
    headers = {"originator": model_provider_settings.chatgpt_originator}
    if account_id:
        headers["ChatGPT-Account-Id"] = account_id
    return headers


async def list_codex_models(
    access_token: str, account_id: str | None
) -> list[str] | None:
    """The model ids this subscription may use, or None when the listing is
    unavailable (the caller then attempts every OpenAI catalog model)."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(
                f"{CHATGPT_CODEX_BASE_URL}/models",
                params={
                    "client_version": model_provider_settings.chatgpt_codex_client_version
                },
                headers={
                    "Authorization": f"Bearer {access_token}",
                    **codex_headers(account_id),
                },
            )
        response.raise_for_status()
        body = response.json()
    except httpx.HTTPError, ValueError:
        logger.warning("Could not list ChatGPT subscription models", exc_info=True)
        return None
    entries = (
        (body.get("models") or body.get("data")) if isinstance(body, dict) else body
    )
    if not isinstance(entries, list):
        return None
    ids = [
        entry.get("slug") or entry.get("id")
        for entry in entries
        if isinstance(entry, dict)
    ]
    return sorted({model_id for model_id in ids if isinstance(model_id, str)}) or None


def _window_label(seconds: object) -> str:
    if not isinstance(seconds, int | float) or seconds <= 0:
        return "Usage limit"
    hours = round(seconds / 3600)
    if hours == 24 * 7:
        return "Weekly limit"
    if hours == 24:
        return "Daily limit"
    if hours >= 1:
        return f"{hours}-hour limit"
    return f"{max(round(seconds / 60), 1)}-minute limit"


def _quota_window(payload: object) -> SubscriptionQuotaWindow | None:
    if not isinstance(payload, dict):
        return None
    used = payload.get("used_percent")
    if not isinstance(used, int | float):
        return None
    reset_at = payload.get("reset_at")
    return SubscriptionQuotaWindow(
        label=_window_label(payload.get("limit_window_seconds")),
        used_percent=float(used),
        resets_at=(
            datetime.fromtimestamp(reset_at, tz=UTC)
            if isinstance(reset_at, int | float) and reset_at > 0
            else None
        ),
    )


async def fetch_usage(
    access_token: str, account_id: str | None
) -> SubscriptionUsageResponse | None:
    """The plan's rate-limit windows, or None when ChatGPT did not answer."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(
                USAGE_URL,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    **codex_headers(account_id),
                },
            )
        response.raise_for_status()
        body = response.json()
    except httpx.HTTPError, ValueError:
        logger.warning("Could not read ChatGPT subscription usage", exc_info=True)
        return None
    if not isinstance(body, dict):
        return None
    rate_limit = body.get("rate_limit")
    if not isinstance(rate_limit, dict):
        rate_limit = {}
    windows = [
        window
        for window in (
            _quota_window(rate_limit.get("primary_window")),
            _quota_window(rate_limit.get("secondary_window")),
        )
        if window is not None
    ]
    plan_type = body.get("plan_type")
    return SubscriptionUsageResponse(
        provider=SubscriptionProviderType.chatgpt,
        plan_type=plan_type if isinstance(plan_type, str) else None,
        available=True,
        limit_reached=rate_limit.get("limit_reached") is True,
        windows=windows,
    )


class SubscriptionTokenProvider:
    """`_ChatGPTOAuthTokenProvider` for `_ChatOpenAICodex`, over a token the
    caller already resolved. The async path refreshes it through `refresh`
    (which persists and locks); the sync path, which the OpenAI SDK calls
    from a worker thread, only reads the current value."""

    def __init__(
        self,
        tokens: ChatGPTTokens,
        refresh: Callable[[], Awaitable[ChatGPTTokens]],
    ) -> None:
        self._tokens = tokens
        self._refresh = refresh

    def _token(self) -> _ChatGPTToken:
        return _ChatGPTToken(
            access_token=self._tokens.access_token,
            refresh_token=self._tokens.refresh_token,
            expires_at=self._tokens.expires_at,
            account_id=self._tokens.account_id,
            plan_type=self._tokens.plan_type,
        )

    def get_token(self) -> _ChatGPTToken:
        return self._token()

    async def aget_token(self) -> _ChatGPTToken:
        if datetime.now(UTC) >= self._tokens.expires_at - REFRESH_SKEW:
            self._tokens = await self._refresh()
        return self._token()

    def get_access_token(self) -> str:
        return self._tokens.access_token

    async def aget_access_token(self) -> str:
        return (await self.aget_token()).access_token
