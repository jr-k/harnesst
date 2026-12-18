from pathlib import Path

from pydantic_settings import BaseSettings

from app.settings import settings_config


class CodebaseSettings(BaseSettings):
    """Env vars are prefixed `CODEBASES_`."""

    # Desktop only: clones of Git codebases and every codebase's checkpoint
    # store. The desktop app points it at `<user data>/codebases`.
    local_path: Path = Path.home() / ".harnesst" / "codebases"

    model_config = settings_config(env_prefix="codebases_")


codebase_settings = CodebaseSettings()
