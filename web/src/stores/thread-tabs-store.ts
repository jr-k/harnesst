import { create } from "zustand";
import * as usersApi from "@/lib/api/resources/users";
import {
	getWorkspaceGeneration,
	isCurrentWorkspaceGeneration,
} from "@/lib/workspace-generation";
import type { ThreadTab } from "@/types/thread-tabs";

const SAVE_DELAY_MS = 400;
const MAX_TABS = 50;

interface ThreadTabsState {
	tabs: ThreadTab[];
	/** True once the saved tabs were read; nothing is saved before that. */
	loaded: boolean;
	/** The tab shown last; a newly opened tab is inserted right after it. */
	activeThreadId: string | null;
	load: () => Promise<void>;
	/** Show a thread's tab, adding it when missing. */
	open: (tab: ThreadTab) => void;
	/** Refresh the display snapshot of tabs that are already open. */
	sync: (snapshots: ThreadTab[]) => void;
	close: (threadIds: string[]) => void;
	closeForAgent: (agentId: string) => void;
	reset: () => void;
}

let loading: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let flushPending: (() => void) | null = null;

if (typeof window !== "undefined") {
	window.addEventListener("pagehide", () => {
		flushPending?.();
	});
}

function sameSnapshot(left: ThreadTab, right: ThreadTab): boolean {
	return (
		left.agentId === right.agentId &&
		left.title === right.title &&
		left.agentName === right.agentName &&
		left.agentEmoji === right.agentEmoji &&
		left.agentColor === right.agentColor &&
		left.agentImageRevision === right.agentImageRevision
	);
}

export const useThreadTabsStore = create<ThreadTabsState>((set, get) => {
	const scheduleSave = () => {
		if (!get().loaded) return;
		if (saveTimer !== null) clearTimeout(saveTimer);
		const generation = getWorkspaceGeneration();
		const save = (keepalive: boolean) => {
			if (saveTimer !== null) clearTimeout(saveTimer);
			saveTimer = null;
			flushPending = null;
			if (!isCurrentWorkspaceGeneration(generation)) return;
			usersApi
				.saveThreadTabs(get().tabs, { keepalive })
				.catch((error: unknown) => {
					console.error("Could not save the open tabs:", error);
				});
		};
		flushPending = () => {
			save(true);
		};
		saveTimer = setTimeout(() => {
			save(false);
		}, SAVE_DELAY_MS);
	};

	return {
		tabs: [],
		loaded: false,
		activeThreadId: null,
		load: () => {
			if (get().loaded) return Promise.resolve();
			if (loading) return loading;
			const generation = getWorkspaceGeneration();
			loading = usersApi
				.getThreadTabs()
				.then((saved) => {
					if (!isCurrentWorkspaceGeneration(generation)) return;
					const savedIds = new Set(saved.map((tab) => tab.threadId));
					// Tabs opened while the read was in flight come after the saved ones.
					const openedMeanwhile = get().tabs.filter(
						(tab) => !savedIds.has(tab.threadId),
					);
					set({
						tabs: [...saved, ...openedMeanwhile].slice(-MAX_TABS),
						loaded: true,
					});
					if (openedMeanwhile.length > 0) scheduleSave();
				})
				.catch((error: unknown) => {
					console.error("Could not load the open tabs:", error);
				})
				.finally(() => {
					loading = null;
				});
			return loading;
		},
		open: (tab) => {
			const { tabs, activeThreadId } = get();
			if (tabs.some((item) => item.threadId === tab.threadId)) {
				if (activeThreadId !== tab.threadId) set({ activeThreadId: tab.threadId });
				return;
			}
			const anchor = tabs.findIndex((item) => item.threadId === activeThreadId);
			const next = [...tabs];
			next.splice(anchor < 0 ? next.length : anchor + 1, 0, tab);
			// Past the cap, the tabs furthest from the new one go first.
			while (next.length > MAX_TABS) {
				next.splice(next[0].threadId === tab.threadId ? -1 : 0, 1);
			}
			set({ tabs: next, activeThreadId: tab.threadId });
			scheduleSave();
		},
		sync: (snapshots) => {
			const byId = new Map(snapshots.map((tab) => [tab.threadId, tab]));
			let changed = false;
			const tabs = get().tabs.map((tab) => {
				const fresh = byId.get(tab.threadId);
				if (!fresh || sameSnapshot(tab, fresh)) return tab;
				changed = true;
				return fresh;
			});
			if (!changed) return;
			set({ tabs });
			scheduleSave();
		},
		close: (threadIds) => {
			const closing = new Set(threadIds);
			const { tabs, activeThreadId } = get();
			const next = tabs.filter((tab) => !closing.has(tab.threadId));
			if (next.length === tabs.length) return;
			set({
				tabs: next,
				activeThreadId:
					activeThreadId !== null && closing.has(activeThreadId)
						? null
						: activeThreadId,
			});
			scheduleSave();
		},
		closeForAgent: (agentId) => {
			get().close(
				get()
					.tabs.filter((tab) => tab.agentId === agentId)
					.map((tab) => tab.threadId),
			);
		},
		reset: () => {
			if (saveTimer !== null) clearTimeout(saveTimer);
			saveTimer = null;
			flushPending = null;
			loading = null;
			set({ tabs: [], loaded: false, activeThreadId: null });
		},
	};
});
