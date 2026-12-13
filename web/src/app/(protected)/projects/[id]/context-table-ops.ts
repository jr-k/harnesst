import { nanoid } from "nanoid";

import { getTranslator } from "@/i18n/translator";

import type {
	ProjectTable,
	ProjectTableCellValue,
	ProjectTableColumn,
	ProjectTableColumnType,
	ProjectTableOperation,
	ProjectTableRow,
} from "@/types/projects";

/** The client copy of the server's table rules (`app/projects/tables.py`),
 * for drafts and optimistic edits. The server stays the authority. */

export const MAX_TABLE_COLUMNS = 50;
export const MAX_TABLE_ROWS = 5_000;
const MAX_CELL_TEXT = 5_000;
const MAX_CELL_LINKS = 50;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ANY_REF = new RegExp(`^(file:${UUID}|(todo|row):${UUID}:[A-Za-z0-9_-]{1,40})$`);
const FILE_REF = new RegExp(`^file:${UUID}$`);
const TODO_REF = new RegExp(`^todo:${UUID}:[A-Za-z0-9_-]{1,40}$`);
const ROW_REF = new RegExp(`^row:(${UUID}):[A-Za-z0-9_-]{1,40}$`);
const ROW_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Message key of each column type's display name. */
export const COLUMN_TYPE_KEYS = {
	text: "text",
	number: "number",
	percent: "percent",
	date: "date",
	checkbox: "checkbox",
	url: "url",
	relation: "relation",
	markdown_ref: "markdownRef",
	todo_list_ref: "todoListRef",
	todo_item_ref: "todoItemRef",
} as const satisfies Record<ProjectTableColumnType, string>;

const tableErrors = () => getTranslator("projects.tableErrors");

const columnTypeLabel = (type: ProjectTableColumnType) =>
	getTranslator("projects.columnTypes")(COLUMN_TYPE_KEYS[type]);

export const REFERENCE_TYPES: ReadonlySet<ProjectTableColumnType> = new Set([
	"relation",
	"markdown_ref",
	"todo_list_ref",
	"todo_item_ref",
]);

const TRUE_WORDS = new Set(["true", "yes", "y", "oui", "vrai", "1", "x", "✓", "✔", "checked", "on"]);
const FALSE_WORDS = new Set(["false", "no", "n", "non", "faux", "0", "unchecked", "off", ""]);

export class TableError extends Error {}

export const newTableId = () => nanoid(8);

export function emptyDraftTable(): ProjectTable {
	const columns: ProjectTableColumn[] = [
		{ id: newTableId(), name: "Name", type: "text" },
		{ id: newTableId(), name: "Notes", type: "text" },
	];
	return {
		columns,
		rows: Array.from({ length: 3 }, () => ({ id: newTableId(), cells: {} })),
	};
}

function normalizedNumber(value: number): number {
	if (!Number.isFinite(value)) throw new TableError();
	return value;
}

function parseNumber(text: string): number | null {
	let cleaned = text.replace(/[\s\u00a0\u202f'€$£%]/g, "");
	if (!cleaned) return null;
	if (cleaned.includes(",") && cleaned.includes(".")) {
		cleaned =
			cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
				? cleaned.replace(/\./g, "").replace(",", ".")
				: cleaned.replace(/,/g, "");
	} else if (cleaned.split(",").length === 2) {
		cleaned = cleaned.replace(",", ".");
	} else {
		cleaned = cleaned.replace(/,/g, "");
	}
	if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(cleaned)) {
		throw new TableError();
	}
	return normalizedNumber(Number(cleaned));
}

function isoDate(year: number, month: number, day: number): string {
	const date = new Date(Date.UTC(year, month - 1, day));
	if (
		date.getUTCFullYear() !== year ||
		date.getUTCMonth() !== month - 1 ||
		date.getUTCDate() !== day
	) {
		throw new TableError();
	}
	return date.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD`, from ISO or day-first text; null when blank, throws `TableError`
 * when it is not a date. */
export function parseDate(text: string): string | null {
	const cleaned = text.trim();
	if (!cleaned) return null;
	const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(cleaned);
	if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
	const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(cleaned);
	if (dayFirst) {
		return isoDate(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
	}
	throw new TableError();
}

function parseUrl(text: string): string | null {
	let cleaned = text.trim();
	if (!cleaned) return null;
	if (/\s/.test(cleaned)) throw new TableError();
	if (!cleaned.includes("://") && !cleaned.startsWith("mailto:")) {
		cleaned = `https://${cleaned}`;
	}
	try {
		const url = new URL(cleaned);
		if (url.protocol === "mailto:" && url.pathname.includes("@")) return cleaned;
		if (
			(url.protocol === "http:" || url.protocol === "https:") &&
			(url.hostname.includes(".") || url.hostname === "localhost")
		) {
			return cleaned;
		}
	} catch {
		// Falls through to the error below.
	}
	throw new TableError();
}

