"""Generic OpenID Connect helpers (Authentik, Zitadel, Keycloak, Okta, Entra ID…).

Pure functions: discovery validation at configuration time and claim
normalization at sign-in time. Nothing here touches the database.
"""

from typing import Any
from urllib.parse import urlsplit

import httpx

from app.exceptions import DomainValidationError


DEFAULT_OIDC_SCOPES = "openid email profile"
DISCOVERY_SUFFIX = "/.well-known/openid-configuration"
REQUIRED_METADATA = ("authorization_endpoint", "token_endpoint", "jwks_uri")


def discovery_url(issuer: str) -> str:
    return issuer.rstrip("/") + DISCOVERY_SUFFIX


def normalize_scopes(value: str) -> str | None:
    scopes = value.split()
    if not scopes:
        return None
    if "openid" not in scopes:
        raise DomainValidationError("OpenID Connect scopes must include openid")
    return " ".join(dict.fromkeys(scopes))


async def resolve_issuer(value: str) -> str:
    """Validate an issuer (or its discovery URL) and return the canonical issuer.

    The canonical value is the ``issuer`` the provider publishes, trailing
    slash included: Authlib compares it verbatim with the ID token's ``iss``.
    """
    candidate = value.strip()
    if candidate.endswith(DISCOVERY_SUFFIX):
        candidate = candidate[: -len(DISCOVERY_SUFFIX)]
    parsed = urlsplit(candidate)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise DomainValidationError("The issuer must be an http(s) URL")
    url = discovery_url(candidate)
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
            response = await client.get(url, headers={"Accept": "application/json"})
            response.raise_for_status()
            metadata = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise DomainValidationError(
            f"Could not read the OpenID configuration at {url}"
        ) from exc
    if not isinstance(metadata, dict):
        raise DomainValidationError(f"Invalid OpenID configuration at {url}")
    issuer = metadata.get("issuer")
    if not isinstance(issuer, str) or any(
        not isinstance(metadata.get(key), str) for key in REQUIRED_METADATA
    ):
        raise DomainValidationError(
            f"The OpenID configuration at {url} is missing required endpoints"
        )
    if issuer.rstrip("/") != candidate.rstrip("/"):
        raise DomainValidationError(
            f"The provider reports the issuer {issuer}, which does not match {candidate}"
        )
    return issuer


def email_is_verified(claims: dict[str, Any]) -> bool:
    # Some providers (Cognito, older Keycloak mappers) send the claim as a string.
    value = claims.get("email_verified")
    return value is True or (isinstance(value, str) and value.lower() == "true")


def display_name(claims: dict[str, Any]) -> str | None:
    name = claims.get("name")
    if isinstance(name, str) and name.strip():
        return name.strip()
    parts = [
        part.strip()
        for part in (claims.get("given_name"), claims.get("family_name"))
        if isinstance(part, str) and part.strip()
    ]
    if parts:
        return " ".join(parts)
    username = claims.get("preferred_username")
    return username.strip() if isinstance(username, str) and username.strip() else None
