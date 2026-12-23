"use client";

import {
	type ComponentProps,
	type DragEvent,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	Ban,
	Check,
	ChevronDown,
	CornerDownRight,
	GripVertical,
	ListChecks,
	MessageSquarePlus,
	Minus,
	Plus,
	RotateCcw,
	X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import {
	ContextFileIcon,
	type ContextFileMention,
	type ContextFileRef,
	contextFileMatcher,
} from "@/components/ai-elements/context-file-links";
import { setGroupsExpanded, useGroupExpanded } from "@/lib/group-expansion";
import { cn } from "@/lib/utils";
import type { ProjectTodoStatus } from "@/types/projects";

export interface TodoListItem {
	id: string;
	text: string;
	status: ProjectTodoStatus;
	/** Why it was done or abandoned, shown under it as a reply. */
	comment?: string | null;
	/** When it was marked done or abandoned. */
	completedAt?: string | null;
	/** Added but not saved yet: it has no server id to act on. */
	pending?: boolean;
}

const MAX_TODO_TEXT = 2_000;

const CLOSED_SECTION_STORAGE_KEY = "harnesst:todos-closed-section";

/** Most recently closed first; items with no date sink to the end. */
const byClosedAtDesc = (left: TodoListItem, right: TodoListItem) =>
	(right.completedAt ? Date.parse(right.completedAt) : 0) -
	(left.completedAt ? Date.parse(left.completedAt) : 0);

function formatClosedAt(value: string, locale: string): string {
	const date = new Date(value);
	return date.toLocaleString(locale, {
		month: "short",
		day: "numeric",
		...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
		hour: "numeric",
		minute: "2-digit",
	});
}

interface RowReorder {
	dragging: boolean;
	over: boolean;
	onDragStart: () => void;
	onDragOver: (event: DragEvent) => void;
	onDragLeave: () => void;
	onDrop: (event: DragEvent) => void;
	onDragEnd: () => void;
	onMoveKey: (direction: -1 | 1) => void;
}

/** A one-line field that wraps and grows with its text instead of scrolling
 * sideways. Focuses with the caret at the end when it mounts. Line breaks
 * become spaces: the server keeps todo text on one Markdown line. */
function AutosizeTextarea({
	value,
	onValueChange,
	className,
	...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange" | "rows"> & {
	value: string;
	onValueChange: (value: string) => void;
}) {
	const ref = useRef<HTMLTextAreaElement>(null);

	useLayoutEffect(() => {
		const textarea = ref.current;
		if (!textarea) return;
		const fit = () => {
			textarea.style.height = "0px";
			textarea.style.height = `${textarea.scrollHeight}px`;
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(textarea);
		return () => {
			observer.disconnect();
		};
	}, [value]);

	useLayoutEffect(() => {
		const textarea = ref.current;
		if (!textarea) return;
		textarea.focus();
		textarea.setSelectionRange(textarea.value.length, textarea.value.length);
	}, []);

	return (
		<textarea
			ref={ref}
			rows={1}
			value={value}
			onChange={(event) => {
				onValueChange(event.target.value.replace(/\s*\n\s*/g, " "));
			}}
			className={cn("block resize-none overflow-hidden", className)}
			{...props}
		/>
	);
}

interface FileMentions {
	split: (text: string) => (string | ContextFileMention)[];
	open: (fileId: string) => void;
}

/** Text with its context file mentions as chips that open the file. */
function MentionText({
	text,
	mentions,
}: {
	text: string;
	mentions: FileMentions | null;
}) {
	const tl = useTranslations("aiElements.contextFileLinks");
	if (!mentions) return text;
	return mentions.split(text).map((part, index) => {
		if (typeof part === "string") return part;
		const folderEnd = part.label.lastIndexOf("/") + 1;
		return (
			<button
				key={index}
				type="button"
				title={tl("open", { path: part.file.path })}
				onClick={(event) => {
					event.stopPropagation();
					mentions.open(part.file.id);
				}}
				className="inline-block max-w-full cursor-pointer truncate rounded-[5px] border border-brand/25 bg-brand-tint px-1 align-top font-medium leading-[calc(1lh-2px)] whitespace-nowrap transition-colors hover:border-brand/50 hover:bg-brand-chip"
			>
				<ContextFileIcon
					kind={part.file.kind}
					className="mr-1 inline size-3 -translate-y-px align-middle"
				/>
				{folderEnd > 0 && (
					<span className="font-normal text-label">
						{part.label.slice(0, folderEnd)}
					</span>
				)}
				{part.label.slice(folderEnd)}
			</button>
		);
	});
}

/** Click or Enter starts editing. A div rather than a button: the text it
 * holds may carry file chips, which are buttons of their own. */
function EditTrigger({
	editable,
	title,
	onEdit,
	className,
	children,
}: {
	editable: boolean;
	title: string;
	onEdit: () => void;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			role={editable ? "button" : undefined}
			tabIndex={editable ? 0 : undefined}
			title={editable ? title : undefined}
			onClick={editable ? onEdit : undefined}
			onKeyDown={(event) => {
				if (!editable || event.target !== event.currentTarget) return;
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					onEdit();
				}
			}}
			className={cn(editable ? "cursor-text" : "cursor-default", className)}
		>
			{children}
		</div>
	);
}

function CommentComposer({
	initial,
	onSave,
	onCancel,
}: {
	initial: string;
	onSave: (comment: string | null) => void;
	onCancel: () => void;
}) {
	const t = useTranslations("projects.todos");
	const [value, setValue] = useState(initial);
	// Escape unmounts the input; the blur that may follow must not save.
	const settled = useRef(false);

	const settle = (save: boolean) => {
		if (settled.current) return;
		settled.current = true;
		if (save) onSave(value.trim() || null);
		else onCancel();
	};

	return (
		<div className="mt-1 flex items-start gap-1.5">
			<CornerDownRight className="mt-1.5 size-3 shrink-0 text-faint" />
			<AutosizeTextarea
				value={value}
				maxLength={MAX_TODO_TEXT}
				aria-label={t("comment")}
				placeholder={t("commentPlaceholder")}
				onValueChange={setValue}
				onBlur={() => {
					settle(true);
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) {
						event.preventDefault();
						settle(true);
					}
					if (event.key === "Escape") {
						event.preventDefault();
						settle(false);
					}
				}}
				className="min-w-0 flex-1 rounded-[6px] border border-input bg-card px-1.5 py-[3px] text-[11.5px] leading-4 text-foreground outline-none transition-colors placeholder:text-meta focus:border-brand"
			/>
		</div>
	);
}

