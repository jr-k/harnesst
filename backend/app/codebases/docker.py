"""Docker builds and previews of a working copy.

The working copy's host runs the Docker CLI against a daemon: the computer's
own on the desktop, the sandboxes' machine through a mounted socket in a
sandbox (`OpenSandboxConfig.docker_access`). Images, containers and Compose
projects are named after the codebase and the conversation, so each working
copy has its own.

A preview answers on a port of the host:
- on a computer, the container publishes its port on 127.0.0.1;
- in a sandbox, publishing would open a port on the machine every sandbox
  shares: the container stays on Docker's network, and `socat`, in the
  sandbox, relays a sandbox port to it. Bind mounts of a Compose file name
  folders of that machine, not of the sandbox: those of the working copy
  are rewritten to its volume (`volume_mounts`).
"""

from __future__ import annotations

import hashlib
import json
import posixpath
import shlex
from dataclasses import dataclass, field
from datetime import datetime
from uuid import UUID

from app.codebases.build import compose_services as parse_compose_services
from app.codebases.hosts import SANDBOX_CODE_ROOT, CodeHost, CodeHostError
from app.codebases.schemas import (
    CodebaseBuildConfig,
    CodebaseComposeService,
    CodebaseDockerImage,
    CodebaseDockerStatus,
)


PROBE_TIMEOUT_SECONDS = 20
STOP_TIMEOUT_SECONDS = 90
LIST_TIMEOUT_SECONDS = 20
# May install the Docker CLI first.
CONFIG_TIMEOUT_SECONDS = 300

# Docker Desktop, Homebrew and Colima put the CLI where an app started from
# the Finder does not look. A sandbox with Docker access has the host's
# socket folder mounted (`OpenSandboxConfig.docker_access`).
_HOST_SOCKET = "/run/docker-host/docker.sock"
_PATH = (
    'PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:'
    '/Applications/Docker.app/Contents/Resources/bin"; export PATH\n'
    f'[ -S {_HOST_SOCKET} ] && export DOCKER_HOST="unix://{_HOST_SOCKET}"'
)

_SANDBOX_TOOLS = """\
if ! command -v docker >/dev/null 2>&1 || ! command -v socat >/dev/null 2>&1; then
  echo "Installing the Docker CLI in the sandbox..."
  if [ "$(id -u)" = 0 ]; then as_root=""; else as_root="sudo -n"; fi
  if command -v apt-get >/dev/null 2>&1; then
    $as_root apt-get update -qq >/dev/null 2>&1
    for set in "docker-cli docker-compose docker-buildx socat" \\
      "docker.io docker-compose-v2 socat" "docker.io socat"; do
      $as_root env DEBIAN_FRONTEND=noninteractive \\
        apt-get install -y -qq --no-install-recommends $set >/dev/null 2>&1 && break
    done
  elif command -v apk >/dev/null 2>&1; then
    $as_root apk add --no-cache -q docker-cli docker-cli-compose docker-cli-buildx socat
  fi
  command -v docker >/dev/null 2>&1 || {
    echo "Could not install the Docker CLI in this sandbox image." >&2; exit 1; }
  command -v socat >/dev/null 2>&1 || {
    echo "Could not install socat in this sandbox image." >&2; exit 1; }
fi"""

_COMPOSE = """\
if docker compose version >/dev/null 2>&1; then compose() { docker compose "$@"; }
elif command -v docker-compose >/dev/null 2>&1; then compose() { docker-compose "$@"; }
else echo "Docker Compose is not installed." >&2; exit 1; fi"""

# The sandbox's container, as Docker knows it.
_SELF = '"$(cat /etc/hostname)"'


@dataclass(frozen=True)
class DockerNames:
    image: str
    container: str
    project: str
    # The relay's pid, in a sandbox.
    relay_pid: str
    override: str


