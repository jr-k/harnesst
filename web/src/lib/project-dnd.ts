import { getTranslator } from "@/i18n/translator";
import { compareFolders, compareThreads } from "@/lib/project-folders";
import type {
	Project,
	ProjectArrange,
	ProjectFolder,
	ProjectThread,
	ProjectTree,
} from "@/types/projects";

export type ProjectDragItem =
	| { kind: "project"; projectId: string; project: Project }
	| { kind: "folder"; projectId: string; folder: ProjectFolder }
	| { kind: "thread"; projectId: string; thread: ProjectThread };

export type ProjectDropTarget =
	/** A project in a list of projects: its root, and a place in the list.
	 * `order` is the whole list, filtered rows included. */
	| { kind: "project"; projectId: string; order: string[] }
	/** A whole level: a breadcrumb, a back button. */
	| { kind: "level"; projectId: string; folderId: string | null }
	| { kind: "folder"; projectId: string; folder: ProjectFolder }
	| { kind: "thread"; projectId: string; thread: ProjectThread };

export type DropZone = "before" | "after" | "inside";

export const dragItemId = (item: ProjectDragItem) =>
	item.kind === "project"
		? item.project.id
		: item.kind === "folder"
			? item.folder.id
			: item.thread.id;

export const dragItemLabel = (item: ProjectDragItem) =>
	item.kind === "project"
		? item.project.name
		: item.kind === "folder"
			? item.folder.name
			: (item.thread.title ?? getTranslator("lib.projectDnd")("conversation"));

export type ProjectDrop =
	| { type: "order"; projectIds: string[] }
	| { type: "arrange"; projectId: string; payload: ProjectArrange }
	/** Owners who cannot manage the project can still file their conversation. */
	| {
			type: "place";
			threadId: string;
			projectId: string;
			folderId: string | null;
	  };

function isWithin(
	project: ProjectTree,
	folderId: string | null,
	ancestorId: string,
): boolean {
	const seen = new Set<string>();
	let current = folderId;
	while (current && !seen.has(current)) {
		if (current === ancestorId) return true;
		seen.add(current);
		current =
			project.folders.find((folder) => folder.id === current)?.parentId ?? null;
	}
	return false;
}

function canEnter(
	item: ProjectDragItem,
	project: ProjectTree,
	folderId: string | null,
): boolean {
	if (item.kind === "project") return false;
	if (item.kind === "folder") {
		return (
			project.canManage &&
			item.projectId === project.id &&
			!isWithin(project, folderId, item.folder.id)
		);
	}
	const moves =
		item.projectId !== project.id || item.thread.folderId !== folderId;
	return moves ? item.thread.canManage : project.canManage;
}

/** Where `item` may land on `target`, in display order. */
export function allowedZones(
	item: ProjectDragItem,
	target: ProjectDropTarget,
	project: ProjectTree,
): DropZone[] {
	if (item.kind === "project") {
		return target.kind === "project" && target.projectId !== item.project.id
			? ["before", "after"]
			: [];
	}
	if (target.kind === "project") {
		return canEnter(item, project, null) ? ["inside"] : [];
	}
	if (target.kind === "level") {
		return canEnter(item, project, target.folderId) ? ["inside"] : [];
	}
	if (target.kind === "folder") {
		const zones: DropZone[] = [];
		const { folder } = target;
		if (item.kind === "folder" && item.folder.id === folder.id) return [];
		const reorders =
			item.kind === "folder" && canEnter(item, project, folder.parentId);
		if (reorders) zones.push("before");
		if (canEnter(item, project, folder.id)) zones.push("inside");
		if (reorders) zones.push("after");
		return zones;
	}
	if (item.kind !== "thread" || item.thread.id === target.thread.id) return [];
	return project.canManage && canEnter(item, project, target.thread.folderId)
		? ["before", "after"]
		: [];
}

/** Picks the zone under the pointer: thin edges reorder, the middle files into. */
export function zoneAt(zones: DropZone[], ratio: number): DropZone | null {
	if (zones.length === 0) return null;
	const inside = zones.includes("inside");
	const edges = zones.includes("before");
	if (!edges) return inside ? "inside" : null;
	if (!inside) return ratio < 0.5 ? "before" : "after";
	if (ratio < 0.28) return "before";
	if (ratio > 0.72) return "after";
	return "inside";
}

function placed<T extends { id: string }>(
	siblings: T[],
	item: T,
	anchorId: string | null,
	zone: DropZone,
): T[] {
	const rest = siblings.filter((sibling) => sibling.id !== item.id);
	const anchor = anchorId === null ? -1 : rest.findIndex((s) => s.id === anchorId);
	if (anchor === -1) return [...rest, item];
	const index = zone === "after" ? anchor + 1 : anchor;
	return [...rest.slice(0, index), item, ...rest.slice(index)];
}

const sameOrder = (left: string[], right: string[]) =>
	left.length === right.length && left.every((id, index) => id === right[index]);

/** The change a drop makes, or null when it would leave everything as is. */
export function resolveDrop(
	item: ProjectDragItem,
	target: ProjectDropTarget,
	zone: DropZone,
	project: ProjectTree,
): ProjectDrop | null {
	if (item.kind === "project") {
		if (target.kind !== "project" || zone === "inside") return null;
		const rest = target.order.filter((id) => id !== item.project.id);
		const anchor = rest.indexOf(target.projectId);
		if (anchor === -1) return null;
		const index = zone === "after" ? anchor + 1 : anchor;
		const order = [...rest.slice(0, index), item.project.id, ...rest.slice(index)];
		return sameOrder(order, target.order) ? null : { type: "order", projectIds: order };
	}
	const folderId =
		target.kind === "project"
			? null
			: target.kind === "level"
				? target.folderId
				: target.kind === "folder"
					? zone === "inside"
						? target.folder.id
						: target.folder.parentId
					: target.thread.folderId;
	const anchorId =
		target.kind === "project" || target.kind === "level" || zone === "inside"
			? null
			: target.kind === "folder"
				? target.folder.id
				: target.thread.id;

	if (item.kind === "folder") {
		const current = project.folders
			.filter((folder) => folder.parentId === folderId)
			.sort(compareFolders);
		if (item.folder.parentId === folderId && anchorId === null) return null;
		const order = placed(current, item.folder, anchorId, zone).map((f) => f.id);
		if (sameOrder(order, current.map((folder) => folder.id))) return null;
		return {
			type: "arrange",
			projectId: project.id,
			payload: { folderId, folderIds: order },
		};
	}

	const { thread } = item;
	const stays = item.projectId === project.id && thread.folderId === folderId;
	if (stays && anchorId === null) return null;
	if (!project.canManage) {
		return {
			type: "place",
			threadId: thread.id,
			projectId: project.id,
			folderId,
		};
	}
	const current = project.threads
		.filter((candidate) => candidate.folderId === folderId)
		.sort(compareThreads);
	const order = placed(current, thread, anchorId, zone).map((t) => t.id);
	if (stays && sameOrder(order, current.map((candidate) => candidate.id))) {
		return null;
	}
	return {
		type: "arrange",
		projectId: project.id,
		payload: { folderId, threadIds: order },
	};
}
