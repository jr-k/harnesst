"use client";

import {
	type ClipboardEvent,
	type KeyboardEvent,
	type MouseEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	ArrowDown,
	ArrowDownToLine,
	ArrowDownWideNarrow,
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	ArrowUpNarrowWide,
	ArrowUpToLine,
	Calendar,
	Check,
	ChevronDown,
	CircleCheck,
	FileText,
	Hash,
	Link2,
	ListChecks,
	ListFilter,
	type LucideIcon,
	Minus,
	MoreHorizontal,
	Network,
	Pencil,
	Percent,
	Plus,
	Sheet,
	SquareCheck,
	Trash2,
	Type,
	X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type {
	ProjectContextLink,
	ProjectTable,
	ProjectTableCellValue,
	ProjectTableColumn,
	ProjectTableColumnType,
	ProjectTableOperation,
	ProjectTableRow,
} from "@/types/projects";
import {
	applyTableOperations,
	cellText,
	COLUMN_TYPE_KEYS,
	diffTableOperations,
	MAX_TABLE_COLUMNS,
	newTableId,
	parseTsv,
	REFERENCE_TYPES,
	relationRefs,
	toHtmlTable,
	toTsv,
} from "./context-table-ops";
import { DateCellEditor } from "./context-table-date";
import {
	RelationEditor,
	RelationPill,
	type RelationTargets,
} from "./context-table-relations";

const TYPES: { type: ProjectTableColumnType; icon: LucideIcon }[] = [
	{ type: "text", icon: Type },
	{ type: "number", icon: Hash },
	{ type: "percent", icon: Percent },
	{ type: "date", icon: Calendar },
	{ type: "checkbox", icon: SquareCheck },
	{ type: "url", icon: Link2 },
	{ type: "markdown_ref", icon: FileText },
	{ type: "todo_list_ref", icon: ListChecks },
	{ type: "todo_item_ref", icon: CircleCheck },
	{ type: "relation", icon: Network },
];

const typeIcon = (type: ProjectTableColumnType) =>
	TYPES.find((entry) => entry.type === type)?.icon ?? Type;

const localeFormats = new Map<
	string,
	{ number: Intl.NumberFormat; date: Intl.DateTimeFormat; collator: Intl.Collator }
>();

function formatsFor(locale: string) {
	let formats = localeFormats.get(locale);
	if (!formats) {
		formats = {
			number: new Intl.NumberFormat(locale, { maximumFractionDigits: 10 }),
			date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }),
			collator: new Intl.Collator(locale, { numeric: true, sensitivity: "base" }),
		};
		localeFormats.set(locale, formats);
	}
	return formats;
}

function displayDate(iso: string, locale: string): string {
	const date = new Date(`${iso}T00:00:00Z`);
	return Number.isNaN(date.getTime()) ? iso : formatsFor(locale).date.format(date);
}

type SortDirection = "asc" | "desc";
/** How one person looks at a table: never written to it. A checkbox column
 *  filters on `checked` or `unchecked`, any other on a search. */
interface TableView {
	sort: { columnId: string; direction: SortDirection } | null;
	filters: Record<string, string>;
}

const EMPTY_VIEW: TableView = { sort: null, filters: {} };

const viewStorageKey = (fileId: string) => `harnesst:table-view:${fileId}`;

function readView(fileId: string | null): TableView {
	if (!fileId) return EMPTY_VIEW;
	try {
		const stored = JSON.parse(
			window.localStorage.getItem(viewStorageKey(fileId)) ?? "null",
		) as Partial<TableView> | null;
		const sort = stored?.sort;
		return {
			sort:
				sort &&
				typeof sort.columnId === "string" &&
				(sort.direction === "asc" || sort.direction === "desc")
					? sort
					: null,
			filters:
				stored?.filters && typeof stored.filters === "object"
					? Object.fromEntries(
							Object.entries(stored.filters).filter(
								(entry): entry is [string, string] =>
									typeof entry[1] === "string" && entry[1] !== "",
							),
						)
					: {},
		};
	} catch {
		return EMPTY_VIEW;
	}
}

const isEmptyCell = (value: ProjectTableCellValue | undefined) =>
	value === null ||
	value === undefined ||
	value === "" ||
	(Array.isArray(value) && value.length === 0);

/** What a filter search looks into: the value as shown, and as typed. */
function searchText(
	value: ProjectTableCellValue | undefined,
	column: ProjectTableColumn,
	targets: RelationTargets,
	locale: string,
): string {
	if (REFERENCE_TYPES.has(column.type)) {
		return relationRefs(value)
			.map((ref) => targets[ref]?.label ?? ref)
			.join(" ");
	}
	if (value === null || value === undefined) return "";
	const text = cellText(value, column);
	if (column.type === "date" && typeof value === "string") {
		return `${text} ${displayDate(value, locale)}`;
	}
	if (typeof value === "number") return `${text} ${formatsFor(locale).number.format(value)}`;
	return text;
}

function matchesFilter(
	value: ProjectTableCellValue | undefined,
	column: ProjectTableColumn,
	filter: string,
	targets: RelationTargets,
	locale: string,
): boolean {
	if (column.type === "checkbox") {
		return filter === "checked" ? value === true : value !== true;
	}
	const needle = filter.trim().toLocaleLowerCase();
	return (
		!needle ||
		searchText(value, column, targets, locale).toLocaleLowerCase().includes(needle)
	);
}

/** Both values are filled. */
function compareCells(
	left: ProjectTableCellValue | undefined,
	right: ProjectTableCellValue | undefined,
	column: ProjectTableColumn,
	targets: RelationTargets,
	locale: string,
): number {
	if (typeof left === "number" && typeof right === "number") return left - right;
	if (column.type === "checkbox") return Number(left === true) - Number(right === true);
	return formatsFor(locale).collator.compare(
		searchText(left, column, targets, locale),
		searchText(right, column, targets, locale),
	);
}

/** Filtered, then sorted with empty cells last either way. Pinned rows, just
 *  added or edited, skip the filters so they do not vanish under the cursor. */
function viewRows(
	rows: ProjectTableRow[],
	columns: ProjectTableColumn[],
	view: TableView,
	pinned: ReadonlySet<string>,
	targets: RelationTargets,
	locale: string,
): ProjectTableRow[] {
	const filters = columns.flatMap((column) => {
		const filter = view.filters[column.id];
		return filter ? [{ column, filter }] : [];
	});
	const kept =
		filters.length === 0
			? rows
			: rows.filter(
					(row) =>
						pinned.has(row.id) ||
						filters.every(({ column, filter }) =>
							matchesFilter(row.cells[column.id], column, filter, targets, locale),
						),
				);
	const sortColumn = view.sort
		? columns.find((column) => column.id === view.sort?.columnId)
		: undefined;
	if (!view.sort || !sortColumn) return kept;
	const sign = view.sort.direction === "asc" ? 1 : -1;
	const checkbox = sortColumn.type === "checkbox";
	return [...kept].sort((left, right) => {
		const a = left.cells[sortColumn.id];
		const b = right.cells[sortColumn.id];
		const emptyA = !checkbox && isEmptyCell(a);
		const emptyB = !checkbox && isEmptyCell(b);
		if (emptyA || emptyB) return Number(emptyA) - Number(emptyB);
		return sign * compareCells(a, b, sortColumn, targets, locale);
	});
}

type Pos = { row: number; col: number };
type Range = { top: number; left: number; bottom: number; right: number };
type Move = { dr: number; dc: number };
type Editing = { rowId: string; columnId: string; initial: string };

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

function rangeOf(a: Pos, b: Pos): Range {
	return {
		top: Math.min(a.row, b.row),
		bottom: Math.max(a.row, b.row),
		left: Math.min(a.col, b.col),
		right: Math.max(a.col, b.col),
	};
}

