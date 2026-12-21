"""Files uploaded to a project's context: their format and the text an agent
reads.

PDF, Word, PowerPoint and Excel files are converted to Markdown once, at
upload, and the original is kept beside the text. Text files are stored as
they are; images only as originals, which a model reads as images. Pure, no
IO: callers run `extract` in a worker thread.
"""

from __future__ import annotations

import io
import zipfile
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, time
from pathlib import PurePosixPath
from typing import Any

from PIL import Image, UnidentifiedImageError

from app.artifacts.files import PPTX_MIME, TEXT_MIME_BY_SUFFIX, decode_text
from app.exceptions import DomainValidationError
from app.projects.settings import project_settings


MAX_DOCUMENT_BYTES = project_settings.document_max_bytes
# What providers accept for one inline image (Anthropic's limit is the lowest).
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_DOCUMENT_TEXT_BYTES = project_settings.document_text_max_bytes
# An Office file is a zip archive: bound what it expands to before parsing it.
_MAX_ARCHIVE_ENTRIES = 10_000
_MAX_ARCHIVE_BYTES = 200 * 1024 * 1024

PDF_MIME = "application/pdf"
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

_CONVERTED = {
    ".pdf": PDF_MIME,
    ".docx": DOCX_MIME,
    ".pptx": PPTX_MIME,
    ".xlsx": XLSX_MIME,
}
_IMAGES = {
    ".png": ("image/png", "PNG"),
    ".jpg": ("image/jpeg", "JPEG"),
    ".jpeg": ("image/jpeg", "JPEG"),
    ".gif": ("image/gif", "GIF"),
    ".webp": ("image/webp", "WEBP"),
}
# Markdown is not a document: an uploaded `.md` becomes an editable file.
_TEXT = {
    suffix: media_type
    for suffix, media_type in TEXT_MIME_BY_SUFFIX.items()
    if suffix not in {".md", ".markdown"}
}

DOCUMENT_SUFFIXES = frozenset(_CONVERTED) | frozenset(_IMAGES) | frozenset(_TEXT)
CONVERTED_MEDIA_TYPES = frozenset(_CONVERTED.values())
# Originals a model reads itself through `read_file`, as a PDF or an image.
MODEL_READABLE_MEDIA_TYPES = frozenset(
    {PDF_MIME, *(media_type for media_type, _ in _IMAGES.values())}
)

_LABELS = {
    PDF_MIME: "PDF",
    DOCX_MIME: "Word document",
    PPTX_MIME: "PowerPoint presentation",
    XLSX_MIME: "Excel workbook",
}


@dataclass(frozen=True)
class Document:
    media_type: str
    # Markdown for a converted file, the file itself for a text file, empty
    # for an image or a PDF without a text layer.
    text: str
    # Pages of a PDF, slides of a presentation, sheets of a workbook.
    page_count: int | None
    # None when the text is the whole file.
    original: bytes | None


def is_document_path(path: str) -> bool:
    return PurePosixPath(path).suffix.lower() in DOCUMENT_SUFFIXES


def is_image(media_type: str | None) -> bool:
    return media_type is not None and media_type.startswith("image/")


def keeps_original(media_type: str | None) -> bool:
    """Whether the uploaded file is kept beside its text: anything but a
    text file, whose text is the file."""
    return media_type in CONVERTED_MEDIA_TYPES or is_image(media_type)


def document_label(media_type: str | None) -> str:
    if media_type is None:
        return "document"
    if is_image(media_type):
        return "image"
    return _LABELS.get(media_type, "text file")


def extract(path: str, data: bytes) -> Document:
    name = PurePosixPath(path).name
    suffix = PurePosixPath(path).suffix.lower()
    if len(data) > MAX_DOCUMENT_BYTES:
        raise DomainValidationError(
            f"Uploaded context files can contain at most {MAX_DOCUMENT_BYTES:,} bytes"
        )
    if suffix in _TEXT:
        text = decode_text(data)
        if text is None:
            raise DomainValidationError(f"{name} is not a valid text file")
        return Document(_TEXT[suffix], _bounded(text, name), None, None)
    if suffix in _IMAGES:
        image_type, image_format = _IMAGES[suffix]
        _check_image(data, image_format, name)
        return Document(image_type, "", None, data)
    media_type = _CONVERTED.get(suffix)
    if media_type is None:
        raise DomainValidationError(
            "Supported files are PDF, Word (.docx), PowerPoint (.pptx), "
            "Excel (.xlsx), images (PNG, JPEG, GIF, WebP) and text files"
        )
    convert: Callable[[bytes], tuple[str, int | None]] = {
        PDF_MIME: _pdf_text,
        DOCX_MIME: _docx_text,
        PPTX_MIME: _pptx_text,
        XLSX_MIME: _xlsx_text,
    }[media_type]
    if media_type != PDF_MIME:
        _check_archive(data, name)
    try:
        text, page_count = convert(data)
    except DomainValidationError:
        raise
    except Exception as exc:
        raise DomainValidationError(
            f"{name} could not be read. Check that it is a valid {suffix[1:].upper()} "
            "file and that it is not damaged."
        ) from exc
    return Document(media_type, _bounded(text, name), page_count, data)


