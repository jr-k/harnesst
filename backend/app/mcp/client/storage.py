import logging
import secrets
from datetime import UTC, datetime, timedelta

from cryptography.fernet import InvalidToken
from mcp.client.auth import TokenStorage
from mcp.shared.auth import (
    OAuthClientInformationFull,
    OAuthMetadata,
    OAuthToken,
    ProtectedResourceMetadata,
)
from pydantic import BaseModel
from redis.asyncio import Redis
from redis.asyncio.lock import Lock
from redis.exceptions import WatchError

from app.mcp.compatibility import OAuthRedirectStrategy
from app.redis_client import get_redis
from app.utils.encryption import decrypt_value, encrypt_value


logger = logging.getLogger(__name__)

_REFRESH_LOCK_TTL_SECONDS = 30
_REFRESH_LOCK_WAIT_SECONDS = 10
_OAUTH_STATE_TTL_SECONDS = 600
_OAUTH_STATE_USED_TTL_SECONDS = 600


class StoredToken(BaseModel):
    token_payload: OAuthToken
    expires_at: datetime | None = None


class OAuthStateData(BaseModel):
    """Data stored against an OAuth state parameter."""

    workspace_id: str
    user_id: str
    mcp_server_id: str
    verifier: str
    redirect_strategy: OAuthRedirectStrategy | None = None
    connection_generation: str | None = None
    account_id: str | None = None


def _decrypt_or_legacy_json(raw: str | bytes) -> str:
    value = raw.decode() if isinstance(raw, bytes) else raw
    if value.lstrip().startswith("{"):
        return value
    try:
        return decrypt_value(value)
    except InvalidToken:
        # Existing deployments stored client registration JSON in plaintext.
        # Keep it readable during a rolling deployment; every subsequent write
        # uses encryption.
        return value


