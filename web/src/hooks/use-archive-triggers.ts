"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useProjectsStore } from "@/stores/projects-store";
import { useTriggersStore } from "@/stores/triggers-store";

/**
 * Archives triggers, or brings them back paused, then confirms with a toast.
 * Resolves with the ids that changed.
 */
export function useArchiveTriggers() {
	const t = useTranslations("triggers");
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const refreshTree = useProjectsStore((state) => state.refreshTree);

	return async (ids: string[], archived: boolean): Promise<string[]> => {
		const results = await Promise.allSettled(
			ids.map((id) => updateTrigger(id, { archived })),
		);
		const changed = ids.filter(
			(_, index) => results[index]?.status === "fulfilled",
		);
		const failure = results.find((result) => result.status === "rejected");
		if (failure) {
			toast.error(getApiErrorMessage(failure.reason, t("errors.updateRetry")));
		}
		if (changed.length > 0) {
			toast.success(
				archived
					? t("archivedToast", { count: changed.length })
					: t("unarchivedToast", { count: changed.length }),
			);
			// The workspace event refreshes the tree too, only later.
			refreshTree().catch(() => {});
		}
		return changed;
	};
}
