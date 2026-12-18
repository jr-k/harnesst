"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	ChevronLeft,
	ChevronRight,
	Folder,
} from "lucide-react";
import { GroupExpansionToggle } from "@/components/ui/group-expansion-toggle";
import type { GroupNode } from "@/lib/groups";
import { groupTreeStorageKeys, useGroupExpanded } from "@/lib/group-expansion";
import { LONG_PRESS_TARGET_CLASS, useLongPress } from "@/hooks/use-long-press";

export interface DataTableColumn<T> {
	key: string;
	header: ReactNode;
	/** Grid track for this column on md+ screens (e.g. "1fr", "120px"). */
	width?: string;
	/** Grid track below md; defaults to `width`. Ignored when `hideBelowMd`. */
	mobileWidth?: string;
	/** Render the column only on md+ screens. */
	hideBelowMd?: boolean;
	/** Render the column only on lg+ screens, for columns that crowd the
	 * md range next to the sidebar. */
	hideBelowLg?: boolean;
	align?: "left" | "center" | "right";
	cell: (row: T) => ReactNode;
	/** Value the rows are sorted by when this column's header is clicked.
	 * Empty values always sort last. */
	sortValue?: (row: T) => SortValue;
	/** Sortable through `onSortChange` (server-side sort) instead of
	 * `sortValue`. */
	sortable?: boolean;
	/** Accessible sort label when `header` is not plain text. */
	sortLabel?: string;
}

export type SortValue = string | number | boolean | Date | null | undefined;

export type SortDirection = "asc" | "desc";

export interface DataTableSort {
	key: string;
	direction: SortDirection;
}

/** Click cycle on a header: ascending, descending, then back to the
 * table's natural order. */
export function nextSort(
	current: DataTableSort | null,
	key: string,
): DataTableSort | null {
	if (current?.key !== key) return { key, direction: "asc" };
	return current.direction === "asc" ? { key, direction: "desc" } : null;
}

/** `name.asc` query-param form of a sort, for pages that keep it in the URL. */
export function parseSortParam(
	value: string,
	keys: readonly string[],
): DataTableSort | null {
	const [key, direction] = value.split(".");
	if (!keys.includes(key)) return null;
	return { key, direction: direction === "desc" ? "desc" : "asc" };
}

export function formatSortParam(sort: DataTableSort | null): string {
	return sort ? `${sort.key}.${sort.direction}` : "";
}

const collators = new Map<string, Intl.Collator>();

function collatorFor(locale: string): Intl.Collator {
	let collator = collators.get(locale);
	if (!collator) {
		collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
		collators.set(locale, collator);
	}
	return collator;
}

function isEmptySortValue(value: SortValue): boolean {
	return (
		value === null ||
		value === undefined ||
		(typeof value === "string" && value.trim() === "") ||
		(value instanceof Date && Number.isNaN(value.getTime()))
	);
}

function compareSortValues(
	a: SortValue,
	b: SortValue,
	collator: Intl.Collator,
): number {
	if (typeof a === "string" && typeof b === "string") {
		return collator.compare(a.trim(), b.trim());
	}
	const toNumber = (value: SortValue) =>
		value instanceof Date ? value.getTime() : Number(value);
	return toNumber(a) - toNumber(b);
}

function sortRows<T>(
	rows: T[],
	sortValue: (row: T) => SortValue,
	direction: SortDirection,
	collator: Intl.Collator,
): T[] {
	const sign = direction === "asc" ? 1 : -1;
	return rows
		.map((row, index) => ({ row, index, value: sortValue(row) }))
		.sort((a, b) => {
			const aEmpty = isEmptySortValue(a.value);
			const bEmpty = isEmptySortValue(b.value);
			if (aEmpty || bEmpty) {
				return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
			}
			return (
				sign * compareSortValues(a.value, b.value, collator) || a.index - b.index
			);
		})
		.map(({ row }) => row);
}

/** Sorts inside each `groupBy` group, keeping the groups in arrival order. */
function sortGroupedRows<T>(
	rows: T[],
	groupKey: (row: T) => string,
	sort: (rows: T[]) => T[],
): T[] {
	const groups = new Map<string, T[]>();
	for (const row of rows) {
		const key = groupKey(row);
		const group = groups.get(key);
		if (group) group.push(row);
		else groups.set(key, [row]);
	}
	return [...groups.values()].flatMap(sort);
}

