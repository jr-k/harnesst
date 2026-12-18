"""A codebase's releases on GitHub or GitLab, and their downloads.

GitHub's asset URLs need the codebase's token for a private repository, so
they are downloaded through the backend; GitLab's release links point
wherever the release author put them and are left as they are.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.codebases.pull_requests import (
    GITHUB_API_ROOT,
    REQUEST_TIMEOUT,
    ForgeError,
    Repository,
    forge_headers,
    forge_message,
    parse_datetime,
)
from app.codebases.schemas import CodebaseRelease, CodebaseReleaseAsset


MAX_RELEASES = 20
DOWNLOAD_TIMEOUT = httpx.Timeout(30.0, read=300.0)


def releases_cache_key(workspace_id: object, codebase_id: object) -> str:
    return f"codebase:releases:{workspace_id}:{codebase_id}"


def _github(data: dict[str, Any]) -> CodebaseRelease:
    return CodebaseRelease(
        name=data.get("name") or data.get("tag_name") or "",
        tag=data.get("tag_name") or "",
        url=data.get("html_url") or "",
        published_at=parse_datetime(data.get("published_at") or data.get("created_at")),
        draft=bool(data.get("draft")),
        prerelease=bool(data.get("prerelease")),
        author=(data.get("author") or {}).get("login"),
        assets=[
            CodebaseReleaseAsset(
                id=str(asset["id"]),
                name=asset.get("name") or str(asset["id"]),
                size=asset.get("size"),
                download_count=asset.get("download_count"),
                url=asset.get("browser_download_url") or "",
                proxied=True,
            )
            for asset in data.get("assets") or []
        ],
    )


def _gitlab(data: dict[str, Any]) -> CodebaseRelease:
    assets = data.get("assets") or {}
    links = [
        CodebaseReleaseAsset(
            id=str(link.get("id") or link.get("name")),
            name=link.get("name") or link.get("url") or "",
            url=link.get("direct_asset_url") or link.get("url") or "",
        )
        for link in assets.get("links") or []
    ]
    sources = [
        CodebaseReleaseAsset(
            id=f"source-{source.get('format')}",
            name=f"Source code ({source.get('format')})",
            url=source.get("url") or "",
        )
        for source in assets.get("sources") or []
    ]
    return CodebaseRelease(
        name=data.get("name") or data.get("tag_name") or "",
        tag=data.get("tag_name") or "",
        url=(data.get("_links") or {}).get("self") or "",
        published_at=parse_datetime(data.get("released_at") or data.get("created_at")),
        prerelease=bool(data.get("upcoming_release")),
        author=(data.get("author") or {}).get("username"),
        assets=links + sources,
    )


async def list_releases(
    repository: Repository, token: str | None
) -> list[CodebaseRelease]:
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
        if repository.forge == "github":
            response = await client.get(
                f"{GITHUB_API_ROOT}/repos/{repository.path}/releases",
                params={"per_page": MAX_RELEASES},
                headers=forge_headers("github", token),
            )
        else:
            project = quote(repository.path, safe="")
            response = await client.get(
                f"https://{repository.host}/api/v4/projects/{project}/releases",
                params={"per_page": MAX_RELEASES},
                headers=forge_headers("gitlab", token),
            )
        if response.status_code >= 400:
            raise ForgeError(forge_message(response))
        data = response.json()
    parse = _github if repository.forge == "github" else _gitlab
    return [parse(item) for item in data if isinstance(item, dict)]


@dataclass
class AssetDownload:
    name: str
    size: int | None
    body: AsyncIterator[bytes]
    close: Callable[[], Awaitable[None]]


async def open_github_asset(
    repository: Repository, token: str | None, asset_id: str
) -> AssetDownload:
    """GitHub answers with a redirect to signed storage, which httpx follows
    without the Authorization header. The caller closes the download."""
    client = httpx.AsyncClient(timeout=DOWNLOAD_TIMEOUT, follow_redirects=True)
    try:
        url = f"{GITHUB_API_ROOT}/repos/{repository.path}/releases/assets/{asset_id}"
        meta = await client.get(url, headers=forge_headers("github", token))
        if meta.status_code >= 400:
            raise ForgeError(forge_message(meta))
        info = meta.json()
        headers = {
            **forge_headers("github", token),
            "Accept": "application/octet-stream",
        }
        response = await client.send(
            client.build_request("GET", url, headers=headers), stream=True
        )
        if response.status_code >= 400:
            await response.aread()
            await response.aclose()
            raise ForgeError(forge_message(response))
    except BaseException:
        await client.aclose()
        raise

    async def close() -> None:
        await response.aclose()
        await client.aclose()

    return AssetDownload(
        name=info.get("name") or asset_id,
        size=info.get("size"),
        body=response.aiter_bytes(),
        close=close,
    )
