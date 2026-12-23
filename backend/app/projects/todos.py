from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import PurePosixPath
from typing import Any
from uuid import uuid4

from app.exceptions import DomainValidationError, NotFoundError
from app.projects.schemas import (
    ProjectTodoItem,
    ProjectTodoItemCreate,
    ProjectTodoItemMove,
    ProjectTodoItemPatch,
    ProjectTodoItemWrite,
    ProjectTodoStatus,
)


MAX_TODO_ITEMS = 500


def _now() -> datetime:
    return datetime.now(UTC)


def _clean_lines(text: str) -> str:
    """Markdown over several lines: trailing spaces dropped, at most one blank
    line in a row, none at either end."""
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").split("\n")]
    cleaned = "\n".join(lines).strip("\n")
    return re.sub(r"\n{3,}", "\n\n", cleaned)


def _clean_text(text: str) -> str:
    cleaned = _clean_lines(text)
    if not cleaned.strip():
        raise DomainValidationError("A todo item needs some text")
    return cleaned


def _clean_comment(comment: str | None) -> str | None:
    if comment is None:
        return None
    cleaned = _clean_lines(comment)
    return cleaned if cleaned.strip() else None


def single_line(text: str) -> str:
    """An item's text folded onto one line, for a label."""
    return " ".join(text.split())


def _new_id(taken: set[str]) -> str:
    while (candidate := uuid4().hex[:8]) in taken:
        pass
    return candidate


def parse_items(raw: list[dict[str, Any]]) -> list[ProjectTodoItem]:
    return [ProjectTodoItem.model_validate(item) for item in raw]


def dump_items(items: list[ProjectTodoItem]) -> list[dict[str, Any]]:
    if len(items) > MAX_TODO_ITEMS:
        raise DomainValidationError(
            f"A todo list can contain at most {MAX_TODO_ITEMS} items"
        )
    return [item.model_dump(mode="json") for item in items]


def new_items(data: list[ProjectTodoItemCreate]) -> list[ProjectTodoItem]:
    items: list[ProjectTodoItem] = []
    for entry in data:
        items.append(_new_item(entry, {item.id for item in items}))
    return items


def _new_item(data: ProjectTodoItemCreate, taken: set[str]) -> ProjectTodoItem:
    now = _now()
    return _checked(
        ProjectTodoItem(
            id=_new_id(taken),
            text=_clean_text(data.text),
            status=data.status,
            created_at=now,
            completed_at=None if data.status == ProjectTodoStatus.open else now,
            comment=_clean_comment(data.comment),
        )
    )


def replace_items(
    current: list[ProjectTodoItem], data: list[ProjectTodoItemWrite]
) -> list[ProjectTodoItem]:
    by_id = {item.id: item for item in current}
    kept_ids = {entry.id for entry in data if entry.id in by_id}
    items: list[ProjectTodoItem] = []
    for entry in data:
        previous = by_id.get(entry.id) if entry.id is not None else None
        if previous is None or previous.id in {item.id for item in items}:
            taken = kept_ids | {item.id for item in items}
            items.append(_new_item(entry, taken))
            continue
        items.append(
            _patched(
                previous,
                text=entry.text,
                status=entry.status,
                comment=entry.comment,
                comment_set="comment" in entry.model_fields_set,
            )
        )
    return items


def add_item(
    current: list[ProjectTodoItem], data: ProjectTodoItemCreate
) -> list[ProjectTodoItem]:
    return [*current, _new_item(data, {item.id for item in current})]


def update_item(
    current: list[ProjectTodoItem], item_id: str, data: ProjectTodoItemPatch
) -> list[ProjectTodoItem]:
    _ensure_exists(current, item_id)
    return [
        _patched(
            item,
            text=data.text,
            status=data.status,
            comment=data.comment,
            comment_set="comment" in data.model_fields_set,
        )
        if item.id == item_id
        else item
        for item in current
    ]


def move_item(
    current: list[ProjectTodoItem], item_id: str, data: ProjectTodoItemMove
) -> list[ProjectTodoItem]:
    _ensure_exists(current, item_id)
    if data.before_id == item_id:
        return current
    if data.before_id is not None:
        _ensure_exists(current, data.before_id)
    moving = next(item for item in current if item.id == item_id)
    rest = [item for item in current if item.id != item_id]
    index = next(
        (i for i, item in enumerate(rest) if item.id == data.before_id), len(rest)
    )
    return [*rest[:index], moving, *rest[index:]]


def delete_item(current: list[ProjectTodoItem], item_id: str) -> list[ProjectTodoItem]:
    _ensure_exists(current, item_id)
    return [item for item in current if item.id != item_id]


def _ensure_exists(current: list[ProjectTodoItem], item_id: str) -> None:
    if not any(item.id == item_id for item in current):
        raise NotFoundError("Todo item not found")


def _patched(
    item: ProjectTodoItem,
    *,
    text: str | None,
    status: ProjectTodoStatus | None,
    comment: str | None,
    comment_set: bool,
) -> ProjectTodoItem:
    update: dict[str, Any] = {}
    if text is not None:
        update["text"] = _clean_text(text)
    if status is not None and status != item.status:
        update["status"] = status
        update["completed_at"] = None if status == ProjectTodoStatus.open else _now()
        # The comment speaks to how the item was closed; reopening undoes that.
        if status == ProjectTodoStatus.open:
            update["comment"] = None
    if comment_set:
        update["comment"] = _clean_comment(comment)
    return _checked(item.model_copy(update=update))


def _checked(item: ProjectTodoItem) -> ProjectTodoItem:
    if item.comment is not None and item.status == ProjectTodoStatus.open:
        raise DomainValidationError(
            "Only a done or abandoned todo item takes a comment"
        )
    return item


def _indented(text: str, prefix: str) -> list[str]:
    return [f"{prefix}{line}".rstrip() for line in text.split("\n")]


def _render_item(item: ProjectTodoItem) -> str:
    first, *rest = item.text.split("\n")
    if item.status == ProjectTodoStatus.abandoned:
        line = f"- [-] ~~{first}~~ (abandoned)"
    else:
        mark = "x" if item.status == ProjectTodoStatus.done else " "
        line = f"- [{mark}] {first}"
    lines = [f"{line} <!-- id:{item.id} -->"]
    # Further lines stay inside the list item.
    if rest:
        lines.extend(_indented("\n".join(rest), "  "))
    if item.comment:
        lines.extend(_indented(item.comment, "  > "))
    return "\n".join(lines)


def render_markdown(path: str, items: list[ProjectTodoItem]) -> str:
    """The todo list as the Markdown task list the agent reads: open items in
    their order, then done and abandoned ones under their own heading. The
    first line of each item ends with its id in an HTML comment, for the item
    tools of the MCP server."""
    title = PurePosixPath(path).stem
    done = sum(item.status == ProjectTodoStatus.done for item in items)
    abandoned = sum(item.status == ProjectTodoStatus.abandoned for item in items)
    summary = f"Todo list: {done}/{len(items)} done"
    if abandoned:
        summary += f", {abandoned} abandoned"
    open_items = [item for item in items if item.status == ProjectTodoStatus.open]
    closed = [item for item in items if item.status != ProjectTodoStatus.open]
    lines = [f"# {title}", "", f"{summary}."]
    if open_items:
        lines.append("")
        lines.extend(_render_item(item) for item in open_items)
    if closed:
        lines.extend(["", "## Done and abandoned", ""])
        lines.extend(_render_item(item) for item in closed)
    return "\n".join(lines) + "\n"
