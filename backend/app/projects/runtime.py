from __future__ import annotations

import asyncio
import re
import shlex
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from functools import cached_property, partial
from pathlib import PurePosixPath
from uuid import UUID

from deepagents.backends.sandbox import BaseSandbox
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.projects import documents, links, tables
from app.projects.models import ProjectContextFileDB, ProjectContextFileKind
from app.projects.repository import ProjectRepository
from app.projects.schemas import ProjectContextLink
from app.users.models import WorkspaceRole
from app.visibility import ResourceVisibility, is_resource_visible_to_identity
from app.workspaces.repository import WorkspaceRepository
from skillkit.digest import bundle_digest


PROJECT_CONTEXT_ROOT = "/tmp/harnesst-project-context"
PROJECT_CONTEXT_DIGEST = ".harnesst-digest"

# The headings a conversion adds per page, slide or sheet: not a description.
_STRUCTURE_HEADING = re.compile(r"^#+\s+(?:(?:Page|Slide) \d+|Sheet: .*)$")
_PAGE_NOUNS = {
    documents.PDF_MIME: "page",
    documents.PPTX_MIME: "slide",
    documents.XLSX_MIME: "sheet",
}


def context_file_description(content: str, *, document: bool = False) -> str | None:
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if document and _STRUCTURE_HEADING.match(line):
            continue
        line = line.lstrip("#").strip()
        if line:
            return line[:200]
    return None


def text_copy_path(path: str, media_type: str | None, content: str) -> str | None:
    """Where an agent reads the text of a converted document, beside its
    original: `report.pdf` → `report.pdf.md`. None when there is no copy."""
    if media_type in documents.CONVERTED_MEDIA_TYPES and content:
        return f"{path}.md"
    return None


def context_index_line(
    path: str,
    content: str,
    kind: ProjectContextFileKind,
    file_id: UUID,
    *,
    media_type: str | None = None,
    page_count: int | None = None,
    has_original: bool = False,
) -> str:
    description = context_file_description(
        content, document=kind == ProjectContextFileKind.document
    )
    if kind == ProjectContextFileKind.document:
        return _document_index_line(
            path, content, file_id, media_type, page_count, has_original, description
        )
    label = {
        ProjectContextFileKind.todo: "todo list",
        ProjectContextFileKind.table: "table",
    }.get(kind, "markdown")
    return f"- `{PROJECT_CONTEXT_ROOT}/{path}` ({label}, file ID `{file_id}`)" + (
        f": {description}" if description is not None else ""
    )


def _document_index_line(
    path: str,
    content: str,
    file_id: UUID,
    media_type: str | None,
    page_count: int | None,
    has_original: bool,
    description: str | None,
) -> str:
    original = f"`{PROJECT_CONTEXT_ROOT}/{path}`"
    facts = [documents.document_label(media_type)]
    noun = _PAGE_NOUNS.get(media_type or "")
    if noun is not None and page_count:
        facts.append(f"{page_count} {noun}{'s' if page_count > 1 else ''}")
    facts.append(f"file ID `{file_id}`")
    summary = f": {description}" if description is not None else ""
    text_path = text_copy_path(path, media_type, content) if has_original else None
    if not has_original:
        return f"- {original} ({', '.join(facts)}){summary}"
    if text_path is not None:
        return (
            f"- `{PROJECT_CONTEXT_ROOT}/{text_path}` (text extracted from {original}, "
            f"{', '.join(facts)}){summary}"
        )
    if documents.is_image(media_type):
        return f"- {original} ({', '.join(facts)}): open it with `read_file` to see it"
    return (
        f"- {original} ({', '.join(facts)}, no text layer): open it with "
        "`read_file` to see its pages"
    )