function sortGroupNode<T>(
	node: GroupNode<T>,
	sort: (rows: T[]) => T[],
): GroupNode<T> {
	return {
		...node,
		items: sort(node.items),
		children: node.children.map((child) => sortGroupNode(child, sort)),
	};
}

export interface DataTablePagination {
	total: number;
	limit: number;
	offset: number;
	onOffsetChange: (offset: number) => void;
	/** Noun appended to the count, already pluralized (e.g. "agents"). */
	itemLabel?: string;
}

interface DataTableProps<T> {
	columns: DataTableColumn<T>[];
	rows: T[];
	rowKey: (row: T) => string;
	isLoading?: boolean;
	emptyMessage?: ReactNode;
	/** When set, each row renders as a link to this href. */
	getRowHref?: (row: T) => string;
	/** Click handler alternative to `getRowHref` for rows that need logic
	 * before navigating (permission checks, dialogs…). */
	onRowClick?: (row: T) => void;
	/** While selection mode is active, row clicks toggle selection instead of
	 * navigating or running the normal row action. */
	selectionMode?: boolean;
	onRowSelectionClick?: (row: T, shiftKey: boolean) => void;
	isRowSelectable?: (row: T) => boolean;
	/** Optional row grouping: consecutive rows sharing a key get a subheader
	 * row above the first one. Rows must arrive pre-sorted by group. */
	groupBy?: {
		key: (row: T) => string;
		header: (key: string) => ReactNode;
	};
	/** Slash-delimited resource groups rendered as nested, collapsible rows. */
	groupTree?: {
		groups: GroupNode<T>[];
		ungrouped: T[];
		storageKey: string;
	};
	/** Cap the rows container at the available height and scroll it
	 * internally. Needs a bounded-height flex ancestry (e.g. WorkspacePage
	 * with `fillHeight`); the container still hugs its content when short. */
	scrollBody?: boolean;
	/** Preserve the table's columns below this width and scroll horizontally. */
	minTableWidth?: string;
	/** Extend through WorkspacePage's mobile/tablet side padding. */
	bleedOnNarrow?: boolean;
	pagination?: DataTablePagination;
	isRowSelected?: (row: T) => boolean;
	/** Controlled sort for server-sorted tables: `rows` arrive in order and
	 * header clicks only report the next sort. Without it the table sorts
	 * `rows` itself with the columns' `sortValue`. */
	sort?: DataTableSort | null;
	onSortChange?: (sort: DataTableSort | null) => void;
	className?: string;
}

const HEADER_LABEL_CLASS =
	"whitespace-nowrap text-[12px] font-medium text-meta dark:text-panel-dim";
const ROW_CLASS =
	"group border-b border-hairline py-[11px] transition-colors duration-[110ms] last:border-b-0 hover:bg-hover dark:border-white/[0.06] dark:hover:bg-white/[0.03]";
const PAGER_BUTTON_CLASS =
	"flex size-7 items-center justify-center rounded-md border border-border font-mono text-[11.5px] font-medium text-subtle cursor-pointer transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:border-white/10 dark:text-muted-foreground dark:hover:bg-white/5";

const mono = (chunks: ReactNode) => <span className="font-mono">{chunks}</span>;

function DataTableTreeGroup<T>({
	node,
	renderRow,
	storageKey,
}: {
	node: GroupNode<T>;
	renderRow: (row: T, depth?: number) => ReactNode;
	storageKey: string;
}) {
	const [expanded, toggle] = useGroupExpanded(storageKey);

	return (
		<>
			<button
				type="button"
				aria-expanded={expanded}
				onClick={toggle}
				className="flex w-full cursor-pointer items-center gap-2 border-b border-hairline bg-sidebar px-[18px] py-[9px] text-left transition-colors hover:bg-hover dark:border-white/5 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
				style={{ paddingLeft: `${18 + node.depth * 20}px` }}
			>
				<ChevronRight
					className={`size-3.5 shrink-0 text-meta transition-transform ${
						expanded ? "rotate-90" : ""
					}`}
				/>
				<Folder className="size-3.5 shrink-0 text-meta" />
				<span className="text-[12px] font-medium text-subtle dark:text-panel-dim">
					{node.name}
				</span>
				<span className="font-mono text-[10.5px] text-meta dark:text-panel-dim">
					{node.count}
				</span>
			</button>
			{expanded && (
				<>
					{node.items.map((row) => renderRow(row, node.depth + 1))}
					{node.children.map((child) => (
						<DataTableTreeGroup
							key={child.path}
							node={child}
							renderRow={renderRow}
							storageKey={`${storageKey}:${child.path}`}
						/>
					))}
				</>
			)}
		</>
	);
}

