from __future__ import annotations

import math
import re
from collections.abc import Callable, Collection, Mapping
from datetime import date, datetime
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

from app.exceptions import DomainValidationError, NotFoundError
from app.projects.schemas import (
    ProjectContextLink,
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
_NUMBER_NOISE = re.compile(r"[\s\u00a0\u202f'€$£]")
_TRUE = {"true", "yes", "y", "oui", "vrai", "1", "x", "✓", "✔", "checked", "on"}
_FALSE = {"false", "no", "n", "non", "faux", "0", "unchecked", "off", ""}
_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_REF = re.compile(rf"^(file:{_UUID}|(todo|row):{_UUID}:[A-Za-z0-9_-]{{1,40}})$")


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


def _parse_relation(
    value: str | list[str], refs: Collection[str] | None
) -> list[str] | None:
    """References as a list or one comma-separated string; `refs`, when
    given, is every reference that exists in the project."""
    items = value if isinstance(value, list) else re.split(r"[\s,;]+", value)
    result: list[str] = []
    for item in items:
        ref = item.strip()
        if not ref:
            continue
        if not _REF.match(ref):
            raise _CellError
        if refs is not None and ref not in refs:
            raise DomainValidationError(
                f'"{ref}" is not a context file, todo item or table row of this project'
            )
        if ref not in result:
            result.append(ref)
    if len(result) > MAX_CELL_LINKS:
        raise DomainValidationError(
            f"A relation cell can link at most {MAX_CELL_LINKS} items"
        )
    return result or None


def _coerce_value(
    value: ProjectTableCellValue,
    type_: ProjectTableColumnType,
    refs: Collection[str] | None = None,
) -> ProjectTableCellValue:
    if type_ == ProjectTableColumnType.relation:
        if value is None:
            return None
        if not isinstance(value, str | list):
            raise _CellError
        return _parse_relation(value, refs)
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
        case ProjectTableColumnType.number:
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


def _describe(value: ProjectTableCellValue) -> str:
    text = str(value)
    return text if len(text) <= 40 else f"{text[:37]}..."


def coerce_cell(
    value: ProjectTableCellValue,
    column: ProjectTableColumn,
    refs: Collection[str] | None = None,
) -> ProjectTableCellValue:
    try:
        return _coerce_value(value, column.type, refs)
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


def _row_index(rows: list[ProjectTableRow], row_id: str) -> int:
    for index, row in enumerate(rows):
        if row.id == row_id:
            return index
    raise NotFoundError(f'Row "{row_id}" not found')


def _row_cells(
    columns: list[ProjectTableColumn],
    cells: dict[str, ProjectTableCellValue],
    refs: Collection[str] | None,
) -> dict[str, ProjectTableCellValue]:
    result: dict[str, ProjectTableCellValue] = {}
    for ref, value in cells.items():
        column = columns[_column_index(columns, ref)]
        if column.id in result:
            raise DomainValidationError(
                f'The column "{column.name}" is given twice in one row'
            )
        coerced = coerce_cell(value, column, refs)
        if coerced is not None:
            result[column.id] = coerced
    return result


def _new_rows(
    columns: list[ProjectTableColumn],
    rows: list[ProjectTableRow],
    data: list[ProjectTableRowWrite],
    refs: Collection[str] | None,
) -> list[ProjectTableRow]:
    taken = {row.id for row in rows}
    return [
        ProjectTableRow(
            id=_take_id(entry.id, taken, "row"),
            cells=_row_cells(columns, entry.cells, refs),
        )
        for entry in data
    ]


def build_table(
    data: ProjectTableWrite | None, refs: Collection[str] | None = None
) -> ProjectTable:
    """A whole table from a write: given ids are kept, missing ones made."""
    if data is None:
        return ProjectTable()
    columns: list[ProjectTableColumn] = []
    taken: set[str] = set()
    for entry in data.columns:
        columns.append(
            ProjectTableColumn(
                id=_take_id(entry.id, taken, "column"),
                name=_clean_name(entry.name, columns, None),
                type=entry.type,
            )
        )
    table = ProjectTable(columns=columns, rows=_new_rows(columns, [], data.rows, refs))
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


def _add_column(table: ProjectTable, op: ProjectTableAddColumn) -> None:
    if len(table.columns) >= MAX_TABLE_COLUMNS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_COLUMNS} columns"
        )
    column = ProjectTableColumn(
        id=_take_id(op.id, {c.id for c in table.columns}, "column"),
        name=_clean_name(op.name, table.columns, None),
        type=op.type,
    )
    index = _insert_index(table.columns, op.before_column, _column_index)
    table.columns.insert(index, column)


