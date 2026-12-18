"""Build and preview a codebase's working copy, and list its releases.

A build and a preview are background processes of the working copy's host
(the conversation's sandbox, or the desktop computer). What runs is kept in
Redis per working copy; a preview is reached through an unguessable token
(`preview_proxy.py`).
"""

from __future__ import annotations

import json
import secrets
from contextlib import suppress
from datetime import UTC, datetime
from uuid import UUID

import httpx
from fastapi import Depends

from app.codebases import docker
from app.codebases.build import Detected, compose_services, detect, suggest
from app.codebases.hosts import CodeHost, CodeHostError, SandboxCodeHost
from app.codebases.models import CodebaseDB, CodebaseSource
from app.codebases.pull_requests import ForgeError, Repository, parse_repository
from app.codebases.releases import list_releases, releases_cache_key
from app.codebases.runtime import working_copy_volume
from app.codebases.schemas import (
    CodebaseBuildConfig,
    CodebaseBuildOutput,
    CodebaseBuildRun,
    CodebaseBuildState,
    CodebaseBuildSuggestions,
    CodebaseComposeService,
    CodebaseDockerImage,
    CodebaseDockerStatus,
    CodebasePreview,
    CodebaseReleases,
)
from app.codebases.service import BROWSE_SCOPE, CodebaseService, get_codebase_service
from app.exceptions import AlreadyExistsError, DomainValidationError, NotFoundError
from app.redis_client import get_redis
from app.threads.models import ThreadDB
from app.users.models import UserDB
from app.utils.encryption import decrypt_value


LOG_TAIL_BYTES = 24_000
STATE_TTL_SECONDS = 7 * 24 * 3600
PREVIEW_TTL_SECONDS = 12 * 3600
DETECT_CACHE_SECONDS = 120
RELEASES_CACHE_SECONDS = 60
PROBE_TIMEOUT = 2.0
# Each costs a sandbox command (about a second), and the state is polled.
DOCKER_PROBE_CACHE_SECONDS = 30
COMPOSE_PS_CACHE_SECONDS = 10


def preview_key(token: str) -> str:
    return f"codebase:preview:{token}"


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _domain_error(exc: CodeHostError) -> Exception:
    if exc.code == "NOT_FOUND":
        return NotFoundError(exc.message)
    return DomainValidationError(exc.message)


def _uses_docker(config: CodebaseBuildConfig) -> bool:
    return config.runtime in ("dockerfile", "compose")


def _in_sandbox(host: CodeHost) -> bool:
    return isinstance(host, SandboxCodeHost)


