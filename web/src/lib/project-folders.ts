import type {
	ProjectFolder,
	ProjectThread,
	ProjectTree,
	ProjectTrigger,
} from "@/types/projects";
import { compareLabels } from "@/lib/sort-labels";
import {
	groupByTrigger,
	triggerGroupKey,
	type TriggerGroup,
	type TriggerGroupEntry,
} from "@/lib/trigger-groups";

export const PROJECT_ROOT = "__project_root__";

const parentKey = (folderId: string | null) => folderId ?? PROJECT_ROOT;

/** Arranged folders first, by rank, then the others by name. */
export function compareFolders(left: ProjectFolder, right: ProjectFolder) {
	const a = left.position ?? null;
	const b = right.position ?? null;
	if (a !== b) {
		if (a === null) return 1;
		if (b === null) return -1;
		return a - b;
	}
	return compareLabels(left.name, right.name);
}

/** Unarranged conversations first, newest first, then the others by rank. */
export function compareThreads(left: ProjectThread, right: ProjectThread) {
	const a = left.position ?? null;
	const b = right.position ?? null;
	if (a !== b) {
		if (a === null) return -1;
		if (b === null) return 1;
		return a - b;
	}
	return right.createdAt.localeCompare(left.createdAt);
}

export { TRIGGER_GROUP_PAGE_SIZE } from "@/lib/trigger-groups";

export interface ProjectTriggerGroup extends TriggerGroup<ProjectThread> {
	/** Unset when the trigger is placed elsewhere than its conversations. */
	trigger: ProjectTrigger | null;
}

export type ProjectThreadEntry = TriggerGroupEntry<
	ProjectThread,
	ProjectTriggerGroup
>;

export const isListedTrigger = (trigger: ProjectTrigger) =>
	trigger.archivedAt === null;

/** Every trigger placed in this folder is a group. Those with no conversation
 * here come after the conversations, when `showEmpty` keeps them. */
export function groupTriggerThreads(
	threads: ProjectThread[],
	scope: string,
	triggers: ProjectTrigger[],
	showEmpty: (trigger: ProjectTrigger) => boolean = isListedTrigger,
): ProjectThreadEntry[] {
	const pending = new Map(triggers.map((trigger) => [trigger.id, trigger]));
	const entries: ProjectThreadEntry[] = groupByTrigger(
		threads,
		scope,
		(thread) => thread.triggerName,
		new Set(pending.keys()),
	).map((entry) => {
		if (entry.kind === "thread") return entry;
		const trigger = pending.get(entry.group.triggerId) ?? null;
		pending.delete(entry.group.triggerId);
		return {
			kind: "trigger",
			group: { ...entry.group, name: trigger?.name ?? entry.group.name, trigger },
		};
	});
	const empty = [...pending.values()].filter(showEmpty).sort((left, right) =>
		compareLabels(left.name, right.name),
	);
	for (const trigger of empty) {
		entries.push({
			kind: "trigger",
			group: {
				key: triggerGroupKey(scope, trigger.id),
				triggerId: trigger.id,
				name: trigger.name,
				threads: [],
				trigger,
			},
		});
	}
	return entries;
}

export interface NormalizedProjectTree {
	foldersById: Map<string, ProjectFolder>;
	foldersByParent: Map<string, ProjectFolder[]>;
	threadsByFolder: Map<string, ProjectThread[]>;
	triggersByFolder: Map<string, ProjectTrigger[]>;
}

function appendToMap<T>(map: Map<string, T[]>, key: string, item: T): void {
	const existing = map.get(key);
	if (existing) existing.push(item);
	else map.set(key, [item]);
}

export function normalizeProjectTree(
	project: Pick<ProjectTree, "folders" | "threads" | "triggers">,
): NormalizedProjectTree {
	const foldersById = new Map(
		project.folders.map((folder) => [folder.id, folder]),
	);
	const foldersByParent = new Map<string, ProjectFolder[]>();
	const threadsByFolder = new Map<string, ProjectThread[]>();
	const triggersByFolder = new Map<string, ProjectTrigger[]>();

	for (const folder of project.folders) {
		appendToMap(foldersByParent, parentKey(folder.parentId), folder);
	}
	for (const thread of project.threads) {
		appendToMap(threadsByFolder, parentKey(thread.folderId), thread);
	}
	for (const trigger of project.triggers) {
		appendToMap(triggersByFolder, parentKey(trigger.folderId), trigger);
	}
	for (const folders of foldersByParent.values()) folders.sort(compareFolders);
	for (const threads of threadsByFolder.values()) threads.sort(compareThreads);
	for (const triggers of triggersByFolder.values()) {
		triggers.sort((left, right) => compareLabels(left.name, right.name));
	}

	return {
		foldersById,
		foldersByParent,
		threadsByFolder,
		triggersByFolder,
	};
}

export function getProjectFolderAncestors(
	folderId: string | null,
	foldersById: Map<string, ProjectFolder>,
): ProjectFolder[] {
	const result: ProjectFolder[] = [];
	const seen = new Set<string>();
	let currentId = folderId;
	while (currentId && !seen.has(currentId)) {
		seen.add(currentId);
		const folder = foldersById.get(currentId);
		if (!folder) break;
		result.unshift(folder);
		currentId = folder.parentId;
	}
	return result;
}

/** The items placed in a folder or anywhere below it. */
export function itemsUnderFolder<T extends { folderId: string | null }>(
	folderId: string,
	folders: ProjectFolder[],
	items: T[],
): T[] {
	const inside = new Set([folderId]);
	// A set visits what is added while it is being walked.
	for (const id of inside) {
		for (const folder of folders) {
			if (folder.parentId === id) inside.add(folder.id);
		}
	}
	return items.filter(
		(item) => item.folderId !== null && inside.has(item.folderId),
	);
}

export interface ProjectFolderContentCount {
	folders: number;
	threads: number;
	triggers: number;
}

/** Everything under a folder, recursively; the folder itself is not counted. */
export function countProjectFolderContent(
	folderId: string,
	tree: NormalizedProjectTree,
): ProjectFolderContentCount {
	const count: ProjectFolderContentCount = {
		folders: 0,
		threads: 0,
		triggers: 0,
	};
	const seen = new Set<string>();
	const pending = [folderId];
	while (pending.length > 0) {
		const currentId = pending.pop();
		if (currentId === undefined || seen.has(currentId)) continue;
		seen.add(currentId);
		count.threads += tree.threadsByFolder.get(currentId)?.length ?? 0;
		count.triggers += tree.triggersByFolder.get(currentId)?.length ?? 0;
		for (const child of tree.foldersByParent.get(currentId) ?? []) {
			count.folders += 1;
			pending.push(child.id);
		}
	}
	return count;
}

export function getProjectFolderPath(
	folder: ProjectFolder,
	folders: ProjectFolder[],
): string {
	const byId = new Map(folders.map((candidate) => [candidate.id, candidate]));
	return getProjectFolderAncestors(folder.id, byId)
		.map((candidate) => candidate.name)
		.join(" / ");
}
