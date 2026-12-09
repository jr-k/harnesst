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
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	Calendar,
	Check,
	ChevronDown,
	Hash,
	Link2,
	type LucideIcon,
	MoreHorizontal,
	Network,
	Pencil,
	Plus,
	Sheet,
	SquareCheck,
	Trash2,
	Type,
} from "lucide-react";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type {
	ProjectContextLink,
	ProjectTable,
	ProjectTableCellValue,
	ProjectTableColumn,
	ProjectTableColumnType,
	ProjectTableOperation,
} from "@/types/projects";
import {
	cellText,
	MAX_TABLE_COLUMNS,
	newTableId,
	parseTsv,
	relationRefs,
	toHtmlTable,
	toTsv,
} from "./context-table-ops";
import {
	RelationEditor,
	RelationPill,
	type RelationTargets,
} from "./context-table-relations";

const TYPES: { type: ProjectTableColumnType; label: string; icon: LucideIcon }[] = [
	{ type: "text", label: "Text", icon: Type },
	{ type: "number", label: "Number", icon: Hash },
	{ type: "date", label: "Date", icon: Calendar },
	{ type: "checkbox", label: "Checkbox", icon: SquareCheck },
	{ type: "url", label: "Link", icon: Link2 },
	{ type: "relation", label: "Relation", icon: Network },
];

const typeIcon = (type: ProjectTableColumnType) =>
	TYPES.find((entry) => entry.type === type)?.icon ?? Type;

const numberFormat = new Intl.NumberFormat(undefined, {
	maximumFractionDigits: 10,
});
const dateFormat = new Intl.DateTimeFormat(undefined, {
	dateStyle: "medium",
	timeZone: "UTC",
});

function displayDate(iso: string): string {
	const date = new Date(`${iso}T00:00:00Z`);
	return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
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
	const [value, setValue] = useState(initial);
	// Enter or Escape unmounts the editor; the blur that follows must not commit again.
	const settled = useRef(false);
	const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		const field = ref.current;
		if (!field) return;
		field.focus();
		if (column.type !== "date") {
			field.setSelectionRange(field.value.length, field.value.length);
		}
	}, [column.type]);

	const settle = (commit: boolean, move: Move | null = null) => {
		if (settled.current) return;
		settled.current = true;
		if (commit) onCommit(value, move);
		else onCancel();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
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
		"aria-label": `Edit ${column.name}`,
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
	return (
		<input
			ref={ref}
			{...shared}
			type={column.type === "date" ? "date" : "text"}
			inputMode={column.type === "number" ? "decimal" : undefined}
			onChange={(event) => {
				setValue(event.target.value);
			}}
			className={cn(
				"absolute inset-0 z-20 w-full bg-card px-2.5 text-[12.5px] text-foreground shadow-[0_0_0_2px_var(--color-brand)] outline-none",
				column.type === "number" && "text-right tabular-nums",
			)}
		/>
	);
}