def docker_names(codebase_id: UUID, scope: str) -> DockerNames:
    key = hashlib.sha256(f"{codebase_id}:{scope}".encode()).hexdigest()[:12]
    base = f"harnesst-{key}"
    return DockerNames(
        image=f"{base}:latest",
        container=base,
        project=base,
        relay_pid=f"/tmp/{base}.relay",
        override=f"/tmp/{base}.compose.yaml",
    )


@dataclass(frozen=True)
class Script:
    # What the user reads: the Docker command, without the plumbing.
    display: str
    body: str


def _q(value: str) -> str:
    return shlex.quote(value)


def _prelude(*, sandbox: bool, compose: bool) -> str:
    parts = [_PATH]
    if sandbox:
        parts.append(_SANDBOX_TOOLS)
    if compose:
        parts.append(_COMPOSE)
    return "\n".join(parts)


def _require(config: CodebaseBuildConfig, host: CodeHost) -> None:
    for path in (config.dockerfile, config.docker_context, config.compose_file):
        if path:
            # Raises for a path outside the working copy.
            host.relative(path)


def _docker_build(config: CodebaseBuildConfig, names: DockerNames) -> list[str]:
    return [
        "docker",
        "build",
        "-f",
        config.dockerfile or "Dockerfile",
        "-t",
        names.image,
        config.docker_context or ".",
    ]


def _compose_files(config: CodebaseBuildConfig) -> list[str]:
    return ["-f", config.compose_file or "compose.yaml"]


_ENV_TEMPLATE_SUFFIXES = (".example", ".sample", ".dist", ".template")


def _required_env_files(spec: dict) -> list[str]:
    value = spec.get("env_file")
    paths: list[str] = []
    for entry in value if isinstance(value, list) else [value]:
        if isinstance(entry, dict):
            if entry.get("required") is False:
                continue
            entry = entry.get("path")
        # An interpolated path is only known to Compose.
        if isinstance(entry, str) and entry and "$" not in entry:
            paths.append(entry)
    return paths


async def ensure_env_files(host: CodeHost, config: CodebaseBuildConfig) -> list[str]:
    """Create the env files the Compose file requires and the repository
    leaves out (a `.env` is usually ignored by Git), without which Compose
    refuses to start: a copy of the template committed next to one
    (`.env.example`...), else empty. Returns a line per file created."""
    compose_file = config.compose_file or "compose.yaml"
    raw = await host.read_bytes(compose_file)
    if raw is None:
        return []
    base = posixpath.dirname(compose_file)
    created: list[str] = []
    seen: set[str] = set()
    for spec in parse_compose_services(raw).values():
        for entry in _required_env_files(spec):
            try:
                path = host.relative(posixpath.join(base, entry), for_write=True)
            except CodeHostError:
                continue
            if path in seen:
                continue
            seen.add(path)
            if await host.read_bytes(path) is not None:
                continue
            content, source = b"", None
            for suffix in _ENV_TEMPLATE_SUFFIXES:
                found = await host.read_bytes(path + suffix)
                if found is not None:
                    content, source = found, path + suffix
                    break
            await host.write_bytes(path, content)
            created.append(
                f"{path} is not in the repository: created from {source}."
                if source
                else f"{path} is not in the repository: created empty."
            )
    return created


def with_notes(script: Script, notes: list[str]) -> Script:
    """The script, printing `notes` first: they open its logs."""
    if not notes:
        return script
    echoes = "\n".join(f"echo {_q(note)}" for note in notes)
    return Script(script.display, f"{echoes}\n{script.body}")


def build_script(
    config: CodebaseBuildConfig, names: DockerNames, host: CodeHost, *, sandbox: bool
) -> Script:
    _require(config, host)
    if config.runtime == "compose":
        argv = [*_compose_files(config), "-p", names.project, "build"]
        return Script(
            "docker compose " + shlex.join([*_compose_files(config), "build"]),
            f"{_prelude(sandbox=sandbox, compose=True)}\ncompose {shlex.join(argv)}",
        )
    argv = _docker_build(config, names)
    return Script(
        shlex.join(argv),
        f"{_prelude(sandbox=sandbox, compose=False)}\n"
        f"BUILDKIT_PROGRESS=plain {shlex.join(argv)}",
    )


