import re
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings

from app.settings import BACKEND_DIR, settings_config


# An explicit HTTPS CSP host-source, optionally with a port and path.
# Scheme-wide sources, wildcards, quotes, semicolons and whitespace are rejected:
# each CDN must be deliberately named and cannot rewrite the viewer's policy.
CSP_SOURCE = re.compile(
    r"https://[a-z0-9-]+(\.[a-z0-9-]+)*(:(?P<port>\d{1,5}))?(/[a-z0-9._~%/-]*)?",
    re.IGNORECASE,
)


class ArtifactSettings(BaseSettings):
    # gs://name → native GCS with ADC (keyless); a bare name or s3://name → S3 API.
    bucket: str = ""
    # Zero-config persistence for local development. Deployments can mount this
    # directory or configure a bucket instead.
    local_path: str = str(BACKEND_DIR / ".runtime/artifacts")
    s3_endpoint_url: str | None = None
    s3_region: str = "us-east-1"
    s3_access_key_id: str | None = None
    s3_secret_access_key: SecretStr | None = None
    s3_session_token: SecretStr | None = None
    s3_addressing_style: Literal["auto", "path", "virtual"] = "auto"
    prefix: str = "harnesst/artifacts"
    max_bytes: int = Field(default=20 * 1024 * 1024, ge=1024, le=100 * 1024 * 1024)
    # Paths inside the execution sandbox, never the Harnesst host.
    allowed_roots: list[str] = Field(default_factory=lambda: ["/tmp"])  # nosec B108
    # Where an HTML artifact's scripts, styles, fonts and images may load from,
    # e.g. ["https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com"].
    # [] allows inline content only and is the secure default.
    html_sources: list[str] = Field(default_factory=list)

    model_config = settings_config(env_prefix="ARTIFACT_", env_ignore_empty=True)

    @property
    def provider(self) -> Literal["gcs", "s3", "local"] | None:
        if self.bucket:
            return "gcs" if self.bucket.startswith("gs://") else "s3"
        return "local" if self.local_path else None

    @property
    def bucket_name(self) -> str:
        return self.bucket.removeprefix("gs://").removeprefix("s3://")

    @property
    def storage_name(self) -> str | None:
        if self.provider == "local":
            return str(Path(self.local_path).expanduser().resolve())
        return self.bucket_name or None

    @property
    def endpoint(self) -> str | None:
        return (self.s3_endpoint_url or None) if self.provider == "s3" else None

    @field_validator("html_sources")
    @classmethod
    def csp_sources(cls, sources: list[str]) -> list[str]:
        for source in sources:
            match = CSP_SOURCE.fullmatch(source)
            port = match and match["port"]
            if not match or (port and not 0 < int(port) < 65536):
                raise ValueError(
                    f"{source!r} is not an https source like https://cdn.jsdelivr.net"
                )
        return sources

    @model_validator(mode="after")
    def credentials(self):
        if self.provider == "gcs" and (
            self.s3_endpoint_url or self.s3_access_key_id or self.s3_session_token
        ):
            raise ValueError(
                "A gs:// artifact bucket uses Google ADC; unset the S3 endpoint and keys"
            )
        if bool(self.s3_access_key_id) != bool(self.s3_secret_access_key):
            raise ValueError(
                "Set both artifact S3 access key and secret, or neither for SDK credentials"
            )
        if self.s3_session_token and not self.s3_access_key_id:
            raise ValueError(
                "An artifact S3 session token requires the access key and secret"
            )
        return self


artifact_settings = ArtifactSettings()
