import { create } from "zustand";

import * as threadTagsApi from "@/lib/api/resources/thread-tags";
import { TAG_FILTER_ALL, type ThreadTagFilter } from "@/lib/thread-tags";
import {
	getWorkspaceGeneration,
	isCurrentWorkspaceGeneration,
} from "@/lib/workspace-generation";
import type { ThreadTag } from "@/types/threads";

export const THREAD_TAG_FILTER_KEY = "harnesst:recent-threads-tag-filter";

export type ThreadTagsDialogState =
	/** `onCreated` tags the conversations the dialog was opened from. */
	| { mode: "create"; onCreated?: (tag: ThreadTag) => void }
	| { mode: "manage" };

interface ThreadTagsState {
	/** The user's own tags, by name. */
	tags: ThreadTag[];
	dialog: ThreadTagsDialogState | null;
	/** The sidebar's filter as saved: read it through `resolveTagFilter`. */
	sidebarFilter: ThreadTagFilter;
	fetchTags: () => Promise<void>;
	createTag: (payload: threadTagsApi.ThreadTagWrite) => Promise<ThreadTag>;
	updateTag: (
		tagId: string,
		payload: Partial<threadTagsApi.ThreadTagWrite>,
	) => Promise<ThreadTag>;
	deleteTag: (tagId: string) => Promise<void>;
	setDialog: (dialog: ThreadTagsDialogState | null) => void;
	setSidebarFilter: (filter: ThreadTagFilter) => void;
}

function readSidebarFilter(): ThreadTagFilter {
	if (typeof window === "undefined") return TAG_FILTER_ALL;
	try {
		return window.localStorage.getItem(THREAD_TAG_FILTER_KEY) ?? TAG_FILTER_ALL;
	} catch {
		// Storage can be blocked by the browser: nothing is filtered.
		return TAG_FILTER_ALL;
	}
}

const byName = (tags: ThreadTag[]) =>
	[...tags].sort((left, right) => left.name.localeCompare(right.name));

// A list read that started before a change must not undo it.
let revision = 0;

export const useThreadTagsStore = create<ThreadTagsState>((set) => ({
	tags: [],
	dialog: null,
	sidebarFilter: readSidebarFilter(),
	fetchTags: async () => {
		const generation = getWorkspaceGeneration();
		const started = ++revision;
		const tags = await threadTagsApi.listThreadTags();
		if (!isCurrentWorkspaceGeneration(generation) || started !== revision) return;
		set({ tags: byName(tags) });
	},
	createTag: async (payload) => {
		const generation = getWorkspaceGeneration();
		const tag = await threadTagsApi.createThreadTag(payload);
		if (isCurrentWorkspaceGeneration(generation)) {
			revision++;
			set((state) => ({
				tags: byName([...state.tags.filter((item) => item.id !== tag.id), tag]),
			}));
		}
		return tag;
	},
	updateTag: async (tagId, payload) => {
		const generation = getWorkspaceGeneration();
		const tag = await threadTagsApi.updateThreadTagDefinition(tagId, payload);
		if (isCurrentWorkspaceGeneration(generation)) {
			revision++;
			set((state) => ({
				tags: byName(state.tags.map((item) => (item.id === tagId ? tag : item))),
			}));
		}
		return tag;
	},
	deleteTag: async (tagId) => {
		const generation = getWorkspaceGeneration();
		await threadTagsApi.deleteThreadTag(tagId);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		revision++;
		set((state) => ({ tags: state.tags.filter((item) => item.id !== tagId) }));
	},
	setDialog: (dialog) => {
		set({ dialog });
	},
	setSidebarFilter: (sidebarFilter) => {
		set({ sidebarFilter });
	},
}));
