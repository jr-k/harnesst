"""OpenSandbox lifecycle: create / connect with TTL renewal."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import timedelta
from pathlib import Path

from opensandbox import SandboxSync
from opensandbox.config import ConnectionConfigSync
from opensandbox.exceptions.sandbox import (
    SandboxApiException,
)
from opensandbox.models.sandboxes import PVC, Host, SandboxFilter, Volume
from opensandbox.sync.manager import SandboxManagerSync

from app.sandbox.opensandbox.backend import OpenSandbox
from app.sandbox.opensandbox.settings import open_sandbox_settings
from app.sandbox.provider import (
    BaseSandboxProvider,
    PersistentVolume,
    SandboxGoneError,
)
from app.sandbox.schemas import OpenSandboxConfig


logger = logging.getLogger(__name__)

DOCKER_HOST_DIR = "/var/run"
# Where a sandbox finds the host's `docker.sock` (app/codebases/docker.py).
SANDBOX_DOCKER_DIR = "/run/docker-host"


class OpenSandboxProvider(BaseSandboxProvider):
    """OpenSandbox lifecycle with configurable expiration."""

    config: OpenSandboxConfig

    @property
    def lifetime_minutes(self) -> int:
        return open_sandbox_settings.ttl_minutes

    def _probe(self) -> None:
        # One page of one sandbox: authenticated, cheap, proves the API is up.
        manager = SandboxManagerSync.create(connection_config=self._connection_config())
        try:
            manager.list_sandbox_infos(SandboxFilter(page_size=1))
        finally:
            manager.close()

    def _create_backend(
        self, *, timeout_minutes: int, volumes: Sequence[PersistentVolume]
    ) -> OpenSandbox:
        mounts = _parse_volume_mounts(self.config.volume_mounts)
        # A named volume (a PVC on Kubernetes) that the server creates on
        # first use and keeps when the sandbox expires or is deleted.
        mounts += [
            Volume(
                name=f"persist-{index}",
                pvc=PVC(claim_name=volume.name),
                mount_path=volume.mount_path,
            )
            for index, volume in enumerate(volumes)
        ]
        if self.config.docker_access:
            # OpenSandbox mounts folders only (it creates a missing host path
            # as one): the socket's folder, which the server must allow in
            # `storage.allowed_host_paths`. It is on the OpenSandbox server's
            # machine, not necessarily this one: no existence check.
            mounts.append(
                Volume(
                    name="docker-host",
                    host=Host(path=DOCKER_HOST_DIR),
                    mount_path=SANDBOX_DOCKER_DIR,
                )
            )
        sandbox = SandboxSync.create(
            self.config.default_image,
            timeout=(
                timedelta(minutes=timeout_minutes) if timeout_minutes > 0 else None
            ),
            volumes=mounts or None,
            env={key: value for volume in volumes for key, value in volume.env.items()}
            or None,
            connection_config=self._connection_config(),
        )
        return OpenSandbox(sandbox=sandbox, timeout=self.config.timeout)

    def _destroy_backend(self, backend: OpenSandbox) -> None:
        backend.kill()

    def connect(self, sandbox_id: str) -> OpenSandbox:
        try:
            sandbox = SandboxSync.connect(
                sandbox_id, connection_config=self._connection_config()
            )
        except SandboxApiException as exc:
            # Expired (TTL) or deleted sandboxes come back as 404 from the API;
            # that is the one failure the runtime recovers from by creating a
            # fresh one. Auth, quota and 5xx errors propagate and fail the run.
            if exc.status_code == 404:
                raise SandboxGoneError(
                    f"sandbox {sandbox_id} no longer exists"
                ) from exc
            raise
        # Unhealthy or slow to become ready is *not* gone: the sandbox and its
        # files still exist, and replacing it would discard the thread's work
        # over a passing wobble. Those propagate and `open_sandbox` reports
        # them as SandboxUnavailableError; only the 404 above means gone.
        # A zero TTL means OpenSandbox owns it until explicit/manual cleanup.
        if self.lifetime_minutes > 0:
            sandbox.renew(timeout=timedelta(minutes=self.lifetime_minutes))
        return OpenSandbox(sandbox=sandbox, timeout=self.config.timeout)

    def _connection_config(self) -> ConnectionConfigSync:
        return ConnectionConfigSync(
            api_key=self.config.secret,
            domain=self.config.url,
            use_server_proxy=self.config.use_server_proxy,
        )


def _parse_volume_mounts(entries: list[str]) -> list[Volume]:
    """Parse volume mount specs from the sandbox config.

    Each entry has the format ``host_path:sandbox_path`` with an optional
    ``:ro`` suffix for read-only mounts.
    """
    volumes: list[Volume] = []
    for i, entry in enumerate(entries):
        parts = entry.split(":")
        read_only = parts[-1] == "ro"
        if read_only:
            parts = parts[:-1]

        # Re-check after stripping the ro suffix: "/data:ro" would otherwise
        # pass a pre-strip length check and crash on parts[1].
        if len(parts) < 2:
            logger.warning(
                "Ignoring invalid volume mount %r — expected host_path:sandbox_path[:ro]",
                entry,
            )
            continue

        # Host.path requires an absolute path; resolve relative entries.
        host_path = str(Path(parts[0]).expanduser().resolve())
        sandbox_path = parts[1]

        if not Path(host_path).exists():
            logger.warning(
                "Volume mount host path %s does not exist — skipping", host_path
            )
            continue

        volumes.append(
            Volume(
                name=f"vol-{i}",
                host=Host(path=host_path),
                mount_path=sandbox_path,
                read_only=read_only,
            )
        )
    return volumes
