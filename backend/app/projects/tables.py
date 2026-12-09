from __future__ import annotations

import math
import re
from collections.abc import Callable, Mapping
from datetime import date, datetime
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import urlparse
from uuid import UUID, uuid4

from app.exceptions import DomainValidationError, NotFoundError
from app.projects.schemas import (
    REFERENCE_COLUMN_TYPES,
    ProjectContextLink,
    ProjectContextLinkKind,
    ProjectTable,
    ProjectTableAddColumn,
    ProjectTableAddRows,
    ProjectTableCellValue,
    ProjectTableColumn,
    ProjectTableColumnType,
    ProjectTableDeleteColumn,
    ProjectTableDeleteRows,
    ProjectTableMoveColumn,
    ProjectTableMoveRow,
    ProjectTableOperation,
    ProjectTableRow,
    ProjectTableRowWrite,
    ProjectTableUpdateCells,
    ProjectTableUpdateColumn,
    ProjectTableWrite,
)


MAX_TABLE_COLUMNS = 50
MAX_TABLE_ROWS = 5_000
MAX_CELL_TEXT = 5_000
MAX_CELL_LINKS = 50

_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
_DAY_FIRST_DATE = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$")
_NUMBER_NOISE = re.compile(r"[\s\u00a0\u202f'€$£%]")
_TRUE = {"true", "yes", "y", "oui", "vrai", "1", "x", "✓", "✔", "checked", "on"}
_FALSE = {"false", "no", "n", "non", "faux", "0", "unchecked", "off", ""}
_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_REF = re.compile(rf"^(file:{_UUID}|(todo|row):{_UUID}:[A-Za-z0-9_-]{{1,40}})$")
_FILE_REF = re.compile(rf"^file:{_UUID}$")
_TODO_REF = re.compile(rf"^todo:{_UUID}:[A-Za-z0-9_-]{{1,40}}$")
_ROW_REF = re.compile(rf"^row:({_UUID}):[A-Za-z0-9_-]{{1,40}}$")

# What a reference column points to, as the catalog's link kind.
_REFERENCE_KINDS = {
    ProjectTableColumnType.relation: ProjectContextLinkKind.table_row,
    ProjectTableColumnType.markdown_ref: ProjectContextLinkKind.markdown,
    ProjectTableColumnType.todo_list_ref: ProjectContextLinkKind.todo,
    ProjectTableColumnType.todo_item_ref: ProjectContextLinkKind.todo_item,
}
_KIND_NOUNS = {
    ProjectContextLinkKind.table_row: "a row of the linked table",
    ProjectContextLinkKind.markdown: "a Markdown file of this project",
    ProjectContextLinkKind.todo: "a todo list of this project",
    ProjectContextLinkKind.todo_item: "a todo item of this project",
}

# Every reference of the project, as links by reference.
Catalog = Mapping[str, ProjectContextLink]


class _CellError(ValueError):
    pass


def parse_table(raw: dict[str, Any]) -> ProjectTable:
    return ProjectTable.model_validate(raw or {})


def dump_table(table: ProjectTable) -> dict[str, Any]:
    if len(table.columns) > MAX_TABLE_COLUMNS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_COLUMNS} columns"
        )
    if len(table.rows) > MAX_TABLE_ROWS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_ROWS:,} rows"
        )
    return table.model_dump(mode="json")


# Values


def _format_number(value: int | float) -> str:
    return str(value)


def _normalized_number(value: float) -> int | float:
    if not math.isfinite(value):
        raise _CellError
    if value.is_integer() and abs(value) < 2**53:
        return int(value)
    return value


def _parse_number(text: str) -> int | float | None:
    """Reads what a spreadsheet copies: `1 234,5`, `1,234.5`, `12 €`."""
    cleaned = _NUMBER_NOISE.sub("", text)
    if not cleaned:
        return None
    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif cleaned.count(",") == 1:
        cleaned = cleaned.replace(",", ".")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", "")
    try:
        return _normalized_number(float(cleaned))
    except ValueError as exc:
        raise _CellError from exc


def _parse_date(text: str) -> str | None:
    """ISO dates and datetimes, or day-first `DD/MM/YYYY`."""
    cleaned = text.strip()
    if not cleaned:
        return None
    try:
        return date.fromisoformat(cleaned).isoformat()
    except ValueError:
        pass
    try:
        return datetime.fromisoformat(cleaned).date().isoformat()
    except ValueError:
        pass
    match = _DAY_FIRST_DATE.match(cleaned)
    if match is None:
        raise _CellError
    day, month, year = (int(part) for part in match.groups())
    try:
        return date(year, month, day).isoformat()
    except ValueError as exc:
        raise _CellError from exc