def _relay(names: DockerNames, port: int, container_port: int, target: str) -> str:
    """Relay the sandbox's `port` to `container_port` of the container whose
    address `target` (a shell expression) gives."""
    return (
        f"ip={target}\n"
        '[ -n "$ip" ] || { echo "The container has no network address." >&2; exit 1; }\n'
        f"socat TCP-LISTEN:{port},fork,reuseaddr TCP:$ip:{container_port} "
        ">/dev/null 2>&1 &\n"
        f"echo $! > {_q(names.relay_pid)}"
    )


def _override(
    services: list[str],
    previewed: str,
    port: int,
    container_port: int,
    *,
    sandbox: bool,
    mounts: VolumeMounts | None = None,
) -> str:
    """A Compose override that publishes nothing but the preview, on
    127.0.0.1, and nothing at all in a sandbox; and that mounts the
    working copy's volume where the Compose file binds its folders."""
    mounts = mounts or VolumeMounts()
    lines = ["services:"]
    for name in dict.fromkeys([*services, *mounts.services]):
        lines.append(f"  {json.dumps(name)}:")
        if name == previewed and not sandbox:
            lines.append("    ports: !override")
            lines.append(f'      - "127.0.0.1:{port}:{container_port}"')
        else:
            lines.append("    ports: !reset []")
        if name in mounts.services:
            # Merged with the file's own by target: these replace its binds.
            lines.append("    volumes:")
            lines += [f"      - {json.dumps(m)}" for m in mounts.services[name]]
    if len(lines) == 1:
        lines[0] = "services: {}"
    if mounts.services:
        lines += ["volumes:", f"  {json.dumps(mounts.volume)}:", "    external: true"]
    return "\n".join(lines)


@dataclass(frozen=True)
class VolumeMounts:
    volume: str = ""
    # Service → its mounts, in the long Compose syntax.
    services: dict[str, list[dict]] = field(default_factory=dict)


_CONFIG_MARK = "HARNESST_COMPOSE_CONFIG"


async def volume_mounts(
    host: CodeHost, config: CodebaseBuildConfig, volume: str
) -> VolumeMounts:
    """In a sandbox, the Compose file's bind mounts of working-copy folders
    as mounts of the same folders in the working copy's volume. The daemon
    resolves a bind on the sandboxes' machine, where the sandbox's paths do
    not exist; the volume (`working_copy_volume`) is there. A sandbox from
    before working copies had a volume gets none."""
    result = await host.shell(
        f"{_prelude(sandbox=True, compose=True)}\n"
        f"grep -qs ' {SANDBOX_CODE_ROOT} ' /proc/mounts || exit 0\n"
        f"echo {_CONFIG_MARK}\n"
        f"compose {shlex.join(_compose_files(config))} config --format json",
        timeout=CONFIG_TIMEOUT_SECONDS,
    )
    _, marked, text = result.output.partition(_CONFIG_MARK)
    if not marked:
        if not result.ok:
            raise CodeHostError("UNAVAILABLE", result.output[-1500:])
        return VolumeMounts()
    if not result.ok:
        raise CodeHostError(
            "INVALID_ARGUMENTS",
            f"Compose could not read the file: {text.strip()[-1500:]}",
        )
    try:
        resolved = json.loads(text)
    except ValueError as exc:
        raise CodeHostError(
            "INTERNAL_ERROR", "Compose returned a configuration that is not JSON."
        ) from exc
    prefix = f"{SANDBOX_CODE_ROOT}/"
    services: dict[str, list[dict]] = {}
    for name, spec in (resolved.get("services") or {}).items():
        for entry in (spec or {}).get("volumes") or []:
            source = str(entry.get("source") or "")
            if entry.get("type") != "bind" or not source.startswith(prefix):
                continue
            mount: dict = {
                "type": "volume",
                "source": volume,
                "target": entry.get("target"),
                "volume": {"subpath": source.removeprefix(prefix)},
            }
            if entry.get("read_only"):
                mount["read_only"] = True
            services.setdefault(name, []).append(mount)
    return VolumeMounts(volume=volume, services=services)


