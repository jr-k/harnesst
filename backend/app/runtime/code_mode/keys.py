"""The Redis key schema of code mode, and its session tokens."""

import hashlib
import secrets


TOKEN_PREFIX = "hcm_"


def new_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def session_key(token: str) -> str:
    """A run's session, found by its token. Only the token's hash is stored."""
    digest = hashlib.sha256(token.encode()).hexdigest()
    return f"code_mode:token:{digest}"


def calls_key(session_id: str) -> str:
    """List of calls waiting for the worker that executes the run."""
    return f"code_mode:session:{session_id}:calls"


def result_key(session_id: str, call_id: str) -> str:
    """One-element list the worker pushes a call's result onto."""
    return f"code_mode:session:{session_id}:result:{call_id}"
