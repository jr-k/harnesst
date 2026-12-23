from __future__ import annotations

from collections.abc import Iterable, Mapping
from uuid import UUID

from app.projects import tables, todos
from app.projects.models import ProjectContextFileDB, ProjectContextFileKind
from app.projects.schemas import (
    REFERENCE_COLUMN_TYPES,
    ProjectContextLink,
    ProjectContextLinkKind,
    ProjectTable,
    ProjectTableColumnType,
    ProjectTableRow,
)


MAX_LINK_RESULTS = 50

_FILE_KINDS = {
    ProjectContextFileKind.markdown: ProjectContextLinkKind.markdown,
    ProjectContextFileKind.todo: ProjectContextLinkKind.todo,
    ProjectContextFileKind.table: ProjectContextLinkKind.table,
    ProjectContextFileKind.document: ProjectContextLinkKind.document,
}
_KIND_ORDER = list(ProjectContextLinkKind)


def file_ref(file_id: UUID) -> str:
    return f"file:{file_id}"


def todo_ref(file_id: UUID, item_id: str) -> str:
    return f"todo:{file_id}:{item_id}"


def row_ref(file_id: UUID, row_id: str) -> str:
    return f"row:{file_id}:{row_id}"


def row_label(table: ProjectTable, row: ProjectTableRow, index: int) -> str:
    """A row reads as its first filled text cell, else its first filled cell."""
    texts = [c for c in table.columns if c.type == ProjectTableColumnType.text]
    for column in [*texts, *table.columns]:
        value = row.cells.get(column.id)
        if column.type in REFERENCE_COLUMN_TYPES or value in (None, ""):
            continue
        if column.type == ProjectTableColumnType.checkbox:
            continue
        return " ".join(str(value).split())[:200]
    return f"Row {index + 1}"


def build_catalog(
    rows: Iterable[ProjectContextFileDB],
) -> dict[str, ProjectContextLink]:
    """Everything a relation cell can point to in one project, by reference."""
    catalog: dict[str, ProjectContextLink] = {}
    for row in rows:
        ref = file_ref(row.id)
        catalog[ref] = ProjectContextLink(
            ref=ref, kind=_FILE_KINDS[row.kind], label=row.path, file=row.id
        )
        if row.kind == ProjectContextFileKind.todo:
            for item in todos.parse_items(row.todo_items):
                ref = todo_ref(row.id, item.id)
                catalog[ref] = ProjectContextLink(
                    ref=ref,
                    kind=ProjectContextLinkKind.todo_item,
                    label=todos.single_line(item.text)[:200],
                    detail=row.path,
                    file=row.id,
                )
        elif row.kind == ProjectContextFileKind.table:
            table = tables.parse_table(row.table_data)
            for index, table_row in enumerate(table.rows):
                ref = row_ref(row.id, table_row.id)
                catalog[ref] = ProjectContextLink(
                    ref=ref,
                    kind=ProjectContextLinkKind.table_row,
                    label=row_label(table, table_row, index),
                    detail=row.path,
                    file=row.id,
                )
    return catalog


def with_table(
    catalog: Mapping[str, ProjectContextLink],
    file_id: UUID,
    path: str,
    table: ProjectTable,
) -> dict[str, ProjectContextLink]:
    """The catalog once a table is written: its rows as they now read."""
    prefix = f"row:{file_id}:"
    result = {ref: link for ref, link in catalog.items() if not ref.startswith(prefix)}
    for index, table_row in enumerate(table.rows):
        ref = row_ref(file_id, table_row.id)
        result[ref] = ProjectContextLink(
            ref=ref,
            kind=ProjectContextLinkKind.table_row,
            label=row_label(table, table_row, index),
            detail=path,
            file=file_id,
        )
    return result


def _missing(ref: str) -> ProjectContextLink:
    prefix, _, rest = ref.partition(":")
    kind = {
        "todo": ProjectContextLinkKind.todo_item,
        "row": ProjectContextLinkKind.table_row,
    }.get(prefix, ProjectContextLinkKind.markdown)
    try:
        file = UUID(rest.split(":", 1)[0])
    except ValueError:
        file = None
    return ProjectContextLink(
        ref=ref, kind=kind, label="Missing", file=file, missing=True
    )


def resolve(
    refs: Iterable[str], catalog: Mapping[str, ProjectContextLink]
) -> dict[str, ProjectContextLink]:
    return {ref: catalog.get(ref) or _missing(ref) for ref in refs}


def table_refs(table: ProjectTable) -> list[str]:
    """What the table points to: its reference cells, and the tables its
    relation columns link to."""
    relation_ids = {c.id for c in table.columns if c.type in REFERENCE_COLUMN_TYPES}
    found: dict[str, None] = dict.fromkeys(
        file_ref(c.target) for c in table.columns if c.target is not None
    )
    for row in table.rows:
        for column_id in relation_ids:
            value = row.cells.get(column_id)
            if isinstance(value, list):
                found.update(dict.fromkeys(value))
    return list(found)


def search(
    catalog: Mapping[str, ProjectContextLink],
    query: str,
    limit: int,
    kind: ProjectContextLinkKind | None = None,
    file: UUID | None = None,
) -> list[ProjectContextLink]:
    """Matches the label or the containing file, optionally of one `kind` or
    within one `file`; labels starting with the query first, then files
    before items, then by label."""
    needle = " ".join(query.split()).casefold()
    matches = [
        link
        for link in catalog.values()
        if (kind is None or link.kind == kind)
        and (file is None or (link.file == file and link.ref != file_ref(file)))
        and (
            not needle
            or needle in link.label.casefold()
            or needle in (link.detail or "").casefold()
        )
    ]
    matches.sort(
        key=lambda link: (
            not link.label.casefold().startswith(needle) if needle else False,
            _KIND_ORDER.index(link.kind),
            link.label.casefold(),
        )
    )
    return matches[: max(1, min(limit, MAX_LINK_RESULTS))]