def preview_script(
    config: CodebaseBuildConfig,
    names: DockerNames,
    host: CodeHost,
    *,
    sandbox: bool,
    port: int,
    services: list[str],
    mounts: VolumeMounts | None = None,
) -> Script:
    """Build, start in the background, then follow the logs: the preview
    process lives as long as the container (the Compose project) runs."""
    _require(config, host)
    container_port = config.container_port
    if container_port is None:
        raise CodeHostError(
            "INVALID_ARGUMENTS",
            "Set the port the container listens on to preview it.",
        )
    if config.runtime == "compose":
        service = config.compose_service
        if not service:
            raise CodeHostError(
                "INVALID_ARGUMENTS", "Choose the Compose service to preview."
            )
        files = [*_compose_files(config), "-f", names.override, "-p", names.project]
        compose = f"compose {shlex.join(files)}"
        override = _override(
            services or [service],
            service,
            port,
            container_port,
            sandbox=sandbox,
            mounts=mounts,
        )
        lines = [
            _prelude(sandbox=sandbox, compose=True),
            f"cat > {_q(names.override)} <<'HARNESST_OVERRIDE'\n{override}\nHARNESST_OVERRIDE",
            f"{compose} up --build -d --remove-orphans || exit $?",
        ]
        if sandbox:
            lines += [
                f"cid=$({compose} ps -q {_q(service)})",
                f'[ -n "$cid" ] || {{ echo "The service {service} is not running." >&2; '
                f"{compose} logs --tail 200; exit 1; }}",
                "net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}"
                "{{$k}} {{end}}' \"$cid\" | awk '{print $1}')",
                f'docker network connect "$net" {_SELF} >/dev/null 2>&1',
                _relay(
                    names,
                    port,
                    container_port,
                    "$(docker inspect -f "
                    '"{{(index .NetworkSettings.Networks \\"$net\\").IPAddress}}" "$cid")',
                ),
            ]
        lines.append(f"{compose} logs -f --tail 200")
        display = "docker compose " + shlex.join(
            [*_compose_files(config), "up", "--build"]
        )
        return Script(display, "\n".join(lines))

    build = _docker_build(config, names)
    run = ["docker", "run", "-d", "--name", names.container]
    if not sandbox:
        run += ["-p", f"127.0.0.1:{port}:{container_port}"]
    run += ["-e", f"PORT={container_port}", names.image]
    lines = [
        _prelude(sandbox=sandbox, compose=False),
        f"docker rm -f {_q(names.container)} >/dev/null 2>&1",
        f"BUILDKIT_PROGRESS=plain {shlex.join(build)} || exit $?",
        f"{shlex.join(run)} >/dev/null || exit $?",
    ]
    if sandbox:
        lines.append(
            _relay(
                names,
                port,
                container_port,
                "$(docker inspect -f '{{range .NetworkSettings.Networks}}"
                "{{.IPAddress}} {{end}}' "
                + _q(names.container)
                + " | awk '{print $1}')",
            )
        )
    lines.append(f"exec docker logs -f {_q(names.container)}")
    display = f"{shlex.join(build)} && " + shlex.join(
        ["docker", "run", "-p", str(container_port), names.image]
    )
    return Script(display, "\n".join(lines))