function checkLength(text: string): string {
	if (text.length > MAX_CELL_TEXT) {
		throw new TableError(tableErrors()("cellTooLong", { max: MAX_CELL_TEXT }));
	}
	return text;
}

/** The references of a reference cell, in order. */
export function relationRefs(value: ProjectTableCellValue | undefined): string[] {
	return Array.isArray(value) ? value : [];
}

/** One reference in its stored form; a relation also takes a bare row id
 * of its table. */
function reference(
	item: string,
	type: ProjectTableColumnType,
	target: string | null,
): string {
	if (type === "relation") {
		if (target === null) {
			if (ANY_REF.test(item)) return item;
		} else if (ROW_ID.test(item)) {
			return `row:${target}:${item}`;
		} else if (ROW_REF.exec(item)?.[1] === target) {
			return item;
		}
		throw new TableError();
	}
	if ((type === "todo_item_ref" ? TODO_REF : FILE_REF).test(item)) return item;
	throw new TableError();
}

function parseReferences(
	value: string | string[],
	type: ProjectTableColumnType,
	target: string | null,
): string[] | null {
	const items = Array.isArray(value) ? value : value.split(/[\s,;]+/);
	const result: string[] = [];
	for (const item of items) {
		if (!item.trim()) continue;
		const ref = reference(item.trim(), type, target);
		if (!result.includes(ref)) result.push(ref);
	}
	if (result.length > MAX_CELL_LINKS) {
		throw new TableError(tableErrors()("tooManyLinks", { max: MAX_CELL_LINKS }));
	}
	return result.length ? result : null;
}

function coerceValue(
	value: ProjectTableCellValue,
	type: ProjectTableColumnType,
	target: string | null = null,
): ProjectTableCellValue {
	if (REFERENCE_TYPES.has(type)) {
		if (value === null) return null;
		if (typeof value !== "string" && !Array.isArray(value)) throw new TableError();
		return parseReferences(value, type, target);
	}
	if (Array.isArray(value)) {
		if (type !== "text") throw new TableError();
		return checkLength(value.join(", ")) || null;
	}
	switch (type) {
		case "text":
			if (value === null) return null;
			if (typeof value === "boolean") return value ? "true" : "false";
			if (typeof value === "number") return String(normalizedNumber(value));
			return checkLength(value.trim()) || null;
		case "number":
		case "percent":
			if (value === null) return null;
			if (typeof value === "boolean") return value ? 1 : 0;
			if (typeof value === "number") return normalizedNumber(value);
			return parseNumber(value);
		case "checkbox": {
			if (value === null) return false;
			if (typeof value === "boolean") return value;
			if (typeof value === "number") {
				if (value === 0 || value === 1) return value === 1;
				throw new TableError();
			}
			const key = value.trim().toLocaleLowerCase();
			if (TRUE_WORDS.has(key)) return true;
			if (FALSE_WORDS.has(key)) return false;
			throw new TableError();
		}
		case "date":
			if (value === null) return null;
			if (typeof value !== "string") throw new TableError();
			return parseDate(value);
		case "url":
			if (value === null) return null;
			if (typeof value !== "string") throw new TableError();
			return checkLength(parseUrl(value) ?? "") || null;
		default:
			throw new TableError();
	}
}

function describe(value: ProjectTableCellValue): string {
	const text = String(value);
	return text.length <= 40 ? text : `${text.slice(0, 37)}...`;
}

export function coerceCell(
	value: ProjectTableCellValue,
	column: ProjectTableColumn,
): ProjectTableCellValue {
	try {
		return coerceValue(value, column.type, column.target ?? null);
	} catch (error) {
		if (error instanceof TableError && error.message) throw error;
		throw new TableError(
			tableErrors()("invalidValue", {
				value: describe(value),
				type: columnTypeLabel(column.type),
				column: column.name,
			}),
		);
	}
}