def _update_column(
    table: ProjectTable, op: ProjectTableUpdateColumn, refs: Collection[str] | None
) -> None:
    column = table.columns[_column_index(table.columns, op.column)]
    if op.name is not None:
        column.name = _clean_name(op.name, table.columns, column.id)
    if op.type is None or op.type == column.type:
        return
    converted: dict[str, ProjectTableCellValue] = {}
    for row in table.rows:
        if column.id in row.cells:
            value = row.cells[column.id]
            try:
                converted[row.id] = _coerce_value(value, op.type, refs)
            except _CellError as exc:
                raise DomainValidationError(
                    f'The column "{column.name}" cannot become {op.type.value}: '
                    f'"{_describe(value)}" does not fit'
                ) from exc
    for row in table.rows:
        if row.id in converted:
            value = converted[row.id]
            if value is None:
                row.cells.pop(column.id, None)
            else:
                row.cells[column.id] = value
    column.type = op.type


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
    table: ProjectTable, op: ProjectTableAddRows, refs: Collection[str] | None
) -> None:
    if len(table.rows) + len(op.rows) > MAX_TABLE_ROWS:
        raise DomainValidationError(
            f"A table can contain at most {MAX_TABLE_ROWS:,} rows"
        )
    index = _insert_index(table.rows, op.before_row_id, _row_index)
    table.rows[index:index] = _new_rows(table.columns, table.rows, op.rows, refs)


def _update_cells(
    table: ProjectTable, op: ProjectTableUpdateCells, refs: Collection[str] | None
) -> None:
    rows = {row.id: row for row in table.rows}
    for cell in op.updates:
        row = rows.get(cell.row_id)
        if row is None:
            raise NotFoundError(f'Row "{cell.row_id}" not found')
        column = table.columns[_column_index(table.columns, cell.column)]
        value = coerce_cell(cell.value, column, refs)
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
    refs: Collection[str] | None = None,
) -> ProjectTable:
    """Applies every operation in order to a copy; any failure leaves the
    stored table untouched. `refs` is what relation cells may point to."""
    result = table.model_copy(deep=True)
    for op in operations:
        match op:
            case ProjectTableAddColumn():
                _add_column(result, op)
            case ProjectTableUpdateColumn():
                _update_column(result, op, refs)
            case ProjectTableMoveColumn():
                _move_column(result, op)
            case ProjectTableDeleteColumn():
                _delete_column(result, op)
            case ProjectTableAddRows():
                _add_rows(result, op, refs)
            case ProjectTableUpdateCells():
                _update_cells(result, op, refs)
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
        return _format_number(value)
    return _escape(value)


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("|", "\\|").replace("\n", "<br>")


def _plural(count: int, noun: str) -> str:
    return f"{count} {noun}{'' if count == 1 else 's'}"


def render_markdown(
    path: str,
    table: ProjectTable,
    targets: Mapping[str, ProjectContextLink] | None = None,
) -> str:
    """The table as the Markdown the agent reads: its columns (id, name, type),
    then a Markdown table whose first column holds each row's id, for the
    table tool of the MCP server. A relation cell lists each target's label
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
            f"- `{column.id}` {column.name} ({column.type.value})"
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