def stop_script(
    config: CodebaseBuildConfig,
    names: DockerNames,
    *,
    sandbox: bool,
    keep_services: bool = False,
) -> str:
    """`keep_services` leaves a Compose project up for the next preview,
    whose `up` recreates only what changed: a database keeps running."""
    lines = [_PATH]
    if sandbox:
        pid = _q(names.relay_pid)
        lines.append(f'[ -f {pid} ] && kill "$(cat {pid})" 2>/dev/null; rm -f {pid}')
    if config.runtime != "compose":
        lines.append(f"docker rm -f {_q(names.container)} >/dev/null 2>&1")
    elif not keep_services:
        lines.append(_COMPOSE)
        if sandbox:
            lines.append(
                "for net in $(docker network ls -q --filter "
                f"label=com.docker.compose.project={names.project}); do "
                f'docker network disconnect -f "$net" {_SELF} >/dev/null 2>&1; done'
            )
        lines.append(f"compose -p {_q(names.project)} down --remove-orphans")
        lines.append(f"rm -f {_q(names.override)}")
    lines.append("true")
    return "\n".join(lines)


async def stop(
    host: CodeHost,
    config: CodebaseBuildConfig,
    names: DockerNames,
    *,
    sandbox: bool,
    keep_services: bool = False,
) -> None:
    await host.shell(
        stop_script(config, names, sandbox=sandbox, keep_services=keep_services),
        timeout=STOP_TIMEOUT_SECONDS,
    )


# -- what the daemon says --------------------------------------------------------

_PROBE = f"""\
{_PATH}
if command -v docker >/dev/null 2>&1; then
  docker version --format '{{{{.Server.Version}}}}' 2>&1; exit $?
fi
{{ [ -S /var/run/docker.sock ] || [ -S {_HOST_SOCKET} ]; }} && {{ echo "-"; exit 0; }}
echo "Docker is not installed."; exit 3"""


async def probe(host: CodeHost, *, sandbox: bool) -> CodebaseDockerStatus:
    """Whether the host reaches a daemon. A sandbox with the socket but not
    the CLI yet counts: the first build installs it."""
    result = await host.shell(_PROBE, timeout=PROBE_TIMEOUT_SECONDS)
    output = result.output.strip()
    if result.ok:
        version = output.splitlines()[-1] if output else None
        return CodebaseDockerStatus(
            available=True, version=None if version == "-" else version
        )
    return CodebaseDockerStatus(
        available=False,
        problem="sandbox_disabled" if sandbox else "not_running",
        detail=output[-400:] or None,
    )


async def image(host: CodeHost, names: DockerNames) -> CodebaseDockerImage | None:
    result = await host.shell(
        f"{_PATH}\ndocker image inspect {_q(names.image)} "
        "--format '{{.Size}}|{{.Created}}'",
        timeout=LIST_TIMEOUT_SECONDS,
    )
    if not result.ok:
        return None
    size, _, created = result.output.strip().splitlines()[-1].partition("|")
    try:
        created_at = datetime.fromisoformat(created.strip().replace("Z", "+00:00"))
    except ValueError:
        created_at = None
    return CodebaseDockerImage(
        name=names.image,
        size=int(size) if size.isdigit() else None,
        created_at=created_at,
    )


def _parse_ps(output: str) -> list[dict]:
    """`compose ps --format json`: one object per line, or one array (older
    Compose releases)."""
    text = output.strip()
    if text.startswith("["):
        try:
            data = json.loads(text)
        except ValueError:
            return []
        return [item for item in data if isinstance(item, dict)]
    items = []
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("{"):
            try:
                items.append(json.loads(line))
            except ValueError:
                continue
    return items


async def compose_services(
    host: CodeHost, names: DockerNames, previewed: str | None
) -> list[CodebaseComposeService]:
    result = await host.shell(
        f"{_PATH}\n{_COMPOSE}\ncompose -p {_q(names.project)} ps -a --format json",
        timeout=LIST_TIMEOUT_SECONDS,
    )
    if not result.ok:
        return []
    services: dict[str, CodebaseComposeService] = {}
    for item in _parse_ps(result.output):
        name = str(item.get("Service") or item.get("Name") or "")
        if not name or name in services:
            continue
        services[name] = CodebaseComposeService(
            name=name,
            state=str(item.get("State") or ""),
            status=str(item.get("Status") or ""),
            previewed=name == previewed,
        )
    return sorted(
        services.values(), key=lambda service: (not service.previewed, service.name)
    )