function columnTarget(
	type: ProjectTableColumnType,
	target: string | undefined,
	name: string,
): string | null {
	if (type !== "relation") {
		if (target !== undefined) {
			throw new TableError(tableErrors()("onlyRelationLinks", { column: name }));
		}
		return null;
	}
	if (target === undefined) {
		throw new TableError(tableErrors()("relationNeedsTarget", { column: name }));
	}
	return target;
}

function cleanName(
	name: string,
	columns: ProjectTableColumn[],
	skip: string | null,
): string {
	const cleaned = name.split(/\s+/).filter(Boolean).join(" ");
	if (!cleaned) throw new TableError(tableErrors()("columnNameRequired"));
	if (cleaned.length > 100) {
		throw new TableError(tableErrors()("columnNameTooLong", { max: 100 }));
	}
	const key = cleaned.toLocaleLowerCase();
	if (columns.some((column) => column.name.toLocaleLowerCase() === key && column.id !== skip)) {
		throw new TableError(tableErrors()("columnNameTaken", { name: cleaned }));
	}
	return cleaned;
}

export function columnIndex(columns: ProjectTableColumn[], ref: string): number {
	const byId = columns.findIndex((column) => column.id === ref);
	if (byId >= 0) return byId;
	const key = ref.split(/\s+/).filter(Boolean).join(" ").toLocaleLowerCase();
	const byName = columns.findIndex(
		(column) => column.name.toLocaleLowerCase() === key,
	);
	if (byName >= 0) return byName;
	throw new TableError(tableErrors()("columnNotFound", { column: ref }));
}

function rowIndex(rows: ProjectTableRow[], rowId: string): number {
	const index = rows.findIndex((row) => row.id === rowId);
	if (index < 0) throw new TableError(tableErrors()("rowNotFound", { row: rowId }));
	return index;
}

function setCell(row: ProjectTableRow, columnId: string, value: ProjectTableCellValue) {
	if (value === null) {
		const rest = { ...row.cells };
		delete rest[columnId];
		row.cells = rest;
	} else {
		row.cells = { ...row.cells, [columnId]: value };
	}
}

function move<T>(items: T[], index: number, before: number | null) {
	const [moving] = items.splice(index, 1);
	if (before === null) items.push(moving);
	else items.splice(before < index ? before : before - 1, 0, moving);
}

/** Applies every operation in order to a copy, or throws `TableError`. */
export function applyTableOperations(
	table: ProjectTable,
	operations: ProjectTableOperation[],
): ProjectTable {
	const columns = table.columns.map((column) => ({ ...column }));
	let rows = table.rows.map((row) => ({ ...row, cells: { ...row.cells } }));
	for (const op of operations) {
		switch (op.op) {
			case "add_column": {
				if (columns.length >= MAX_TABLE_COLUMNS) {
					throw new TableError(tableErrors()("tooManyColumns", { max: MAX_TABLE_COLUMNS }));
				}
				const id = op.id ?? newTableId();
				if (columns.some((column) => column.id === id)) {
					throw new TableError(tableErrors()("columnIdTaken", { id }));
				}
				const index =
					op.beforeColumn == null ? columns.length : columnIndex(columns, op.beforeColumn);
				const name = cleanName(op.name, columns, null);
				const type = op.type ?? "text";
				columns.splice(index, 0, {
					id,
					name,
					type,
					target: columnTarget(type, op.target, name),
				});
				break;
			}
			case "update_column": {
				const column = columns[columnIndex(columns, op.column)];
				if (op.name !== undefined) column.name = cleanName(op.name, columns, column.id);
				const type = op.type ?? column.type;
				const current = column.target ?? null;
				const target =
					op.target === undefined && type === column.type
						? current
						: columnTarget(
								type,
								op.target ?? (type === "relation" ? (current ?? undefined) : undefined),
								column.name,
							);
				if (type === column.type && target === current) break;
				const converted = new Map<string, ProjectTableCellValue>();
				for (const row of rows) {
					if (!(column.id in row.cells)) continue;
					const value = row.cells[column.id];
					try {
						converted.set(row.id, coerceValue(value, type, target));
					} catch (error) {
						if (error instanceof TableError && error.message) throw error;
						throw new TableError(
							type === column.type
								? tableErrors()("cannotRetarget", {
										column: column.name,
										value: describe(value),
									})
								: tableErrors()("cannotConvert", {
										column: column.name,
										type: columnTypeLabel(type),
										value: describe(value),
									}),
						);
					}
				}
				for (const row of rows) {
					if (converted.has(row.id)) setCell(row, column.id, converted.get(row.id) ?? null);
				}
				column.type = type;
				column.target = target;
				break;
			}
			case "move_column": {
				const index = columnIndex(columns, op.column);
				const before =
					op.beforeColumn == null ? null : columnIndex(columns, op.beforeColumn);
				if (before !== index) move(columns, index, before);
				break;
			}
			case "delete_column": {
				const [column] = columns.splice(columnIndex(columns, op.column), 1);
				for (const row of rows) setCell(row, column.id, null);
				break;
			}
			case "add_rows": {
				if (rows.length + op.rows.length > MAX_TABLE_ROWS) {
					throw new TableError(tableErrors()("tooManyRows", { max: MAX_TABLE_ROWS }));
				}
				const index = op.beforeRowId == null ? rows.length : rowIndex(rows, op.beforeRowId);
				const added = op.rows.map((entry) => {
					const row: ProjectTableRow = { id: entry.id ?? newTableId(), cells: {} };
					for (const [ref, value] of Object.entries(entry.cells)) {
						const column = columns[columnIndex(columns, ref)];
						setCell(row, column.id, coerceCell(value, column));
					}
					return row;
				});
				rows.splice(index, 0, ...added);
				break;
			}
			case "update_cells": {
				const byId = new Map(rows.map((row) => [row.id, row]));
				for (const update of op.updates) {
					const row = byId.get(update.rowId);
					if (!row) throw new TableError(tableErrors()("rowNotFound", { row: update.rowId }));
					const column = columns[columnIndex(columns, update.column)];
					setCell(row, column.id, coerceCell(update.value, column));
				}
				break;
			}
			case "move_row": {
				const index = rowIndex(rows, op.rowId);
				const before = op.beforeRowId == null ? null : rowIndex(rows, op.beforeRowId);
				if (before !== index) move(rows, index, before);
				break;
			}
			case "delete_rows": {
				const doomed = new Set(op.rowIds);
				rows = rows.filter((row) => !doomed.has(row.id));
				break;
			}
		}
	}
	return { columns, rows };
}