@dataclass(frozen=True)
class ProjectRunContext:
    system_prompt: str
    rows: tuple[ProjectContextFileDB, ...]
    workspace_id: UUID | None = None
    project_id: UUID | None = None
    # The sha256 of each document original, by file id.
    originals: Mapping[UUID, str] = field(default_factory=dict)

    @cached_property
    def files(self) -> dict[str, bytes]:
        """Every text file an agent reads, by absolute path. Originals are
        not loaded here: see `original_paths`."""
        files: dict[str, bytes] = {}
        for row in self.rows:
            if row.kind != ProjectContextFileKind.document:
                path: str | None = row.path
                content = self._content(row)
            elif row.id not in self.originals:
                path, content = row.path, row.content
            else:
                path = text_copy_path(row.path, row.media_type, row.content)
                content = row.content
            if path is not None:
                files[f"{PROJECT_CONTEXT_ROOT}/{path}"] = content.encode("utf-8")
        return files

    @cached_property
    def original_paths(self) -> dict[str, UUID]:
        """Every document original, by absolute path, to its file id."""
        return {
            f"{PROJECT_CONTEXT_ROOT}/{row.path}": row.id
            for row in self.rows
            if row.id in self.originals
        }

    @cached_property
    def digest(self) -> str:
        """What is on the sandbox disk, without loading an original."""
        return bundle_digest(
            {
                **self.files,
                **{
                    path: f"original:{self.originals[file_id]}".encode()
                    for path, file_id in self.original_paths.items()
                },
            }
        )

    def readable_originals(self) -> dict[str, Callable[[], Awaitable[bytes]]]:
        """The originals a model reads itself (PDFs, images), each loaded on
        its first read: a run never holds the others in memory."""
        media_types = {row.id: row.media_type for row in self.rows}
        return {
            path: partial(self._load_original, file_id)
            for path, file_id in self.original_paths.items()
            if media_types[file_id] in documents.MODEL_READABLE_MEDIA_TYPES
        }

    async def load_originals(self, file_ids: list[UUID]) -> dict[UUID, bytes]:
        if self.workspace_id is None or self.project_id is None or not file_ids:
            return {}
        async with AsyncSessionLocal() as db:
            return await ProjectRepository(
                db, self.workspace_id
            ).list_context_original_data(self.project_id, file_ids)

    async def _load_original(self, file_id: UUID) -> bytes:
        data = await self.load_originals([file_id])
        if file_id not in data:
            raise FileNotFoundError("This document was deleted from the project")
        return data[file_id]

    @cached_property
    def _link_catalog(self) -> dict[str, ProjectContextLink]:
        return links.build_catalog(self.rows)

    def _content(self, row: ProjectContextFileDB) -> str:
        """A table with relations is rendered again: the stored copy keeps the
        labels its targets had when the table was last written."""
        if row.kind != ProjectContextFileKind.table:
            return row.content
        table = tables.parse_table(row.table_data)
        refs = links.table_refs(table)
        if not refs:
            return row.content
        return tables.render_markdown(
            row.path, table, links.resolve(refs, self._link_catalog)
        )

    @property
    def system_context(self) -> str | None:
        sections: list[str] = []
        if self.system_prompt.strip():
            sections.append("## Project instructions\n\n" + self.system_prompt.strip())
        if self.rows:
            lines = [
                "## Project context files",
                "",
                "Read only the files relevant to the current request with `read_file`.",
                "These are read-only copies taken at the start of the run. To change "
                "the project context, use the Harnesst MCP project tools when they "
                "are available: `update_project_context_file` for Markdown files; "
                "`add_project_todo_item`, `update_project_todo_item`, "
                "`move_project_todo_item` and `delete_project_todo_item` for todo lists (item IDs are in the "
                "`<!-- id:... -->` comments). A todo item is `open`, `done`, or "
                "`abandoned` (`- [-]`: considered and deliberately not done); a closed "
                "item may carry a `comment` (the indented `>` lines under it). "
                "Item text and comments are Markdown and may span several lines. "
                "For tables, `edit_project_table` applies a list of operations in "
                "one call (add, rename, retype, move or delete columns; add, move "
                "or delete rows; update cells); a column is named by its ID or "
                "its name, and row IDs are in the `Row ID` column. A `relation` "
                "cell lists references (`file:…`, `todo:…`, `row:…`) to files, "
                "todo items or rows of this project; "
                "`search_project_context_links` finds them.",
            ]
            if any(row.kind == ProjectContextFileKind.document for row in self.rows):
                lines.append(
                    "Uploaded documents cannot be edited. Read the text extracted "
                    "from a document first (large ones page by page with `offset` "
                    "and `limit`); open its original PDF or image with `read_file` "
                    "only when the layout, a chart or a scan matters. Originals of "
                    "Word, PowerPoint and Excel files are only on the sandbox disk, "
                    "for scripts."
                )
            lines.extend(
                context_index_line(
                    row.path,
                    row.content,
                    row.kind,
                    row.id,
                    media_type=row.media_type,
                    page_count=row.page_count,
                    has_original=row.id in self.originals,
                )
                for row in self.rows
            )
            sections.append("\n".join(lines))
        return "\n\n".join(sections) or None


