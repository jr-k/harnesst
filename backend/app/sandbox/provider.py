"""Provider abstraction over the sandbox implementations.

A provider owns sandbox *lifecycle* (create / reconnect / probe) for one
vendor and returns ready-to-use ``BaseSandbox`` backends — pure execution
surfaces (execute / upload / download). The runtime drives the lifecycle
through ``open_sandbox`` at the start of every run of a sandbox-bound agent;
the model never creates, reconnects or names a sandbox.

Providers are instance-configured: each one is built from a workspace
``sandboxes`` row (see ``build_provider``), never from process-wide settings —
two agents in the same deployment can target different vendors, or two
differently-configured instances of the same vendor.

The runtime exposes a ``DeferredSandbox`` to the agent graph so provider
creation/reconnection happens only when a sandbox operation is invoked.
"""

from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Protocol, runtime_checkable

from deepagents.backends.sandbox import (
    BaseSandbox,
    ExecuteResponse,
    FileDownloadResponse,
    FileUploadResponse,
)

from app.exceptions import SandboxUnavailableError
from app.sandbox.models import SandboxDB, SandboxProviderType
from app.sandbox.schemas import SandboxConfig, SandboxConfigBase, validate_config
from app.utils.encryption import decrypt_value


logger = logging.getLogger(__name__)

# Default lifetime asked of providers that have a TTL. OpenSandbox can
# override it from process settings, including disabling automatic expiry.
DEFAULT_TIMEOUT_MINUTES = 30


class SandboxGoneError(RuntimeError):
    """The sandbox no longer exists and cannot be restored.

    Providers raise it from ``connect`` for the one failure the runtime can
    recover from by creating a fresh sandbox. Anything else (network, quota,
    credentials) propagates and fails the run.
    """


@dataclass(frozen=True)
class PersistentVolume:
    """A folder that outlives the sandbox: the replacement of an expired
    sandbox mounts the same volume, so what was written there is still
    there. Only providers whose sandboxes lose their disk honour it."""

    name: str
    mount_path: str
    # Environment of the sandbox that points tools at the volume.
    env: Mapping[str, str] = field(default_factory=dict)


@runtime_checkable
class SupportsPersist(Protocol):
    """Backends that persist their state for cross-instance reconnects."""

    def persist(self) -> None: ...


@dataclass
class SandboxSession:
    """A live sandbox for one run."""

    backend: BaseSandbox
    sandbox_id: str
    # True when the thread's previous sandbox was gone and this is its
    # replacement — the model is told, since its files did not survive.
    replaced: bool = False

    def persist(self) -> None:
        if isinstance(self.backend, SupportsPersist):
            self.backend.persist()


class DeferredSandbox(BaseSandbox):
    """A sandbox-shaped backend that opens the provider on first real use."""

    def __init__(
        self,
        opener: Callable[[], Awaitable[BaseSandbox]],
        *,
        existing_id: str | None = None,
    ) -> None:
        self._opener = opener
        self._existing_id = existing_id
        self._backend: BaseSandbox | None = None
        self._lock = asyncio.Lock()
        self._loop = asyncio.get_running_loop()

    @property
    def opened(self) -> bool:
        return self._backend is not None

    async def _get_backend(self) -> BaseSandbox:
        if self._backend is not None:
            return self._backend
        async with self._lock:
            if self._backend is None:
                self._backend = await self._opener()
                self.enable_capture_offload = self._backend.enable_capture_offload
        return self._backend

    def _get_backend_sync(self) -> BaseSandbox:
        if self._backend is not None:
            return self._backend
        try:
            current_loop = asyncio.get_running_loop()
        except RuntimeError:
            current_loop = None
        if current_loop is self._loop:
            raise RuntimeError(
                "A deferred sandbox cannot be opened by a synchronous operation "
                "on the runtime event loop"
            )
        return asyncio.run_coroutine_threadsafe(
            self._get_backend(), self._loop
        ).result()

    @property
    def id(self) -> str:
        if self._backend is not None:
            return self._backend.id
        return self._existing_id or "deferred"

    def execute(
        self,
        command: str,
        *,
        timeout: int | None = None,
    ) -> ExecuteResponse:
        return self._get_backend_sync().execute(command, timeout=timeout)

    async def aexecute(
        self,
        command: str,
        *,
        timeout: int | None = None,  # noqa: ASYNC109 — forwarded to the backend
    ) -> ExecuteResponse:
        backend = await self._get_backend()
        return await backend.aexecute(command, timeout=timeout)

    def upload_files(self, files: list[tuple[str, bytes]]) -> list[FileUploadResponse]:
        return self._get_backend_sync().upload_files(files)

    async def aupload_files(
        self, files: list[tuple[str, bytes]]
    ) -> list[FileUploadResponse]:
        return await (await self._get_backend()).aupload_files(files)

    def download_files(self, paths: list[str]) -> list[FileDownloadResponse]:
        return self._get_backend_sync().download_files(paths)

    async def adownload_files(self, paths: list[str]) -> list[FileDownloadResponse]:
        return await (await self._get_backend()).adownload_files(paths)


