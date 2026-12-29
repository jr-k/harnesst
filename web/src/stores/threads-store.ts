import { create } from "zustand";
import { Thread } from "@/types/threads";
import { RunTerminalStatus } from "@/types/runs";
import { toApiError } from "@/lib/api/errors";
import * as threadTagsApi from "@/lib/api/resources/thread-tags";
import * as threadsApi from "@/lib/api/resources/threads";
import { useArchivedThreadsStore } from "@/stores/archived-threads-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useThreadTabsStore } from "@/stores/thread-tabs-store";
import { useTriggerRunsStore } from "@/stores/trigger-runs-store";
import { getWorkspaceGeneration, isCurrentWorkspaceGeneration } from "@/lib/workspace-generation";

const PAGE_SIZE = 30;

interface ThreadsState {
	threads: Thread[];
	/** Threads open in a tab but outside the loaded pages, kept apart so
	 * they don't shift the sidebar's pagination offsets. */
	tabThreads: Thread[];
	/** Threads open in a tab that no longer exist (deleted elsewhere). */
	goneThreadIds: string[];
	/** Server-side total for the current user; drives hasMoreThreads. */
	total: number;
	/** The first page has loaded at least once in this workspace. */
	isInitialized: boolean;
	isLoadingMore: boolean;
	/** Fetch the first page, replacing the current list. */
	fetchThreads: () => Promise<void>;
	refreshThreads: () => Promise<void>;
	/** Refresh and reorder the sidebar's first page by latest activity. */
	pollRecentThreads: () => Promise<void>;
	/** Append the next page (deduped by id — new threads shift offsets). */
	loadMoreThreads: () => Promise<void>;
	/** Load the open tabs' threads that the loaded pages don't include. */
	refreshTabThreads: () => Promise<void>;
	markThreadGone: (threadId: string) => void;
	addThread: (thread: Thread) => void;
	removeThread: (threadId: string) => void;
	removeThreadsForAgent: (agentId: string) => string[];
	renameThread: (threadId: string, firstMessageContent: string) => void;
	setThreadPlacement: (
		threadId: string,
		projectId: string | null,
		folderId: string | null,
	) => Promise<Thread>;
	setThreadCompleted: (threadId: string, completed: boolean) => Promise<Thread>;
	/** Archiving drops the thread from the loaded pages, unless the sidebar
	 * shows archived threads. An unarchived thread returns with the next
	 * `refreshThreads`, which the caller runs once for a whole batch. */
	setThreadArchived: (threadId: string, archived: boolean) => Promise<Thread>;
	setThreadReadState: (threadId: string, isUnread: boolean) => Promise<void>;
	/** Shown at once everywhere the conversation is listed, rolled back on
	 * failure. */
	setThreadTag: (threadId: string, tagId: string | null) => Promise<void>;
	markAgentArchived: (agentId: string) => void;
	markAgentRestored: (agentId: string, agentName: string) => void;
	/** Stamp a run outcome observed by the active-runs poll (sidebar badge). */
	setLastRunStatus: (threadId: string, status: RunTerminalStatus) => void;
}

// Workspace events arrive in bursts. Concurrent first-page reads can resolve
// out of order, so a response that predates a change would overwrite the one
// that follows it: run them one after another instead.
let firstPageLoad: Promise<void> = Promise.resolve();
const loadFirstPageAfterPrevious = (load: () => Promise<void>) => {
	firstPageLoad = firstPageLoad.then(load, load);
	return firstPageLoad;
};

/** Which threads the loaded pages hold, as the sidebar's toggle asks. */
const archivedParam = () =>
	useArchivedThreadsStore.getState().showArchived ? "all" : "unarchived";

type ThreadLists = Pick<ThreadsState, "threads" | "tabThreads">;

/** Apply `update` to a thread wherever the store holds it. */
function patchThread(
	state: ThreadLists,
	threadId: string,
	update: (thread: Thread) => Thread,
): ThreadLists {
	const apply = (thread: Thread) => (thread.id === threadId ? update(thread) : thread);
	return {
		threads: state.threads.map(apply),
		tabThreads: state.tabThreads.map(apply),
	};
}

