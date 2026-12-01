from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings

from app.settings import settings_config


class DesktopSettings(BaseSettings):
    """The backend as run by the desktop app. Env vars are prefixed `DESKTOP_`.

    One local user, no sign-in screen: the desktop shell generates a token at
    each launch, passes it to this process only, and exchanges it for the
    owner's session cookie. The token never reaches the browser window.
    """

    enabled: bool = False
    bootstrap_token: SecretStr | None = None
    owner_name: str = Field(default="Local user", min_length=1, max_length=255)

    model_config = settings_config(env_prefix="desktop_")

    @model_validator(mode="after")
    def require_token(self) -> DesktopSettings:
        token = self.bootstrap_token
        if self.enabled and (token is None or len(token.get_secret_value()) < 32):
            raise ValueError(
                "DESKTOP_BOOTSTRAP_TOKEN (32+ characters) is required "
                "when DESKTOP_ENABLED is set"
            )
        return self


desktop_settings = DesktopSettings()
