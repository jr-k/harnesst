"""The pull requests of a conversation: the GitHub / GitLab links its messages
mention, plus the ones opened from its branch, read back from the forge.

Nothing here touches the database. A codebase's token only ever goes to its
own repository; a link to any other repository is read anonymously.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from urllib.parse import quote, urlsplit

import httpx

from app.codebases.schemas import CodebasePullRequest, PullRequestState


logger = logging.getLogger(__name__)

Forge = Literal["github", "gitlab"]

GITHUB_API_ROOT = "https://api.github.com"
MAX_PULL_REQUESTS = 30
REQUEST_TIMEOUT = 10.0

_GITHUB_PR = re.compile(
    r"https://(?:www\.)?github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)", re.IGNORECASE
)
_GITLAB_MR = re.compile(
    r"https://([\w.-]*gitlab[\w.-]*)/((?:[\w.-]+/)+[\w.-]+?)/-/merge_requests/(\d+)",
    re.IGNORECASE,
)


def cache_key(workspace_id: object, thread_id: str) -> str:
    return f"codebase:pull-requests:{workspace_id}:{thread_id}"


class ForgeError(Exception):
    """The forge refused a write; the message is the forge's own."""


@dataclass(frozen=True)
class Repository:
    forge: Forge
    host: str
    # `owner/name` on GitHub, `group/sub/name` on GitLab.
    path: str

    def same(self, host: str, path: str) -> bool:
        return self.host.lower() == host.lower() and self.path.lower() == path.lower()


@dataclass(frozen=True)
class PullRequestRef:
    forge: Forge
    host: str
    repo: str
    number: int

    @property
    def url(self) -> str:
        if self.forge == "github":
            return f"https://github.com/{self.repo}/pull/{self.number}"
        return f"https://{self.host}/{self.repo}/-/merge_requests/{self.number}"

    @property
    def key(self) -> tuple[str, str, int]:
        return (self.host.lower(), self.repo.lower(), self.number)


def parse_repository(git_url: str | None) -> Repository | None:
    """The forge repository behind a clone URL (HTTPS, `ssh://` or scp-like
    `git@host:path`), or None for a host that is neither GitHub nor GitLab."""
    if not git_url:
        return None
    raw = git_url.strip()
    scp = re.match(r"^[\w.-]+@([\w.-]+):(.+)$", raw)
    if scp:
        host, path = scp.group(1), scp.group(2)
    else:
        parts = urlsplit(raw)
        if not parts.hostname:
            return None
        host, path = parts.hostname, parts.path
    path = path.strip("/").removesuffix(".git").strip("/")
    if path.count("/") < 1:
        return None
    host = host.lower()
    if host in ("github.com", "www.github.com"):
        if path.count("/") != 1:
            return None
        return Repository(forge="github", host="github.com", path=path)
    if "gitlab" in host:
        return Repository(forge="gitlab", host=host, path=path)
    return None


def find_pull_request_refs(texts: Iterable[str]) -> list[PullRequestRef]:
    """Every pull / merge request link in `texts`, first mention first."""
    seen: dict[tuple[str, str, int], PullRequestRef] = {}
    for text in texts:
        for match in _GITHUB_PR.finditer(text):
            ref = PullRequestRef(
                "github", "github.com", match.group(1), int(match.group(2))
            )
            seen.setdefault(ref.key, ref)
        for match in _GITLAB_MR.finditer(text):
            ref = PullRequestRef(
                "gitlab", match.group(1).lower(), match.group(2), int(match.group(3))
            )
            seen.setdefault(ref.key, ref)
    return list(seen.values())


def message_texts(messages: Iterable[Any]) -> Iterable[str]:
    """The text a conversation carries: message contents and tool-call
    arguments, where a tool's PR URL usually lands."""
    for message in messages:
        content = getattr(message, "content", None)
        if isinstance(content, str):
            yield content
        elif isinstance(content, list):
            for block in content:
                if isinstance(block, str):
                    yield block
                elif isinstance(block, dict) and isinstance(block.get("text"), str):
                    yield block["text"]
        for call in getattr(message, "tool_calls", None) or []:
            args = call.get("args") if isinstance(call, dict) else None
            if args:
                yield json.dumps(args, default=str)