class CodebaseBuildService:
    def __init__(self, codebases: CodebaseService):
        self.codebases = codebases
        self.workspace_id = codebases.workspace_id
        self.redis = get_redis()

    # -- working copy ------------------------------------------------------------

    async def _open(
        self,
        codebase_id: UUID,
        user: UserDB,
        thread_id: str | None,
        *,
        acting: bool,
        create: bool = False,
    ) -> tuple[CodebaseDB, CodeHost | None, str | None, str]:
        codebase, thread, host, reason = await self.codebases.open_working_copy(
            codebase_id, user, thread_id, create=create
        )
        # Outside a conversation the commands run on the codebase itself.
        if acting and thread is None:
            self.codebases.ensure_can_edit(codebase, user)
        return codebase, host, reason, self._scope(thread)

    @staticmethod
    def _scope(thread: ThreadDB | None) -> str:
        return thread.id if thread is not None else BROWSE_SCOPE

    def _state_key(self, codebase_id: UUID, scope: str) -> str:
        return f"codebase:build:{self.workspace_id}:{codebase_id}:{scope}"

    async def _record(self, codebase_id: UUID, scope: str) -> dict:
        raw = await self.redis.get(self._state_key(codebase_id, scope))
        return json.loads(raw) if raw else {}

    async def _save(self, codebase_id: UUID, scope: str, record: dict) -> None:
        await self.redis.set(
            self._state_key(codebase_id, scope),
            json.dumps(record),
            ex=STATE_TTL_SECONDS,
        )

    async def _config(
        self, codebase: CodebaseDB, host: CodeHost, scope: str, *, fresh: bool = False
    ) -> tuple[CodebaseBuildConfig, bool, str | None]:
        """`fresh` reads the files again: the agent may just have added the
        Compose file a preview is about to start."""
        if codebase.build_config is not None:
            return (
                CodebaseBuildConfig.model_validate(codebase.build_config),
                False,
                None,
            )
        key = f"codebase:build-detect:{self.workspace_id}:{codebase.id}:{scope}"
        cached = None if fresh else await self.redis.get(key)
        if cached:
            data = json.loads(cached)
            return (
                CodebaseBuildConfig.model_validate(data["config"]),
                True,
                data["framework"],
            )
        detected: Detected = await detect(host)
        await self.redis.set(
            key,
            json.dumps(
                {
                    "config": detected.config.model_dump(),
                    "framework": detected.framework,
                }
            ),
            ex=DETECT_CACHE_SECONDS,
        )
        return detected.config, True, detected.framework

    # -- state -------------------------------------------------------------------

    async def _build_run(self, host: CodeHost, entry: dict | None) -> CodebaseBuildRun:
        if not entry:
            return CodebaseBuildRun()
        run = CodebaseBuildRun(
            command=entry.get("command"), started_at=entry.get("started_at")
        )
        try:
            status = await host.process_status(
                entry["process_id"], tail_bytes=LOG_TAIL_BYTES
            )
        except CodeHostError:
            # The process is gone with its host (a restarted desktop backend).
            run.status = "stopped"
            return run
        run.log = status.output
        run.exit_code = status.exit_code
        # A killed build never records its exit code: check the stop first.
        if entry.get("stopped"):
            run.status = "stopped"
        elif status.running:
            run.status = "running"
        else:
            run.status = "succeeded" if status.exit_code == 0 else "failed"
        return run

    async def _answers(self, token: str) -> bool:
        raw = await self.redis.get(preview_key(token))
        if not raw:
            return False
        target = json.loads(raw)
        try:
            async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
                response = await client.get(
                    target["url"] + "/", headers=target["headers"]
                )
        except httpx.HTTPError:
            return False
        # A proxy in front of a server that does not listen yet answers 502.
        return response.status_code not in (502, 503, 504)

    async def _preview(self, host: CodeHost, entry: dict | None) -> CodebasePreview:
        if not entry:
            return CodebasePreview()
        preview = CodebasePreview(
            command=entry.get("command"),
            started_at=entry.get("started_at"),
            token=entry.get("token"),
        )
        try:
            status = await host.process_status(
                entry["process_id"], tail_bytes=LOG_TAIL_BYTES
            )
        except CodeHostError:
            preview.status = "failed"
            preview.token = None
            return preview
        preview.log = status.output
        if not status.running:
            preview.status = "failed"
            preview.token = None
            return preview
        await self.redis.expire(preview_key(entry["token"]), PREVIEW_TTL_SECONDS)
        preview.status = (
            "running" if await self._answers(entry["token"]) else "starting"
        )
        return preview

    async def _output(
        self,
        host: CodeHost,
        config: CodebaseBuildConfig,
        record: dict,
        build: CodebaseBuildRun,
    ) -> tuple[CodebaseBuildOutput | None, bool]:
        """The output folder, and whether `record` changed. Looking costs a
        sandbox command: it is done again only once a new build is over."""
        if not config.output_dir:
            return None, False
        entry = record.get("build") or {}
        checked = record.get("output") or {}
        after = entry.get("process_id") if build.status != "running" else None
        if checked.get("path") == config.output_dir and (
            build.status == "running" or checked.get("after") == after
        ):
            return CodebaseBuildOutput(
                path=config.output_dir, exists=bool(checked.get("exists"))
            ), False
        try:
            exists = await host.is_dir(host.relative(config.output_dir))
        except CodeHostError:
            exists = False
        record["output"] = {"path": config.output_dir, "exists": exists, "after": after}
        return CodebaseBuildOutput(path=config.output_dir, exists=exists), True

    # -- Docker ------------------------------------------------------------------

    def _names(self, codebase: CodebaseDB, scope: str) -> docker.DockerNames:
        return docker.docker_names(codebase.id, scope)

    async def _docker_status(
        self, codebase: CodebaseDB, host: CodeHost, scope: str
    ) -> CodebaseDockerStatus:
        key = f"codebase:docker:{self.workspace_id}:{codebase.id}:{scope}"
        cached = await self.redis.get(key)
        if cached:
            return CodebaseDockerStatus.model_validate_json(cached)
        status = await docker.probe(host, sandbox=_in_sandbox(host))
        await self.redis.set(
            key, status.model_dump_json(), ex=DOCKER_PROBE_CACHE_SECONDS
        )
        return status

    async def _require_docker(
        self, codebase: CodebaseDB, host: CodeHost, scope: str
    ) -> None:
        status = await self._docker_status(codebase, host, scope)
        if status.available:
            return
        if status.problem == "sandbox_disabled":
            raise DomainValidationError(
                "This sandbox has no access to Docker. An admin can turn on "
                "Docker access in the sandbox's settings."
            )
        raise DomainValidationError(
            "Docker is not running on this computer. Start Docker and try again."
        )

    async def _image(
        self,
        codebase: CodebaseDB,
        host: CodeHost,
        scope: str,
        record: dict,
        build: CodebaseBuildRun,
    ) -> tuple[CodebaseDockerImage | None, bool]:
        """The built image, and whether `record` changed. Looked up again
        only once a build (or a preview, which builds) is over."""
        processes = [
            (record.get(kind) or {}).get("process_id") for kind in ("build", "preview")
        ]
        after = ":".join(str(pid) for pid in processes)
        checked = record.get("image")
        if build.status == "running" or (checked and checked.get("after") == after):
            data = (checked or {}).get("value")
            return (CodebaseDockerImage.model_validate(data) if data else None), False
        found = await docker.image(host, self._names(codebase, scope))
        record["image"] = {
            "after": after,
            "value": found.model_dump(mode="json") if found else None,
        }
        return found, True

    async def _services(
        self,
        codebase: CodebaseDB,
        host: CodeHost,
        scope: str,
        config: CodebaseBuildConfig,
    ) -> list[CodebaseComposeService]:
        key = f"codebase:compose-ps:{self.workspace_id}:{codebase.id}:{scope}"
        cached = await self.redis.get(key)
        if cached:
            return [
                CodebaseComposeService.model_validate(item)
                for item in json.loads(cached)
            ]
        services = await docker.compose_services(
            host, self._names(codebase, scope), config.compose_service
        )
        await self.redis.set(
            key,
            json.dumps([service.model_dump() for service in services]),
            ex=COMPOSE_PS_CACHE_SECONDS,
        )
        return services

    async def _forget_services(self, codebase: CodebaseDB, scope: str) -> None:
        await self.redis.delete(
            f"codebase:compose-ps:{self.workspace_id}:{codebase.id}:{scope}"
        )

    async def state(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildState:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=False
        )
        if host is None:
            return CodebaseBuildState(available=False, reason=reason)
        return await self._state(codebase, host, scope)

    async def _state(
        self, codebase: CodebaseDB, host: CodeHost, scope: str
    ) -> CodebaseBuildState:
        try:
            config, detected, framework = await self._config(codebase, host, scope)
            record = await self._record(codebase.id, scope)
            entry = record.get("build")
            # A build of another runtime says nothing about this one.
            if entry and entry.get("runtime", "commands") != config.runtime:
                entry = None
            build = await self._build_run(host, entry)
            preview = await self._preview(host, record.get("preview"))
            output, changed = await self._output(host, config, record, build)
            state = CodebaseBuildState(
                available=True,
                config=config,
                detected=detected,
                framework=framework,
                build=build,
                preview=preview,
                output=output,
            )
            if _uses_docker(config):
                state.docker = await self._docker_status(codebase, host, scope)
                if state.docker.available and config.runtime == "dockerfile":
                    state.image, image_changed = await self._image(
                        codebase, host, scope, record, build
                    )
                    changed = changed or image_changed
                if (
                    state.docker.available
                    and config.runtime == "compose"
                    and record.get("preview")
                ):
                    state.services = await self._services(codebase, host, scope, config)
            if changed:
                await self._save(codebase.id, scope, record)
            return state
        except CodeHostError as exc:
            return CodebaseBuildState(available=False, reason=exc.message)

    async def detected(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildSuggestions:
        """What the repository suggests, whatever the codebase is set to."""
        _, host, reason, _ = await self._open(
            codebase_id, user, thread_id, acting=False
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        try:
            found = await suggest(host)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        return CodebaseBuildSuggestions(
            commands=found.commands.config,
            dockerfile=found.dockerfile.config if found.dockerfile else None,
            compose=found.compose.config if found.compose else None,
            compose_services=found.compose_services,
        )

    # -- build -------------------------------------------------------------------

    async def start_build(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildState:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=True, create=True
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        try:
            await host.ensure_ready()
            config, _, _ = await self._config(codebase, host, scope)
            if _uses_docker(config):
                await self._require_docker(codebase, host, scope)
                notes = (
                    await docker.ensure_env_files(host, config)
                    if config.runtime == "compose"
                    else []
                )
                script = docker.with_notes(
                    docker.build_script(
                        config,
                        self._names(codebase, scope),
                        host,
                        sandbox=_in_sandbox(host),
                    ),
                    notes,
                )
                command, display = script.body, script.display
            elif config.build_command:
                command = display = config.build_command
            else:
                raise DomainValidationError(
                    "This project has no build command. Configure one first."
                )
            record = await self._record(codebase.id, scope)
            current = await self._build_run(host, record.get("build"))
            if current.status == "running":
                raise AlreadyExistsError("A build is already running")
            process_id = await host.start_process(command)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        record["build"] = {
            "process_id": process_id,
            "command": display,
            "started_at": _now(),
            "runtime": config.runtime,
        }
        await self._save(codebase.id, scope, record)
        return await self._state(codebase, host, scope)

    async def stop_build(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildState:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=True
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        record = await self._record(codebase.id, scope)
        entry = record.get("build")
        if entry:
            with suppress(CodeHostError):
                await host.stop_process(entry["process_id"])
            entry["stopped"] = True
            await self._save(codebase.id, scope, record)
        return await self._state(codebase, host, scope)

    async def output_archive(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> tuple[str, bytes]:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=False
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        try:
            await host.ensure_ready()
            config, _, _ = await self._config(codebase, host, scope)
            if not config.output_dir:
                raise DomainValidationError(
                    "This project has no output folder configured."
                )
            data = await host.archive(config.output_dir)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        folder = config.output_dir.strip("/").replace("/", "-") or "output"
        return f"{codebase.name}-{folder}.tar.gz", data

    # -- preview -----------------------------------------------------------------

    async def _stop_preview(
        self,
        codebase: CodebaseDB,
        host: CodeHost,
        scope: str,
        entry: dict | None,
        *,
        keep_services: bool = False,
    ) -> None:
        if not entry:
            return
        await self.redis.delete(preview_key(entry["token"]))
        with suppress(CodeHostError):
            await host.stop_process(entry["process_id"])
        runtime = entry.get("runtime")
        if runtime in ("dockerfile", "compose"):
            # Stopping the log follower leaves the containers running.
            with suppress(CodeHostError):
                await docker.stop(
                    host,
                    CodebaseBuildConfig(runtime=runtime),
                    self._names(codebase, scope),
                    sandbox=_in_sandbox(host),
                    keep_services=keep_services and runtime == "compose",
                )
            await self._forget_services(codebase, scope)

    async def start_preview(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildState:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=True, create=True
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        record = await self._record(codebase.id, scope)
        try:
            await host.ensure_ready()
            config, _, _ = await self._config(codebase, host, scope, fresh=True)
            if _uses_docker(config):
                await self._require_docker(codebase, host, scope)
                port = await host.preview_port()
                services: list[str] = []
                mounts = None
                notes: list[str] = []
                if config.runtime == "compose":
                    notes = await docker.ensure_env_files(host, config)
                if config.runtime == "compose" and config.compose_file:
                    raw = await host.read_bytes(config.compose_file)
                    services = list(compose_services(raw or b""))
                if config.runtime == "compose" and _in_sandbox(host):
                    mounts = await docker.volume_mounts(
                        host, config, working_copy_volume(scope).name
                    )
                script = docker.with_notes(
                    docker.preview_script(
                        config,
                        self._names(codebase, scope),
                        host,
                        sandbox=_in_sandbox(host),
                        port=port,
                        services=services,
                        mounts=mounts,
                    ),
                    notes,
                )
                command, display = script.body, script.display
            elif config.preview_command:
                port = config.preview_port or await host.preview_port()
                # A preview shows the code as it is now: build it first.
                display = (
                    f"{config.build_command} && {config.preview_command}"
                    if config.build_command
                    else config.preview_command
                )
                command = f"export PORT={port} HOST=0.0.0.0\n{display}"
            else:
                raise DomainValidationError(
                    "This project has no preview command. Configure one first."
                )
            await self._stop_preview(
                codebase,
                host,
                scope,
                record.get("preview"),
                keep_services=config.runtime == "compose",
            )
            url, headers = await host.preview_target(port)
            upstream_host = await host.preview_upstream_host(port, url)
            process_id = await host.start_process(command)
        except CodeHostError as exc:
            raise _domain_error(exc) from exc
        await self._forget_services(codebase, scope)
        # Lowercase hex: the token is a DNS label of the preview's host.
        token = secrets.token_hex(12)
        await self.redis.set(
            preview_key(token),
            json.dumps(
                {"url": url, "headers": headers, "upstream_host": upstream_host}
            ),
            ex=PREVIEW_TTL_SECONDS,
        )
        record["preview"] = {
            "process_id": process_id,
            "command": display,
            "started_at": _now(),
            "token": token,
            "port": port,
            "runtime": config.runtime,
        }
        await self._save(codebase.id, scope, record)
        return await self._state(codebase, host, scope)

    async def stop_preview(
        self, codebase_id: UUID, user: UserDB, thread_id: str | None
    ) -> CodebaseBuildState:
        codebase, host, reason, scope = await self._open(
            codebase_id, user, thread_id, acting=True
        )
        if host is None:
            raise DomainValidationError(reason or "The working copy is not available")
        record = await self._record(codebase.id, scope)
        await self._stop_preview(codebase, host, scope, record.pop("preview", None))
        await self._save(codebase.id, scope, record)
        return await self._state(codebase, host, scope)

    # -- releases ----------------------------------------------------------------

    async def _repository(
        self, codebase_id: UUID, user: UserDB
    ) -> tuple[Repository | None, str | None]:
        codebase = await self.codebases.get_visible(codebase_id, user)
        repository = (
            parse_repository(codebase.git_url)
            if codebase.source == CodebaseSource.git
            else None
        )
        token = (
            decrypt_value(codebase.encrypted_token)
            if codebase.encrypted_token
            else None
        )
        return repository, token

    async def releases(self, codebase_id: UUID, user: UserDB) -> CodebaseReleases:
        repository, token = await self._repository(codebase_id, user)
        if repository is None:
            return CodebaseReleases(available=False)
        key = releases_cache_key(self.workspace_id, codebase_id)
        cached = await self.redis.get(key)
        if cached:
            return CodebaseReleases.model_validate_json(cached)
        result = CodebaseReleases(
            available=True, forge=repository.forge, repository=repository.path
        )
        try:
            result.items = await list_releases(repository, token)
        except (ForgeError, httpx.HTTPError) as exc:
            result.error = str(exc) or type(exc).__name__
        await self.redis.set(key, result.model_dump_json(), ex=RELEASES_CACHE_SECONDS)
        return result

    async def release_source(
        self, codebase_id: UUID, user: UserDB
    ) -> tuple[Repository, str | None]:
        repository, token = await self._repository(codebase_id, user)
        if repository is None or repository.forge != "github":
            raise NotFoundError("This codebase has no GitHub releases")
        return repository, token


def get_codebase_build_service(
    codebases: CodebaseService = Depends(get_codebase_service),
) -> CodebaseBuildService:
    return CodebaseBuildService(codebases)