def _parse_url(text: str) -> str | None:
    cleaned = text.strip()
    if not cleaned:
        return None
    if any(char.isspace() for char in cleaned):
        raise _CellError
    if "://" not in cleaned and not cleaned.startswith("mailto:"):
        cleaned = f"https://{cleaned}"
    parsed = urlparse(cleaned)
    if parsed.scheme == "mailto" and "@" in parsed.path:
        return cleaned
    host = parsed.hostname or ""
    if parsed.scheme in {"http", "https"} and ("." in host or host == "localhost"):
        return cleaned
    raise _CellError


def _check_length(text: str) -> str:
    if len(text) > MAX_CELL_TEXT:
        raise DomainValidationError(
            f"A table cell can contain at most {MAX_CELL_TEXT:,} characters"
        )
    return text


def _reference(item: str, type_: ProjectTableColumnType, target: UUID | None) -> str:
    """One reference in its stored form; a relation also takes a bare row id
    of its table."""
    if type_ == ProjectTableColumnType.relation:
        if target is None:
            if _REF.match(item):
                return item
        elif _ID.match(item):
            return f"row:{target}:{item}"
        elif (match := _ROW_REF.match(item)) and match[1] == str(target):
            return item
        raise _CellError
    pattern = _TODO_REF if type_ == ProjectTableColumnType.todo_item_ref else _FILE_REF
    if pattern.match(item):
        return item
    raise _CellError


def _parse_references(
    value: str | list[str],
    type_: ProjectTableColumnType,
    target: UUID | None,
    catalog: Catalog | None,
) -> list[str] | None:
    """References as a list or one comma-separated string, each checked
    against the project's `catalog` when given."""
    items = value if isinstance(value, list) else re.split(r"[\s,;]+", value)
    kind = _REFERENCE_KINDS[type_]
    # A relation column without a table keeps taking any reference.
    any_kind = type_ == ProjectTableColumnType.relation and target is None
    result: list[str] = []
    for raw in items:
        item = raw.strip()
        if not item:
            continue
        ref = _reference(item, type_, target)
        if catalog is not None:
            link = catalog.get(ref)
            if link is None or (not any_kind and link.kind != kind):
                noun = (
                    "a context file, todo item or table row of this project"
                    if any_kind
                    else _KIND_NOUNS[kind]
                )
                raise DomainValidationError(f'"{item}" is not {noun}')
        if ref not in result:
            result.append(ref)
    if len(result) > MAX_CELL_LINKS:
        raise DomainValidationError(
            f"A reference cell can link at most {MAX_CELL_LINKS} items"
        )
    return result or None


def _coerce_value(
    value: ProjectTableCellValue,
    type_: ProjectTableColumnType,
    catalog: Catalog | None = None,
    target: UUID | None = None,
) -> ProjectTableCellValue:
    if type_ in REFERENCE_COLUMN_TYPES:
        if value is None:
            return None
        if not isinstance(value, str | list):
            raise _CellError
        return _parse_references(value, type_, target, catalog)
    if isinstance(value, list):
        if type_ != ProjectTableColumnType.text:
            raise _CellError
        return _check_length(", ".join(value)) or None
    match type_:
        case ProjectTableColumnType.text:
            if value is None:
                return None
            if isinstance(value, bool):
                return "true" if value else "false"
            if isinstance(value, int | float):
                return _format_number(_normalized_number(float(value)))
            return _check_length(value.strip()) or None
        case ProjectTableColumnType.number | ProjectTableColumnType.percent:
            if value is None:
                return None
            if isinstance(value, bool):
                return int(value)
            if isinstance(value, int):
                return value
            if isinstance(value, float):
                return _normalized_number(value)
            return _parse_number(value)
        case ProjectTableColumnType.checkbox:
            if value is None:
                return False
            if isinstance(value, bool):
                return value
            if isinstance(value, int | float):
                if value in (0, 1):
                    return bool(value)
                raise _CellError
            key = value.strip().casefold()
            if key in _TRUE:
                return True
            if key in _FALSE:
                return False
            raise _CellError
        case ProjectTableColumnType.date:
            if value is None:
                return None
            if not isinstance(value, str):
                raise _CellError
            return _parse_date(value)
        case ProjectTableColumnType.url:
            if value is None:
                return None
            if not isinstance(value, str):
                raise _CellError
            return _check_length(_parse_url(value) or "") or None
    raise _CellError