function SortableHeader({
	header,
	label,
	direction,
	alignEnd,
	onSort,
}: {
	header: ReactNode;
	label: string;
	direction: SortDirection | null;
	alignEnd: boolean;
	onSort: () => void;
}) {
	const t = useTranslations("ui.dataTable");
	const Icon =
		direction === "asc"
			? ArrowUp
			: direction === "desc"
				? ArrowDown
				: ArrowUpDown;
	const ariaLabel =
		direction === null
			? t("sortBy", { label })
			: direction === "asc"
				? t("sortedAscending", { label })
				: t("sortedDescending", { label });
	const activeClass = direction ? "text-foreground" : "";

	// Headers that carry their own controls (select all) keep them and get a
	// separate sort button.
	if (typeof header !== "string" || header === "") {
		return (
			<span className="inline-flex max-w-full items-center gap-1.5">
				{header}
				<button
					type="button"
					aria-label={ariaLabel}
					title={ariaLabel}
					onClick={onSort}
					className={`flex size-5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/5 ${activeClass}`}
				>
					<Icon className={`size-3 ${direction ? "" : "opacity-60"}`} />
				</button>
			</span>
		);
	}

	return (
		<button
			type="button"
			aria-label={ariaLabel}
			onClick={onSort}
			className={`group/sort inline-flex max-w-full cursor-pointer items-center gap-1 transition-colors hover:text-foreground ${
				alignEnd ? "flex-row-reverse" : ""
			} ${activeClass}`}
		>
			<span className="truncate">{header}</span>
			<Icon
				aria-hidden
				className={`size-3 shrink-0 ${
					direction
						? ""
						: "opacity-0 transition-opacity group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100"
				}`}
			/>
		</button>
	);
}

function cellClass(
	column: Pick<DataTableColumn<never>, "hideBelowMd" | "hideBelowLg" | "align">,
): string {
	return [
		"min-w-0",
		column.hideBelowMd ? "hidden md:block" : "",
		column.hideBelowLg ? "hidden lg:block" : "",
		column.align === "center" ? "text-center" : "",
		column.align === "right" ? "text-right" : "",
	]
		.filter(Boolean)
		.join(" ");
}

/** Page indices to render as numbered squares: all of them when few, else
 * first/last/current±1 with `null` gaps for the ellipses. */
function pageItems(pageCount: number, current: number): (number | null)[] {
	if (pageCount <= 7) {
		return Array.from({ length: pageCount }, (_, i) => i);
	}
	const wanted = new Set(
		[0, pageCount - 1, current - 1, current, current + 1].filter(
			(page) => page >= 0 && page < pageCount,
		),
	);
	const items: (number | null)[] = [];
	for (const page of [...wanted].sort((a, b) => a - b)) {
		const prev = items[items.length - 1];
		if (typeof prev === "number" && page - prev > 1) items.push(null);
		items.push(page);
	}
	return items;
}

/** Below-container footer: mono range count left, numbered pager right
 * (design 7a — active page is a filled brand square). */
