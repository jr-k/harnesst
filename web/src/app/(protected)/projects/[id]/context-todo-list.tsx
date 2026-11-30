"use client";

import { type DragEvent, type KeyboardEvent, useState } from "react";
import {
	Ban,
	Check,
	ChevronDown,
	GripVertical,
	ListChecks,
	Minus,
	Plus,
	RotateCcw,
	X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { ProjectTodoStatus } from "@/types/projects";

export interface TodoListItem {
	id: string;
	text: string;
	status: ProjectTodoStatus;
	/** Added but not saved yet: it has no server id to act on. */
	pending?: boolean;
}

const MAX_TODO_TEXT = 2_000;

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

function TodoRow({
	item,
	canManage,
	reorder,
	onStatusChange,
	onEdit,
	onDelete,
}: {
	item: TodoListItem;
	canManage: boolean;
	reorder: RowReorder | null;
	onStatusChange: (status: ProjectTodoStatus) => void;
	onEdit: (text: string) => void;
	onDelete: () => void;
}) {
	const [draft, setDraft] = useState<string | null>(null);
	const editable = canManage && !item.pending;
	const done = item.status === "done";
	const abandoned = item.status === "abandoned";
	const draggable = reorder !== null && editable && draft === null;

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
				"group flex items-start gap-2.5 rounded-[8px] border border-transparent px-2 py-1.5 transition-colors hover:bg-hover dark:hover:bg-white/5",
				reorder && canManage && "pl-0.5",
				item.pending && "opacity-60",
				reorder?.over && "border-brand/40",
				reorder?.dragging && "opacity-45",
			)}
		>
			{reorder && canManage && (
				<button
					type="button"
					disabled={!draggable}
					title="Drag to reorder. Use Arrow Up or Arrow Down from this handle."
					aria-label={`Reorder ${item.text}`}
					onKeyDown={onGripKeyDown}
					className="-mx-0.5 mt-0.5 flex h-4 w-3.5 shrink-0 cursor-grab items-center justify-center rounded-[4px] text-ghost opacity-0 transition-opacity hover:text-subtle focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 active:cursor-grabbing group-hover:opacity-100 disabled:invisible"
				>
					<GripVertical className="size-3.5" />
				</button>
			)}
			<button
				type="button"
				role="checkbox"
				aria-checked={abandoned ? "mixed" : done}
				aria-label={
					item.status === "open" ? `Complete ${item.text}` : `Reopen ${item.text}`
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
			{draft !== null ? (
				<input
					autoFocus
					value={draft}
					maxLength={MAX_TODO_TEXT}
					aria-label="Todo text"
					onChange={(event) => {
						setDraft(event.target.value);
					}}
					onBlur={commit}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							commit();
						}
						if (event.key === "Escape") {
							event.preventDefault();
							setDraft(null);
						}
					}}
					className="-my-0.5 min-w-0 flex-1 rounded-[6px] border border-brand bg-card px-1.5 py-0.5 text-[12.5px] leading-5 text-foreground outline-none"
				/>
			) : (
				<button
					type="button"
					disabled={!editable}
					title={editable ? "Edit" : undefined}
					onClick={() => {
						setDraft(item.text);
					}}
					className={cn(
						"min-w-0 flex-1 cursor-text whitespace-pre-wrap break-words text-left text-[12.5px] leading-5 disabled:cursor-default",
						item.status === "open" ? "text-foreground" : "text-meta line-through",
						abandoned && "decoration-meta/60",
					)}
				>
					{item.text}
					{abandoned && (
						<span className="ml-1.5 inline-flex rounded-[4px] bg-hover px-1 align-[1px] text-[10px] font-medium leading-4 text-meta no-underline dark:bg-white/10">
							Abandoned
						</span>
					)}
				</button>
			)}
			{editable && draft === null && (
				<button
					type="button"
					aria-label={
						abandoned ? `Reopen ${item.text}` : `Abandon ${item.text}`
					}
					title={abandoned ? "Reopen" : "Abandon: noted, but won't be done"}
					onClick={() => {
						onStatusChange(abandoned ? "open" : "abandoned");
					}}
					className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-white/10"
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
					aria-label={`Delete ${item.text}`}
					onClick={onDelete}
					className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
				>
					<X className="size-3.5" />
				</button>
			)}
		</li>
	);
}

export function TodoList({
	items,
	canManage,
	onAdd,
	onStatusChange,
	onMove,
	onEdit,
	onDelete,
}: {
	items: TodoListItem[];
	canManage: boolean;
	onAdd: (text: string) => void;
	onStatusChange: (item: TodoListItem, status: ProjectTodoStatus) => void;
	/** Puts `item` right before `beforeId`, or last when it is null. */
	onMove: (item: TodoListItem, beforeId: string | null) => void;
	onEdit: (item: TodoListItem, text: string) => void;
	onDelete: (item: TodoListItem) => void;
}) {
	const [newText, setNewText] = useState("");
	const [closedOpen, setClosedOpen] = useState(true);
	const [draggedId, setDraggedId] = useState<string | null>(null);
	const [overId, setOverId] = useState<string | null>(null);
	const openItems = items.filter((item) => item.status === "open");
	const closedItems = items.filter((item) => item.status !== "open");
	const done = items.filter((item) => item.status === "done").length;
	const abandoned = closedItems.length - done;
	const share = (count: number) =>
		items.length > 0 ? (count / items.length) * 100 : 0;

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

	const renderRows = (section: TodoListItem[]) =>
		section.map((item, index) => (
			<TodoRow
				key={item.id}
				item={item}
				canManage={canManage}
				reorder={section.length > 1 ? reorderFor(section, item, index) : null}
				onStatusChange={(status) => {
					onStatusChange(item, status);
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
					{done}/{items.length} done
					{abandoned > 0 && ` · ${abandoned} abandoned`}
				</span>
			</div>
			{canManage && (
				<div className="mt-3 flex items-center gap-2">
					<input
						value={newText}
						maxLength={MAX_TODO_TEXT}
						aria-label="New todo"
						placeholder="Add a todo and press Enter"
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
						aria-label="Add todo"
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
						<ul className="space-y-px">{renderRows(openItems)}</ul>
					) : (
						<p className="px-2 py-3 text-[11.5px] text-meta">
							Nothing left to do.
						</p>
					)}
					{closedItems.length > 0 && (
						<section className="mt-4">
							<button
								type="button"
								aria-expanded={closedOpen}
								onClick={() => {
									setClosedOpen((current) => !current);
								}}
								className="flex w-full cursor-pointer items-center gap-1.5 border-t border-border px-2 pb-1 pt-3 text-left text-[11px] font-semibold text-label transition-colors hover:text-foreground"
							>
								<ChevronDown
									className={cn(
										"size-3.5 text-meta transition-transform",
										!closedOpen && "-rotate-90",
									)}
								/>
								Done & abandoned
								<span className="font-mono text-[10.5px] font-normal text-meta">
									{closedItems.length}
								</span>
							</button>
							{closedOpen && (
								<ul className="mt-1 space-y-px">{renderRows(closedItems)}</ul>
							)}
						</section>
					)}
				</div>
			) : (
				<div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
					<ListChecks className="size-7 text-faint" />
					<p className="mt-3 text-[12.5px] font-semibold text-foreground">
						No todos yet
					</p>
					<p className="mt-1 max-w-56 text-[11px] leading-5 text-meta">
						Add items here, or let the agent fill this list through the
						project tools.
					</p>
				</div>
			)}
		</div>
	);
}
