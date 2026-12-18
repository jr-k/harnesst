"""How to build and preview a project, guessed from its files.

The guess is a starting point the user can override on the codebase
(`CodebaseDB.build_config`). A Compose file or a Dockerfile wins over the
language's own tooling. Preview commands serve on `$PORT`, bound to 0.0.0.0
so the sandbox's proxy can reach them.
"""

from __future__ import annotations

import asyncio
import json
import re
from dataclasses import dataclass

import yaml  # type: ignore[import-untyped]

from app.codebases.hosts import CodeHost, CodeHostError
from app.codebases.schemas import CodebaseBuildConfig


@dataclass(frozen=True)
class Detected:
    config: CodebaseBuildConfig
    framework: str | None


NOTHING = Detected(CodebaseBuildConfig(), None)

VITE_PREVIEW = "npx vite preview --host 0.0.0.0 --port $PORT --strictPort"


async def _read(host: CodeHost, path: str) -> bytes | None:
    try:
        return await host.read_bytes(path)
    except CodeHostError:
        return None


async def _exists(host: CodeHost, *paths: str) -> bool:
    for path in paths:
        if await _read(host, path) is not None:
            return True
    return False


async def _node(host: CodeHost, manifest: bytes) -> Detected:
    try:
        package = json.loads(manifest)
    except ValueError:
        return NOTHING
    if not isinstance(package, dict):
        return NOTHING
    scripts = package.get("scripts") or {}
    deps = {
        **(package.get("devDependencies") or {}),
        **(package.get("dependencies") or {}),
    }

    if await _exists(host, "pnpm-lock.yaml"):
        install, run = "pnpm install --frozen-lockfile", "pnpm run"
    elif await _exists(host, "yarn.lock"):
        install, run = "yarn install --frozen-lockfile", "yarn run"
    elif await _exists(host, "bun.lock", "bun.lockb"):
        install, run = "bun install", "bun run"
    elif await _exists(host, "package-lock.json"):
        install, run = "npm ci", "npm run"
    else:
        install, run = "npm install", "npm run"
    build = f"{install} && {run} build" if "build" in scripts else install

    def config(preview: str | None, output: str | None) -> CodebaseBuildConfig:
        return CodebaseBuildConfig(
            build_command=build, preview_command=preview, output_dir=output
        )

    if "next" in deps:
        return Detected(config("npx next start -H 0.0.0.0 -p $PORT", None), "Next.js")
    if "nuxt" in deps:
        return Detected(
            config("HOST=0.0.0.0 node .output/server/index.mjs", ".output"), "Nuxt"
        )
    if "astro" in deps:
        return Detected(
            config("npx astro preview --host 0.0.0.0 --port $PORT", "dist"), "Astro"
        )
    if "@sveltejs/kit" in deps:
        return Detected(config(VITE_PREVIEW, "build"), "SvelteKit")
    if "vite" in deps:
        return Detected(config(VITE_PREVIEW, "dist"), "Vite")
    if "react-scripts" in deps:
        return Detected(
            config("npx --yes serve -s build -l tcp://0.0.0.0:$PORT", "build"),
            "Create React App",
        )
    if "preview" in scripts:
        return Detected(config(f"{run} preview", None), "Node.js")
    if "start" in scripts:
        return Detected(config(f"HOST=0.0.0.0 {run} start", None), "Node.js")
    return Detected(config(None, "dist" if "build" in scripts else None), "Node.js")


async def _commands(host: CodeHost) -> Detected:
    manifest = await _read(host, "package.json")
    if manifest is not None:
        return await _node(host, manifest)
    if await _exists(host, "index.html"):
        return Detected(
            CodebaseBuildConfig(
                preview_command="python3 -m http.server $PORT --bind 0.0.0.0"
            ),
            "Static site",
        )
    if await _exists(host, "Cargo.toml"):
        return Detected(
            CodebaseBuildConfig(
                build_command="cargo build --release", output_dir="target/release"
            ),
            "Rust",
        )
    if await _exists(host, "go.mod"):
        return Detected(
            CodebaseBuildConfig(
                build_command="go build -o dist/ ./...", output_dir="dist"
            ),
            "Go",
        )
    if await _exists(host, "pyproject.toml", "setup.py"):
        return Detected(
            CodebaseBuildConfig(
                build_command="python3 -m pip wheel --no-deps -w dist .",
                output_dir="dist",
            ),
            "Python",
        )
    return NOTHING


# -- Docker --------------------------------------------------------------------

COMPOSE_FILES = (
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
)
DOCKERFILES = ("Dockerfile", "dockerfile")