function CellDisplay({
	value,
	column,
	canToggle,
	onToggle,
	targets,
	onRemoveRef,
}: {
	value: ProjectTableCellValue | undefined;
	column: ProjectTableColumn;
	canToggle: boolean;
	onToggle: () => void;
	targets: RelationTargets;
	onRemoveRef: (ref: string) => void;
}) {
	if (column.type === "relation") {
		const refs = relationRefs(value);
		if (refs.length === 0) return null;
		return (
			<span
				title="Cmd or Ctrl + click a link to open its file"
				className="flex max-w-[300px] items-center gap-1 overflow-hidden"
			>
				{refs.map((ref) => (
					<RelationPill
						key={ref}
						reference={ref}
						link={targets[ref] as ProjectContextLink | undefined}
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
					}}
					onClick={onToggle}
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
		return <>{numberFormat.format(value)}</>;
	}
	if (column.type === "date" && typeof value === "string") {
		return <>{displayDate(value)}</>;
	}
	if (column.type === "url") {
		return (
			<span
				title={`${String(value)} (Cmd or Ctrl + click to open)`}
				className="text-brand underline decoration-brand/30 underline-offset-2"
			>
				{String(value).replace(/^https?:\/\//, "")}
			</span>
		);
	}
	return <>{String(value)}</>;
}

export function TableGrid({
	table,
	canManage,
	onOperations,
	projectId,
	fileId,
	relationTargets,
	onOpenFile,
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
	onOpenFile?: (fileId: string) => void;
}) {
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

	const { columns, rows } = table;
	const rowCount = rows.length;
	const colCount = columns.length;
	const clampPos = (pos: Pos | null): Pos | null =>
		pos && rowCount > 0 && colCount > 0
			? { row: clamp(pos.row, rowCount - 1), col: clamp(pos.col, colCount - 1) }
			: null;
	const active = clampPos(rawActive);
	const extent = clampPos(rawExtent) ?? active;
	const range = active && extent ? rangeOf(active, extent) : null;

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

	const focusGrid = () => {
		containerRef.current?.focus({ preventScroll: true });
	};

	const select = (anchor: Pos, to: Pos = anchor) => {
		setActive(anchor);
		setExtent(to);
	};

	const keepMenuFocus = (event: Event) => {
		event.preventDefault();
		if (!renaming) focusGrid();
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
			column.type === "relation" ? "" : cellText(row.cells[column.id], column);
		setEditing({
			rowId: row.id,
			columnId: column.id,
			initial: typed !== undefined && column.type !== "date" ? typed : current,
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
		onOperations([{ op: "update_cells", updates }]);
	};

	const clearRange = () => {
		if (!canManage || !range) return;
		const updates = cellsIn(range)
			.filter(({ row, column }) => row.cells[column.id] != null)
			.map(({ row, column }) => ({ rowId: row.id, column: column.id, value: null }));
		if (updates.length > 0) onOperations([{ op: "update_cells", updates }]);
	};

	/** Plain text keeps relation references, so pasting them back works;
	 * labels are what another app shows. */
	const selectedGrid = (labels = false): string[][] =>
		range
			? rows.slice(range.top, range.bottom + 1).map((row) =>
					columns.slice(range.left, range.right + 1).map((column) => {
						const value = row.cells[column.id];
						if (labels && column.type === "relation") {
							return relationRefs(value)
								.map((ref) => targets[ref]?.label ?? ref)
								.join(", ");
						}
						return cellText(value, column);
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
		onOperations(operations);
		select(start, {
			row: start.row + grid.length - 1,
			col: Math.min(start.col + width, columnIds.length) - 1,
		});
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (editing || renaming || event.target !== containerRef.current) return;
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
		if (isMod(event) && column?.type === "relation" && onOpenFile) {
			const ref = (event.target as HTMLElement)
				.closest("[data-ref]")
				?.getAttribute("data-ref");
			const file = ref ? targets[ref]?.file : null;
			if (file && !targets[ref ?? ""]?.missing) {
				event.preventDefault();
				onOpenFile(file);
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
		onOperations([
			{ op: "add_rows", rows: [{ id, cells: {} }], beforeRowId: rows[index]?.id ?? null },
		]);
		select({ row: index, col: active?.col ?? 0 });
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
				title: `Delete the column ${column.name}?`,
				description: `Its ${filled} filled cell${filled === 1 ? "" : "s"} will be removed.`,
				confirmLabel: "Delete column",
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

	const columnMenu = (column: ProjectTableColumn, index: number): DropdownItem[] => [
		{
			label: "Rename",
			icon: <Pencil />,
			onClick: () => {
				setRenaming(column.id);
			},
		},
		{
			label: "Insert column left",
			icon: <ArrowLeft />,
			onClick: () => {
				insertColumn(index);
			},
		},
		{
			label: "Insert column right",
			icon: <ArrowRight />,
			onClick: () => {
				insertColumn(index + 1);
			},
		},
		...(index > 0
			? [
					{
						label: "Move left",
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
						label: "Move right",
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
		{ sectionLabel: "Type" },
		...TYPES.map(({ type, label, icon: Icon }) => ({
			label,
			icon: <Icon />,
			active: column.type === type,
			onClick: () => {
				if (type !== column.type) {
					onOperations([{ op: "update_column", column: column.id, type }]);
				}
			},
		})),
		{ separator: true },
		{
			label: "Delete column",
			icon: <Trash2 />,
			destructive: true,
			onClick: () => {
				void deleteColumn(column);
			},
		},
	];

	const rowMenu = (index: number): DropdownItem[] => {
		const doomed = rowsFor(index);
		return [
			{
				label: "Insert row above",
				icon: <ArrowUp />,
				onClick: () => {
					insertRow(index);
				},
			},
			{
				label: "Insert row below",
				icon: <ArrowDown />,
				onClick: () => {
					insertRow(index + 1);
				},
			},
			...(index > 0
				? [
						{
							label: "Move up",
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
			...(index < rowCount - 1
				? [
						{
							label: "Move down",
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
				label: doomed.length > 1 ? `Delete ${doomed.length} rows` : "Delete row",
				icon: <Trash2 />,
				destructive: true,
				onClick: () => {
					onOperations([{ op: "delete_rows", rowIds: doomed.map((row) => row.id) }]);
					select({ row: Math.max(0, index - 1), col: active?.col ?? 0 });
				},
			},
		];
	};

	if (colCount === 0) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center rounded-[10px] border border-border bg-card py-12 text-center dark:border-white/[0.07]">
				<Sheet className="size-7 text-faint" />
				<p className="mt-3 text-[12.5px] font-semibold text-foreground">No columns yet</p>
				<p className="mt-1 max-w-60 text-[11px] leading-5 text-meta">
					Add a column, paste cells from a spreadsheet, or let the agent fill this table
					through the project tools.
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
						Add column
					</button>
				)}
			</div>
		);
	}

	const gutterClass =
		"sticky left-0 z-[5] w-11 min-w-11 border-r border-b border-border bg-sidebar text-center font-mono text-[10.5px] text-meta dark:border-white/[0.07]";

	return (
		<div
			ref={containerRef}
			role="grid"
			aria-label="Table"
			aria-rowcount={rowCount + 1}
			aria-colcount={colCount}
			tabIndex={0}
			onKeyDown={onKeyDown}
			onCopy={onCopy}
			onCut={onCut}
			onPaste={onPaste}
			onFocus={() => {
				if (!rawActive && rowCount > 0) select({ row: 0, col: 0 });
			}}
			className="group/grid relative min-h-[220px] flex-1 overflow-auto rounded-[10px] border border-border bg-card outline-none dark:border-white/[0.07]"
		>
			<table className="border-separate border-spacing-0 text-[12.5px]">
				<thead className="sticky top-0 z-10">
					<tr>
						<th className={cn(gutterClass, "z-[11] h-9")} />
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
										selectedColumn && "bg-brand-tint dark:bg-brand-tint",
									)}
								>
									{renaming === column.id ? (
										<input
											autoFocus
											defaultValue={column.name}
											maxLength={100}
											aria-label="Column name"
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
												title={`${column.name} (${column.type})`}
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
												<Icon className="size-3.5 shrink-0 text-meta" />
												<span className="truncate">{column.name}</span>
											</button>
											{canManage && (
												<DropdownMenu
													align="start"
													onCloseAutoFocus={keepMenuFocus}
													trigger={
														<button
															type="button"
															tabIndex={-1}
															aria-label={`${column.name} column actions`}
															className="mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/head:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
														>
															<ChevronDown className="size-3.5" />
														</button>
													}
													items={columnMenu(column, index)}
												/>
											)}
										</div>
									)}
								</th>
							);
						})}
						{canManage && (
							<th className="h-9 w-10 min-w-10 border-b border-border bg-sidebar p-0 dark:border-white/[0.07]">
								<button
									type="button"
									tabIndex={-1}
									aria-label="Add column"
									title="Add column"
									disabled={colCount >= MAX_TABLE_COLUMNS}
									onClick={() => {
										insertColumn(colCount);
									}}
									className="flex h-9 w-full cursor-pointer items-center justify-center text-meta transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.06]"
								>
									<Plus className="size-3.5" />
								</button>
							</th>
						)}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, rowIndex) => {
						const selectedRow =
							range !== null && range.top <= rowIndex && rowIndex <= range.bottom;
						return (
							<tr key={row.id} className="group/row">
								<td
									className={cn(
										gutterClass,
										"relative h-9 p-0",
										selectedRow && "bg-brand-tint text-brand dark:bg-brand-tint",
									)}
								>
									<button
										type="button"
										tabIndex={-1}
										aria-label={`Select row ${rowIndex + 1}`}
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
													aria-label={`Row ${rowIndex + 1} actions`}
													className="absolute inset-1 flex cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground group-hover/row:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
												>
													<MoreHorizontal className="size-3.5" />
												</button>
											}
											items={rowMenu(rowIndex)}
										/>
									)}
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
												inRange && "bg-brand-tint/60",
												isActive &&
													"shadow-[inset_0_0_0_2px_var(--color-border-hover)] group-focus-within/grid:shadow-[inset_0_0_0_2px_var(--color-brand)]",
											)}
										>
											{isEditing && column.type === "relation" ? (
												<>
													<CellDisplay
														value={row.cells[column.id]}
														column={column}
														canToggle={false}
														onToggle={() => undefined}
														targets={targets}
														onRemoveRef={() => undefined}
													/>
													<RelationEditor
														projectId={projectId}
														refs={relationRefs(row.cells[column.id])}
														targets={targets}
														initialQuery={editing.initial}
														excludeRef={fileId ? `row:${fileId}:${row.id}` : null}
														columnName={column.name}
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
													onToggle={() => {
														select({ row: rowIndex, col: colIndex });
														toggleCheckboxes({ row: rowIndex, col: colIndex });
													}}
													targets={targets}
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
									New row
								</button>
							</td>
						</tr>
					)}
				</tbody>
			</table>
			{rowCount === 0 && !canManage && (
				<p className="px-3 py-4 text-[11.5px] text-meta">No rows yet.</p>
			)}
		</div>
	);
}