def open_sandbox(
    provider: BaseSandboxProvider,
    sandbox_id: str | None,
    *,
    volumes: Sequence[PersistentVolume] = (),
) -> SandboxSession:
    """Reconnect the thread's sandbox, or create one.

    A sandbox that is gone (`SandboxGoneError`) is replaced; any other
    failure is the provider's, and surfaces as `SandboxUnavailableError` —
    the same failure the pre-run gate reports, covering the race between the
    gate and the worker.
    """
    replaced = False
    if sandbox_id is not None:
        try:
            return SandboxSession(
                backend=provider.connect(sandbox_id), sandbox_id=sandbox_id
            )
        except SandboxGoneError as exc:
            logger.warning("Replacing sandbox %s: %s", sandbox_id, exc)
            replaced = True
        except Exception as exc:
            raise provider.unavailable(f"reconnect failed: {_reason(exc)}") from exc
    try:
        backend = provider.create(
            timeout_minutes=provider.lifetime_minutes, volumes=volumes
        )
    except Exception as exc:
        raise provider.unavailable(f"create failed: {_reason(exc)}") from exc
    return SandboxSession(backend=backend, sandbox_id=backend.id, replaced=replaced)


async def ensure_sandboxes_available(rows: Iterable[SandboxDB]) -> None:
    """Probe the sandbox bindings used by the readiness indicator.

    An outage is reported to the client but is not a run gate: the runtime
    opens sandboxes lazily and tool failures are returned to the model. Rows
    are deduped by id; probes are sync SDK calls, run off the loop.
    """
    seen: set = set()
    for row in rows:
        if row.id in seen:
            continue
        seen.add(row.id)
        await asyncio.to_thread(build_provider(row).check_available)


def _reason(exc: BaseException) -> str:
    return str(exc) or type(exc).__name__