export function DataTablePaginationFooter({
	total,
	limit,
	offset,
	onOffsetChange,
	itemLabel,
}: DataTablePagination) {
	const t = useTranslations("ui.dataTable");
	const pageCount = Math.max(1, Math.ceil(total / limit));
	const currentPage = Math.min(Math.floor(offset / limit), pageCount - 1);
	const start = offset + 1;
	const end = Math.min(offset + limit, total);

	return (
		<div className="flex items-center justify-between px-1 py-3.5">
			<span className="text-[12px] text-meta dark:text-panel-dim">
				{itemLabel
					? t.rich("rangeWithLabel", { start, end, total, itemLabel, mono })
					: t.rich("range", { start, end, total, mono })}
			</span>
			{pageCount > 1 && (
				<span className="flex items-center gap-1">
					<button
						type="button"
						aria-label={t("previousPage")}
						disabled={currentPage === 0}
						className={PAGER_BUTTON_CLASS}
						onClick={() => {
							onOffsetChange(Math.max(0, offset - limit));
						}}
					>
						<ChevronLeft className="size-3.5" />
					</button>
					{pageItems(pageCount, currentPage).map((page, i) =>
						page === null ? (
							<span
								key={`gap-${i}`}
								className="px-0.5 font-mono text-[11.5px] text-ghost dark:text-panel-dim"
							>
								…
							</span>
						) : (
							<button
								key={page}
								type="button"
								aria-label={t("page", { page: page + 1 })}
								aria-current={page === currentPage ? "page" : undefined}
								onClick={() => {
									onOffsetChange(page * limit);
								}}
								className={
									page === currentPage
										? "flex size-7 cursor-pointer items-center justify-center rounded-[7px] bg-foreground font-mono text-[11.5px] font-semibold text-background"
										: PAGER_BUTTON_CLASS
								}
							>
								{page + 1}
							</button>
						),
					)}
					<button
						type="button"
						aria-label={t("nextPage")}
						disabled={currentPage >= pageCount - 1}
						className={PAGER_BUTTON_CLASS}
						onClick={() => {
							onOffsetChange(offset + limit);
						}}
					>
						<ChevronRight className="size-3.5" />
					</button>
				</span>
			)}
		</div>
	);
}

/**
 * Panel-styled data table shared by list pages (agents, MCP servers, users,
 * agent thread history): mono column headers above a bordered rows container,
 * mono count + numbered pagination below it (design 7a/13b/13c).
 *
 * Layout is a CSS grid so columns can collapse below `md` (`hideBelowMd`,
 * `mobileWidth`) or `lg` (`hideBelowLg`); the grid templates are passed down
 * as CSS variables.
 * Rows link (`getRowHref`) or run a click handler (`onRowClick`); pagination
 * can be server-side or a client-side slice — the caller owns `rows` either
 * way. The footer renders whenever `pagination` is provided and there are
 * rows to count; the pager appears only past one page.
 *
 * Loading UX: the skeleton only shows while the table has nothing to display
 * (initial load). Page/filter changes keep the current rows on screen and dim
 * them — after a short delay so fast responses never flicker — then the new
 * rows fade in (the rows container is keyed by page content to restart the
 * animation).
 */
