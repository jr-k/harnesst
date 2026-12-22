"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useProjectsStore } from "@/stores/projects-store";
import { useThreadsStore } from "@/stores/threads-store";

/**
 * Archives or unarchives conversations, then offers to undo. `onChanged`
 * gets the ids that changed and their new state, after the change and again
 * after an undo. Resolves with the ids that changed.
 */
export function useArchiveThreads() {
	const t = useTranslations("layout.thread");
	const setThreadArchived = useThreadsStore((state) => state.setThreadArchived);
	const refreshThreads = useThreadsStore((state) => state.refreshThreads);
	const refreshTree = useProjectsStore((state) => state.refreshTree);

	const apply = async (
		threadIds: string[],
		archived: boolean,
		onChanged?: (threadIds: string[], archived: boolean) => void,
	): Promise<string[]> => {
		const results = await Promise.allSettled(
			threadIds.map((threadId) => setThreadArchived(threadId, archived)),
		);
		const changed = threadIds.filter(
			(_, index) => results.at(index)?.status === "fulfilled",
		);
		const failed = threadIds.length - changed.length;
		if (failed > 0) {
			toast.error(
				t(archived ? "archiveError" : "unarchiveError", {
					failed,
					total: threadIds.length,
				}),
			);
		}
		if (changed.length > 0) {
			if (!archived) void refreshThreads();
			void refreshTree();
			onChanged?.(changed, archived);
		}
		return changed;
	};

	return async (
		threadIds: string[],
		archived: boolean,
		onChanged?: (threadIds: string[], archived: boolean) => void,
	): Promise<string[]> => {
		const changed = await apply(threadIds, archived, onChanged);
		if (changed.length > 0) {
			toast.success(
				t(archived ? "archivedToast" : "unarchivedToast", {
					count: changed.length,
				}),
				{
					action: {
						label: t("undo"),
						onClick: () => {
							void apply(changed, !archived, onChanged);
						},
					},
				},
			);
		}
		return changed;
	};
}