function TodoRow({
	item,
	canManage,
	highlighted,
	reorder,
	composing,
	mentions,
	onStatusChange,
	onComposeStart,
	onComposeEnd,
	onCommentChange,
	onEdit,
	onDelete,
}: {
	item: TodoListItem;
	canManage: boolean;
	highlighted: boolean;
	reorder: RowReorder | null;
	composing: boolean;
	mentions: FileMentions | null;
	onStatusChange: (status: ProjectTodoStatus) => void;
	onComposeStart: () => void;
	onComposeEnd: () => void;
	onCommentChange: (comment: string | null) => void;
	onEdit: (text: string) => void;
	onDelete: () => void;
}) {
	const t = useTranslations("projects.todos");
	const locale = useLocale();
	const [draft, setDraft] = useState<string | null>(null);
	const rowRef = useRef<HTMLLIElement>(null);
	const editable = canManage && !item.pending;

	useEffect(() => {
		if (highlighted) rowRef.current?.scrollIntoView({ block: "center" });
	}, [highlighted]);
	const done = item.status === "done";
	const abandoned = item.status === "abandoned";
	const draggable =
		reorder !== null && editable && draft === null && !composing;

	const onGripKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
		event.preventDefault();
		reorder?.onMoveKey(event.key === "ArrowUp" ? -1 : 1);
	};

	const commit = () => {
		if (draft === null) return;
		const next = draft.trim();
		setDraft(null);
		if (next && next !== item.text) onEdit(next);
	};

	return (
		<li
			ref={rowRef}
			draggable={draggable}
			onDragStart={(event) => {
				if (!draggable) return;
				event.dataTransfer.effectAllowed = "move";
				reorder.onDragStart();
			}}
			onDragOver={reorder?.onDragOver}
			onDragLeave={reorder?.onDragLeave}
			onDrop={reorder?.onDrop}
			onDragEnd={reorder?.onDragEnd}
			className={cn(
				"group flex flex-wrap items-start gap-x-2.5 rounded-[8px] border border-transparent px-2 py-1.5 transition-colors hover:bg-hover dark:hover:bg-white/5",
				reorder && canManage && "pl-0.5",
				item.pending && "opacity-60",
				highlighted && "border-brand/30 bg-brand-tint/60 hover:bg-brand-tint/60 dark:hover:bg-brand-tint/60",
				reorder?.over && "border-brand/40",
				reorder?.dragging && "opacity-45",
			)}
		>
			{reorder && canManage && (
				<button
					type="button"
					disabled={!draggable}
					title={t("reorderHint")}
					aria-label={t("reorder", { text: item.text })}
					onKeyDown={onGripKeyDown}
					className="-mx-0.5 mt-0.5 flex h-4 w-3.5 shrink-0 cursor-grab items-center justify-center rounded-[4px] text-ghost opacity-0 transition-opacity max-md:opacity-100 hover:text-subtle focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 active:cursor-grabbing group-hover:opacity-100 disabled:invisible"
				>
					<GripVertical className="size-3.5" />
				</button>
			)}
			<button
				type="button"
				role="checkbox"
				aria-checked={abandoned ? "mixed" : done}
				aria-label={
					item.status === "open"
						? t("complete", { text: item.text })
						: t("reopenItem", { text: item.text })
				}
				disabled={!editable}
				onClick={() => {
					onStatusChange(item.status === "open" ? "done" : "open");
				}}
				className={cn(
					"mt-0.5 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border transition-colors disabled:cursor-default",
					done && "border-emerald-600 bg-emerald-600 text-white",
					abandoned && "border-border-hover bg-hover text-meta dark:bg-white/10",
					item.status === "open" &&
						"border-border-hover bg-card text-transparent hover:border-brand",
				)}
			>
				{abandoned ? (
					<Minus className="size-3" strokeWidth={3} />
				) : (
					<Check className="size-3" strokeWidth={3} />
				)}
			</button>
			<div className="min-w-0 flex-1">
				{draft !== null ? (
					<AutosizeTextarea
						value={draft}
						maxLength={MAX_TODO_TEXT}
						aria-label={t("todoText")}
						onValueChange={setDraft}
						onBlur={commit}
						onKeyDown={(event) => {
							if (event.key === "Enter" && !event.nativeEvent.isComposing) {
								event.preventDefault();
								commit();
							}
							if (event.key === "Escape") {
								event.preventDefault();
								setDraft(null);
							}
						}}
						className="-my-0.5 w-full rounded-[6px] border border-brand bg-card px-1.5 py-0.5 text-[12.5px] leading-5 text-foreground outline-none"
					/>
				) : (
					<EditTrigger
						editable={editable}
						title={t("edit")}
						onEdit={() => {
							setDraft(item.text);
						}}
						className={cn(
							"block w-full whitespace-pre-wrap break-words text-left text-[12.5px] leading-5",
							item.status === "open" ? "text-foreground" : "text-meta line-through",
							abandoned && "decoration-meta/60",
						)}
					>
						<MentionText text={item.text} mentions={mentions} />
						{abandoned && (
							<span className="ml-1.5 inline-flex rounded-[4px] bg-hover px-1 align-[1px] text-[10px] font-medium leading-4 text-meta no-underline dark:bg-white/10">
								{t("abandoned")}
							</span>
						)}
					</EditTrigger>
				)}
				{composing ? (
					<CommentComposer
						initial={item.comment ?? ""}
						onSave={(comment) => {
							onComposeEnd();
							if (comment !== (item.comment ?? null)) onCommentChange(comment);
						}}
						onCancel={onComposeEnd}
					/>
				) : (
					item.comment && (
						<EditTrigger
							editable={editable}
							title={t("editComment")}
							onEdit={onComposeStart}
							className={cn(
								"mt-0.5 flex w-full items-start gap-1 text-left text-[11px] leading-4 text-meta transition-colors",
								editable && "hover:text-label",
							)}
						>
							<CornerDownRight className="mt-0.5 size-3 shrink-0 text-faint" />
							<span className="min-w-0 whitespace-pre-wrap break-words">
								<MentionText text={item.comment} mentions={mentions} />
							</span>
						</EditTrigger>
					)
				)}
			</div>
			{editable &&
				draft === null &&
				!composing &&
				!item.comment &&
				item.status !== "open" && (
				<button
					type="button"
					aria-label={t("commentOn", { text: item.text })}
					title={t("addComment")}
					onClick={onComposeStart}
					className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity max-md:opacity-100 hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-white/10"
				>
					<MessageSquarePlus className="size-3.5" />
				</button>
			)}
			{editable && draft === null && (
				<button
					type="button"
					aria-label={
						abandoned
							? t("reopenItem", { text: item.text })
							: t("abandonItem", { text: item.text })
					}
					title={abandoned ? t("reopen") : t("abandonHint")}
					onClick={() => {
						onStatusChange(abandoned ? "open" : "abandoned");
					}}
					className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity max-md:opacity-100 hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-white/10"
				>
					{abandoned ? (
						<RotateCcw className="size-3.5" />
					) : (
						<Ban className="size-3.5" />
					)}
				</button>
			)}
			{editable && draft === null && (
				<button
					type="button"
					aria-label={t("deleteItem", { text: item.text })}
					onClick={onDelete}
					className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity max-md:opacity-100 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
				>
					<X className="size-3.5" />
				</button>
			)}
			{item.status !== "open" && item.completedAt && (
				<time
					dateTime={item.completedAt}
					title={new Date(item.completedAt).toLocaleString(locale, {
						dateStyle: "medium",
						timeStyle: "short",
					})}
					className="basis-full text-right font-mono text-[9.5px] leading-3 text-faint"
				>
					{abandoned
						? t("abandonedAt", { date: formatClosedAt(item.completedAt, locale) })
						: t("doneAt", { date: formatClosedAt(item.completedAt, locale) })}
				</time>
			)}
		</li>
	);
}