export function DataTable<T>({
	columns,
	rows,
	rowKey,
	isLoading = false,
	emptyMessage,
	getRowHref,
	onRowClick,
	selectionMode = false,
	onRowSelectionClick,
	isRowSelectable,
	groupBy,
	groupTree,
	scrollBody = false,
	minTableWidth,
	bleedOnNarrow = false,
	pagination,
	isRowSelected,
	sort: controlledSort,
	onSortChange,
	className = "",
}: DataTableProps<T>) {
	const t = useTranslations("ui");
	const collator = collatorFor(useLocale());
	const longPress = useLongPress();
	const [localSort, setLocalSort] = useState<DataTableSort | null>(null);
	const isSortControlled = onSortChange !== undefined;
	const activeSort = isSortControlled ? (controlledSort ?? null) : localSort;
	const changeSort = onSortChange ?? setLocalSort;
	const isColumnSortable = (column: DataTableColumn<T>) =>
		isSortControlled ? !!column.sortable : !!column.sortValue;
	const localSortValue = isSortControlled
		? undefined
		: columns.find((column) => column.key === activeSort?.key)?.sortValue;
	const sortVisibleRows = (items: T[]): T[] =>
		localSortValue && activeSort
			? sortRows(items, localSortValue, activeSort.direction, collator)
			: items;
	const sortedRows = groupBy
		? sortGroupedRows(rows, groupBy.key, sortVisibleRows)
		: sortVisibleRows(rows);
	const sortedGroupTree = groupTree && localSortValue
		? {
				...groupTree,
				groups: groupTree.groups.map((group) =>
					sortGroupNode(group, sortVisibleRows),
				),
				ungrouped: sortVisibleRows(groupTree.ungrouped),
			}
		: groupTree;
	const groupStorageKeys =
		groupTree && groupTree.groups.length > 0
			? groupTreeStorageKeys(
					groupTree,
					(path) => `${groupTree.storageKey}:${path}`,
				)
			: [];
	const gridTemplates = {
		"--dt-cols": columns
			.filter((c) => !c.hideBelowMd && !c.hideBelowLg)
			.map((c) => c.mobileWidth ?? c.width ?? "1fr")
			.join(" "),
		"--dt-cols-md": columns
			.filter((c) => !c.hideBelowLg)
			.map((c) => c.width ?? "1fr")
			.join(" "),
		"--dt-cols-lg": columns.map((c) => c.width ?? "1fr").join(" "),
	} as CSSProperties;
	const gridClass =
		"grid items-center gap-4 px-[18px] [grid-template-columns:var(--dt-cols)] md:[grid-template-columns:var(--dt-cols-md)] lg:[grid-template-columns:var(--dt-cols-lg)]";
	const tableWidthStyle = minTableWidth
		? ({ minWidth: minTableWidth } satisfies CSSProperties)
		: undefined;
	const tableGutterClass = bleedOnNarrow
		? "mx-4 sm:mx-6 lg:mx-8 xl:mx-0"
		: "";

	const renderCells = (row: T, depth = 0) =>
		columns.map((column, index) => (
			<div
				key={column.key}
				className={cellClass(column)}
				style={index === 0 ? { paddingLeft: `${depth * 20}px` } : undefined}
			>
				{column.cell(row)}
			</div>
		));
	const renderRow = (row: T, depth = 0): ReactNode => {
		const selected = isRowSelected?.(row) ?? false;
		const selectRow =
			selectionMode && (isRowSelectable?.(row) ?? true)
				? onRowSelectionClick
				: undefined;
		const selectedClass = selected
			? "bg-hover dark:bg-white/[0.06]"
			: "";
		const longPressSelectable =
			!!onRowSelectionClick && (isRowSelectable?.(row) ?? true);
		const pressProps = longPress.bind(
			longPressSelectable
				? () => {
						if (!(isRowSelected?.(row) ?? false)) {
							onRowSelectionClick(row, false);
						}
					}
				: undefined,
		);
		const pressClass = longPressSelectable ? LONG_PRESS_TARGET_CLASS : "";
		if (getRowHref) {
			if (selectRow) {
				return (
					<div
						key={rowKey(row)}
						data-selected={selected || undefined}
						{...pressProps}
						onClick={(event) => {
							selectRow(row, event.shiftKey);
						}}
						className={`${gridClass} ${ROW_CLASS} ${selectedClass} ${pressClass} cursor-pointer`}
					>
						{renderCells(row, depth)}
					</div>
				);
			}
			return (
				<Link
					key={rowKey(row)}
					href={getRowHref(row)}
					data-selected={selected || undefined}
					{...pressProps}
					className={`${gridClass} ${ROW_CLASS} ${selectedClass} ${pressClass}`}
				>
					{renderCells(row, depth)}
				</Link>
			);
		}
		if (selectRow) {
			return (
				<div
					key={rowKey(row)}
					data-selected={selected || undefined}
					{...pressProps}
					onClick={(event) => {
						selectRow(row, event.shiftKey);
					}}
					className={`${gridClass} ${ROW_CLASS} ${selectedClass} ${pressClass} cursor-pointer`}
				>
					{renderCells(row, depth)}
				</div>
			);
		}
		if (onRowClick) {
			return (
				<div
					key={rowKey(row)}
					role="button"
					tabIndex={0}
					data-selected={selected || undefined}
					{...pressProps}
					onClick={() => {
						onRowClick(row);
					}}
					onKeyDown={(event) => {
						if (event.target !== event.currentTarget) return;
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							onRowClick(row);
						}
					}}
					className={`${gridClass} ${ROW_CLASS} ${selectedClass} ${pressClass} cursor-pointer`}
				>
					{renderCells(row, depth)}
				</div>
			);
		}
		return (
			<div
				key={rowKey(row)}
				data-selected={selected || undefined}
				{...pressProps}
				className={`${gridClass} ${ROW_CLASS} ${selectedClass} ${pressClass}`}
			>
				{renderCells(row, depth)}
			</div>
		);
	};

	const showSkeleton = isLoading && rows.length === 0;
	// Changes whenever another page (or filter result) lands, restarting the
	// fade-in on the rows container.
	const contentKey = `${pagination?.offset ?? 0}:${sortedRows[0] ? rowKey(sortedRows[0]) : "empty"}`;

	return (
		<div
			style={gridTemplates}
			className={`${scrollBody ? "flex min-h-0 flex-col " : ""}${
				minTableWidth ? "overflow-x-auto overflow-y-hidden " : ""
			}${
				bleedOnNarrow
					? "-mx-4 w-[calc(100%+2rem)] sm:-mx-6 sm:w-[calc(100%+3rem)] lg:-mx-8 lg:w-[calc(100%+4rem)] xl:mx-0 xl:w-full "
					: ""
			}${className}`}
		>
			{groupStorageKeys.length > 0 && rows.length > 0 && (
				<GroupExpansionToggle
					storageKeys={groupStorageKeys}
					className={`${tableGutterClass} -mb-1`}
				/>
			)}
			{/* min-w-min: the column tracks may need more than `minTableWidth`;
			    the header and the rows box must grow with them, not let the
			    grid overflow past their background. */}
			<div
				className={`${scrollBody ? "flex min-h-0 flex-col " : ""}${
					minTableWidth ? "min-w-min" : ""
				}`}
			>
				<div
					className={`${gridClass} ${tableGutterClass} shrink-0 pb-2 pt-1`}
					style={tableWidthStyle}
				>
					{columns.map((column) => (
						<span key={column.key} className={`${HEADER_LABEL_CLASS} ${cellClass(column)}`}>
							{isColumnSortable(column) ? (
								<SortableHeader
									header={column.header}
									label={
										column.sortLabel ??
										(typeof column.header === "string" ? column.header : column.key)
									}
									direction={
										activeSort?.key === column.key ? activeSort.direction : null
									}
									alignEnd={column.align === "right"}
									onSort={() => {
										changeSort(nextSort(activeSort, column.key));
									}}
								/>
							) : (
								column.header
							)}
						</span>
					))}
				</div>

				<div
					style={tableWidthStyle}
					onClickCapture={longPress.onClickCapture}
					className={`${tableGutterClass} rounded-xl border border-border bg-card dark:border-white/[0.08] ${
						scrollBody
							? "relative min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
							: "relative overflow-hidden"
					}`}
				>
					{showSkeleton ? (
						Array.from({ length: 5 }, (_, i) => (
							<div key={i} className={`${gridClass} ${ROW_CLASS}`}>
								{columns.map((column) => (
									<div key={column.key} className={cellClass(column)}>
										<div className="h-3.5 w-3/4 max-w-[160px] animate-pulse rounded bg-hover dark:bg-white/10" />
									</div>
								))}
							</div>
						))
					) : rows.length === 0 ? (
						<div className="px-[18px] py-12 text-center text-[14px] font-medium text-faint dark:text-muted-foreground">
							{emptyMessage ?? t("dataTable.empty")}
						</div>
					) : (
						<div
							key={contentKey}
							className={`animate-in fade-in duration-300 transition-opacity ${
								isLoading
									? "pointer-events-none opacity-40 delay-150"
									: "opacity-100 delay-0"
							}`}
						>
							{sortedGroupTree ? (
								<>
									{sortedGroupTree.groups.map((group) => (
										<DataTableTreeGroup
											key={group.path}
											node={group}
											renderRow={renderRow}
											storageKey={`${sortedGroupTree.storageKey}:${group.path}`}
										/>
									))}
									{sortedGroupTree.ungrouped.length > 0 && (
										<DataTableTreeGroup
											node={{
												name: t("groups.defaultGroup"),
												path: "__ungrouped__",
												depth: 0,
												items: sortedGroupTree.ungrouped,
												children: [],
												count: sortedGroupTree.ungrouped.length,
											}}
											renderRow={renderRow}
											storageKey={`${sortedGroupTree.storageKey}:__ungrouped__`}
										/>
									)}
								</>
							) : sortedRows.flatMap((row, index) => {
								const elements: ReactNode[] = [];
								if (groupBy) {
									const groupKey = groupBy.key(row);
									const prevKey =
										index > 0 ? groupBy.key(sortedRows[index - 1]) : null;
									if (groupKey !== prevKey) {
										elements.push(
											<div
												key={`group:${groupKey}`}
												className="flex items-center border-b border-hairline bg-sidebar px-[18px] py-[9px] dark:border-white/5 dark:bg-white/[0.03]"
											>
												{groupBy.header(groupKey)}
											</div>,
										);
									}
								}
								elements.push(renderRow(row));
								return elements;
							})}
						</div>
					)}
				</div>
			</div>

			{pagination && pagination.total > 0 && (
				<DataTablePaginationFooter {...pagination} />
			)}
		</div>
	);
}