function uniqueColumnName(columns: ProjectTableColumn[], base = "Column"): string {
	const taken = new Set(columns.map((column) => column.name.toLocaleLowerCase()));
	let index = columns.length + 1;
	while (taken.has(`${base} ${index}`.toLocaleLowerCase())) index += 1;
	return `${base} ${index}`;
}

/** The selection tint as a layer: frozen cells keep their opaque
 * background, so what scrolls under them stays hidden. */
const TINT_LAYER =
	"bg-[linear-gradient(var(--color-brand-tint),var(--color-brand-tint))]";
const SOFT_TINT_LAYER =
	"bg-[linear-gradient(color-mix(in_srgb,var(--color-brand-tint)_60%,transparent),color-mix(in_srgb,var(--color-brand-tint)_60%,transparent))]";

const MAX_HISTORY = 100;
const ADD_COLUMN_WIDTH = 40;

interface TableEdit {
	undo: ProjectTableOperation[];
	redo: ProjectTableOperation[];
}

const isMod = (event: { metaKey: boolean; ctrlKey: boolean }) =>
	event.metaKey || event.ctrlKey;

function CellEditor({
	column,
	initial,
	onCommit,
	onCancel,
}: {
	column: ProjectTableColumn;
	initial: string;
	onCommit: (value: string, move: Move | null) => void;
	onCancel: () => void;
}) {
	const t = useTranslations("projects.table");
	const [value, setValue] = useState(initial);
	// Enter or Escape unmounts the editor; the blur that follows must not commit again.
	const settled = useRef(false);
	const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		const field = ref.current;
		if (!field) return;
		field.focus();
		field.setSelectionRange(field.value.length, field.value.length);
	}, []);

	const settle = (commit: boolean, move: Move | null = null) => {
		if (settled.current) return;
		settled.current = true;
		if (commit) onCommit(value, move);
		else onCancel();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey)) {
			// Left to bubble: the page saves once the cell has committed.
			event.preventDefault();
			settle(true);
			return;
		}
		event.stopPropagation();
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
			event.preventDefault();
			settle(true, { dr: 1, dc: 0 });
		} else if (event.key === "Tab") {
			event.preventDefault();
			settle(true, { dr: 0, dc: event.shiftKey ? -1 : 1 });
		} else if (event.key === "Escape") {
			event.preventDefault();
			settle(false);
		}
	};

	const shared = {
		value,
		"aria-label": t("editCell", { column: column.name }),
		onKeyDown,
		onBlur: () => {
			settle(true);
		},
	};

	if (column.type === "text") {
		return (
			<textarea
				ref={ref}
				{...shared}
				rows={1}
				onChange={(event) => {
					setValue(event.target.value);
				}}
				className="absolute top-0 left-0 z-20 block max-h-60 min-h-full w-full min-w-[220px] resize-none bg-card px-2.5 py-[7px] text-[12.5px] leading-[18px] text-foreground shadow-[0_0_0_2px_var(--color-brand),0_8px_24px_-8px_rgba(0,0,0,0.25)] outline-none [field-sizing:content]"
			/>
		);
	}
	const numeric = column.type === "number" || column.type === "percent";
	const input = (
		<input
			ref={ref}
			{...shared}
			type="text"
			inputMode={numeric ? "decimal" : undefined}
			onChange={(event) => {
				setValue(event.target.value);
			}}
			className={cn(
				"absolute inset-0 z-20 w-full bg-card px-2.5 text-[12.5px] text-foreground shadow-[0_0_0_2px_var(--color-brand)] outline-none",
				numeric && "text-right tabular-nums",
				column.type === "percent" && "pr-7",
			)}
		/>
	);
	if (column.type !== "percent") return input;
	return (
		<>
			{input}
			<span
				aria-hidden
				className="pointer-events-none absolute top-1/2 right-2.5 z-20 -translate-y-1/2 text-[12.5px] text-meta"
			>
				%
			</span>
		</>
	);
}