class RedisTokenStorage(TokenStorage):
    """Redis-backed token storage keyed by user_id:mcp_server_id.

    An additional account (``account_id``) nests its keys one level below the
    server's, so every server- or user-wide scan also reaches them.
    """

    def __init__(
        self,
        user_id: str,
        mcp_server_id: str,
        workspace_id: str,
        *,
        redis: Redis,
        prefix: str = "mcp",
        account_id: str | None = None,
    ):
        self.user_id = str(user_id)
        self.mcp_server_id = str(mcp_server_id)
        self.workspace_id = str(workspace_id)
        self.account_id = str(account_id) if account_id is not None else None
        self.redis = redis
        self._prefix = prefix

    def _base(self) -> str:
        base = f"{self._prefix}:{self.workspace_id}:{self.user_id}:{self.mcp_server_id}"
        return f"{base}:{self.account_id}" if self.account_id else base

    def _tokens_key(self) -> str:
        return f"{self._base()}:tokens"

    def _refresh_lock_key(self) -> str:
        return f"{self._base()}:refresh_lock"

    def _generation_key(self) -> str:
        return f"{self._base()}:generation"

    def _client_info_key(self) -> str:
        return f"{self._base()}:client_info"

    def _client_redirect_strategy_key(self) -> str:
        return f"{self._base()}:client_redirect_strategy"

    def _oauth_metadata_key(self) -> str:
        return f"{self._base()}:oauth_metadata"

    def _protected_resource_metadata_key(self) -> str:
        return f"{self._base()}:protected_resource_metadata"

    def _authorization_probe_key(self) -> str:
        return f"{self._base()}:authprobe"

    def _identity_key(self) -> str:
        return f"{self._base()}:identity"

    @staticmethod
    def _state_key(state: str, prefix: str = "mcp") -> str:
        """Global state key (not scoped to user/server since we need to look up by state)."""
        return f"{prefix}:oauth_states:{state}"

    @staticmethod
    def _used_state_key(state: str, prefix: str = "mcp") -> str:
        return f"{prefix}:oauth_used_states:{state}"

    @staticmethod
    def _state_lock_key(state: str, prefix: str = "mcp") -> str:
        return f"{prefix}:oauth_state_locks:{state}"

    async def get_stored_token(self) -> StoredToken | None:
        """Get the raw stored token including the absolute expires_at timestamp."""
        raw = await self.redis.get(self._tokens_key())
        if not raw:
            return None
        return StoredToken.model_validate_json(decrypt_value(raw))

    async def get_tokens(self) -> OAuthToken | None:
        stored = await self.get_stored_token()
        if not stored:
            logger.debug(
                "No stored token for user %s and MCP server %s",
                self.user_id,
                self.mcp_server_id,
            )
            return None

        if stored.expires_at is not None:
            logger.debug(
                "Stored token for user %s and MCP server %s expires at %s",
                self.user_id,
                self.mcp_server_id,
                stored.expires_at,
            )
            if stored.token_payload.expires_in is not None:
                remaining = stored.expires_at - datetime.now(UTC)
                stored.token_payload.expires_in = max(0, int(remaining.total_seconds()))

        return stored.token_payload

    async def set_tokens(self, tokens: OAuthToken) -> None:
        # Some providers issue a refresh_token only on the first authorization.
        # Carry it forward when a refresh response omits it, or the next expiry
        # would force a full re-authorization.
        if not tokens.refresh_token:
            existing = await self.get_stored_token()
            if existing and existing.token_payload.refresh_token:
                tokens = tokens.model_copy(
                    update={"refresh_token": existing.token_payload.refresh_token}
                )

        expires_at: datetime | None = None

        if tokens.expires_in is not None:
            expires_at = datetime.now(UTC) + timedelta(seconds=tokens.expires_in)

        stored_token = StoredToken(token_payload=tokens, expires_at=expires_at)

        await self.redis.set(
            self._tokens_key(),
            encrypt_value(stored_token.model_dump_json()),
        )

    async def delete_tokens(self) -> None:
        """Forget the token pair, keeping client and discovery metadata so the
        next authorization skips dynamic registration."""
        await self.redis.delete(self._tokens_key())

    async def get_identity(self) -> str | None:
        """Who the connected account is (usually an email), when the provider
        said so during authorization."""
        raw = await self.redis.get(self._identity_key())
        return decrypt_value(raw) if raw else None

    async def set_identity(self, identity: str) -> None:
        await self.redis.set(self._identity_key(), encrypt_value(identity))

    async def get_connection_generation(self) -> str:
        """Disconnect marker captured by a newly opened authorization flow.

        An absent marker means this connection has never been explicitly
        disconnected. Only a disconnect creates or rotates the marker.
        """
        current = await self.redis.get(self._generation_key())
        if not current:
            return ""
        return current.decode() if isinstance(current, bytes) else current

    async def rotate_connection_generation(self) -> str:
        """Invalidate every authorization flow created under the old generation."""
        generated = secrets.token_urlsafe(24)
        await self.redis.set(self._generation_key(), generated)
        return generated

    async def generation_matches(self, expected: str) -> bool:
        current_raw = await self.redis.get(self._generation_key())
        if not current_raw:
            # There is no evidence that a disconnect happened. In particular,
            # do not reject first-time connections because a lazily initialized
            # marker disappeared while the user was approving consent.
            return True
        current = (
            current_raw.decode() if isinstance(current_raw, bytes) else current_raw
        )
        return secrets.compare_digest(current, expected)

    async def clear_connection_data(self) -> int:
        """Atomically clear reusable connection state without deleting its lock.

        The caller holds ``refresh_lock``. Keeping that lock and the rotated
        generation prevents an in-flight refresh or callback from restoring
        credentials after this deletion.
        """
        keys = (
            self._tokens_key(),
            self._client_info_key(),
            self._client_redirect_strategy_key(),
            self._oauth_metadata_key(),
            self._protected_resource_metadata_key(),
            self._authorization_probe_key(),
            self._identity_key(),
        )
        return int(await self.redis.delete(*keys))

    def refresh_lock(self) -> Lock:
        """Serialize refresh-token rotation across every backend instance."""
        return self.redis.lock(
            self._refresh_lock_key(),
            timeout=_REFRESH_LOCK_TTL_SECONDS,
            blocking=True,
            blocking_timeout=_REFRESH_LOCK_WAIT_SECONDS,
        )

    async def delete_tokens_if_unchanged(self, expected: OAuthToken) -> bool:
        """Delete only the token pair that produced a rejected refresh.

        A refresh or OAuth callback may replace the Redis value after the
        request started. WATCH makes the read/compare/delete atomic so that a
        stale failure cannot erase those newer credentials.
        """
        key = self._tokens_key()
        async with self.redis.pipeline(transaction=True) as pipe:
            while True:
                try:
                    await pipe.watch(key)
                    raw = await pipe.get(key)
                    if not raw:
                        await pipe.unwatch()
                        return False
                    current = StoredToken.model_validate_json(decrypt_value(raw))
                    if not (
                        secrets.compare_digest(
                            current.token_payload.access_token,
                            expected.access_token,
                        )
                        and secrets.compare_digest(
                            current.token_payload.refresh_token or "",
                            expected.refresh_token or "",
                        )
                    ):
                        await pipe.unwatch()
                        return False
                    pipe.multi()
                    pipe.delete(key)
                    await pipe.execute()
                    return True
                except WatchError:
                    # Another writer won between WATCH and EXEC. Re-read and
                    # only delete if the same rejected pair is still present.
                    continue

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        raw = await self.redis.get(self._client_info_key())
        if not raw:
            return None
        return OAuthClientInformationFull.model_validate_json(
            _decrypt_or_legacy_json(raw)
        )

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        await self.redis.set(
            self._client_info_key(),
            encrypt_value(client_info.model_dump_json()),
        )

    async def get_client_redirect_strategy(self) -> OAuthRedirectStrategy | None:
        raw = await self.redis.get(self._client_redirect_strategy_key())
        if not raw:
            return None
        return OAuthRedirectStrategy.model_validate_json(_decrypt_or_legacy_json(raw))

    async def set_client_redirect_strategy(
        self, strategy: OAuthRedirectStrategy
    ) -> None:
        await self.redis.set(
            self._client_redirect_strategy_key(),
            encrypt_value(strategy.model_dump_json()),
        )

    async def set_oauth_metadata(self, oauth_metadata: OAuthMetadata) -> None:
        await self.redis.set(
            self._oauth_metadata_key(),
            oauth_metadata.model_dump_json(),
        )

    async def get_oauth_metadata(self) -> OAuthMetadata | None:
        raw = await self.redis.get(self._oauth_metadata_key())
        if not raw:
            return None
        return OAuthMetadata.model_validate_json(raw)

    async def set_protected_resource_metadata(
        self, metadata: ProtectedResourceMetadata
    ) -> None:
        await self.redis.set(
            self._protected_resource_metadata_key(),
            metadata.model_dump_json(),
        )

    async def get_protected_resource_metadata(
        self,
    ) -> ProtectedResourceMetadata | None:
        raw = await self.redis.get(self._protected_resource_metadata_key())
        if not raw:
            return None
        return ProtectedResourceMetadata.model_validate_json(raw)

    async def set_verifier(
        self,
        state: str,
        verifier: str,
        redirect_strategy: OAuthRedirectStrategy,
    ) -> bool:
        """Store OAuth state data including user_id, mcp_server_id, and verifier."""
        state_data = OAuthStateData(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            mcp_server_id=self.mcp_server_id,
            verifier=verifier,
            redirect_strategy=redirect_strategy,
            connection_generation=await self.get_connection_generation(),
            account_id=self.account_id,
        )

        stored = await self.redis.set(
            self._state_key(state, self._prefix),
            encrypt_value(state_data.model_dump_json()),
            ex=_OAUTH_STATE_TTL_SECONDS,
            nx=True,
        )
        return bool(stored)

    async def get_verifier(self, state: str) -> str | None:
        """Get verifier from state data."""
        raw = await self.redis.get(self._state_key(state, self._prefix))
        if not raw:
            return None
        state_data = OAuthStateData.model_validate_json(_decrypt_or_legacy_json(raw))
        return state_data.verifier

    async def delete_verifier(self, state: str) -> None:
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.delete(self._state_key(state, self._prefix))
            pipe.set(
                self._used_state_key(state, self._prefix),
                "1",
                ex=_OAUTH_STATE_USED_TTL_SECONDS,
            )
            await pipe.execute()


