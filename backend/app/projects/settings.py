from pydantic import Field
from pydantic_settings import BaseSettings

from app.settings import settings_config


_MB = 1024 * 1024
_DEFAULT_UPLOAD_MAX_MB = 20


class ProjectSettings(BaseSettings):
    """Limits on the files uploaded to a project's context. Env vars are
    prefixed `PROJECT_`."""

    # The largest file a user can upload. Read whole into memory, its original
    # kept in Postgres (a bytea value tops out at 1 GiB). Every other limit
    # below scales with it.
    upload_max_mb: int = Field(default=_DEFAULT_UPLOAD_MAX_MB, ge=1, le=1024)

    model_config = settings_config(env_prefix="project_", env_ignore_empty=True)

    @property
    def _scale(self) -> float:
        return max(1.0, self.upload_max_mb / _DEFAULT_UPLOAD_MAX_MB)

    @property
    def document_max_bytes(self) -> int:
        return self.upload_max_mb * _MB

    @property
    def document_text_max_bytes(self) -> int:
        """The Markdown extracted from one file."""
        return int(2_000_000 * self._scale)

    @property
    def documents_text_max_bytes(self) -> int:
        """The extracted text of all of a project's uploaded files."""
        return int(10_000_000 * self._scale)

    @property
    def originals_max_bytes(self) -> int:
        """The originals of all of a project's uploaded files."""
        return 5 * max(self.document_max_bytes, _DEFAULT_UPLOAD_MAX_MB * _MB)


project_settings = ProjectSettings()
