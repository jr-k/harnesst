"""Redis-backed limits and one-time consumption for 2FA sign-in challenges."""

import math
from uuid import UUID

from app.exceptions import InvalidCredentialsError, TooManyAttemptsError
from app.redis_client import get_redis


_CHALLENGE_TTL_SECONDS = 10 * 60
_MAX_CHALLENGE_ATTEMPTS = 5
_MAX_USER_ATTEMPTS = 10


def _attempt_key(kind: str, value: str) -> str:
    return f"auth:2fa:{kind}:{value}"


async def record_challenge_attempt(user_id: UUID, jti: str) -> None:
    """Atomically count one guess against both the challenge and the account.

    Both windows are fixed: only the first guess sets the TTL, so guessing
    during a lockout never pushes its end back.
    """
    redis = get_redis()
    challenge_key = _attempt_key("challenge-attempts", jti)
    user_key = _attempt_key("user-attempts", str(user_id))
    used_key = _attempt_key("used", jti)

    async with redis.pipeline(transaction=True) as pipeline:
        pipeline.exists(used_key)
        pipeline.set(challenge_key, 0, nx=True, ex=_CHALLENGE_TTL_SECONDS)
        pipeline.incr(challenge_key)
        pipeline.set(user_key, 0, nx=True, ex=_CHALLENGE_TTL_SECONDS)
        pipeline.incr(user_key)
        pipeline.ttl(user_key)
        (
            used,
            _,
            challenge_attempts,
            _,
            user_attempts,
            user_ttl,
        ) = await pipeline.execute()

    if used:
        raise InvalidCredentialsError("Invalid or expired two-factor challenge")
    if user_attempts > _MAX_USER_ATTEMPTS:
        minutes = max(1, math.ceil(user_ttl / 60))
        if minutes == 1:
            raise TooManyAttemptsError("Too many attempts. Try again in 1 minute.")
        raise TooManyAttemptsError(
            f"Too many attempts. Try again in {minutes} minutes."
        )
    if challenge_attempts > _MAX_CHALLENGE_ATTEMPTS:
        raise TooManyAttemptsError("Too many attempts. Sign in again to continue.")


async def consume_challenge(user_id: UUID, jti: str) -> None:
    """Mark a successfully verified challenge as single-use.

    A verified code also clears the account's guess count, so earlier typos
    do not lock the owner out of their next sign-in.
    """
    redis = get_redis()
    consumed = await redis.set(
        _attempt_key("used", jti),
        "1",
        nx=True,
        ex=_CHALLENGE_TTL_SECONDS,
    )
    if not consumed:
        raise InvalidCredentialsError("Invalid or expired two-factor challenge")
    await redis.delete(_attempt_key("user-attempts", str(user_id)))
