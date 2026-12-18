"""The `apply_patch` format OpenAI models are trained on (V4A), applied
strictly: a hunk's lines must match exactly, or with trailing whitespace
ignored, and never fuzzily. A hunk that matches nowhere fails the whole
patch before anything is written.

    *** Begin Patch
    *** Add File: path
    +line
    *** Update File: path
    *** Move to: new/path
    @@ def anchor():
     context
    -old
    +new
    *** Delete File: path
    *** End Patch
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


class PatchError(ValueError):
    pass


@dataclass
class Hunk:
    anchor: str | None = None
    old: list[str] = field(default_factory=list)
    new: list[str] = field(default_factory=list)
    end_of_file: bool = False

    @property
    def empty(self) -> bool:
        return not self.old and not self.new


@dataclass
class FileChange:
    kind: Literal["add", "update", "delete"]
    path: str
    move_to: str | None = None
    content: str | None = None
    hunks: list[Hunk] = field(default_factory=list)


def parse_patch(text: str) -> list[FileChange]:
    lines = text.replace("\r\n", "\n").strip("\n").split("\n")
    if not lines or lines[0].strip() != "*** Begin Patch":
        raise PatchError("A patch starts with `*** Begin Patch`.")
    if lines[-1].strip() != "*** End Patch":
        raise PatchError("A patch ends with `*** End Patch`.")
    body = lines[1:-1]
    changes: list[FileChange] = []
    i = 0
    while i < len(body):
        line = body[i]
        if line.startswith("*** Add File: "):
            path = line[len("*** Add File: ") :].strip()
            i += 1
            content: list[str] = []
            while i < len(body) and not body[i].startswith("*** "):
                if not body[i].startswith("+"):
                    raise PatchError(
                        f"Every line of an added file starts with `+` ({path}, "
                        f"got {body[i]!r})."
                    )
                content.append(body[i][1:])
                i += 1
            changes.append(FileChange("add", path, content="\n".join(content) + "\n"))
        elif line.startswith("*** Delete File: "):
            changes.append(
                FileChange("delete", line[len("*** Delete File: ") :].strip())
            )
            i += 1
        elif line.startswith("*** Update File: "):
            change = FileChange("update", line[len("*** Update File: ") :].strip())
            i += 1
            if i < len(body) and body[i].startswith("*** Move to: "):
                change.move_to = body[i][len("*** Move to: ") :].strip()
                i += 1
            hunk = Hunk()
            while i < len(body) and (
                not body[i].startswith("*** ") or body[i].strip() == "*** End of File"
            ):
                current = body[i]
                if current.startswith("@@"):
                    if not hunk.empty:
                        change.hunks.append(_trim(hunk))
                    hunk = Hunk(anchor=current[2:].strip() or None)
                elif current.strip() == "*** End of File":
                    hunk.end_of_file = True
                elif current.startswith("+"):
                    hunk.new.append(current[1:])
                elif current.startswith("-"):
                    hunk.old.append(current[1:])
                elif current.startswith(" "):
                    hunk.old.append(current[1:])
                    hunk.new.append(current[1:])
                elif current == "":
                    # A blank context line whose leading space was dropped.
                    hunk.old.append("")
                    hunk.new.append("")
                else:
                    raise PatchError(
                        f"Unexpected line in the update of {change.path}: {current!r}. "
                        "Hunk lines start with ' ', '+' or '-'."
                    )
                i += 1
            if not hunk.empty:
                change.hunks.append(_trim(hunk))
            if not change.hunks and change.move_to is None:
                raise PatchError(f"The update of {change.path} has no hunk.")
            changes.append(change)
        elif line.strip() == "":
            i += 1
        else:
            raise PatchError(f"Unexpected line: {line!r}.")
    if not changes:
        raise PatchError("The patch changes nothing.")
    return changes


def _trim(hunk: Hunk) -> Hunk:
    """Drop trailing blank context lines, which a patch often carries by
    accident before the next header."""
    while hunk.old and hunk.new and hunk.old[-1] == "" and hunk.new[-1] == "":
        hunk.old.pop()
        hunk.new.pop()
    return hunk


def _find(
    lines: list[str], needle: list[str], start: int, end_of_file: bool
) -> int | None:
    if not needle:
        return None
    last = len(lines) - len(needle)
    candidates = [last] if end_of_file and last >= 0 else []
    candidates += list(range(start, last + 1))
    for normalize in (lambda s: s, lambda s: s.rstrip()):
        wanted = [normalize(line) for line in needle]
        for position in candidates:
            if [
                normalize(line) for line in lines[position : position + len(needle)]
            ] == wanted:
                return position
    return None


def apply_hunks(content: str, hunks: list[Hunk], path: str) -> str:
    newline = "\r\n" if "\r\n" in content else "\n"
    trailing_newline = content.endswith("\n") or content == ""
    lines = content.replace("\r\n", "\n").split("\n")
    if trailing_newline:
        lines.pop()
    cursor = 0
    for number, hunk in enumerate(hunks, start=1):
        anchor_at: int | None = None
        if hunk.anchor is not None:
            anchor_at = next(
                (
                    index
                    for index in range(cursor, len(lines))
                    if lines[index].strip() == hunk.anchor.strip()
                ),
                None,
            )
            if anchor_at is None:
                anchor_at = next(
                    (
                        index
                        for index, line in enumerate(lines)
                        if line.strip() == hunk.anchor.strip()
                    ),
                    None,
                )
            if anchor_at is None:
                raise PatchError(
                    f"Hunk {number} of {path}: the `@@ {hunk.anchor}` line is not in "
                    "the file. Read the file again and retry."
                )
            cursor = anchor_at
        if not hunk.old:
            insert_at = (
                len(lines) if hunk.end_of_file or anchor_at is None else anchor_at + 1
            )
            lines[insert_at:insert_at] = hunk.new
            cursor = insert_at + len(hunk.new)
            continue
        position = _find(lines, hunk.old, cursor, hunk.end_of_file)
        if position is None and cursor:
            position = _find(lines, hunk.old, 0, hunk.end_of_file)
        if position is None:
            expected = "\n".join(hunk.old[:12])
            raise PatchError(
                f"Hunk {number} of {path} does not match the file. These lines were "
                f"expected, exactly:\n{expected}\nRead the file again and retry."
            )
        lines[position : position + len(hunk.old)] = hunk.new
        cursor = position + len(hunk.new)
    result = newline.join(lines)
    if trailing_newline and lines:
        result += newline
    return result