def _describe(value: ProjectTableCellValue) -> str:
    text = str(value)
    return text if len(text) <= 40 else f"{text[:37]}..."


def coerce_cell(
    value: ProjectTableCellValue,
    column: ProjectTableColumn,
    catalog: Catalog | None = None,
) -> ProjectTableCellValue:
    try:
        return _coerce_value(value, column.type, catalog, column.target)
    except _CellError as exc:
        raise DomainValidationError(
            f'"{_describe(value)}" is not a valid {column.type.value} '
            f'for the column "{column.name}"'
        ) from exc


# Structure


def _take_id(requested: str | None, taken: set[str], what: str) -> str:
    if requested is not None:
        if not _ID.match(requested):
            raise DomainValidationError(
                f"A {what} id uses letters, digits, '-' and '_' (40 at most)"
            )
        if requested in taken:
            raise DomainValidationError(f"The {what} id {requested} is already used")
        taken.add(requested)
        return requested
    while (candidate := uuid4().hex[:8]) in taken:
        pass
    taken.add(candidate)
    return candidate


def _clean_name(name: str, columns: list[ProjectTableColumn], skip: str | None) -> str:
    cleaned = " ".join(name.split())
    if not cleaned:
        raise DomainValidationError("A column needs a name")
    if len(cleaned) > 100:
        raise DomainValidationError("A column name can contain at most 100 characters")
    key = cleaned.casefold()
    if any(c.name.casefold() == key and c.id != skip for c in columns):
        raise DomainValidationError(f'A column is already named "{cleaned}"')
    return cleaned


def _column_index(columns: list[ProjectTableColumn], ref: str) -> int:
    """A column is named by its id, or else by its name (case-insensitive)."""
    for index, column in enumerate(columns):
        if column.id == ref:
            return index
    key = " ".join(ref.split()).casefold()
    for index, column in enumerate(columns):
        if column.name.casefold() == key:
            return index
    raise NotFoundError(f'Column "{ref}" not found')


def _resolve_target(target: str, catalog: Catalog | None) -> UUID:
    """A table of the project, by file id or path."""
    cleaned = target.strip()
    if catalog is None:
        try:
            return UUID(cleaned)
        except ValueError as exc:
            raise DomainValidationError(f'"{target}" is not a table file id') from exc
    path = cleaned.lstrip("/")
    for link in catalog.values():
        if (
            link.kind == ProjectContextLinkKind.table
            and link.file is not None
            and (str(link.file) == cleaned.lower() or link.label == path)
        ):
            return link.file
    raise DomainValidationError(f'"{target}" is not a table of this project')


def _column_target(
    type_: ProjectTableColumnType,
    target: str | None,
    name: str,
    catalog: Catalog | None,
) -> UUID | None:
    if type_ != ProjectTableColumnType.relation:
        if target is not None:
            raise DomainValidationError(
                f'Only a relation column links to a table, not "{name}"'
            )
        return None
    if target is None:
        raise DomainValidationError(
            f'The relation column "{name}" needs the table it links to'
        )
    return _resolve_target(target, catalog)


def _row_index(rows: list[ProjectTableRow], row_id: str) -> int:
    for index, row in enumerate(rows):
        if row.id == row_id:
            return index
    raise NotFoundError(f'Row "{row_id}" not found')


def _row_cells(
    columns: list[ProjectTableColumn],
    cells: dict[str, ProjectTableCellValue],
    catalog: Catalog | None,
) -> dict[str, ProjectTableCellValue]:
    result: dict[str, ProjectTableCellValue] = {}
    for ref, value in cells.items():
        column = columns[_column_index(columns, ref)]
        if column.id in result:
            raise DomainValidationError(
                f'The column "{column.name}" is given twice in one row'
            )
        coerced = coerce_cell(value, column, catalog)
        if coerced is not None:
            result[column.id] = coerced
    return result


def _new_rows(
    columns: list[ProjectTableColumn],
    rows: list[ProjectTableRow],
    data: list[ProjectTableRowWrite],
    catalog: Catalog | None,
) -> list[ProjectTableRow]:
    taken = {row.id for row in rows}
    return [
        ProjectTableRow(
            id=_take_id(entry.id, taken, "row"),
            cells=_row_cells(columns, entry.cells, catalog),
        )
        for entry in data
    ]


