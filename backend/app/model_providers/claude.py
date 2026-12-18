"""Claude (Anthropic) subscription access: PKCE sign-in, tokens, models.

A user signs in with their Claude Pro / Max / Team / Enterprise account through
Claude Code's public OAuth client (authorization-code + PKCE). The server
returns an authorize URL; the user approves in the browser, copies the
`code#state` value shown on the callback page, and pastes it back. Tokens are
then used as Bearer credentials against api.anthropic.com (OAuth beta).

Pure HTTP helpers: no database, no service. Persistence and refresh locking
live in `subscriptions.py`.
"""

from __future__ import annotations

import base64
import hashlib
import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx
from pydantic import BaseModel

from app.exceptions import DomainValidationError
from app.model_providers.models import SubscriptionProviderType
from app.model_providers.schemas import (
    SubscriptionQuotaWindow,
    SubscriptionUsageResponse,
)


logger = logging.getLogger(__name__)

# Claude Code's public OAuth client. The authorize request has to match the
# current CLI shape: `code=true`, a 43-character state, and the six scopes.
# A shorter state is rejected as "Invalid request format".
CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e"
AUTH_URL = "https://claude.ai/oauth/authorize"
# Current host first. Tokens issued before the platform move still refresh
# against the console host.
TOKEN_URLS = (
    "https://platform.claude.com/v1/oauth/token",
    "https://console.anthropic.com/v1/oauth/token",
)
# Callback page that displays `code#state` for the manual paste flow.
REDIRECT_URI = "https://platform.claude.com/oauth/code/callback"
# The endpoint behind Claude Code's /usage view.
USAGE_URL = "https://api.anthropic.com/api/oauth/usage"
# Usage windows in the order the plan shows them; missing ones are skipped.
# A window with a model family only throttles that family's models.
_USAGE_WINDOWS = (
    ("five_hour", "5-hour limit", None),
    ("seven_day", "Weekly limit", None),
    ("seven_day_opus", "Weekly Opus limit", "opus"),
    ("seven_day_sonnet", "Weekly Sonnet limit", "sonnet"),
)
SCOPES = (
    "org:create_api_key user:profile user:inference "
    "user:sessions:claude_code user:mcp_servers user:file_upload"
)
# First system block the Messages API expects on a subscription bearer token.
CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."
CLI_USER_AGENT = "claude-cli/2.1.333 (external, cli)"
_TIMEOUT = httpx.Timeout(30.0)
REFRESH_SKEW = timedelta(minutes=10)
_PERMANENT_REFRESH_ERRORS = frozenset(
    {
        "invalid_grant",
        "invalid_token",
        "expired_token",
        "revoked",
    }
)


class ClaudeAuthError(Exception):
    """The stored grant is no longer valid: the user must sign in again."""


class ClaudePKCEChallenge(BaseModel):
    """Values the frontend needs to open the authorize URL and later complete."""

    authorize_url: str
    code_verifier: str
    state: str
    expires_at: datetime


class ClaudeTokens(BaseModel):
    access_token: str
    refresh_token: str
    expires_at: datetime
    account_id: str | None = None
    plan_type: str | None = None
    email: str | None = None


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _pkce_pair() -> tuple[str, str]:
    verifier = _b64url(secrets.token_bytes(32))
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    return verifier, challenge


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    error = body.get("error")
    if isinstance(error, dict):
        code = error.get("code") or error.get("type")
        return code if isinstance(code, str) else None
    return error if isinstance(error, str) else None


def _expires_at(payload: dict[str, Any]) -> datetime:
    expires_in = payload.get("expires_in")
    if isinstance(expires_in, (int, float)) and expires_in > 0:
        return datetime.now(UTC) + timedelta(seconds=int(expires_in))
    return datetime.now(UTC) + timedelta(hours=8)


def _tokens_from_response(
    payload: dict[str, Any], *, previous_refresh_token: str | None = None
) -> ClaudeTokens:
    access_token = payload.get("access_token")
    refresh_token = payload.get("refresh_token") or previous_refresh_token
    if not isinstance(access_token, str) or not isinstance(refresh_token, str):
        raise ClaudeAuthError("Anthropic returned an incomplete token response")

    account_id = payload.get("account_id") or payload.get("organization_id")
    plan_type = payload.get("subscription_type") or payload.get("plan_type")
    email = payload.get("email")
    if isinstance(payload.get("user"), dict):
        user = payload["user"]
        email = email or user.get("email")
        account_id = account_id or user.get("id") or user.get("account_id")

    return ClaudeTokens(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=_expires_at(payload),
        account_id=account_id if isinstance(account_id, str) else None,
        plan_type=plan_type if isinstance(plan_type, str) else None,
        email=email if isinstance(email, str) else None,
    )


def start_pkce_login() -> ClaudePKCEChallenge:
    """Build the authorize URL and return verifier/state for the later exchange."""
    verifier, challenge = _pkce_pair()
    # 32 bytes → 43-character base64url, the length the authorize endpoint accepts.
    state = _b64url(secrets.token_bytes(32))
    params = {
        "code": "true",
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPES,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "state": state,
    }
    return ClaudePKCEChallenge(
        authorize_url=f"{AUTH_URL}?{urlencode(params)}",
        code_verifier=verifier,
        state=state,
        expires_at=datetime.now(UTC) + timedelta(minutes=15),
    )