def _bounded(text: str, name: str) -> str:
    if len(text.encode("utf-8")) > MAX_DOCUMENT_TEXT_BYTES:
        raise DomainValidationError(
            f"The text of {name} is over {MAX_DOCUMENT_TEXT_BYTES:,} bytes; "
            "split it into smaller files"
        )
    return text


def _check_image(data: bytes, image_format: str, name: str) -> None:
    if len(data) > MAX_IMAGE_BYTES:
        raise DomainValidationError(
            f"Images can contain at most {MAX_IMAGE_BYTES:,} bytes"
        )
    try:
        with Image.open(io.BytesIO(data)) as image:
            actual = image.format
            image.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise DomainValidationError(f"{name} is not a valid image") from exc
    if actual != image_format:
        raise DomainValidationError(f"{name} is not a valid {image_format} image")


def _check_archive(data: bytes, name: str) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
    except zipfile.BadZipFile as exc:
        raise DomainValidationError(f"{name} is not a valid Office file") from exc
    if (
        len(entries) > _MAX_ARCHIVE_ENTRIES
        or sum(entry.file_size for entry in entries) > _MAX_ARCHIVE_BYTES
    ):
        raise DomainValidationError(f"{name} expands beyond the size limit")


def _pdf_text(data: bytes) -> tuple[str, int | None]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted and not reader.decrypt(""):
        raise DomainValidationError("Password-protected PDFs are not supported")
    pages: list[str] = []
    for number, page in enumerate(reader.pages, start=1):
        # Layout padding is only spaces at line ends, and costs tokens.
        lines = (page.extract_text() or "").splitlines()
        text = "\n".join(line.rstrip() for line in lines).strip()
        if text:
            pages.append(f"## Page {number}\n\n{text}")
    return "\n\n".join(pages), len(reader.pages)


def _docx_text(data: bytes) -> tuple[str, int | None]:
    from docx import Document as open_docx
    from docx.table import Table

    blocks: list[str] = []
    for block in open_docx(io.BytesIO(data)).iter_inner_content():
        if isinstance(block, Table):
            blocks.append(
                _markdown_table([cell.text for cell in row.cells] for row in block.rows)
            )
            continue
        text = block.text.strip()
        if text:
            style = block.style.name if block.style is not None else ""
            blocks.append(_docx_paragraph(text, style or ""))
    return "\n\n".join(block for block in blocks if block), None


def _docx_paragraph(text: str, style: str) -> str:
    if style == "Title":
        return f"# {text}"
    if style.startswith("Heading"):
        level = style.removeprefix("Heading").strip()
        return f"{'#' * min(int(level) if level.isdigit() else 1, 6)} {text}"
    if style.startswith("List"):
        return f"- {text}"
    return text


def _pptx_text(data: bytes) -> tuple[str, int | None]:
    from pptx import Presentation

    presentation = Presentation(io.BytesIO(data))
    slides: list[str] = []
    for number, slide in enumerate(presentation.slides, start=1):
        parts = [f"## Slide {number}"]
        for shape in _pptx_shapes(slide.shapes):
            if shape.has_text_frame and (text := shape.text_frame.text.strip()):
                parts.append(text)
            elif getattr(shape, "has_table", False) and shape.has_table:
                parts.append(
                    _markdown_table(
                        [cell.text for cell in row.cells] for row in shape.table.rows
                    )
                )
        if slide.has_notes_slide:
            frame = slide.notes_slide.notes_text_frame
            if frame is not None and (notes := frame.text.strip()):
                parts.append(f"Notes:\n\n{notes}")
        slides.append("\n\n".join(parts))
    return "\n\n".join(slides), len(presentation.slides)


def _pptx_shapes(shapes: Iterable[Any]) -> Iterator[Any]:
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from _pptx_shapes(shape.shapes)
        else:
            yield shape


def _xlsx_text(data: bytes) -> tuple[str, int | None]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        sheets: list[str] = []
        for sheet in workbook.worksheets:
            rows = [
                [_cell_text(value) for value in row]
                for row in sheet.iter_rows(values_only=True)
            ]
            rows = [row for row in rows if any(row)]
            if not rows:
                continue
            width = max(
                max(index for index, value in enumerate(row) if value) + 1
                for row in rows
            )
            sheets.append(
                f"## Sheet: {sheet.title}\n\n"
                + _markdown_table((row + [""] * width)[:width] for row in rows)
            )
        return "\n\n".join(sheets), len(workbook.worksheets)
    finally:
        workbook.close()


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, datetime | date | time):
        return value.isoformat()
    return str(value)


def _markdown_table(rows: Iterable[list[str]]) -> str:
    cells = [
        [" ".join(cell.split()).replace("|", "\\|") for cell in row] for row in rows
    ]
    cells = [row for row in cells if any(row)]
    if not cells:
        return ""
    width = max(len(row) for row in cells)
    cells = [row + [""] * (width - len(row)) for row in cells]
    lines = [
        "| " + " | ".join(cells[0]) + " |",
        "|" + " --- |" * width,
        *("| " + " | ".join(row) + " |" for row in cells[1:]),
    ]
    return "\n".join(lines)