/** The moves that turn `current` into `target` (same ids, another order),
 * leaving its longest already ordered run in place. */
function reorderMoves(current: string[], target: string[]): [string, string | null][] {
	const position = new Map(current.map((id, index) => [id, index]));
	const sequence = target.map((id) => position.get(id) ?? 0);
	const tails: number[] = [];
	const previous = new Array<number>(sequence.length).fill(-1);
	for (let i = 0; i < sequence.length; i++) {
		let low = 0;
		let high = tails.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (sequence[tails[middle]] < sequence[i]) low = middle + 1;
			else high = middle;
		}
		if (low > 0) previous[i] = tails[low - 1];
		tails[low] = i;
	}
	const kept = new Set<number>();
	for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) kept.add(i);
	const moves: [string, string | null][] = [];
	for (let i = target.length - 1; i >= 0; i--) {
		if (!kept.has(i)) moves.push([target[i], target[i + 1] ?? null]);
	}
	return moves;
}

const sameCell = (
	a: ProjectTableCellValue | undefined,
	b: ProjectTableCellValue | undefined,
) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The operations that turn `from` into `to`, matching rows and columns by id:
 * what undo and redo send. */
export function diffTableOperations(
	from: ProjectTable,
	to: ProjectTable,
): ProjectTableOperation[] {
	const operations: ProjectTableOperation[] = [];
	const toColumns = new Map(to.columns.map((column) => [column.id, column]));
	const toRowIds = new Set(to.rows.map((row) => row.id));
	const fromRows = new Map(from.rows.map((row) => [row.id, row]));

	const deletedRows = from.rows.filter((row) => !toRowIds.has(row.id)).map((row) => row.id);
	if (deletedRows.length > 0) operations.push({ op: "delete_rows", rowIds: deletedRows });
	const keptRows = from.rows.filter((row) => toRowIds.has(row.id));

	// A column changing type or table is recreated under the same id: converting
	// its cells back is not always possible (an empty checkbox reads as false).
	const keptColumns = from.columns.filter((column) => {
		const next = toColumns.get(column.id);
		return (
			next !== undefined &&
			next.type === column.type &&
			(next.target ?? null) === (column.target ?? null)
		);
	});
	const keptIds = new Set(keptColumns.map((column) => column.id));
	for (const column of from.columns) {
		if (!keptIds.has(column.id)) operations.push({ op: "delete_column", column: column.id });
	}

	const renamed = keptColumns.filter(
		(column) => toColumns.get(column.id)?.name !== column.name,
	);
	const taken = new Set(keptColumns.map((column) => column.name.toLocaleLowerCase()));
	const swapping = renamed.some((column) =>
		taken.has((toColumns.get(column.id)?.name ?? "").toLocaleLowerCase()),
	);
	if (swapping) {
		for (const column of renamed) {
			operations.push({ op: "update_column", column: column.id, name: `Renaming ${column.id}` });
		}
	}
	for (const column of renamed) {
		const name = toColumns.get(column.id)?.name;
		if (name) operations.push({ op: "update_column", column: column.id, name });
	}

	const added = to.columns.filter((column) => !keptIds.has(column.id));
	for (const column of added) {
		operations.push({
			op: "add_column",
			id: column.id,
			name: column.name,
			type: column.type,
			...(column.target ? { target: column.target } : {}),
		});
	}
	const columnOrder = [...keptColumns, ...added].map((column) => column.id);
	for (const [column, before] of reorderMoves(
		columnOrder,
		to.columns.map((entry) => entry.id),
	)) {
		operations.push({ op: "move_column", column, beforeColumn: before });
	}

	const keptOrder = to.rows.filter((row) => fromRows.has(row.id)).map((row) => row.id);
	for (const [rowId, before] of reorderMoves(
		keptRows.map((row) => row.id),
		keptOrder,
	)) {
		operations.push({ op: "move_row", rowId, beforeRowId: before });
	}

	let run: ProjectTableRow[] = [];
	const flush = (before: string | null) => {
		if (run.length === 0) return;
		operations.push({
			op: "add_rows",
			rows: run.map((row) => ({ id: row.id, cells: { ...row.cells } })),
			beforeRowId: before,
		});
		run = [];
	};
	for (const row of to.rows) {
		if (fromRows.has(row.id)) flush(row.id);
		else run.push(row);
	}
	flush(null);

	const updates = to.rows.flatMap((row) => {
		const before = fromRows.get(row.id);
		if (!before) return [];
		return to.columns
			.filter((column) => {
				const old = keptIds.has(column.id) ? before.cells[column.id] : undefined;
				return !sameCell(old, row.cells[column.id]);
			})
			.map((column) => ({
				rowId: row.id,
				column: column.id,
				value: row.cells[column.id] ?? null,
			}));
	});
	if (updates.length > 0) operations.push({ op: "update_cells", updates });
	return operations;
}