class BaseSandboxProvider(ABC):
    """Template for a sandbox vendor: subclasses implement backend creation,
    cleanup, reconnect and the probe; the create → install-default-packages
    choreography lives here once."""

    def __init__(
        self,
        config: SandboxConfigBase,
        *,
        sandbox_id: str | None = None,
        name: str | None = None,
    ) -> None:
        self.config = config
        # The workspace row this provider was built from — for error bodies.
        self.sandbox_id = sandbox_id
        self.name = name

    def unavailable(self, reason: str) -> SandboxUnavailableError:
        return SandboxUnavailableError(self.sandbox_id, self.name, reason)

    @property
    def lifetime_minutes(self) -> int:
        """Requested lifetime for a newly created provider sandbox."""
        return DEFAULT_TIMEOUT_MINUTES

    def check_available(self) -> None:
        """Raise `SandboxUnavailableError` unless the provider answers a cheap
        probe. Any failure counts: unreachable, refusing, misconfigured."""
        try:
            self._probe()
        except Exception as exc:
            raise self.unavailable(_reason(exc)) from exc

    @abstractmethod
    def _probe(self) -> None:
        """The cheapest call that proves the provider can serve sandboxes."""

    def create(
        self, *, timeout_minutes: int, volumes: Sequence[PersistentVolume] = ()
    ) -> BaseSandbox:
        backend = self._create_backend(timeout_minutes=timeout_minutes, volumes=volumes)
        try:
            # `id` is a metadata lookup on some providers, so it can fail —
            # and it used to be read by `open_sandbox`, outside this boundary,
            # which left the sandbox running with nobody holding its id and
            # the run escaping without SandboxUnavailableError.
            _ = backend.id
            install_default_packages(backend, list(self.config.default_packages))
        except Exception:
            # Don't leak a running sandbox the caller never got an ID for.
            try:
                self._destroy_backend(backend)
            except Exception:  # noqa: BLE001 — best-effort cleanup; the original error is re-raised
                logger.warning("Failed to clean up sandbox after create failure")
            raise
        return backend

    @abstractmethod
    def _create_backend(
        self, *, timeout_minutes: int, volumes: Sequence[PersistentVolume]
    ) -> BaseSandbox: ...

    def destroy(self, backend: BaseSandbox) -> None:
        self._destroy_backend(backend)

    @abstractmethod
    def _destroy_backend(self, backend: BaseSandbox) -> None: ...

    @abstractmethod
    def connect(self, sandbox_id: str) -> BaseSandbox:
        """Reconnect to an existing sandbox. Raise ``SandboxGoneError`` when
        it no longer exists and cannot be restored; anything else propagates."""
        ...


def build_provider(sandbox: SandboxDB) -> BaseSandboxProvider:
    """Build the vendor provider for one workspace sandbox row.

    Decrypts the stored credential and re-validates the row through the
    typed config union, so a provider never sees an unvalidated config. A row
    that no longer validates (e.g. secret cleared) is reported as unavailable
    rather than crashing the caller with a parse error.
    """
    try:
        secret = (
            decrypt_value(sandbox.encrypted_secret)
            if sandbox.encrypted_secret
            else None
        )
        config = validate_config(
            sandbox.provider, url=sandbox.url, secret=secret, config=sandbox.config
        )
    except Exception as exc:
        raise SandboxUnavailableError(
            str(sandbox.id), sandbox.name, f"invalid configuration: {_reason(exc)}"
        ) from exc
    return build_provider_from_config(
        config,
        sandbox_id=str(sandbox.id),
        name=sandbox.name,
    )


def build_provider_from_config(
    config: SandboxConfig,
    *,
    sandbox_id: str | None = None,
    name: str | None = None,
) -> BaseSandboxProvider:
    """Build a provider from validated config, including unsaved form drafts."""
    # Function-level imports: provider modules import helpers from this module,
    # so resolving them lazily avoids an import cycle.
    from app.sandbox.cloudrun.provider import CloudRunProvider
    from app.sandbox.daytona.provider import DaytonaProvider
    from app.sandbox.opensandbox.provider import OpenSandboxProvider

    providers: dict[SandboxProviderType, type[BaseSandboxProvider]] = {
        SandboxProviderType.opensandbox: OpenSandboxProvider,
        SandboxProviderType.cloudrun: CloudRunProvider,
        SandboxProviderType.daytona: DaytonaProvider,
    }
    return providers[SandboxProviderType(config.provider)](
        config,
        sandbox_id=sandbox_id,
        name=name,
    )


def install_default_packages(backend: BaseSandbox, packages: list[str]) -> None:
    """Install a provider's default packages into a fresh sandbox.

    ``packages`` is admin-controlled workspace config, not user input, and
    the command runs inside the sandbox's own isolation boundary.
    """
    if not packages:
        return
    # A shell command, not SQL — security analyzers pattern-match on
    # string-built arguments to functions named `execute`.
    install_command = "pip install " + " ".join(packages)  # nosemgrep
    result = backend.execute(install_command, timeout=120)  # nosemgrep
    if result.exit_code != 0:
        raise RuntimeError(f"Failed to install default packages: {result.output}")