async def resolve_project_run_context(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID | None,
    user_id: UUID,
) -> ProjectRunContext | None:
    if project_id is None:
        return None
    repository = ProjectRepository(db, workspace_id)
    project = await repository.get(project_id)
    if project is None:
        return None
    membership = await WorkspaceRepository(db).get_membership(workspace_id, user_id)
    if membership is None:
        return None
    team_ids = (
        set(await repository.list_team_ids(project.id))
        if project.visibility == ResourceVisibility.teams
        else set()
    )
    if not is_resource_visible_to_identity(
        visibility=project.visibility,
        owner_id=project.owner_id,
        team_ids=team_ids,
        user_id=user_id,
        is_admin=membership.role == WorkspaceRole.admin,
        team_id=membership.team_id,
    ):
        return None
    return ProjectRunContext(
        system_prompt=project.system_prompt,
        rows=tuple(await repository.list_context_files(project.id)),
        workspace_id=workspace_id,
        project_id=project.id,
        originals=await repository.list_context_original_digests(project.id),
    )


async def upload_project_context(
    backend: BaseSandbox, context: ProjectRunContext | None
) -> bool:
    """Put the project context on the sandbox disk, originals included, if it
    is not there. The digest marker is compared before any original is
    loaded, so a sandbox that already holds the current set costs one `cat`."""
    if context is None or not (context.files or context.original_paths):
        removed = await asyncio.to_thread(
            backend.execute, f"rm -rf {shlex.quote(PROJECT_CONTEXT_ROOT)}"
        )  # nosemgrep
        if removed.exit_code != 0:
            raise RuntimeError(
                "Failed to remove project context from the sandbox: "
                f"{removed.output[:2000]}"
            )
        return False

    marker = f"{PROJECT_CONTEXT_ROOT}/{PROJECT_CONTEXT_DIGEST}"
    current = await asyncio.to_thread(
        backend.execute, f"cat {shlex.quote(marker)} 2>/dev/null"
    )  # nosemgrep
    if current.exit_code == 0 and current.output.strip() == context.digest:
        return False

    originals = await context.load_originals(list(context.original_paths.values()))
    files = {
        **context.files,
        **{
            path: originals[file_id]
            for path, file_id in context.original_paths.items()
            if file_id in originals
        },
    }
    await asyncio.to_thread(_write_project_context, backend, files, context.digest)
    return True


def _write_project_context(
    backend: BaseSandbox, files: dict[str, bytes], digest: str
) -> None:
    directories = sorted({str(PurePosixPath(path).parent) for path in files})
    created = backend.execute(  # nosemgrep
        f"rm -rf {shlex.quote(PROJECT_CONTEXT_ROOT)} && mkdir -p "
        + " ".join(shlex.quote(directory) for directory in directories)
    )
    if created.exit_code != 0:
        raise RuntimeError(
            f"Failed to create project context in the sandbox: {created.output[:2000]}"
        )
    _upload_or_raise(backend, list(files.items()), "project context files")
    _upload_or_raise(
        backend,
        [(f"{PROJECT_CONTEXT_ROOT}/{PROJECT_CONTEXT_DIGEST}", digest.encode())],
        "the project context digest marker",
    )


def _upload_or_raise(
    backend: BaseSandbox, uploads: list[tuple[str, bytes]], what: str
) -> None:
    results = backend.upload_files(uploads)
    failed = [result.path for result in results if result.error]
    if failed or len(results) != len(uploads):
        raise RuntimeError(
            f"Failed to upload {what} to the sandbox: "
            + (", ".join(failed) or "incomplete upload")
        )
