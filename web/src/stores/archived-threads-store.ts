import { create } from "zustand";

export const SHOW_ARCHIVED_THREADS_KEY = "harnesst:show-archived-threads";

interface ArchivedThreadsState {
	/** The sidebar lists archived conversations among the others. */
	showArchived: boolean;
	setShowArchived: (showArchived: boolean) => void;
}

function readShowArchived(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return window.localStorage.getItem(SHOW_ARCHIVED_THREADS_KEY) === "true";
	} catch {
		// Storage can be blocked by the browser: archived stay hidden.
		return false;
	}
}

/** Read when the store is created, so the first load of the conversations
 * and projects already follows the saved choice. */
export const useArchivedThreadsStore = create<ArchivedThreadsState>((set) => ({
	showArchived: readShowArchived(),
	setShowArchived: (showArchived) => {
		set({ showArchived });
	},
}));
