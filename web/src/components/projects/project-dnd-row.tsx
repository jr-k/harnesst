"use client";

import {
	useEffect,
	useRef,
	type CSSProperties,
	type DragEvent,
	type ReactNode,
	type Ref,
} from "react";
import { toast } from "sonner";
import { create } from "zustand";

import { getApiErrorMessage } from "@/lib/api/errors";
import {
	allowedZones,
	resolveDrop,
	zoneAt,
	type DropZone,
	type ProjectDragItem,
	type ProjectDrop,
	type ProjectDropTarget,
} from "@/lib/project-dnd";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import { useThreadsStore } from "@/stores/threads-store";
import type { ProjectTree } from "@/types/projects";

/** Shared by every view, so an item dragged from the sidebar lands in the page. */
const useDragStore = create<{
	item: ProjectDragItem | null;
	over: { key: string; zone: DropZone } | null;
}>(() => ({ item: null, over: null }));

const EXPAND_DELAY_MS = 600;

async function performDrop(drop: ProjectDrop) {
	const projects = useProjectsStore.getState();
	try {
		if (drop.type === "arrange") {
			await projects.arrangeProject(drop.projectId, drop.payload);
			const moved = new Set(drop.payload.threadIds);
			if (moved.size > 0) {
				useThreadsStore.setState((state) => ({
					threads: state.threads.map((thread) =>
						moved.has(thread.id)
							? {
									...thread,
									projectId: drop.projectId,
									folderId: drop.payload.folderId,
								}
							: thread,
					),
				}));
			}
			return;
		}
		await useThreadsStore
			.getState()
			.setThreadPlacement(drop.threadId, drop.projectId, drop.folderId);
		await projects.refreshTree();
		if (projects.detailsById[drop.projectId]) {
			await projects.refreshProjectDetail(drop.projectId);
		}
	} catch (error) {
		toast.error(getApiErrorMessage(error, "This item could not be moved."));
	}
}

export interface ProjectDropConfig {
	/** Unique across every view on the page. */
	key: string;
	target: ProjectDropTarget;
	project: ProjectTree;
	/** Called after hovering the middle of a closed folder for a moment. */
	onExpand?: () => void;
}

export function ProjectDndRow({
	ref,
	drag,
	drop,
	className,
	style,
	lineInset = 0,
	children,
}: {
	ref?: Ref<HTMLDivElement>;
	drag?: ProjectDragItem | null;
	drop?: ProjectDropConfig | null;
	className?: string;
	style?: CSSProperties;
	/** Left offset of the drop line, to follow the row's indentation. */
	lineInset?: number;
	children: ReactNode;
}) {
	const dragging = useDragStore((state) => state.item);
	const zone = useDragStore((state) =>
		drop && state.over?.key === drop.key ? state.over.zone : null,
	);
	const isDragged =
		dragging !== null &&
		drag != null &&
		dragging.kind === drag.kind &&
		(drag.kind === "folder"
			? dragging.kind === "folder" && dragging.folder.id === drag.folder.id
			: dragging.kind === "thread" && dragging.thread.id === drag.thread.id);

	const expandRef = useRef(drop?.onExpand);
	useEffect(() => {
		expandRef.current = drop?.onExpand;
	});
	useEffect(() => {
		if (zone !== "inside") return;
		const timer = window.setTimeout(() => {
			expandRef.current?.();
		}, EXPAND_DELAY_MS);
		return () => {
			window.clearTimeout(timer);
		};
	}, [zone]);

	const zones =
		dragging && drop ? allowedZones(dragging, drop.target, drop.project) : [];

	const dragProps = drag
		? {
				draggable: true,
				onDragStart: (event: DragEvent<HTMLDivElement>) => {
					event.stopPropagation();
					const rect = event.currentTarget.getBoundingClientRect();
					event.dataTransfer.effectAllowed = "move";
					event.dataTransfer.setData(
						"text/plain",
						drag.kind === "folder"
							? drag.folder.name
							: (drag.thread.title ?? "Conversation"),
					);
					event.dataTransfer.setDragImage(
						event.currentTarget,
						event.clientX - rect.left,
						event.clientY - rect.top,
					);
					// After the browser took its snapshot, so the image is not dimmed.
					requestAnimationFrame(() => {
						useDragStore.setState({ item: drag, over: null });
					});
				},
				onDragEnd: () => {
					useDragStore.setState({ item: null, over: null });
				},
			}
		: {};

	const dropProps =
		drop && zones.length > 0
			? {
					onDragOver: (event: DragEvent<HTMLDivElement>) => {
						const rect = event.currentTarget.getBoundingClientRect();
						const next = zoneAt(zones, (event.clientY - rect.top) / rect.height);
						if (!next) return;
						event.preventDefault();
						event.stopPropagation();
						event.dataTransfer.dropEffect = "move";
						const { over } = useDragStore.getState();
						if (over?.key !== drop.key || over.zone !== next) {
							useDragStore.setState({ over: { key: drop.key, zone: next } });
						}
					},
					onDragLeave: (event: DragEvent<HTMLDivElement>) => {
						if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
							return;
						}
						if (useDragStore.getState().over?.key === drop.key) {
							useDragStore.setState({ over: null });
						}
					},
					onDrop: (event: DragEvent<HTMLDivElement>) => {
						event.preventDefault();
						event.stopPropagation();
						const { item, over } = useDragStore.getState();
						useDragStore.setState({ item: null, over: null });
						if (!item || over?.key !== drop.key) return;
						const change = resolveDrop(item, drop.target, over.zone, drop.project);
						if (change) void performDrop(change);
					},
				}
			: {};

	return (
		<div
			ref={ref}
			{...dragProps}
			{...dropProps}
			style={style}
			className={cn(
				"relative",
				className,
				isDragged && "opacity-40",
				zone === "inside" &&
					"bg-brand/[0.09] ring-1 ring-inset ring-brand/45 dark:bg-panel-terminal/10 dark:ring-panel-terminal/45",
			)}
		>
			{children}
			{(zone === "before" || zone === "after") && (
				<span
					aria-hidden
					style={{ left: lineInset }}
					className={cn(
						"pointer-events-none absolute right-1 z-10 h-0.5 rounded-full bg-brand dark:bg-panel-terminal",
						zone === "before" ? "-top-px" : "-bottom-px",
					)}
				/>
			)}
		</div>
	);
}