function CellDisplay({
	value,
	column,
	canToggle,
	onToggle,
	targets,
	onRemoveRef,
	canOpen,
}: {
	value: ProjectTableCellValue | undefined;
	column: ProjectTableColumn;
	canToggle: boolean;
	/** `extend` is a shift click: the toggle spans from the active cell. */
	onToggle: (extend: boolean) => void;
	targets: RelationTargets;
	onRemoveRef: (ref: string) => void;
	/** A click on a link opens it (handled by the cell's mouse down). */
	canOpen: boolean;
}) {
	const t = useTranslations("projects.table");
	const locale = useLocale();
	if (REFERENCE_TYPES.has(column.type)) {
		const refs = relationRefs(value);
		if (refs.length === 0) return null;
		return (
			<span className="flex max-w-[300px] items-center gap-1 overflow-hidden">
				{refs.map((ref) => (
					<RelationPill
						key={ref}
						reference={ref}
						link={targets[ref] as ProjectContextLink | undefined}
						className={
							canOpen && targets[ref]?.file && !targets[ref]?.missing
								? "cursor-pointer transition-[filter] hover:brightness-95 dark:hover:brightness-125"
								: undefined
						}
						onRemove={
							canToggle
								? () => {
										onRemoveRef(ref);
									}
								: undefined
						}
					/>
				))}
			</span>
		);
	}
	if (column.type === "checkbox") {
		const checked = value === true;
		return (
			<span className="flex justify-center">
				<button
					type="button"
					role="checkbox"
					aria-checked={checked}
					aria-label={column.name}
					disabled={!canToggle}
					tabIndex={-1}
					onMouseDown={(event) => {
						event.stopPropagation();
						if (event.shiftKey) event.preventDefault();
					}}
					onClick={(event) => {
						onToggle(event.shiftKey);
					}}
					className={cn(
						"flex size-4 cursor-pointer items-center justify-center rounded-[4px] border transition-colors disabled:cursor-default",
						checked
							? "border-brand bg-brand text-white"
							: "border-border-hover bg-card text-transparent hover:border-brand",
					)}
				>
					<Check className="size-3" strokeWidth={3} />
				</button>
			</span>
		);
	}
	if (value === null || value === undefined || value === "") return null;
	if (column.type === "number" && typeof value === "number") {
		return <>{formatsFor(locale).number.format(value)}</>;
	}
	if (column.type === "percent" && typeof value === "number") {
		return <PercentBar value={value} />;
	}
	if (column.type === "date" && typeof value === "string") {
		return <>{displayDate(value, locale)}</>;
	}
	if (column.type === "url") {
		return (
			<span
				title={t("openLinkHint", { url: String(value) })}
				className="text-brand underline decoration-brand/30 underline-offset-2"
			>
				{String(value).replace(/^https?:\/\//, "")}
			</span>
		);
	}
	return <>{String(value)}</>;
}

function PercentBar({ value }: { value: number }) {
	const locale = useLocale();
	const width = Math.min(Math.max(value, 0), 100);
	return (
		<span className="flex items-center gap-2.5">
			<span className="h-1.5 min-w-10 flex-1 overflow-hidden rounded-[3px] bg-hover dark:bg-white/[0.08]">
				<span
					className={cn(
						"block h-full rounded-[3px] transition-[width]",
						value >= 100 ? "bg-emerald-600" : "bg-brand",
					)}
					style={{ width: `${width}%` }}
				/>
			</span>
			<span className="min-w-11 shrink-0 text-right tabular-nums">
				{formatsFor(locale).number.format(value)}%
			</span>
		</span>
	);
}

function RowCheckbox({
	checked,
	label,
	onToggle,
	className,
}: {
	checked: boolean | "mixed";
	label: string;
	onToggle: (extend: boolean) => void;
	className?: string;
}) {
	return (
		<button
			type="button"
			role="checkbox"
			aria-checked={checked}
			aria-label={label}
			tabIndex={-1}
			onMouseDown={(event) => {
				event.preventDefault();
			}}
			onClick={(event) => {
				onToggle(event.shiftKey);
			}}
			className={cn(
				"flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border transition-[opacity,colors]",
				checked
					? "border-brand bg-brand text-white"
					: "border-border-hover bg-card text-transparent hover:border-brand",
				className,
			)}
		>
			{checked === "mixed" ? (
				<Minus className="size-2.5" strokeWidth={3} />
			) : (
				<Check className="size-2.5" strokeWidth={3} />
			)}
		</button>
	);
}

export function TableGrid({
	table,
	canManage,
	onOperations: commit,
	projectId,
	fileId,
	relationTargets,
	onOpenFile,
	highlightedRowId = null,
}: {
	table: ProjectTable;
	canManage: boolean;
	/** Applies the edit; the parent reports a rejected one. */
	onOperations: (operations: ProjectTableOperation[]) => void;
	projectId: string;
	/** Null for a table not saved yet. */
	fileId: string | null;
	/** What the relation cells point to, from the server. */
	relationTargets: RelationTargets;
	/** `reference` is what the cell pointed to: the file, a todo item or a row. */
	onOpenFile?: (fileId: string, reference: string) => void;
	/** The row a reference points to, scrolled to and marked. */
	highlightedRowId?: string | null;
}) {
	const t = useTranslations("projects.table");
	const tt = useTranslations("projects.columnTypes");
	const tc = useTranslations("common");
	const locale = useLocale();
	const typeLabel = (type: ProjectTableColumnType) => tt(COLUMN_TYPE_KEYS[type]);
	const confirm = useConfirmDialog();
	const containerRef = useRef<HTMLDivElement>(null);
	const [rawActive, setActive] = useState<Pos | null>(null);
	const [rawExtent, setExtent] = useState<Pos | null>(null);
	const [editing, setEditing] = useState<Editing | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	// Links picked in the editor, shown until the server's answer names them.
	const [picked, setPicked] = useState<RelationTargets>({});
	const targets: RelationTargets = { ...picked, ...relationTargets };
	const selecting = useRef(false);
	const contextFiles = useProjectsStore(
		(state) => state.detailsById[projectId]?.contextFiles,
	);
	const projectTables = (contextFiles ?? []).filter((file) => file.kind === "table");
	/** The path of the table a relation column links to. */
	const targetPath = (target: string): string => {
		const live = projectTables.find((file) => file.id === target);
		if (live) return live.path;
		const link = targets[`file:${target}`] as ProjectContextLink | undefined;
		return link && !link.missing ? link.label : t("missingTable");
	};

	// Each edit keeps the operations that revert it and those that replay it, so
	// undo only reverts that edit, not what an agent changed meanwhile.
	const history = useRef<{
		fileId: string | null;
		undo: TableEdit[];
		redo: TableEdit[];
	}>({ fileId, undo: [], redo: [] });
	const historyFor = () => {
		if (history.current.fileId !== fileId) history.current = { fileId, undo: [], redo: [] };
		return history.current;
	};

	const onOperations = (operations: ProjectTableOperation[]) => {
		let after: ProjectTable | null = null;
		try {
			after = applyTableOperations(table, operations);
		} catch {
			// The parent reports the error.
		}
		if (after) {
			const undo = diffTableOperations(after, table);
			if (undo.length > 0) {
				const entries = historyFor();
				entries.undo.push({ undo, redo: diffTableOperations(table, after) });
				if (entries.undo.length > MAX_HISTORY) entries.undo.shift();
				entries.redo = [];
			}
		}
		commit(operations);
	};

	const undo = () => {
		const entries = historyFor();
		const edit = entries.undo.pop();
		if (!edit) return;
		entries.redo.push(edit);
		commit(edit.undo);
	};

	const redo = () => {
		const entries = historyFor();
		const edit = entries.redo.pop();
		if (!edit) return;
		entries.undo.push(edit);
		commit(edit.redo);
	};

	const { columns } = table;
	const [view, setView] = useState<TableView>(EMPTY_VIEW);
	const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
	const [filtersOpen, setFiltersOpen] = useState(false);
	const viewLoaded = useRef<string | null>(null);
	const filterInputs = useRef(new Map<string, HTMLElement>());

	useEffect(() => {
		viewLoaded.current = null;
		const stored = readView(fileId);
		queueMicrotask(() => {
			setView(stored);
			setPinned(new Set());
			setFiltersOpen(Object.keys(stored.filters).length > 0);
			viewLoaded.current = fileId;
		});
	}, [fileId]);

	useEffect(() => {
		if (!fileId || viewLoaded.current !== fileId) return;
		if (!view.sort && Object.keys(view.filters).length === 0) {
			window.localStorage.removeItem(viewStorageKey(fileId));
		} else {
			window.localStorage.setItem(viewStorageKey(fileId), JSON.stringify(view));
		}
	}, [fileId, view]);

	const sortedBy = view.sort
		? columns.find((column) => column.id === view.sort?.columnId)
		: undefined;
	const filtered = columns.some((column) => view.filters[column.id]);
	const rows = viewRows(table.rows, columns, view, pinned, targets, locale);

	const changeView = (change: (current: TableView) => TableView) => {
		setView(change);
		setPinned(new Set());
	};
	const setSort = (columnId: string, direction: SortDirection | null) => {
		changeView((current) => ({
			...current,
			sort: direction ? { columnId, direction } : null,
		}));
	};
	const setFilter = (columnId: string, value: string) => {
		changeView((current) => {
			const filters = { ...current.filters };
			if (value) filters[columnId] = value;
			else delete filters[columnId];
			return { ...current, filters };
		});
	};
	const clearFilters = () => {
		changeView((current) => ({ ...current, filters: {} }));
		setFiltersOpen(false);
		focusGrid();
	};
	const pendingFilter = useRef<string | null>(null);
	const openFilter = (columnId: string) => {
		pendingFilter.current = columnId;
		setFiltersOpen(true);
		requestAnimationFrame(() => {
			filterInputs.current.get(columnId)?.focus();
		});
	};
	/** Rows an edit touches stay shown until the filters change. */
	const pin = (ids: string[]) => {
		if (!filtered || ids.length === 0) return;
		setPinned((current) => new Set([...current, ...ids]));
	};

	// A row just added is selected where the view puts it.
	const focusRow = useRef<{ id: string; col: number } | null>(null);
	useEffect(() => {
		const target = focusRow.current;
		if (!target) return;
		const index = rows.findIndex((row) => row.id === target.id);
		if (index < 0) return;
		focusRow.current = null;
		setActive({ row: index, col: target.col });
		setExtent({ row: index, col: target.col });
	}, [rows]);

	const rowCount = rows.length;
	const colCount = columns.length;
	const clampPos = (pos: Pos | null): Pos | null =>
		pos && rowCount > 0 && colCount > 0
			? { row: clamp(pos.row, rowCount - 1), col: clamp(pos.col, colCount - 1) }
			: null;
	const active = clampPos(rawActive);
	const extent = clampPos(rawExtent) ?? active;
	const range = active && extent ? rangeOf(active, extent) : null;

	const [rawChecked, setChecked] = useState<ReadonlySet<string>>(new Set());
	const checkAnchor = useRef<number | null>(null);
	const checkedRows = rows.filter((row) => rawChecked.has(row.id));
	const checkedCount = checkedRows.length;
	const allChecked = rowCount > 0 && checkedCount === rowCount;

	const toggleChecked = (index: number, extend: boolean) => {
		const on = !rawChecked.has(rows[index].id);
		const anchor = checkAnchor.current;
		const span =
			extend && anchor !== null && anchor < rowCount
				? rows.slice(Math.min(anchor, index), Math.max(anchor, index) + 1)
				: [rows[index]];
		setChecked((previous) => {
			const next = new Set(previous);
			for (const row of span) {
				if (on) next.add(row.id);
				else next.delete(row.id);
			}
			return next;
		});
		checkAnchor.current = index;
	};

	const toggleAllChecked = () => {
		setChecked(allChecked ? new Set() : new Set(rows.map((row) => row.id)));
		checkAnchor.current = null;
	};

	const deleteChecked = async () => {
		const count = checkedRows.length;
		if (count === 0) return;
		const accepted = await confirm({
			title: t("deleteRowsConfirm.title", { count }),
			description: t("deleteRowsConfirm.description"),
			confirmLabel: t("deleteRows", { count }),
			destructive: true,
		});
		if (!accepted) return;
		onOperations([{ op: "delete_rows", rowIds: checkedRows.map((row) => row.id) }]);
		setChecked(new Set());
		checkAnchor.current = null;
		focusGrid();
	};

	useEffect(() => {
		const stop = () => {
			selecting.current = false;
		};
		window.addEventListener("mouseup", stop);
		return () => {
			window.removeEventListener("mouseup", stop);
		};
	}, []);

	useEffect(() => {
		if (!extent) return;
		containerRef.current
			?.querySelector(`[data-cell="${extent.row}:${extent.col}"]`)
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [extent?.row, extent?.col]); // eslint-disable-line react-hooks/exhaustive-deps

	// The add column fills what the other columns leave of the grid's width.
	const tableRef = useRef<HTMLTableElement>(null);
	const addColumnRef = useRef<HTMLTableCellElement>(null);
	const [addColumnWidth, setAddColumnWidth] = useState(ADD_COLUMN_WIDTH);
	useLayoutEffect(() => {
		const container = containerRef.current;
		const grid = tableRef.current;
		const cell = addColumnRef.current;
		if (!container || !grid || !cell) return;
		const fit = () => {
			const others =
				grid.getBoundingClientRect().width - cell.getBoundingClientRect().width;
			const next = Math.max(
				ADD_COLUMN_WIDTH,
				Math.floor(container.clientWidth - others),
			);
			setAddColumnWidth((current) => (current === next ? current : next));
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(container);
		observer.observe(grid);
		return () => {
			observer.disconnect();
		};
	}, [canManage, colCount]);

	useEffect(() => {
		if (!highlightedRowId) return;
		containerRef.current
			?.querySelector(`[data-row-id="${CSS.escape(highlightedRowId)}"]`)
			?.scrollIntoView({ block: "center" });
	}, [highlightedRowId]);

	const focusGrid = () => {
		containerRef.current?.focus({ preventScroll: true });
	};

	const select = (anchor: Pos, to: Pos = anchor) => {
		setActive(anchor);
		setExtent(to);
	};

	const keepMenuFocus = (event: Event) => {
		event.preventDefault();
		const filter = pendingFilter.current;
		pendingFilter.current = null;
		if (filter) filterInputs.current.get(filter)?.focus();
		else if (!renaming) focusGrid();
	};

	const cellsIn = (area: Range) =>
		rows.slice(area.top, area.bottom + 1).flatMap((row) =>
			columns.slice(area.left, area.right + 1).map((column) => ({ row, column })),
		);

	const startEdit = (pos: Pos, typed?: string) => {
		if (!canManage) return;
		const row = rows[pos.row];
		const column = columns[pos.col];
		if (!row || !column || column.type === "checkbox") return;
		const current =
			REFERENCE_TYPES.has(column.type) ? "" : cellText(row.cells[column.id], column);
		setEditing({
			rowId: row.id,
			columnId: column.id,
			initial: typed ?? current,
		});
	};

	const moveBy = (move: Move, extend = false) => {
		if (!active || !extent) return;
		const from = extend ? extent : active;
		const next = {
			row: clamp(from.row + move.dr, rowCount - 1),
			col: clamp(from.col + move.dc, colCount - 1),
		};
		if (extend) setExtent(next);
		else select(next);
	};

	const commitEdit = (value: string, move: Move | null) => {
		const target = editing;
		setEditing(null);
		focusGrid();
		if (!target) return;
		const row = rows.find((entry) => entry.id === target.rowId);
		const column = columns.find((entry) => entry.id === target.columnId);
		if (row && column && value !== cellText(row.cells[column.id], column)) {
			pin([row.id]);
			onOperations([
				{
					op: "update_cells",
					updates: [
						{ rowId: row.id, column: column.id, value: value === "" ? null : value },
					],
				},
			]);
		}
		if (move) moveBy(move);
	};

	const setRelation = (rowId: string, columnId: string, refs: string[]) => {
		pin([rowId]);
		onOperations([
			{
				op: "update_cells",
				updates: [{ rowId, column: columnId, value: refs.length > 0 ? refs : null }],
			},
		]);
	};

	const closeRelationEditor = (move: Move | null) => {
		setEditing(null);
		focusGrid();
		if (move) moveBy(move);
	};

	/** Sets every checkbox of `area` to the opposite of the one at `pos`. */
	const toggleCheckboxes = (pos: Pos, area: Range = rangeOf(pos, pos)) => {
		if (!canManage) return;
		const column = columns[pos.col];
		const row = rows[pos.row];
		if (!column || !row || column.type !== "checkbox") return;
		const next = row.cells[column.id] !== true;
		const updates = cellsIn(area)
			.filter(({ column: entry }) => entry.type === "checkbox")
			.map(({ row: entry, column: target }) => ({
				rowId: entry.id,
				column: target.id,
				value: next,
			}));
		pin(updates.map((update) => update.rowId));
		onOperations([{ op: "update_cells", updates }]);
	};

	const clearRange = () => {
		if (!canManage || !range) return;
		const updates = cellsIn(range)
			.filter(({ row, column }) => row.cells[column.id] != null)
			.map(({ row, column }) => ({ rowId: row.id, column: column.id, value: null }));
		if (updates.length === 0) return;
		pin(updates.map((update) => update.rowId));
		onOperations([{ op: "update_cells", updates }]);
	};

	/** Plain text keeps relation references, so pasting them back works;
	 * labels are what another app shows. */
	const selectedGrid = (labels = false): string[][] =>
		range
			? rows.slice(range.top, range.bottom + 1).map((row) =>
					columns.slice(range.left, range.right + 1).map((column) => {
						const value = row.cells[column.id];
						if (labels && REFERENCE_TYPES.has(column.type)) {
							return relationRefs(value)
								.map((ref) => targets[ref]?.label ?? ref)
								.join(", ");
						}
						const text = cellText(value, column);
						return column.type === "percent" && text ? `${text}%` : text;
					}),
				)
			: [];

	const onCopy = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing || renaming || !range) return;
		event.preventDefault();
		event.clipboardData.setData("text/plain", toTsv(selectedGrid()));
		event.clipboardData.setData("text/html", toHtmlTable(selectedGrid(true)));
	};

	const onCut = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing || renaming || !range) return;
		onCopy(event);
		clearRange();
	};

	const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing || renaming || !canManage) return;
		const text = event.clipboardData.getData("text/plain");
		if (!text) return;
		event.preventDefault();
		const grid = parseTsv(text);
		const start = range ? { row: range.top, col: range.left } : { row: rowCount, col: 0 };
		// One value over a selection fills it, as in a spreadsheet.
		if (grid.length === 1 && grid[0].length === 1 && range) {
			const value = grid[0][0];
			pin(rows.slice(range.top, range.bottom + 1).map((row) => row.id));
			onOperations([
				{
					op: "update_cells",
					updates: cellsIn(range).map(({ row, column }) => ({
						rowId: row.id,
						column: column.id,
						value: value === "" ? null : value,
					})),
				},
			]);
			return;
		}
		const width = Math.max(...grid.map((line) => line.length));
		const operations: ProjectTableOperation[] = [];
		const columnIds = columns.map((column) => column.id);
		const names = [...columns];
		const missing = Math.min(start.col + width - colCount, MAX_TABLE_COLUMNS - colCount);
		for (let index = 0; index < missing; index += 1) {
			const id = newTableId();
			const name = uniqueColumnName(names);
			names.push({ id, name, type: "text" });
			columnIds.push(id);
			operations.push({ op: "add_column", id, name });
		}
		const updates: { rowId: string; column: string; value: ProjectTableCellValue }[] = [];
		const added: { id: string; cells: Record<string, ProjectTableCellValue> }[] = [];
		grid.forEach((line, offset) => {
			const row = rows[start.row + offset];
			const cells: Record<string, ProjectTableCellValue> = {};
			line.forEach((value, index) => {
				const columnId = columnIds[start.col + index];
				if (!columnId) return;
				if (row) {
					updates.push({ rowId: row.id, column: columnId, value: value === "" ? null : value });
				} else if (value !== "") {
					cells[columnId] = value;
				}
			});
			if (!row) added.push({ id: newTableId(), cells });
		});
		if (updates.length > 0) operations.push({ op: "update_cells", updates });
		if (added.length > 0) operations.push({ op: "add_rows", rows: added });
		if (operations.length === 0) return;
		pin([...updates.map((update) => update.rowId), ...added.map((row) => row.id)]);
		onOperations(operations);
		select(start, {
			row: start.row + grid.length - 1,
			col: Math.min(start.col + width, columnIds.length) - 1,
		});
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (editing || renaming || event.target !== containerRef.current) return;
		const key = event.key.toLowerCase();
		if (canManage && isMod(event) && (key === "z" || (key === "y" && !event.metaKey))) {
			event.preventDefault();
			if (key === "y" || event.shiftKey) redo();
			else undo();
			return;
		}
		if (!active) {
			if (rowCount > 0 && colCount > 0 && event.key.startsWith("Arrow")) {
				event.preventDefault();
				select({ row: 0, col: 0 });
			}
			return;
		}
		const mod = isMod(event);
		const arrows: Record<string, Move> = {
			ArrowUp: { dr: -1, dc: 0 },
			ArrowDown: { dr: 1, dc: 0 },
			ArrowLeft: { dr: 0, dc: -1 },
			ArrowRight: { dr: 0, dc: 1 },
		};
		const arrow = arrows[event.key] as Move | undefined;
		if (arrow) {
			event.preventDefault();
			const far = Math.max(rowCount, colCount);
			moveBy(mod ? { dr: arrow.dr * far, dc: arrow.dc * far } : arrow, event.shiftKey);
			return;
		}
		if (event.key === "Tab") {
			event.preventDefault();
			moveBy({ dr: 0, dc: event.shiftKey ? -1 : 1 });
			return;
		}
		if (event.key === "Enter" || event.key === "F2") {
			event.preventDefault();
			if (columns[active.col]?.type === "checkbox") {
				toggleCheckboxes(active, range ?? undefined);
			} else {
				startEdit(active);
			}
			return;
		}
		if (event.key === " " && columns[active.col]?.type === "checkbox") {
			event.preventDefault();
			toggleCheckboxes(active, range ?? undefined);
			return;
		}
		if (event.key === "Backspace" || event.key === "Delete") {
			event.preventDefault();
			clearRange();
			return;
		}
		if (event.key === "Escape") {
			select(active);
			return;
		}
		if (mod && event.key.toLowerCase() === "a") {
			event.preventDefault();
			select({ row: 0, col: 0 }, { row: rowCount - 1, col: colCount - 1 });
			return;
		}
		if (event.key.length === 1 && !mod && !event.altKey) {
			event.preventDefault();
			startEdit(active, event.key);
		}
	};

	const onCellMouseDown = (event: MouseEvent, pos: Pos) => {
		if (event.button !== 0) return;
		const column = columns[pos.col];
		const value = rows[pos.row]?.cells[column?.id ?? ""];
		if (isMod(event) && column?.type === "url" && typeof value === "string") {
			event.preventDefault();
			window.open(value, "_blank", "noopener,noreferrer");
			return;
		}
		if (column !== undefined && REFERENCE_TYPES.has(column.type) && onOpenFile) {
			const ref = (event.target as HTMLElement)
				.closest("[data-ref]")
				?.getAttribute("data-ref");
			const file = ref ? targets[ref]?.file : null;
			if (ref && file && !targets[ref]?.missing) {
				event.preventDefault();
				focusGrid();
				select(pos);
				onOpenFile(file, ref);
				return;
			}
		}
		event.preventDefault();
		focusGrid();
		if (event.shiftKey && active) setExtent(pos);
		else select(pos);
		selecting.current = true;
	};

	const insertRow = (index: number) => {
		const id = newTableId();
		pin([id]);
		focusRow.current = { id, col: active?.col ?? 0 };
		onOperations([
			{ op: "add_rows", rows: [{ id, cells: {} }], beforeRowId: rows[index]?.id ?? null },
		]);
	};

	const rowsFor = (index: number) =>
		range && range.top <= index && index <= range.bottom && range.left === 0 && range.right === colCount - 1
			? rows.slice(range.top, range.bottom + 1)
			: [rows[index]];

	const insertColumn = (index: number) => {
		const id = newTableId();
		onOperations([
			{
				op: "add_column",
				id,
				name: uniqueColumnName(columns),
				beforeColumn: columns[index]?.id ?? null,
			},
		]);
		setRenaming(id);
	};

	const deleteColumn = async (column: ProjectTableColumn) => {
		const filled = rows.filter((row) => row.cells[column.id] != null).length;
		if (filled > 0) {
			const accepted = await confirm({
				title: t("deleteColumnConfirm.title", { column: column.name }),
				description: t("deleteColumnConfirm.description", { count: filled }),
				confirmLabel: t("deleteColumn"),
				destructive: true,
			});
			if (!accepted) return;
		}
		onOperations([{ op: "delete_column", column: column.id }]);
		focusGrid();
	};

	const commitRename = (column: ProjectTableColumn, name: string) => {
		setRenaming(null);
		focusGrid();
		const next = name.trim();
		if (next && next !== column.name) {
			onOperations([{ op: "update_column", column: column.id, name: next }]);
		}
	};

	const viewMenu = (column: ProjectTableColumn): DropdownItem[] => {
		const direction = view.sort?.columnId === column.id ? view.sort.direction : null;
		return [
			{
				label: t("sortAscending"),
				icon: <ArrowUpNarrowWide />,
				active: direction === "asc",
				onClick: () => {
					setSort(column.id, direction === "asc" ? null : "asc");
				},
			},
			{
				label: t("sortDescending"),
				icon: <ArrowDownWideNarrow />,
				active: direction === "desc",
				onClick: () => {
					setSort(column.id, direction === "desc" ? null : "desc");
				},
			},
			...(direction
				? [
						{
							label: t("clearSort"),
							icon: <X />,
							onClick: () => {
								setSort(column.id, null);
							},
						},
					]
				: []),
			{
				label: view.filters[column.id] ? t("editFilter") : t("filter"),
				icon: <ListFilter />,
				onClick: () => {
					openFilter(column.id);
				},
			},
			...(view.filters[column.id]
				? [
						{
							label: t("clearFilter"),
							icon: <X />,
							onClick: () => {
								setFilter(column.id, "");
							},
						},
					]
				: []),
		];
	};

	const columnMenu = (column: ProjectTableColumn, index: number): DropdownItem[] => {
		if (!canManage) return viewMenu(column);
		const ColumnTypeIcon = typeIcon(column.type);
		return [
			...viewMenu(column),
			{ separator: true },
			{
				label: tc("rename"),
				icon: <Pencil />,
				onClick: () => {
					setRenaming(column.id);
				},
			},
			{
				label: t("insertColumnLeft"),
				icon: <ArrowLeft />,
				onClick: () => {
					insertColumn(index);
				},
			},
			{
				label: t("insertColumnRight"),
				icon: <ArrowRight />,
				onClick: () => {
					insertColumn(index + 1);
				},
			},
			...(index > 0
				? [
						{
							label: t("moveLeft"),
							icon: <ArrowLeft />,
							onClick: () => {
								onOperations([
									{ op: "move_column", column: column.id, beforeColumn: columns[index - 1].id },
								]);
							},
						},
					]
				: []),
			...(index < colCount - 1
				? [
						{
							label: t("moveRight"),
							icon: <ArrowRight />,
							onClick: () => {
								onOperations([
									{
										op: "move_column",
										column: column.id,
										beforeColumn: columns[index + 2]?.id ?? null,
									},
								]);
							},
						},
					]
				: []),
			{ separator: true },
			{
				label: t("type"),
				icon: <ColumnTypeIcon className="size-[15px]" />,
				description:
					column.type === "relation"
						? (projectTables.find((file) => file.id === column.target)?.path ?? tt("relation"))
						: typeLabel(column.type),
				submenu: TYPES.map(({ type, icon: Icon }): DropdownItem => {
					if (type === "relation") {
						const current =
							column.type === "relation" && column.target
								? targetPath(column.target).split("/").at(-1)
								: undefined;
						return {
							label: t("relationToTable"),
							icon: <Icon />,
							description: current,
							submenu:
								projectTables.length > 0
									? projectTables.map((file) => {
											const active =
												column.type === "relation" && column.target === file.id;
											return {
												label: file.id === fileId ? t("thisTable", { path: file.path }) : file.path,
												icon: <Sheet />,
												active,
												onClick: () => {
													if (!active) {
														onOperations([
															{
																op: "update_column",
																column: column.id,
																type: "relation",
																target: file.id,
															},
														]);
													}
												},
											};
										})
									: [{ sectionLabel: t("noTables") }],
						};
					}
					return {
						label: typeLabel(type),
						icon: <Icon />,
						active: column.type === type,
						onClick: () => {
							if (type !== column.type) {
								onOperations([{ op: "update_column", column: column.id, type }]);
							}
						},
					};
				}),
			},
			{ separator: true },
			{
				label: t("deleteColumn"),
				icon: <Trash2 />,
				destructive: true,
				onClick: () => {
					void deleteColumn(column);
				},
			},
		];
	};

	const deleteSpan = async (span: ProjectTableRow[], where: "above" | "below", keep: number) => {
		const count = span.length;
		const accepted = await confirm({
			title:
				where === "above"
					? t("deleteAboveConfirm", { count })
					: t("deleteBelowConfirm", { count }),
			description: t("deleteRowsConfirm.description"),
			confirmLabel: t("deleteRows", { count }),
			destructive: true,
		});
		if (!accepted) return;
		onOperations([{ op: "delete_rows", rowIds: span.map((row) => row.id) }]);
		select({ row: keep, col: 0 }, { row: keep, col: colCount - 1 });
	};

	const rowMenu = (index: number): DropdownItem[] => {
		const doomed = rawChecked.has(rows[index].id) ? checkedRows : rowsFor(index);
		const above = rows.slice(0, index);
		const below = rows.slice(index + 1);
		return [
			{
				label: t("insertRowAbove"),
				icon: <ArrowUp />,
				onClick: () => {
					insertRow(index);
				},
			},
			{
				label: t("insertRowBelow"),
				icon: <ArrowDown />,
				onClick: () => {
					insertRow(index + 1);
				},
			},
			...(index > 0 && !sortedBy
				? [
						{
							label: t("moveUp"),
							icon: <ArrowUp />,
							onClick: () => {
								onOperations([
									{ op: "move_row", rowId: rows[index].id, beforeRowId: rows[index - 1].id },
								]);
								select({ row: index - 1, col: 0 }, { row: index - 1, col: colCount - 1 });
							},
						},
					]
				: []),
			...(index < rowCount - 1 && !sortedBy
				? [
						{
							label: t("moveDown"),
							icon: <ArrowDown />,
							onClick: () => {
								onOperations([
									{
										op: "move_row",
										rowId: rows[index].id,
										beforeRowId: rows[index + 2]?.id ?? null,
									},
								]);
								select({ row: index + 1, col: 0 }, { row: index + 1, col: colCount - 1 });
							},
						},
					]
				: []),
			{ separator: true },
			{
				label: t("deleteRows", { count: doomed.length }),
				icon: <Trash2 />,
				destructive: true,
				onClick: () => {
					onOperations([{ op: "delete_rows", rowIds: doomed.map((row) => row.id) }]);
					select({ row: Math.max(0, index - 1), col: active?.col ?? 0 });
				},
			},
			...(above.length > 0
				? [
						{
							label: t("deleteRowsAbove", { count: above.length }),
							icon: <ArrowUpToLine />,
							destructive: true,
							onClick: () => {
								void deleteSpan(above, "above", 0);
							},
						},
					]
				: []),
			...(below.length > 0
				? [
						{
							label: t("deleteRowsBelow", { count: below.length }),
							icon: <ArrowDownToLine />,
							destructive: true,
							onClick: () => {
								void deleteSpan(below, "below", index);
							},
						},
					]
				: []),
		];
	};

	if (colCount === 0) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center rounded-[10px] border border-border bg-card py-12 text-center dark:border-white/[0.07]">
				<Sheet className="size-7 text-faint" />
				<p className="mt-3 text-[12.5px] font-semibold text-foreground">{t("empty.title")}</p>
				<p className="mt-1 max-w-60 text-[11px] leading-5 text-meta">
					{t("empty.description")}
				</p>
				{canManage && (
					<button
						type="button"
						onClick={() => {
							insertColumn(0);
						}}
						className="mt-4 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
					>
						<Plus className="size-3.5" />
						{t("addColumn")}
					</button>
				)}
			</div>
		);
	}

	const gutterClass = cn(
		"sticky left-0 z-[5] border-r border-b border-border bg-sidebar text-center font-mono text-[10.5px] text-meta dark:border-white/[0.07]",
		canManage ? "w-16 min-w-16" : "w-11 min-w-11",
	);
	const frozenLeft = canManage ? "left-16" : "left-11";

	return (
		<div className="relative flex min-h-[220px] flex-1 flex-col">
			<div
				ref={containerRef}
				role="grid"
				aria-label={t("gridLabel")}
				aria-rowcount={rowCount + 1}
				aria-colcount={colCount}
				tabIndex={0}
				onKeyDown={onKeyDown}
				onCopy={onCopy}
				onCut={onCut}
				onPaste={onPaste}
				onFocus={(event) => {
					if (event.target !== event.currentTarget) return;
					if (!rawActive && rowCount > 0) select({ row: 0, col: 0 });
				}}
				className="group/grid relative min-h-0 flex-1 overflow-auto rounded-[10px] border border-border bg-card outline-none dark:border-white/[0.07]"
			>
				<table ref={tableRef} className="border-separate border-spacing-0 text-[12.5px]">
					<thead className="sticky top-0 z-10">
						<tr>
							<th className={cn(gutterClass, "z-[11] h-9")}>
								{canManage && rowCount > 0 && (
									<span className="flex h-9 items-center pl-2.5">
										<RowCheckbox
											checked={allChecked ? true : checkedCount > 0 ? "mixed" : false}
											label={allChecked ? t("uncheckAllRows") : t("checkAllRows")}
											onToggle={toggleAllChecked}
										/>
									</span>
								)}
							</th>
							{columns.map((column, index) => {
								const Icon = typeIcon(column.type);
								const selectedColumn =
									range !== null &&
									range.left <= index &&
									index <= range.right;
								return (
									<th
										key={column.id}
										className={cn(
											"group/head h-9 min-w-[150px] max-w-[320px] border-r border-b border-border bg-sidebar p-0 text-left font-medium dark:border-white/[0.07]",
											index === 0 && cn("sticky z-[2]", frozenLeft),
											selectedColumn && TINT_LAYER,
										)}
									>
										{renaming === column.id ? (
											<input
												autoFocus
												defaultValue={column.name}
												maxLength={100}
												aria-label={t("columnName")}
												onFocus={(event) => {
													event.currentTarget.select();
												}}
												onBlur={(event) => {
													commitRename(column, event.currentTarget.value);
												}}
												onKeyDown={(event) => {
													event.stopPropagation();
													if (event.key === "Enter") {
														event.preventDefault();
														event.currentTarget.blur();
													} else if (event.key === "Escape") {
														event.preventDefault();
														setRenaming(null);
														focusGrid();
													}
												}}
												className="h-9 w-full bg-card px-2.5 text-[12.5px] font-medium text-foreground shadow-[inset_0_0_0_2px_var(--color-brand)] outline-none"
											/>
										) : (
											<div className="flex h-9 items-center">
												<button
													type="button"
													tabIndex={-1}
													title={
														column.type !== "relation"
															? t("columnTitle", { column: column.name, type: typeLabel(column.type) })
															: column.target
																? t("relationColumnTitle", {
																		column: column.name,
																		target: targetPath(column.target),
																	})
																: t("relationColumnNoTarget", { column: column.name })
													}
													onMouseDown={(event) => {
														event.preventDefault();
														focusGrid();
														if (rowCount === 0) return;
														if (event.shiftKey && active) {
															setExtent({ row: rowCount - 1, col: index });
														} else {
															select({ row: 0, col: index }, { row: rowCount - 1, col: index });
														}
													}}
													onDoubleClick={() => {
														if (canManage) setRenaming(column.id);
													}}
													className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 pl-2.5 text-left text-foreground"
												>
													<Icon
														className={cn(
															"size-3.5 shrink-0 text-meta",
															column.type === "relation" && !column.target && "text-warning",
														)}
													/>
													<span className="truncate">{column.name}</span>
													{column.type === "relation" && column.target && (
														<span className="truncate text-[11.5px] font-normal text-meta">
															{targetPath(column.target).split("/").at(-1)}
														</span>
													)}
													{view.filters[column.id] && (
														<ListFilter
															aria-label={t("filtered")}
															className="size-3 shrink-0 text-brand"
														/>
													)}
												</button>
												{sortedBy?.id === column.id && view.sort && (
													<button
														type="button"
														tabIndex={-1}
														aria-label={
															view.sort.direction === "asc"
																? t("sortedAscendingLabel", { column: column.name })
																: t("sortedDescendingLabel", { column: column.name })
														}
														title={
															view.sort.direction === "asc"
																? t("sortedAscendingHint")
																: t("sortedDescendingHint")
														}
														onMouseDown={(event) => {
															event.preventDefault();
														}}
														onClick={() => {
															setSort(
																column.id,
																view.sort?.direction === "asc" ? "desc" : null,
															);
														}}
														className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-brand transition-colors hover:bg-hover dark:hover:bg-white/10"
													>
														{view.sort.direction === "asc" ? (
															<ArrowUp className="size-3.5" />
														) : (
															<ArrowDown className="size-3.5" />
														)}
													</button>
												)}
												<DropdownMenu
													align="start"
													onCloseAutoFocus={keepMenuFocus}
													trigger={
														<button
															type="button"
															tabIndex={-1}
															aria-label={t("columnActions", { column: column.name })}
															className="mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/head:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
														>
															<ChevronDown className="size-3.5" />
														</button>
													}
													items={columnMenu(column, index)}
												/>
											</div>
										)}
									</th>
								);
							})}
							{canManage && (
								<th
									ref={addColumnRef}
									style={{ width: addColumnWidth, minWidth: addColumnWidth }}
									className="h-9 border-b border-border bg-sidebar p-0 dark:border-white/[0.07]"
								>
									<button
										type="button"
										tabIndex={-1}
										aria-label={t("addColumn")}
										title={t("addColumn")}
										disabled={colCount >= MAX_TABLE_COLUMNS}
										onClick={() => {
											insertColumn(colCount);
										}}
										className="flex h-9 w-10 cursor-pointer items-center justify-center text-meta transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.06]"
									>
										<Plus className="size-3.5" />
									</button>
								</th>
							)}
						</tr>
						{(filtersOpen || filtered) && (
							<tr>
								<th className={cn(gutterClass, "z-[11] h-8 bg-card p-0")}>
									<button
										type="button"
										tabIndex={-1}
										aria-label={t("clearFilters")}
										title={t("clearFilters")}
										onClick={clearFilters}
										className="flex h-8 w-full cursor-pointer items-center justify-center text-meta transition-colors hover:text-foreground"
									>
										<X className="size-3.5" />
									</button>
								</th>
								{columns.map((column, index) => {
									const value = view.filters[column.id] ?? "";
									const register = (element: HTMLElement | null) => {
										if (element) filterInputs.current.set(column.id, element);
										else filterInputs.current.delete(column.id);
									};
									const stop = (event: { stopPropagation: () => void }) => {
										event.stopPropagation();
									};
									const field =
										"h-8 w-full bg-transparent px-2.5 text-[12px] font-normal text-foreground outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_2px_var(--color-brand)]";
									return (
										<th
											key={column.id}
											className={cn(
												"h-8 border-r border-b border-border bg-card p-0 dark:border-white/[0.07]",
												index === 0 && cn("sticky z-[2]", frozenLeft),
											)}
										>
											{column.type === "checkbox" ? (
												<select
													ref={register}
													aria-label={t("filterColumn", { column: column.name })}
													value={value}
													onChange={(event) => {
														setFilter(column.id, event.target.value);
													}}
													className={cn(field, "cursor-pointer", !value && "text-faint")}
												>
													<option value="">{tc("all")}</option>
													<option value="checked">{t("checked")}</option>
													<option value="unchecked">{t("unchecked")}</option>
												</select>
											) : (
												<input
													ref={register}
													type="search"
													aria-label={t("filterColumn", { column: column.name })}
													placeholder={t("filter")}
													value={value}
													onChange={(event) => {
														setFilter(column.id, event.target.value);
													}}
													onKeyDown={(event) => {
														if (event.key === "Escape") {
															event.preventDefault();
															if (value) setFilter(column.id, "");
															else if (!filtered) clearFilters();
															else focusGrid();
														} else if (event.key === "Enter") {
															event.preventDefault();
															focusGrid();
														}
													}}
													onCopy={stop}
													onCut={stop}
													onPaste={stop}
													className={cn(
														field,
														"[&::-webkit-search-cancel-button]:hidden",
														(column.type === "number" || column.type === "percent") &&
															"text-right",
													)}
												/>
											)}
										</th>
									);
								})}
								{canManage && (
									<th className="h-8 border-b border-border bg-card p-0 dark:border-white/[0.07]" />
								)}
							</tr>
						)}
					</thead>
					<tbody>
						{rows.map((row, rowIndex) => {
							const selectedRow =
								range !== null && range.top <= rowIndex && rowIndex <= range.bottom;
							const rowChecked = rawChecked.has(row.id);
							const rowMarked = rowChecked || row.id === highlightedRowId;
							return (
								<tr key={row.id} data-row-id={row.id} className="group/row">
									<td
										className={cn(
											gutterClass,
											"h-9 p-0",
											(selectedRow || rowMarked) && cn(TINT_LAYER, "text-brand"),
										)}
									>
										<div className="flex h-9 items-center">
											{canManage && (
												<span className="flex h-9 items-center pl-2.5">
													<RowCheckbox
														checked={rowChecked}
														label={t("checkRow", { row: rowIndex + 1 })}
														onToggle={(extend) => {
															toggleChecked(rowIndex, extend);
														}}
														className={cn(
															!rowChecked &&
																checkedCount === 0 &&
																"opacity-0 group-hover/row:opacity-100 max-md:opacity-100",
														)}
													/>
												</span>
											)}
											<div className="relative h-9 min-w-0 flex-1">
												<button
													type="button"
													tabIndex={-1}
													aria-label={t("selectRow", { row: rowIndex + 1 })}
													onMouseDown={(event) => {
														event.preventDefault();
														focusGrid();
														if (event.shiftKey && active) {
															setExtent({ row: rowIndex, col: colCount - 1 });
															setActive({ row: active.row, col: 0 });
														} else {
															select({ row: rowIndex, col: 0 }, { row: rowIndex, col: colCount - 1 });
														}
													}}
													className={cn(
														"flex h-9 w-full cursor-pointer items-center justify-center",
														canManage && "group-hover/row:opacity-0 max-md:opacity-0",
													)}
												>
													{rowIndex + 1}
												</button>
												{canManage && (
													<DropdownMenu
														align="start"
														onCloseAutoFocus={keepMenuFocus}
														trigger={
															<button
																type="button"
																tabIndex={-1}
																aria-label={t("rowActions", { row: rowIndex + 1 })}
																className="absolute inset-1 flex cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground group-hover/row:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
															>
																<MoreHorizontal className="size-3.5" />
															</button>
														}
														items={rowMenu(rowIndex)}
													/>
												)}
											</div>
										</div>
									</td>
									{columns.map((column, colIndex) => {
										const inRange =
											range !== null &&
											selectedRow &&
											range.left <= colIndex &&
											colIndex <= range.right;
										const isActive =
											active !== null && active.row === rowIndex && active.col === colIndex;
										const isEditing =
											editing !== null &&
											editing.rowId === row.id &&
											editing.columnId === column.id;
										return (
											<td
												key={column.id}
												role="gridcell"
												aria-selected={inRange}
												data-cell={`${rowIndex}:${colIndex}`}
												onMouseDown={(event) => {
													onCellMouseDown(event, { row: rowIndex, col: colIndex });
												}}
												onMouseEnter={() => {
													if (selecting.current) setExtent({ row: rowIndex, col: colIndex });
												}}
												onDoubleClick={() => {
													startEdit({ row: rowIndex, col: colIndex });
												}}
												className={cn(
													"relative h-9 min-w-[150px] max-w-[320px] cursor-cell truncate border-r border-b border-border px-2.5 text-foreground select-none dark:border-white/[0.07]",
													column.type === "number" && "text-right tabular-nums",
													column.type === "date" && "pr-8",
													colIndex === 0 && cn("sticky z-[4] bg-card", frozenLeft),
													(inRange || rowMarked) &&
														(colIndex === 0 ? SOFT_TINT_LAYER : "bg-brand-tint/60"),
													isActive &&
														"shadow-[inset_0_0_0_2px_var(--color-border-hover)] group-focus-within/grid:shadow-[inset_0_0_0_2px_var(--color-brand)]",
												)}
											>
												{isEditing && REFERENCE_TYPES.has(column.type) ? (
													<>
														<CellDisplay
															value={row.cells[column.id]}
															column={column}
															canToggle={false}
															onToggle={() => undefined}
															targets={targets}
															onRemoveRef={() => undefined}
															canOpen={false}
														/>
														<RelationEditor
															projectId={projectId}
															refs={relationRefs(row.cells[column.id])}
															targets={targets}
															initialQuery={editing.initial}
															excludeRef={fileId ? `row:${fileId}:${row.id}` : null}
															column={column}
															onChange={(refs, link) => {
																if (link) {
																	setPicked((current) => ({ ...current, [link.ref]: link }));
																}
																setRelation(row.id, column.id, refs);
															}}
															onOpenFile={onOpenFile}
															onClose={closeRelationEditor}
														/>
													</>
												) : isEditing && column.type === "date" ? (
													<>
														<CellDisplay
															value={row.cells[column.id]}
															column={column}
															canToggle={false}
															onToggle={() => undefined}
															targets={targets}
															onRemoveRef={() => undefined}
															canOpen={false}
														/>
														<DateCellEditor
															initial={editing.initial}
															label={column.name}
															onCommit={commitEdit}
															onCancel={() => {
																setEditing(null);
																focusGrid();
															}}
														/>
													</>
												) : isEditing ? (
													<CellEditor
														column={column}
														initial={editing.initial}
														onCommit={commitEdit}
														onCancel={() => {
															setEditing(null);
															focusGrid();
														}}
													/>
												) : (
													<CellDisplay
														value={row.cells[column.id]}
														column={column}
														canToggle={canManage}
														onToggle={(extend) => {
															const pos = { row: rowIndex, col: colIndex };
															focusGrid();
															if (extend && active) {
																const anchor = { row: active.row, col: colIndex };
																select(anchor, pos);
																toggleCheckboxes(pos, rangeOf(anchor, pos));
															} else {
																select(pos);
																toggleCheckboxes(pos);
															}
														}}
														targets={targets}
														canOpen={onOpenFile !== undefined}
														onRemoveRef={(ref) => {
															setRelation(
																row.id,
																column.id,
																relationRefs(row.cells[column.id]).filter(
																	(entry) => entry !== ref,
																),
															);
														}}
													/>
												)}
												{column.type === "date" && (
													<Calendar
														aria-hidden
														className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-faint"
													/>
												)}
											</td>
										);
									})}
									{canManage && <td className="border-b border-border dark:border-white/[0.07]" />}
								</tr>
							);
						})}
						{canManage && (
							<tr>
								<td colSpan={colCount + 2} className="p-0">
									<button
										type="button"
										tabIndex={-1}
										onClick={() => {
											insertRow(rowCount);
											focusGrid();
										}}
										className="sticky left-0 flex h-9 cursor-pointer items-center gap-1.5 px-3 text-[12px] text-meta transition-colors hover:text-foreground"
									>
										<Plus className="size-3.5" />
										{t("newRow")}
									</button>
								</td>
							</tr>
						)}
					</tbody>
				</table>
				{table.rows.length === 0 && !canManage && (
					<p className="px-3 py-4 text-[11.5px] text-meta">{t("noRows")}</p>
				)}
				{table.rows.length > 0 && rowCount === 0 && (
					<p className="sticky left-0 px-3 py-4 text-[11.5px] text-meta">
						{t("noMatch")}{" "}
						<button
							type="button"
							tabIndex={-1}
							onClick={clearFilters}
							className="cursor-pointer font-medium text-foreground underline-offset-2 hover:underline"
						>
							{t("clearFilters")}
						</button>
					</p>
				)}
			</div>
			{canManage && checkedCount > 0 && (
				<div
					role="toolbar"
					aria-label={t("checkedRows")}
					className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-[9px] border border-border bg-card py-1 pr-1 pl-3 text-[12px] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.25)] dark:border-white/10"
				>
					<span className="mr-2 font-medium text-foreground">
						{t("rowsChecked", { count: checkedCount })}
					</span>
					<button
						type="button"
						onClick={() => {
							setChecked(new Set());
							checkAnchor.current = null;
						}}
						className="cursor-pointer rounded-[6px] px-2 py-1 text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/[0.06]"
					>
						{t("uncheck")}
					</button>
					<button
						type="button"
						onClick={() => {
							void deleteChecked();
						}}
						className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2 py-1 font-medium text-[#B04A3A] transition-colors hover:bg-[#FBEFED] dark:hover:bg-[#B04A3A]/10"
					>
						<Trash2 className="size-3.5" />
						{t("deleteRows", { count: checkedCount })}
					</button>
				</div>
			)}
		</div>
	);
}