def forge_headers(repository_forge: Forge, token: str | None) -> dict[str, str]:
    if repository_forge == "github":
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return headers
    return {"PRIVATE-TOKEN": token} if token else {}


def parse_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _from_github(ref: PullRequestRef, data: dict[str, Any]) -> CodebasePullRequest:
    state: PullRequestState
    if data.get("merged_at"):
        state = "merged"
    elif data.get("state") == "closed":
        state = "closed"
    elif data.get("draft"):
        state = "draft"
    else:
        state = "open"
    return CodebasePullRequest(
        url=data.get("html_url") or ref.url,
        forge="github",
        repository=ref.repo,
        number=ref.number,
        title=data.get("title"),
        state=state,
        source_branch=(data.get("head") or {}).get("ref"),
        target_branch=(data.get("base") or {}).get("ref"),
        author=(data.get("user") or {}).get("login"),
        created_at=parse_datetime(data.get("created_at")),
        updated_at=parse_datetime(data.get("updated_at")),
        additions=data.get("additions"),
        deletions=data.get("deletions"),
        changed_files=data.get("changed_files"),
    )


def _from_gitlab(ref: PullRequestRef, data: dict[str, Any]) -> CodebasePullRequest:
    raw = data.get("state")
    state: PullRequestState
    if raw == "merged":
        state = "merged"
    elif raw in ("closed", "locked"):
        state = "closed"
    elif data.get("draft") or data.get("work_in_progress"):
        state = "draft"
    else:
        state = "open"
    changes = data.get("changes_count")
    return CodebasePullRequest(
        url=data.get("web_url") or ref.url,
        forge="gitlab",
        repository=ref.repo,
        number=ref.number,
        title=data.get("title"),
        state=state,
        source_branch=data.get("source_branch"),
        target_branch=data.get("target_branch"),
        author=(data.get("author") or {}).get("username"),
        created_at=parse_datetime(data.get("created_at")),
        updated_at=parse_datetime(data.get("updated_at")),
        changed_files=int(changes)
        if isinstance(changes, str) and changes.isdigit()
        else None,
    )


def _unknown(ref: PullRequestRef) -> CodebasePullRequest:
    return CodebasePullRequest(
        url=ref.url,
        forge=ref.forge,
        repository=ref.repo,
        number=ref.number,
        state="unknown",
    )


class _Forges:
    def __init__(
        self,
        client: httpx.AsyncClient,
        repository: Repository | None,
        token: str | None,
    ):
        self.client = client
        self.repository = repository
        self.token = token

    def _token_for(self, host: str, repo: str) -> str | None:
        if self.repository is not None and self.repository.same(host, repo):
            return self.token
        return None

    async def _get(self, forge: Forge, url: str, token: str | None) -> Any:
        response = await self.client.get(url, headers=forge_headers(forge, token))
        response.raise_for_status()
        return response.json()

    async def details(self, ref: PullRequestRef) -> CodebasePullRequest:
        token = self._token_for(ref.host, ref.repo)
        try:
            if ref.forge == "github":
                data = await self._get(
                    "github",
                    f"{GITHUB_API_ROOT}/repos/{ref.repo}/pulls/{ref.number}",
                    token,
                )
                return _from_github(ref, data)
            project = quote(ref.repo, safe="")
            data = await self._get(
                "gitlab",
                f"https://{ref.host}/api/v4/projects/{project}/merge_requests/{ref.number}",
                token,
            )
            return _from_gitlab(ref, data)
        except (httpx.HTTPError, ValueError) as exc:
            logger.info("Could not read %s: %s", ref.url, exc)
            return _unknown(ref)

    async def from_branch(self, branch: str) -> list[PullRequestRef]:
        """The pull requests whose head is `branch` in the codebase's own
        repository, open or not."""
        repository = self.repository
        if repository is None:
            return []
        try:
            if repository.forge == "github":
                owner = repository.path.split("/", 1)[0]
                data = await self._get(
                    "github",
                    f"{GITHUB_API_ROOT}/repos/{repository.path}/pulls"
                    f"?state=all&per_page={MAX_PULL_REQUESTS}"
                    f"&head={quote(f'{owner}:{branch}', safe='')}",
                    self.token,
                )
                key = "number"
            else:
                project = quote(repository.path, safe="")
                data = await self._get(
                    "gitlab",
                    f"https://{repository.host}/api/v4/projects/{project}/merge_requests"
                    f"?state=all&per_page={MAX_PULL_REQUESTS}"
                    f"&source_branch={quote(branch, safe='')}",
                    self.token,
                )
                key = "iid"
        except (httpx.HTTPError, ValueError) as exc:
            logger.info("Could not list pull requests of %s: %s", branch, exc)
            return []
        return [
            PullRequestRef(
                repository.forge, repository.host, repository.path, int(item[key])
            )
            for item in data
            if isinstance(item, dict) and isinstance(item.get(key), int)
        ]