def build_table(
    data: ProjectTableWrite | None, catalog: Catalog | None = None
) -> ProjectTable:
    """A whole table from a write: given ids are kept, missing ones made."""
    if data is None:
        return ProjectTable()
    columns: list[ProjectTableColumn] = []
    taken: set[str] = set()
    for entry in data.columns:
        name = _clean_name(entry.name, columns, None)
        columns.append(
            ProjectTableColumn(
                id=_take_id(entry.id, taken, "column"),
                name=name,
                type=entry.type,
                target=_column_target(entry.type, entry.target, name, catalog),
            )
        )
    table = ProjectTable(
        columns=columns, rows=_new_rows(columns, [], data.rows, catalog)
    )
    dump_table(table)
    return table


def _insert_index(
    items: list[Any], before: str | None, find: Callable[[list[Any], str], int]
) -> int:
    return len(items) if before is None else find(items, before)


def _move(items: list[Any], index: int, before: int | None) -> None:
    moving = items.pop(index)
    if before is None:
        items.append(moving)
        return
    items.insert(before if before < index else before - 1, moving)


def _add_column(
    table: ProjectTable, op: ProjectTableAddColumn, catalog: Catalog | None
) -> None:
    if len(table.columns) >= MAX_TABLE_COLUMNS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_COLUMNS} columns"
        )
    name = _clean_name(op.name, table.columns, None)
    column = ProjectTableColumn(
        id=_take_id(op.id, {c.id for c in table.columns}, "column"),
        name=name,
        type=op.type,
        target=_column_target(op.type, op.target, name, catalog),
    )
    index = _insert_index(table.columns, op.before_column, _column_index)
    table.columns.insert(index, column)


def _update_column(
    table: ProjectTable, op: ProjectTableUpdateColumn, catalog: Catalog | None
) -> None:
    column = table.columns[_column_index(table.columns, op.column)]
    if op.name is not None:
        column.name = _clean_name(op.name, table.columns, column.id)
    type_ = op.type or column.type
    if op.target is None and type_ == column.type:
        # Keeps the table, or the lack of one on an older relation column.
        target = column.target
    else:
        # A column leaving the relation type drops its table.
        kept = (
            str(column.target)
            if column.target and type_ == ProjectTableColumnType.relation
            else None
        )
        target = _column_target(
            type_,
            op.target if op.target is not None else kept,
            column.name,
            catalog,
        )
    if type_ == column.type and target == column.target:
        return
    becoming = "link to that table" if type_ == column.type else f"become {type_.value}"
    converted: dict[str, ProjectTableCellValue] = {}
    for row in table.rows:
        if column.id in row.cells:
            value = row.cells[column.id]
            try:
                converted[row.id] = _coerce_value(value, type_, catalog, target)
            except _CellError as exc:
                raise DomainValidationError(
                    f'The column "{column.name}" cannot {becoming}: '
                    f'"{_describe(value)}" does not fit'
                ) from exc
    for row in table.rows:
        if row.id in converted:
            value = converted[row.id]
            if value is None:
                row.cells.pop(column.id, None)
            else:
                row.cells[column.id] = value
    column.type = type_
    column.target = target


def _move_column(table: ProjectTable, op: ProjectTableMoveColumn) -> None:
    index = _column_index(table.columns, op.column)
    before = (
        None
        if op.before_column is None
        else _column_index(table.columns, op.before_column)
    )
    if before != index:
        _move(table.columns, index, before)


def _delete_column(table: ProjectTable, op: ProjectTableDeleteColumn) -> None:
    column = table.columns.pop(_column_index(table.columns, op.column))
    for row in table.rows:
        row.cells.pop(column.id, None)


def _add_rows(
    table: ProjectTable, op: ProjectTableAddRows, catalog: Catalog | None
) -> None:
    if len(table.rows) + len(op.rows) > MAX_TABLE_ROWS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_ROWS:,} rows"
        )
    index = _insert_index(table.rows, op.before_row_id, _row_index)
    table.rows[index:index] = _new_rows(table.columns, table.rows, op.rows, catalog)