/** The plain text a cell copies as, and the text its editor starts from. */
export function cellText(
	value: ProjectTableCellValue | undefined,
	column: ProjectTableColumn,
): string {
	if (column.type === "checkbox") return value === true ? "true" : "false";
	if (value === null || value === undefined) return "";
	if (Array.isArray(value)) return value.join(", ");
	return String(value);
}

function quoteTsv(text: string): string {
	return /[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toTsv(grid: string[][]): string {
	return grid.map((line) => line.map(quoteTsv).join("\t")).join("\n");
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export function toHtmlTable(grid: string[][]): string {
	const body = grid
		.map(
			(line) =>
				`<tr>${line.map((cell) => `<td>${escapeHtml(cell).replace(/\n/g, "<br>")}</td>`).join("")}</tr>`,
		)
		.join("");
	return `<table><tbody>${body}</tbody></table>`;
}

/** Reads what Excel, Sheets and Numbers copy: tab-separated lines, with
 * quoted cells for tabs, line breaks and quotes. */
export function parseTsv(text: string): string[][] {
	const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
	const lines: string[][] = [];
	let line: string[] = [];
	let cell = "";
	let index = 0;
	let quoted = false;
	while (index < source.length) {
		const char = source[index];
		if (quoted) {
			if (char === '"' && source[index + 1] === '"') {
				cell += '"';
				index += 2;
				continue;
			}
			if (char === '"') {
				quoted = false;
				index += 1;
				continue;
			}
			cell += char;
			index += 1;
			continue;
		}
		if (char === '"' && cell === "") {
			quoted = true;
		} else if (char === "\t") {
			line.push(cell);
			cell = "";
		} else if (char === "\n") {
			line.push(cell);
			lines.push(line);
			line = [];
			cell = "";
		} else {
			cell += char;
		}
		index += 1;
	}
	line.push(cell);
	lines.push(line);
	return lines;
}