async def collect_pull_requests(
    texts: Iterable[str],
    *,
    repository: Repository | None,
    branch: str | None,
    token: str | None,
) -> list[CodebasePullRequest]:
    """Newest first; a link the forge cannot read (private, rate-limited)
    is kept with an `unknown` state rather than dropped."""
    refs = {ref.key: ref for ref in find_pull_request_refs(texts)}
    async with httpx.AsyncClient(
        timeout=REQUEST_TIMEOUT, follow_redirects=True
    ) as client:
        forges = _Forges(client, repository, token)
        if branch:
            for ref in await forges.from_branch(branch):
                refs.setdefault(ref.key, ref)
        selected = list(refs.values())[:MAX_PULL_REQUESTS]
        items = await asyncio.gather(*(forges.details(ref) for ref in selected))
    return sorted(
        items,
        key=lambda item: (item.created_at is not None, item.created_at or datetime.min),
        reverse=True,
    )


def forge_message(response: httpx.Response) -> str:
    try:
        data = response.json()
    except ValueError:
        return f"HTTP {response.status_code}: {response.text[:300]}"
    parts: list[str] = []
    if isinstance(data, dict):
        message = data.get("message")
        if isinstance(message, str):
            parts.append(message)
        elif isinstance(message, list):
            parts.extend(str(item) for item in message)
        for error in data.get("errors") or []:
            parts.append(
                str(error.get("message") or error)
                if isinstance(error, dict)
                else str(error)
            )
    return f"HTTP {response.status_code}: " + ("; ".join(parts) or response.text[:300])


async def create_pull_request(
    repository: Repository,
    token: str,
    *,
    head: str,
    base: str,
    title: str,
    body: str,
    draft: bool,
) -> CodebasePullRequest:
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
        if repository.forge == "github":
            response = await client.post(
                f"{GITHUB_API_ROOT}/repos/{repository.path}/pulls",
                headers=forge_headers("github", token),
                json={
                    "title": title,
                    "head": head,
                    "base": base,
                    "body": body,
                    "draft": draft,
                },
            )
            if response.status_code >= 400:
                raise ForgeError(forge_message(response))
            data = response.json()
            ref = PullRequestRef(
                "github", repository.host, repository.path, int(data["number"])
            )
            return _from_github(ref, data)
        project = quote(repository.path, safe="")
        response = await client.post(
            f"https://{repository.host}/api/v4/projects/{project}/merge_requests",
            headers=forge_headers("gitlab", token),
            json={
                "source_branch": head,
                "target_branch": base,
                "title": f"Draft: {title}" if draft else title,
                "description": body,
            },
        )
        if response.status_code >= 400:
            raise ForgeError(forge_message(response))
        data = response.json()
        ref = PullRequestRef(
            "gitlab", repository.host, repository.path, int(data["iid"])
        )
        return _from_gitlab(ref, data)