export const useThreadsStore = create<ThreadsState>((set, get) => ({
	threads: [],
	tabThreads: [],
	goneThreadIds: [],
	total: 0,
	isInitialized: false,
	isLoadingMore: false,
	fetchThreads: async () => {
		await get().refreshThreads();
	},
	refreshTabThreads: async () => {
		const generation = getWorkspaceGeneration();
		const loaded = new Set(get().threads.map((thread) => thread.id));
		const missing = useThreadTabsStore
			.getState()
			.tabs.map((tab) => tab.threadId)
			.filter((threadId) => !loaded.has(threadId));
		if (missing.length === 0) {
			if (get().tabThreads.length > 0) set({ tabThreads: [] });
			return;
		}
		let tabThreads: Thread[];
		try {
			tabThreads = await threadsApi.listThreadsByIds(missing);
		} catch (error) {
			console.error("Error fetching the open tabs' threads:", error);
			return;
		}
		if (!isCurrentWorkspaceGeneration(generation)) return;
		set({ tabThreads });
		// Not among the user's own threads: someone else's conversation the
		// user may read, or one deleted since. Only a 404 says which.
		const found = new Set(tabThreads.map((thread) => thread.id));
		const gone = new Set(get().goneThreadIds);
		const unknown = missing.filter((id) => !found.has(id) && !gone.has(id));
		const results = await Promise.allSettled(
			unknown.map((threadId) => threadsApi.readThread(threadId)),
		);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		const deleted = unknown.filter((_, index) => {
			const result = results[index];
			return (
				result.status === "rejected" &&
				toApiError(result.reason).status === 404
			);
		});
		const stillGone = get().goneThreadIds.filter((id) => !found.has(id));
		if (deleted.length > 0 || stillGone.length !== get().goneThreadIds.length) {
			set({ goneThreadIds: [...stillGone, ...deleted] });
		}
	},
	markThreadGone: (threadId) => {
		if (get().goneThreadIds.includes(threadId)) return;
		set((state) => ({ goneThreadIds: [...state.goneThreadIds, threadId] }));
	},
	refreshThreads: () =>
		loadFirstPageAfterPrevious(async () => {
			const generation = getWorkspaceGeneration();
			try {
				const page = await threadsApi.listThreads({
					limit: PAGE_SIZE,
					offset: 0,
					order: "activity",
					includeApi: true,
					archived: archivedParam(),
				});
				if (isCurrentWorkspaceGeneration(generation)) {
					set({ threads: page.items, total: page.total, isInitialized: true });
				}
			} catch (error) {
				console.error("Error fetching threads:", error);
			}
			await get().refreshTabThreads();
		}),
	pollRecentThreads: () =>
		loadFirstPageAfterPrevious(async () => {
			const generation = getWorkspaceGeneration();
			try {
				const page = await threadsApi.listThreads({
					limit: PAGE_SIZE,
					offset: 0,
					order: "activity",
					includeApi: true,
					archived: archivedParam(),
				});
				if (!isCurrentWorkspaceGeneration(generation)) return;
				set((state) => {
					const refreshedIds = new Set(page.items.map((thread) => thread.id));
					return {
						threads: [
							...page.items,
							...state.threads.filter(
								(thread) => !refreshedIds.has(thread.id),
							),
						],
						total: page.total,
						isInitialized: true,
					};
				});
			} catch (error) {
				console.error("Error polling recent threads:", error);
			}
			await get().refreshTabThreads();
		}),
	loadMoreThreads: async () => {
		const generation = getWorkspaceGeneration();
		const { threads, total, isLoadingMore } = get();
		if (isLoadingMore || threads.length >= total) return;
		set({ isLoadingMore: true });
		const archived = archivedParam();
		try {
			const page = await threadsApi.listThreads({
				limit: PAGE_SIZE,
				offset: threads.length,
				order: "activity",
				includeApi: true,
				archived,
			});
			if (!isCurrentWorkspaceGeneration(generation)) return;
			// Toggled meanwhile: the refreshed list has other offsets.
			if (archived !== archivedParam()) return;
			set((state) => {
				const seen = new Set(state.threads.map((t) => t.id));
				const fresh = page.items.filter((t) => !seen.has(t.id));
				return {
					threads: [...state.threads, ...fresh],
					total: page.total,
				};
			});
		} catch (error) {
			console.error("Error loading more threads:", error);
		} finally {
			if (isCurrentWorkspaceGeneration(generation)) {
				set({ isLoadingMore: false });
			}
		}
	},
	addThread: (thread) => {
		set((state) => ({
			threads: [thread, ...state.threads],
			total: state.total + 1,
		}));
	},
	removeThread: (threadId) => {
		// A deleted thread is also a deleted trigger firing — keep run
		// history in sync.
		useTriggerRunsStore.getState().removeRun(threadId);
		useThreadTabsStore.getState().close([threadId]);
		set((state) => {
			const threads = state.threads.filter(
				(thread) => thread.id !== threadId,
			);
			const removed = state.threads.length - threads.length;
			return {
				threads,
				tabThreads: state.tabThreads.filter((thread) => thread.id !== threadId),
				total: Math.max(0, state.total - removed),
			};
		});
	},
	removeThreadsForAgent: (agentId) => {
		const threadIds = get()
			.threads.filter((thread) => thread.agentId === agentId)
			.map((thread) => thread.id);
		for (const threadId of threadIds) {
			useTriggerRunsStore.getState().removeRun(threadId);
		}
		useThreadTabsStore.getState().closeForAgent(agentId);
		set((state) => {
			const threads = state.threads.filter((thread) => thread.agentId !== agentId);
			const removed = state.threads.length - threads.length;
			return { threads, total: Math.max(0, state.total - removed) };
		});
		return threadIds;
	},
	renameThread: (threadId, firstMessageContent) => {
		set((state) =>
			patchThread(state, threadId, (thread) => ({ ...thread, firstMessageContent })),
		);
	},
	setThreadPlacement: async (threadId, projectId, folderId) => {
		const previous = get().threads.find((thread) => thread.id === threadId);
		set((state) => ({
			threads: state.threads.map((thread) =>
				thread.id === threadId ? { ...thread, projectId, folderId } : thread,
			),
		}));
		try {
			const updated = await threadsApi.updateThreadPlacement(
				threadId,
				projectId,
				folderId,
			);
			set((state) => ({
				threads: state.threads.map((thread) =>
					thread.id === threadId ? { ...thread, ...updated } : thread,
				),
			}));
			return updated;
		} catch (error) {
			if (previous) {
				set((state) => ({
					threads: state.threads.map((thread) =>
						thread.id === threadId ? previous : thread,
					),
				}));
			}
			throw error;
		}
	},
	setThreadCompleted: async (threadId, completed) => {
		const { threads, tabThreads } = get();
		const previous = [...threads, ...tabThreads].find(
			(thread) => thread.id === threadId,
		);
		const completedAt = completed ? new Date().toISOString() : null;
		set((state) =>
			patchThread(state, threadId, (thread) => ({
				...thread,
				completedAt,
				isUnread: completed ? false : thread.isUnread,
			})),
		);
		try {
			const updated = await threadsApi.updateThreadCompletion(threadId, completed);
			set((state) =>
				patchThread(state, threadId, (thread) => ({ ...thread, ...updated })),
			);
			return updated;
		} catch (error) {
			if (previous) {
				set((state) => patchThread(state, threadId, () => previous));
			}
			throw error;
		}
	},
	setThreadArchived: async (threadId, archived) => {
		const updated = await threadsApi.updateThreadArchive(threadId, archived);
		if (!archived || useArchivedThreadsStore.getState().showArchived) {
			set((state) => patchThread(state, threadId, (thread) => ({ ...thread, ...updated })));
			return updated;
		}
		set((state) => {
			const threads = state.threads.filter((thread) => thread.id !== threadId);
			const removed = state.threads.length - threads.length;
			return {
				threads,
				tabThreads: state.tabThreads.map((thread) =>
					thread.id === threadId ? { ...thread, ...updated } : thread,
				),
				total: Math.max(0, state.total - removed),
			};
		});
		// An open tab keeps its title once the thread leaves the loaded pages.
		await get().refreshTabThreads();
		return updated;
	},
	setThreadReadState: async (threadId, isUnread) => {
		const { threads, tabThreads } = get();
		const previous = [...threads, ...tabThreads].find(
			(thread) => thread.id === threadId,
		);
		const projects = useProjectsStore.getState();
		const previousProjectThread = [
			...projects.tree.flatMap((project) => project.threads),
			...projects.archivedThreads,
		].find((thread) => thread.id === threadId);
		set((state) => patchThread(state, threadId, (thread) => ({ ...thread, isUnread })));
		projects.setThreadReadState(threadId, isUnread);
		try {
			await threadsApi.updateThreadReadState(threadId, isUnread);
		} catch (error) {
			if (previous) {
				set((state) => patchThread(state, threadId, () => previous));
			}
			if (previousProjectThread) {
				useProjectsStore
					.getState()
					.setThreadReadState(threadId, previousProjectThread.isUnread);
			}
			throw error;
		}
	},
	setThreadTag: async (threadId, tagId) => {
		const { threads, tabThreads } = get();
		const projects = useProjectsStore.getState();
		const previous =
			[
				...threads,
				...tabThreads,
				...projects.tree.flatMap((project) => project.threads),
				...projects.archivedThreads,
				...Object.values(useTriggerRunsStore.getState().runsByTrigger).flat(),
			].find((thread) => thread.id === threadId)?.tagId ?? null;
		const show = (shown: string | null) => {
			set((state) =>
				patchThread(state, threadId, (thread) => ({ ...thread, tagId: shown })),
			);
			useProjectsStore.getState().setThreadTag(threadId, shown);
			useTriggerRunsStore.getState().setRunTag(threadId, shown);
		};
		show(tagId);
		try {
			await threadTagsApi.updateThreadTag(threadId, tagId);
		} catch (error) {
			show(previous);
			throw error;
		}
	},
	markAgentArchived: (agentId) => {
		set((state) => ({
			threads: state.threads.map((thread) =>
				thread.agentId === agentId
					? { ...thread, agentArchived: true, agentName: null }
					: thread,
			),
		}));
	},
	markAgentRestored: (agentId, agentName) => {
		set((state) => ({
			threads: state.threads.map((thread) =>
				thread.agentId === agentId
					? { ...thread, agentArchived: false, agentName }
					: thread,
			),
		}));
	},
	setLastRunStatus: (threadId, status) => {
		set((state) => {
			const thread = state.threads.find((t) => t.id === threadId);
			if (!thread || thread.lastRunStatus === status) return state;
			return {
				threads: state.threads.map((t) =>
					t.id === threadId ? { ...t, lastRunStatus: status } : t,
				),
			};
		});
	},
}));