_EXPOSE = re.compile(r"^\s*EXPOSE\s+(\S+)", re.IGNORECASE | re.MULTILINE)
_DEFAULTED = re.compile(r"\$\{[^}:]*:?-(\d+)\}")


class _ComposeLoader(yaml.SafeLoader):
    """Reads Compose files whatever their custom tags (`!reset`, ...)."""


_ComposeLoader.add_multi_constructor("!", lambda loader, suffix, node: None)


def compose_services(raw: bytes) -> dict[str, dict]:
    """A Compose file's services by name; empty when it does not parse."""
    try:
        data = yaml.load(raw, Loader=_ComposeLoader)
    except yaml.YAMLError:
        return {}
    services = data.get("services") if isinstance(data, dict) else None
    if not isinstance(services, dict):
        return {}
    return {
        name: spec if isinstance(spec, dict) else {}
        for name, spec in services.items()
        if isinstance(name, str)
    }


def _port(value: object) -> int | None:
    """The container side of a `ports` / `expose` entry ("8080:80",
    "127.0.0.1:8080:80/tcp", "3000-3005", {"target": 80}...)."""
    if isinstance(value, dict):
        value = value.get("target")
    if isinstance(value, int):
        return value if 0 < value < 65_536 else None
    if not isinstance(value, str):
        return None
    text = _DEFAULTED.sub(r"\1", value).split("/")[0]
    candidate = text.rsplit(":", 1)[-1].split("-")[0].strip()
    return (
        int(candidate) if candidate.isdigit() and 0 < int(candidate) < 65_536 else None
    )


def _service_port(spec: dict) -> int | None:
    for key in ("ports", "expose"):
        entries = spec.get(key)
        if isinstance(entries, list):
            for entry in entries:
                if (port := _port(entry)) is not None:
                    return port
    return None


def dockerfile_port(content: bytes) -> int | None:
    match = _EXPOSE.search(content.decode("utf-8", "replace"))
    return _port(match.group(1)) if match else None


PREVIEW_LABEL = "harnesst.preview"


def _labelled(spec: dict) -> bool:
    labels = spec.get("labels")
    if isinstance(labels, dict):
        value = labels.get(PREVIEW_LABEL)
    elif isinstance(labels, list):
        value = next(
            (
                entry.partition("=")[2]
                for entry in labels
                if isinstance(entry, str) and entry.partition("=")[0] == PREVIEW_LABEL
            ),
            None,
        )
    else:
        value = None
    return str(value).strip().lower() in ("true", "1", "yes")


def _previewed_service(services: dict[str, dict]) -> str | None:
    """The service a preview most likely wants: the one labelled
    `harnesst.preview`, else one built from the repository that listens on a
    port (not the database beside it), else one that publishes a port, else
    one built from the repository, else the first."""
    tests = (
        _labelled,
        lambda spec: bool(spec.get("build")) and _service_port(spec) is not None,
        lambda spec: bool(spec.get("ports")),
        lambda spec: bool(spec.get("build")),
    )
    for test in tests:
        for name, spec in services.items():
            if test(spec):
                return name
    return next(iter(services), None)


@dataclass(frozen=True)
class Suggestions:
    commands: Detected
    dockerfile: Detected | None
    compose: Detected | None
    compose_services: list[str]

    @property
    def best(self) -> Detected:
        """Docker first: a repository that ships one is meant to run in it."""
        return self.compose or self.dockerfile or self.commands


async def _dockerfile(host: CodeHost) -> Detected | None:
    for name in DOCKERFILES:
        content = await _read(host, name)
        if content is not None:
            return Detected(
                CodebaseBuildConfig(
                    runtime="dockerfile",
                    dockerfile=name,
                    docker_context=".",
                    container_port=dockerfile_port(content),
                ),
                "Dockerfile",
            )
    return None


async def _compose(host: CodeHost) -> tuple[Detected | None, list[str]]:
    for name in COMPOSE_FILES:
        content = await _read(host, name)
        if content is None:
            continue
        services = compose_services(content)
        service = _previewed_service(services)
        return (
            Detected(
                CodebaseBuildConfig(
                    runtime="compose",
                    compose_file=name,
                    compose_service=service,
                    container_port=(
                        _service_port(services[service]) if service else None
                    ),
                ),
                "Docker Compose",
            ),
            list(services),
        )
    return None, []


async def suggest(host: CodeHost) -> Suggestions:
    commands, dockerfile, (compose, services) = await asyncio.gather(
        _commands(host), _dockerfile(host), _compose(host)
    )
    return Suggestions(commands, dockerfile, compose, services)


async def detect(host: CodeHost) -> Detected:
    return (await suggest(host)).best
