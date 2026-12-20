"use client";

import {
	type KeyboardEvent,
	type MouseEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	Check,
	CircleCheck,
	FileText,
	ListChecks,
	Loader2,
	type LucideIcon,
	Paperclip,
	Rows3,
	Search,
	Sheet,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { searchProjectContextLinks } from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import type {
	ProjectContextLink,
	ProjectContextLinkKind,
	ProjectTableColumn,
} from "@/types/projects";

const LINK_ICONS: Record<ProjectContextLinkKind, LucideIcon> = {
	markdown: FileText,
	todo: ListChecks,
	table: Sheet,
	document: Paperclip,
	todo_item: CircleCheck,
	table_row: Rows3,
};

/** Markdown in blue, todos in green, tables in violet, uploaded documents in
 * amber: a file and what it holds share a color. Full class names, for
 * Tailwind to find them. */
const KIND_STYLES: Record<
	ProjectContextLinkKind | "missing",
	{ pill: string; icon: string }
> = {
	markdown: {
		pill: "border-sky-500/25 bg-sky-500/[0.08] text-sky-900 dark:text-sky-100",
		icon: "text-sky-600 dark:text-sky-400",
	},
	todo: {
		pill: "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-900 dark:text-emerald-100",
		icon: "text-emerald-600 dark:text-emerald-400",
	},
	todo_item: {
		pill: "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-900 dark:text-emerald-100",
		icon: "text-emerald-600 dark:text-emerald-400",
	},
	table: {
		pill: "border-violet-500/25 bg-violet-500/[0.08] text-violet-900 dark:text-violet-100",
		icon: "text-violet-600 dark:text-violet-400",
	},
	table_row: {
		pill: "border-violet-500/25 bg-violet-500/[0.08] text-violet-900 dark:text-violet-100",
		icon: "text-violet-600 dark:text-violet-400",
	},
	document: {
		pill: "border-amber-500/25 bg-amber-500/[0.08] text-amber-900 dark:text-amber-100",
		icon: "text-amber-600 dark:text-amber-500",
	},
	missing: {
		pill: "border-dashed border-border bg-transparent text-meta dark:border-white/15",
		icon: "text-faint",
	},
};

const SEARCH_DELAY_MS = 250;

export type RelationTargets = Record<string, ProjectContextLink>;

type T = ReturnType<typeof useTranslations<"projects.relations">>;

/** What a reference column's editor searches, and how it says so. */
function columnSearch(
	column: ProjectTableColumn,
	targets: RelationTargets,
	t: T,
): { filter: { kind?: ProjectContextLinkKind; file?: string }; placeholder: string } {
	switch (column.type) {
		case "markdown_ref":
			return { filter: { kind: "markdown" }, placeholder: t("searchMarkdown") };
		case "todo_list_ref":
			return { filter: { kind: "todo" }, placeholder: t("searchTodoLists") };
		case "todo_item_ref":
			return { filter: { kind: "todo_item" }, placeholder: t("searchTodoItems") };
		default: {
			if (!column.target) {
				return { filter: {}, placeholder: t("searchAll") };
			}
			const table = targets[`file:${column.target}`] as ProjectContextLink | undefined;
			return {
				filter: { kind: "table_row", file: column.target },
				placeholder:
					table && !table.missing
						? t("searchRowsOf", { table: table.label })
						: t("searchRows"),
			};
		}
	}
}

function linkTitle(link: ProjectContextLink | undefined, t: T): string {
	if (!link) return t("loading");
	if (link.missing) return t("missing");
	return link.detail ? `${link.label} / ${link.detail}` : link.label;
}

const stop = (event: MouseEvent) => {
	event.stopPropagation();
};

export function RelationPill({
	reference,
	link,
	onRemove,
	onOpen,
	className,
}: {
	reference: string;
	link: ProjectContextLink | undefined;
	onRemove?: () => void;
	/** A click in the editor; in a cell, the cell handles it. */
	onOpen?: (event: MouseEvent) => void;
	className?: string;
}) {
	const t = useTranslations("projects.relations");
	const Icon = link ? LINK_ICONS[link.kind] : FileText;
	const missing = link?.missing ?? false;
	const style = KIND_STYLES[!link || missing ? "missing" : link.kind];
	return (
		<span
			data-ref={reference}
			title={linkTitle(link, t)}
			onClick={onOpen}
			className={cn(
				"group/pill inline-flex h-[22px] max-w-[180px] shrink-0 items-center gap-1 rounded-[5px] border pr-0.5 pl-1.5 text-[11.5px] font-medium shadow-[0_1px_2px_-1px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[0_1px_2px_-1px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.05)]",
				style.pill,
				!onRemove && "pr-1.5",
				onOpen && !missing && "cursor-pointer transition-[filter] hover:brightness-95 dark:hover:brightness-125",
				className,
			)}
		>
			<Icon className={cn("size-3 shrink-0", style.icon)} />
			<span className={cn("truncate", missing && "line-through")}>
				{link?.label ?? t("loading")}
			</span>
			{onRemove && (
				<button
					type="button"
					tabIndex={-1}
					aria-label={link ? t("remove", { label: link.label }) : t("removeLink")}
					onMouseDown={(event) => {
						event.stopPropagation();
						event.preventDefault();
					}}
					onClick={(event) => {
						event.stopPropagation();
						onRemove();
					}}
					className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-60 transition-[opacity,background-color] hover:bg-black/[0.07] hover:opacity-100 dark:hover:bg-white/10"
				>
					<X className="size-3" />
				</button>
			)}
		</span>
	);
}

export function RelationEditor({
	projectId,
	refs,
	targets,
	initialQuery,
	excludeRef,
	column,
	onChange,
	onOpenFile,
	onClose,
}: {
	projectId: string;
	refs: string[];
	targets: RelationTargets;
	initialQuery: string;
	/** The row being edited, which should not link to itself. */
	excludeRef: string | null;
	column: ProjectTableColumn;
	onChange: (refs: string[], picked: ProjectContextLink | null) => void;
	onOpenFile?: (fileId: string, reference: string) => void;
	onClose: (move: { dr: number; dc: number } | null) => void;
}) {
	const t = useTranslations("projects.relations");
	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const [query, setQuery] = useState(initialQuery);
	const [results, setResults] = useState<ProjectContextLink[]>([]);
	// The query `results` answer; Enter waits for the current one.
	const [resultsFor, setResultsFor] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [failed, setFailed] = useState(false);
	const [highlight, setHighlight] = useState(0);
	const firstSearch = useRef(true);
	const { filter, placeholder } = columnSearch(column, targets, t);
	const { kind, file } = filter;

	useEffect(() => {
		const controller = new AbortController();
		const delay = firstSearch.current ? 0 : SEARCH_DELAY_MS;
		firstSearch.current = false;
		const searched = query.trim();
		const timeout = window.setTimeout(() => {
			setLoading(true);
			setFailed(false);
			void searchProjectContextLinks(projectId, searched, { kind, file }, controller.signal)
				.then((found) => {
					if (controller.signal.aborted) return;
					setResults(found.filter((link) => link.ref !== excludeRef));
					setResultsFor(searched);
					setHighlight(0);
				})
				.catch(() => {
					if (!controller.signal.aborted) setFailed(true);
				})
				.finally(() => {
					if (!controller.signal.aborted) setLoading(false);
				});
		}, delay);
		return () => {
			window.clearTimeout(timeout);
			controller.abort();
		};
	}, [excludeRef, file, kind, projectId, query]);

	useEffect(() => {
		listRef.current
			?.querySelector(`[data-index="${highlight}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [highlight]);

	const stale = resultsFor !== query.trim();

	const toggle = (link: ProjectContextLink) => {
		if (refs.includes(link.ref)) {
			onChange(
				refs.filter((ref) => ref !== link.ref),
				null,
			);
		} else {
			onChange([...refs, link.ref], link);
		}
		inputRef.current?.focus();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		event.stopPropagation();
		if (event.nativeEvent.isComposing) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (results.length === 0) return;
			const step = event.key === "ArrowDown" ? 1 : -1;
			setHighlight((index) => (index + step + results.length) % results.length);
		} else if (event.key === "Enter") {
			event.preventDefault();
			if (stale) return;
			const link = results[highlight] as ProjectContextLink | undefined;
			if (link) toggle(link);
		} else if (event.key === "Tab") {
			event.preventDefault();
			onClose({ dr: 0, dc: event.shiftKey ? -1 : 1 });
		} else if (event.key === "Escape") {
			event.preventDefault();
			onClose(null);
		} else if (event.key === "Backspace" && query === "" && refs.length > 0) {
			event.preventDefault();
			onChange(refs.slice(0, -1), null);
		}
	};

	return (
		<Popover
			open
			onOpenChange={(open) => {
				if (!open) onClose(null);
			}}
		>
			<PopoverAnchor asChild>
				<span className="pointer-events-none absolute inset-0" />
			</PopoverAnchor>
			<PopoverContent
				align="start"
				sideOffset={4}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					const field = inputRef.current;
					if (!field) return;
					field.focus();
					field.setSelectionRange(field.value.length, field.value.length);
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
				}}
				onMouseDown={stop}
				onDoubleClick={stop}
				className="flex w-[360px] flex-col overflow-hidden rounded-[10px] p-0 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_16px_40px_-12px_rgba(0,0,0,0.28)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_16px_40px_-12px_rgba(0,0,0,0.7)]"
			>
				{refs.length > 0 && (
					<div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto border-b border-border p-2 dark:border-white/[0.07]">
						{refs.map((ref) => {
							const link = targets[ref] as ProjectContextLink | undefined;
							return (
								<RelationPill
									key={ref}
									reference={ref}
									link={link}
									onOpen={
										link?.file && !link.missing && onOpenFile
											? () => {
													onOpenFile(link.file as string, ref);
												}
											: undefined
									}
									onRemove={() => {
										onChange(
											refs.filter((entry) => entry !== ref),
											null,
										);
										inputRef.current?.focus();
									}}
								/>
							);
						})}
					</div>
				)}
				<label className="group/search flex h-10 items-center gap-2 border-b border-border bg-sidebar px-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:border-white/[0.07] dark:bg-black/20 dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.3)]">
					<Search className="size-3.5 shrink-0 text-meta transition-colors group-focus-within/search:text-brand" />
					<input
						ref={inputRef}
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						onKeyDown={onKeyDown}
						role="combobox"
						aria-expanded
						aria-controls="relation-results"
						aria-label={t("linkTo", { column: column.name })}
						placeholder={placeholder}
						className="h-full min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-faint"
					/>
					{loading && <Loader2 className="size-3.5 shrink-0 animate-spin text-meta" />}
				</label>
				<div
					ref={listRef}
					id="relation-results"
					role="listbox"
					aria-multiselectable
					aria-busy={stale}
					className={cn(
						"max-h-64 overflow-y-auto p-1 transition-opacity",
						stale && "opacity-60",
					)}
				>
					{failed ? (
						<p className="px-2 py-3 text-[11.5px] text-meta">{t("searchFailed")}</p>
					) : results.length === 0 ? (
						<p className="px-2 py-3 text-[11.5px] text-meta">
							{loading ? t("searching") : t("noMatch")}
						</p>
					) : (
						results.map((link, index) => {
							const Icon = LINK_ICONS[link.kind];
							const style = KIND_STYLES[link.kind];
							const selected = refs.includes(link.ref);
							return (
								<button
									key={link.ref}
									type="button"
									role="option"
									tabIndex={-1}
									data-index={index}
									aria-selected={selected}
									onMouseEnter={() => {
										setHighlight(index);
									}}
									onClick={() => {
										toggle(link);
									}}
									className={cn(
										"flex h-8 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-left text-[12.5px] text-foreground transition-colors",
										index === highlight &&
											"bg-brand-tint shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand)_22%,transparent)]",
									)}
								>
									<Icon className={cn("size-3.5 shrink-0", style.icon)} />
									<span className={cn("min-w-0 flex-1 truncate", selected && "font-medium")}>
										{link.label}
									</span>
									{link.detail && (
										<span className="max-w-[120px] shrink-0 truncate text-[11px] text-meta">
											{link.detail}
										</span>
									)}
									<Check
										className={cn(
											"size-3.5 shrink-0 text-brand",
											!selected && "invisible",
										)}
									/>
								</button>
							);
						})
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
