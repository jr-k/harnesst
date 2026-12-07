from pydantic import Field
from pydantic_settings import BaseSettings

from app.auth.settings import auth_settings
from app.desktop.settings import desktop_settings
from app.settings import settings_config


class CodeModeSettings(BaseSettings):
    """Code mode tunables. Env vars are prefixed `CODE_MODE_`."""

    # Base URL of this backend's API as seen from inside a sandbox. Unset, it
    # is the public Next.js proxy (`FRONTEND_URL/api/backend`); set it when
    # sandboxes reach the backend another way (a private network, a Docker
    # service name).
    callback_url: str | None = None
    # Longest one tool call may run. A call cut off may still have had an
    # effect on the remote side.
    call_timeout_seconds: float = Field(default=120.0, gt=0, allow_inf_nan=False)
    # Calls of one run executed at once; the rest wait their turn.
    max_concurrent_calls: int = Field(default=8, ge=1)
    max_argument_bytes: int = Field(default=1_000_000, ge=1)
    max_result_bytes: int = Field(default=8_000_000, ge=1)

    model_config = settings_config(env_prefix="code_mode_")

    @property
    def calls_url(self) -> str | None:
        """Where the sandbox client posts its calls, or None when no sandbox
        could reach this instance: the desktop backend listens on loopback."""
        if self.callback_url:
            return f"{self.callback_url.rstrip('/')}/code-mode/calls"
        if desktop_settings.enabled:
            return None
        return f"{auth_settings.FRONTEND_URL.rstrip('/')}/api/backend/code-mode/calls"


code_mode_settings = CodeModeSettings()