export function TodoList({
	items,
	canManage,
	highlightedId = null,
	onAdd,
	onStatusChange,
	onCommentChange,
	onMove,
	onEdit,
	onDelete,
	contextFiles,
	onOpenFile,
}: {
	items: TodoListItem[];
	canManage: boolean;
	/** The item a reference points to, scrolled to and marked. */
	highlightedId?: string | null;
	/** The project's files: mentions of them in items and comments open them. */
	contextFiles?: ContextFileRef[];
	onOpenFile?: (fileId: string) => void;
	onAdd: (text: string) => void;
	onStatusChange: (item: TodoListItem, status: ProjectTodoStatus) => void;
	/** null removes the comment. */
	onCommentChange: (item: TodoListItem, comment: string | null) => void;
	/** Puts `item` right before `beforeId`, or last when it is null. */
	onMove: (item: TodoListItem, beforeId: string | null) => void;
	onEdit: (item: TodoListItem, text: string) => void;
	onDelete: (item: TodoListItem) => void;
}) {
	const t = useTranslations("projects.todos");
	const [newText, setNewText] = useState("");
	const newInputRef = useRef<HTMLInputElement>(null);
	const [savedClosedOpen] = useGroupExpanded(CLOSED_SECTION_STORAGE_KEY);
	// Shown for this visit only: a referenced item, or one just closed that
	// takes a comment, opens the section without changing the saved choice.
	const [closedRevealed, setClosedRevealed] = useState(false);
	const closedOpen = savedClosedOpen || closedRevealed;
	const [draggedId, setDraggedId] = useState<string | null>(null);
	const [overId, setOverId] = useState<string | null>(null);
	const [commentingId, setCommentingId] = useState<string | null>(null);
	const mentions = useMemo<FileMentions | null>(
		() =>
			contextFiles?.length && onOpenFile
				? { split: contextFileMatcher(contextFiles).split, open: onOpenFile }
				: null,
		[contextFiles, onOpenFile],
	);
	const openItems = items.filter((item) => item.status === "open");
	const closedItems = items
		.filter((item) => item.status !== "open")
		.sort(byClosedAtDesc);
	const done = items.filter((item) => item.status === "done").length;
	const abandoned = closedItems.length - done;
	const share = (count: number) =>
		items.length > 0 ? (count / items.length) * 100 : 0;

	const [revealedId, setRevealedId] = useState<string | null>(null);
	if (highlightedId !== revealedId) {
		setRevealedId(highlightedId);
		if (closedItems.some((item) => item.id === highlightedId)) setClosedRevealed(true);
	}

	/** Closing an item offers to say how or why, right under it. */
	const changeStatus = (item: TodoListItem, status: ProjectTodoStatus) => {
		onStatusChange(item, status);
		if (status === "open") {
			setCommentingId((current) => (current === item.id ? null : current));
			return;
		}
		setCommentingId(item.id);
		setClosedRevealed(true);
	};

	const endDrag = () => {
		setDraggedId(null);
		setOverId(null);
	};

	/** Moves `item` to index `to` of its section. Unsaved items sit last and
	 * have no server id, so they are never an anchor. */
	const moveWithin = (
		section: TodoListItem[],
		item: TodoListItem,
		to: number,
	) => {
		const from = section.findIndex((entry) => entry.id === item.id);
		if (from < 0 || to < 0 || to >= section.length || from === to) return;
		const reordered = section.filter((entry) => entry.id !== item.id);
		reordered.splice(to, 0, item);
		const before = reordered
			.slice(to + 1)
			.find((entry) => !entry.pending);
		onMove(item, before?.id ?? null);
	};

	const reorderFor = (
		section: TodoListItem[],
		item: TodoListItem,
		index: number,
	): RowReorder => {
		const sameSection = (id: string | null) =>
			id !== null && section.some((entry) => entry.id === id);
		return {
			dragging: draggedId === item.id,
			over: overId === item.id && draggedId !== item.id,
			onDragStart: () => {
				setDraggedId(item.id);
			},
			onDragOver: (event) => {
				if (!sameSection(draggedId) || item.pending) return;
				event.preventDefault();
				setOverId(item.id);
			},
			onDragLeave: () => {
				setOverId((current) => (current === item.id ? null : current));
			},
			onDrop: (event) => {
				event.preventDefault();
				const dragged = section.find((entry) => entry.id === draggedId);
				endDrag();
				if (dragged && !item.pending) moveWithin(section, dragged, index);
			},
			onDragEnd: endDrag,
			onMoveKey: (direction) => {
				moveWithin(section, item, index + direction);
			},
		};
	};

	/** Closed items follow their closing date, so only open ones reorder. */
	const renderRows = (section: TodoListItem[], reorderable: boolean) =>
		section.map((item, index) => (
			<TodoRow
				key={item.id}
				item={item}
				canManage={canManage}
				highlighted={item.id === highlightedId}
				reorder={
					reorderable && section.length > 1
						? reorderFor(section, item, index)
						: null
				}
				composing={commentingId === item.id}
				mentions={mentions}
				onStatusChange={(status) => {
					changeStatus(item, status);
				}}
				onComposeStart={() => {
					setCommentingId(item.id);
				}}
				onComposeEnd={() => {
					setCommentingId((current) => (current === item.id ? null : current));
				}}
				onCommentChange={(comment) => {
					onCommentChange(item, comment);
				}}
				onEdit={(text) => {
					onEdit(item, text);
				}}
				onDelete={() => {
					onDelete(item);
				}}
			/>
		));

	const add = () => {
		const text = newText.trim();
		if (!text) return;
		onAdd(text);
		setNewText("");
		newInputRef.current?.focus();
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex items-center gap-3">
				<div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-hover dark:bg-white/10">
					<div
						className="h-full bg-emerald-600 transition-[width] duration-300"
						style={{ width: `${share(done)}%` }}
					/>
					<div
						className="h-full bg-meta/40 transition-[width] duration-300"
						style={{ width: `${share(abandoned)}%` }}
					/>
				</div>
				<span className="shrink-0 font-mono text-[10.5px] text-meta">
					{abandoned > 0
						? t("progressWithAbandoned", { done, total: items.length, abandoned })
						: t("progress", { done, total: items.length })}
				</span>
			</div>
			{canManage && (
				<div className="mt-3 flex items-center gap-2">
					<input
						ref={newInputRef}
						value={newText}
						maxLength={MAX_TODO_TEXT}
						aria-label={t("newTodo")}
						placeholder={t("newTodoPlaceholder")}
						onChange={(event) => {
							setNewText(event.target.value);
						}}
						onKeyDown={(event) => {
							if (event.key === "Enter" && !event.nativeEvent.isComposing) {
								event.preventDefault();
								add();
							}
						}}
						className="h-9 min-w-0 flex-1 rounded-[9px] border border-input bg-card px-3 text-[12.5px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]"
					/>
					<button
						type="button"
						aria-label={t("addTodo")}
						disabled={!newText.trim()}
						onClick={add}
						className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-foreground text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Plus className="size-4" />
					</button>
				</div>
			)}
			{items.length > 0 ? (
				<div className="mt-3 min-h-0 flex-1 overflow-y-auto">
					{openItems.length > 0 ? (
						<ul className="space-y-px">{renderRows(openItems, true)}</ul>
					) : (
						<p className="px-2 py-3 text-[11.5px] text-meta">
							{t("nothingLeft")}
						</p>
					)}
					{closedItems.length > 0 && (
						<section className="mt-4">
							<button
								type="button"
								aria-expanded={closedOpen}
								onClick={() => {
									setClosedRevealed(false);
									setGroupsExpanded([CLOSED_SECTION_STORAGE_KEY], !closedOpen);
								}}
								className="flex w-full cursor-pointer items-center gap-1.5 border-t border-border px-2 pb-1 pt-3 text-left text-[11px] font-semibold text-label transition-colors hover:text-foreground"
							>
								<ChevronDown
									className={cn(
										"size-3.5 text-meta transition-transform",
										!closedOpen && "-rotate-90",
									)}
								/>
								{t("closedSection")}
								<span className="font-mono text-[10.5px] font-normal text-meta">
									{closedItems.length}
								</span>
							</button>
							{closedOpen && (
								<ul className="mt-1 space-y-px">{renderRows(closedItems, false)}</ul>
							)}
						</section>
					)}
				</div>
			) : (
				<div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
					<ListChecks className="size-7 text-faint" />
					<p className="mt-3 text-[12.5px] font-semibold text-foreground">
						{t("empty.title")}
					</p>
					<p className="mt-1 max-w-56 text-[11px] leading-5 text-meta">
						{t("empty.description")}
					</p>
				</div>
			)}
		</div>
	);
}
