from pydantic import Field
from pydantic_settings import BaseSettings

from app.settings import settings_config


_MB = 1024 * 1024
_DEFAULT_UPLOAD_MAX_MB = 20


class ProjectSettings(BaseSettings):
    """Limits on a project's context files. Env vars are prefixed
    `PROJECT_`."""

    # The largest file a user can upload or write, and the most text a project
    # holds in all: every run copies that text whole. An upload is read whole
    # into memory, its original kept in Postgres (a bytea value tops out at
    # 1 GiB).
    upload_max_mb: int = Field(default=_DEFAULT_UPLOAD_MAX_MB, ge=1, le=1024)

    model_config = settings_config(env_prefix="project_", env_ignore_empty=True)

    @property
    def upload_max_bytes(self) -> int:
        return self.upload_max_mb * _MB

    @property
    def originals_max_bytes(self) -> int:
        """The originals of all of a project's uploaded files."""
        return 5 * max(self.upload_max_bytes, _DEFAULT_UPLOAD_MAX_MB * _MB)


project_settings = ProjectSettings()