def _update_cells(
    table: ProjectTable, op: ProjectTableUpdateCells, catalog: Catalog | None
) -> None:
    rows = {row.id: row for row in table.rows}
    for cell in op.updates:
        row = rows.get(cell.row_id)
        if row is None:
            raise NotFoundError(f'Row "{cell.row_id}" not found')
        column = table.columns[_column_index(table.columns, cell.column)]
        value = coerce_cell(cell.value, column, catalog)
        if value is None:
            row.cells.pop(column.id, None)
        else:
            row.cells[column.id] = value


def _move_row(table: ProjectTable, op: ProjectTableMoveRow) -> None:
    index = _row_index(table.rows, op.row_id)
    before = (
        None if op.before_row_id is None else _row_index(table.rows, op.before_row_id)
    )
    if before != index:
        _move(table.rows, index, before)


def _delete_rows(table: ProjectTable, op: ProjectTableDeleteRows) -> None:
    doomed = set(op.row_ids)
    missing = doomed - {row.id for row in table.rows}
    if missing:
        raise NotFoundError(f'Row "{sorted(missing)[0]}" not found')
    table.rows = [row for row in table.rows if row.id not in doomed]


def apply_operations(
    table: ProjectTable,
    operations: list[ProjectTableOperation],
    catalog: Catalog | None = None,
) -> ProjectTable:
    """Applies every operation in order to a copy; any failure leaves the
    stored table untouched. `catalog` is what reference cells may point to."""
    result = table.model_copy(deep=True)
    for op in operations:
        match op:
            case ProjectTableAddColumn():
                _add_column(result, op, catalog)
            case ProjectTableUpdateColumn():
                _update_column(result, op, catalog)
            case ProjectTableMoveColumn():
                _move_column(result, op)
            case ProjectTableDeleteColumn():
                _delete_column(result, op)
            case ProjectTableAddRows():
                _add_rows(result, op, catalog)
            case ProjectTableUpdateCells():
                _update_cells(result, op, catalog)
            case ProjectTableMoveRow():
                _move_row(result, op)
            case ProjectTableDeleteRows():
                _delete_rows(result, op)
    return result


# Rendering


def _render_cell(
    value: ProjectTableCellValue,
    column: ProjectTableColumn,
    targets: Mapping[str, ProjectContextLink],
) -> str:
    if column.type == ProjectTableColumnType.checkbox:
        return "yes" if value is True else "no"
    if value is None:
        return ""
    if isinstance(value, list):
        return "; ".join(
            f"{_escape(targets[ref].label if ref in targets else 'Missing')} (`{ref}`)"
            for ref in value
        )
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int | float):
        if column.type == ProjectTableColumnType.percent:
            return f"{_format_number(value)}%"
        return _format_number(value)
    return _escape(value)


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("|", "\\|").replace("\n", "<br>")


def _column_kind(
    column: ProjectTableColumn, targets: Mapping[str, ProjectContextLink]
) -> str:
    if column.type != ProjectTableColumnType.relation or column.target is None:
        return column.type.value
    link = targets.get(f"file:{column.target}")
    table = link.label if link and not link.missing else "a missing table"
    return f"relation to rows of {table}"


def _plural(count: int, noun: str) -> str:
    return f"{count} {noun}{'' if count == 1 else 's'}"


def render_markdown(
    path: str,
    table: ProjectTable,
    targets: Mapping[str, ProjectContextLink] | None = None,
) -> str:
    """The table as the Markdown the agent reads: its columns (id, name, type),
    then a Markdown table whose first column holds each row's id, for the
    table tool of the MCP server. A reference cell lists each target's label
    and reference, from `targets`."""
    title = PurePosixPath(path).stem
    lines = [
        f"# {title}",
        "",
        f"Table: {_plural(len(table.rows), 'row')}, "
        f"{_plural(len(table.columns), 'column')}.",
    ]
    if table.columns:
        lines.extend(["", "Columns:"])
        lines.extend(
            f"- `{column.id}` {column.name} ({_column_kind(column, targets or {})})"
            for column in table.columns
        )
        header = ["Row ID", *(_escape(column.name) for column in table.columns)]
        lines.extend(
            [
                "",
                "| " + " | ".join(header) + " |",
                "| " + " | ".join("---" for _ in header) + " |",
            ]
        )
        lines.extend(
            "| "
            + " | ".join(
                [
                    f"`{row.id}`",
                    *(
                        _render_cell(row.cells.get(column.id), column, targets or {})
                        for column in table.columns
                    ),
                ]
            )
            + " |"
            for row in table.rows
        )
    return "\n".join(lines) + "\n"