class TokenStorageFactory:
    """Factory for creating token storage instances.

    Holds no connection of its own: it borrows the app-wide client from
    `app.redis_client`, which the FastAPI lifespan closes on shutdown. This class
    used to build a fresh `ConnectionPool` in its constructor and was constructed
    per call at eight sites — every readiness probe, is-connected poll, agent
    build and OAuth callback leaked a pool that nothing ever closed (design
    review §3.3, P1-3). Constructing it is now cheap, so the call sites are left
    as they are.

    `redis` is injectable for tests; production always takes the default.
    """

    def __init__(self, redis: Redis | None = None):
        self.redis = redis if redis is not None else get_redis()

    def get_storage(
        self,
        workspace_id: str,
        user_id: str,
        mcp_server_id: str,
        account_id: str | None = None,
    ) -> RedisTokenStorage:
        return RedisTokenStorage(
            user_id,
            mcp_server_id,
            workspace_id,
            redis=self.redis,
            account_id=account_id,
        )

    async def get_state_data(self, state: str) -> OAuthStateData | None:
        """Retrieve OAuth state data by state parameter."""
        raw = await self.redis.get(RedisTokenStorage._state_key(state))
        if not raw:
            return None
        return OAuthStateData.model_validate_json(_decrypt_or_legacy_json(raw))

    async def state_was_used(self, state: str) -> bool:
        return bool(await self.redis.get(RedisTokenStorage._used_state_key(state)))

    async def claim_state(self, state: str, expected: OAuthStateData) -> bool:
        """Atomically consume an OAuth state only if every bound value matches."""
        state_key = RedisTokenStorage._state_key(state)
        used_key = RedisTokenStorage._used_state_key(state)
        while True:
            try:
                async with self.redis.pipeline(transaction=True) as pipe:
                    await pipe.watch(state_key)
                    raw = await pipe.get(state_key)
                    if not raw:
                        return False
                    current = OAuthStateData.model_validate_json(
                        _decrypt_or_legacy_json(raw)
                    )
                    if current != expected:
                        return False
                    pipe.multi()
                    pipe.delete(state_key)
                    pipe.set(used_key, "1", ex=_OAUTH_STATE_USED_TTL_SECONDS)
                    await pipe.execute()
                    return True
            except WatchError:
                continue

    def state_lock(self, state: str) -> Lock:
        """Allow only one callback request to exchange a given authorization code."""
        return self.redis.lock(
            RedisTokenStorage._state_lock_key(state),
            timeout=_REFRESH_LOCK_TTL_SECONDS,
            blocking=True,
            blocking_timeout=_REFRESH_LOCK_WAIT_SECONDS,
        )

    async def get_storage_from_state(
        self, state: str
    ) -> tuple[RedisTokenStorage, OAuthStateData] | None:
        """
        Recover storage instance from OAuth state parameter.

        Returns:
            Tuple of (storage, state_data) or None if state is invalid/expired.
        """
        state_data = await self.get_state_data(state)
        if not state_data:
            return None

        storage = self.get_storage(
            state_data.workspace_id,
            state_data.user_id,
            state_data.mcp_server_id,
            state_data.account_id,
        )
        return storage, state_data

    async def clear_server_data(self, workspace_id: str, mcp_server_id: str) -> int:
        """Delete all Redis keys for a given MCP server (all users).

        Scans for keys matching mcp:*:{mcp_server_id}:* and deletes them.

        Returns:
            Number of keys deleted.
        """
        pattern = f"mcp:{workspace_id}:*:{mcp_server_id}:*"
        deleted = 0
        async for key in self.redis.scan_iter(match=pattern):
            await self.redis.delete(key)
            deleted += 1
        return deleted

    async def clear_workspace_data(self, workspace_id: str) -> int:
        """Delete every stored MCP authorization key for a workspace."""
        pattern = f"mcp:{workspace_id}:*"
        deleted = 0
        async for key in self.redis.scan_iter(match=pattern):
            await self.redis.delete(key)
            deleted += 1
        return deleted

    async def clear_user_data(self, workspace_id: str, user_id: str) -> int:
        """Delete every MCP authorization key for one workspace member."""
        pattern = f"mcp:{workspace_id}:{user_id}:*"
        deleted = 0
        async for key in self.redis.scan_iter(match=pattern):
            await self.redis.delete(key)
            deleted += 1
        return deleted

    async def clear_user_server_data(
        self, workspace_id: str, user_id: str, mcp_server_id: str
    ) -> int:
        """Delete all Redis keys for one user's connection to an MCP server.

        Scans for keys matching
        mcp:{workspace_id}:{user_id}:{mcp_server_id}:* and deletes them
        (tokens, client info, AS and protected-resource metadata, and the
        authorization-probe cache).

        Returns:
            Number of keys deleted.
        """
        pattern = f"mcp:{workspace_id}:{user_id}:{mcp_server_id}:*"
        deleted = 0
        async for key in self.redis.scan_iter(match=pattern):
            await self.redis.delete(key)
            deleted += 1
        return deleted

    async def list_connected_server_ids(
        self, workspace_id: str, user_id: str
    ) -> list[str]:
        """Server ids for which this workspace member holds stored OAuth tokens."""
        pattern = f"mcp:{workspace_id}:{user_id}:*:tokens"
        server_ids: list[str] = []
        async for key in self.redis.scan_iter(match=pattern):
            value = key.decode() if isinstance(key, bytes) else key
            parts = value.split(":")
            if len(parts) == 5:
                server_ids.append(parts[3])
        return server_ids

    async def list_connected_user_ids(
        self, workspace_id: str, mcp_server_id: str
    ) -> list[str]:
        """User ids holding stored tokens for an MCP server, on any account.

        Token keys have the shape mcp:{workspace}:{user}:{server}:tokens, or
        mcp:{workspace}:{user}:{server}:{account}:tokens.
        """
        patterns = (
            f"mcp:{workspace_id}:*:{mcp_server_id}:tokens",
            f"mcp:{workspace_id}:*:{mcp_server_id}:*:tokens",
        )
        user_ids: list[str] = []
        for pattern in patterns:
            async for key in self.redis.scan_iter(match=pattern):
                value = key.decode() if isinstance(key, bytes) else key
                parts = value.split(":")
                if len(parts) in (5, 6) and parts[3] == mcp_server_id:
                    user_ids.append(parts[2])
        return list(dict.fromkeys(user_ids))
