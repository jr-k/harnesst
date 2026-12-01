import secrets

from fastapi import Header

from app.desktop.settings import desktop_settings
from app.exceptions import InvalidCredentialsError


BOOTSTRAP_TOKEN_HEADER = "X-Desktop-Bootstrap-Token"


def require_bootstrap_token(
    token: str | None = Header(default=None, alias=BOOTSTRAP_TOKEN_HEADER),
) -> None:
    expected = desktop_settings.bootstrap_token
    if (
        token is None
        or expected is None
        or not secrets.compare_digest(token, expected.get_secret_value())
    ):
        raise InvalidCredentialsError("Invalid desktop bootstrap token")