async def exchange_code(
    *,
    code: str,
    state: str,
    expected_state: str,
    code_verifier: str,
) -> ClaudeTokens:
    """Exchange the pasted code (optionally `code#state`) for tokens."""
    raw_code = code.strip()
    raw_state = state.strip() if state else ""

    if "#" in raw_code:
        parts = raw_code.split("#", 1)
        raw_code = parts[0].strip()
        if not raw_state and len(parts) > 1:
            raw_state = parts[1].strip()

    if raw_state != expected_state:
        raise DomainValidationError("OAuth state mismatch. Start the sign-in again.")

    try:
        payload = await _post_token(
            {
                "grant_type": "authorization_code",
                "code": raw_code,
                "state": raw_state,
                "redirect_uri": REDIRECT_URI,
                "client_id": CLIENT_ID,
                "code_verifier": code_verifier,
            }
        )
    except httpx.HTTPStatusError as exc:
        logger.warning("Claude token exchange failed: %s", exc)
        raise DomainValidationError(
            "Anthropic rejected the sign-in. Start again."
        ) from exc
    except httpx.HTTPError as exc:
        raise DomainValidationError(
            "Could not reach Anthropic to finish sign-in"
        ) from exc
    except ClaudeAuthError as exc:
        logger.warning("Claude token exchange failed: %s", exc)
        raise DomainValidationError(
            "Anthropic rejected the sign-in. Start again."
        ) from exc

    try:
        return _tokens_from_response(payload)
    except ClaudeAuthError as exc:
        raise DomainValidationError(str(exc)) from exc


async def refresh_tokens(refresh_token: str) -> ClaudeTokens:
    """Trade a refresh token for a new bundle. Raises ClaudeAuthError when
    the grant is revoked or expired."""
    payload = await _post_token(
        {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": CLIENT_ID,
        }
    )
    return _tokens_from_response(payload, previous_refresh_token=refresh_token)


def _token_headers() -> dict[str, str]:
    return {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": CLI_USER_AGENT,
        "anthropic-beta": "oauth-2025-04-20",
    }


async def _post_token(body: dict[str, str]) -> dict[str, Any]:
    """POST the token body as JSON. A form body is rejected as an invalid
    request. The platform host is current; the console host is the fallback.

    A revoked grant raises ClaudeAuthError. Any other HTTP failure raises
    HTTPStatusError so a refresh keeps the stored subscription."""
    last_response: httpx.Response | None = None
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        for url in TOKEN_URLS:
            try:
                response = await client.post(url, json=body, headers=_token_headers())
            except httpx.HTTPError:
                logger.warning("Could not reach %s", url, exc_info=True)
                continue
            if response.status_code < 400:
                payload = response.json()
                if isinstance(payload, dict):
                    return payload
                raise ClaudeAuthError("Anthropic returned an incomplete token response")
            code = _error_code(response)
            logger.warning(
                "Claude token request to %s failed: %s %s",
                url,
                response.status_code,
                response.text[:300],
            )
            if code in _PERMANENT_REFRESH_ERRORS:
                raise ClaudeAuthError(
                    f"Claude token request rejected ({code or response.status_code})"
                )
            last_response = response
    if last_response is not None:
        last_response.raise_for_status()
    raise httpx.HTTPError("Could not reach Anthropic")


def anthropic_oauth_headers(access_token: str) -> dict[str, str]:
    """Headers that make api.anthropic.com accept a subscription OAuth token."""
    return {
        "Authorization": f"Bearer {access_token}",
        "anthropic-version": "2023-06-01",
        "anthropic-beta": (
            "claude-code-20250219,oauth-2025-04-20,"
            "fine-grained-tool-streaming-2025-05-14,"
            "interleaved-thinking-2025-05-14"
        ),
        "User-Agent": CLI_USER_AGENT,
        "x-app": "cli",
        "anthropic-dangerous-direct-browser-access": "true",
    }


async def list_subscription_models(_access_token: str) -> list[str] | None:
    """Best-effort model list for this subscription, or None if unavailable."""
    return None


def _resets_at(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


async def fetch_usage(
    access_token: str, plan_type: str | None
) -> SubscriptionUsageResponse | None:
    """The plan's usage windows, or None when Anthropic did not answer."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(
                USAGE_URL,
                headers={
                    **_token_headers(),
                    "Authorization": f"Bearer {access_token}",
                },
            )
        response.raise_for_status()
        body = response.json()
    except httpx.HTTPError, ValueError:
        logger.warning("Could not read Claude subscription usage", exc_info=True)
        return None
    if not isinstance(body, dict):
        return None
    windows: list[SubscriptionQuotaWindow] = []
    for key, label, model_family in _USAGE_WINDOWS:
        window = body.get(key)
        if not isinstance(window, dict):
            continue
        used = window.get("utilization")
        if not isinstance(used, int | float):
            continue
        windows.append(
            SubscriptionQuotaWindow(
                label=label,
                used_percent=float(used),
                resets_at=_resets_at(window.get("resets_at")),
                model_family=model_family,
            )
        )
    extra = body.get("extra_usage")
    extra_used = extra.get("utilization") if isinstance(extra, dict) else None
    extra_usage = (
        isinstance(extra, dict)
        and extra.get("is_enabled") is True
        and not (isinstance(extra_used, int | float) and extra_used >= 100)
    )
    return SubscriptionUsageResponse(
        provider=SubscriptionProviderType.claude,
        plan_type=plan_type,
        available=True,
        limit_reached=not extra_usage
        and any(
            window.used_percent >= 100 and window.model_family is None
            for window in windows
        ),
        extra_usage=extra_usage,
        windows=windows,
    )
