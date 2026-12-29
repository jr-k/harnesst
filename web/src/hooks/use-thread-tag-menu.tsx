"use client";

import { CircleSlash2, Plus, Settings2, Tag, Tags, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { TagMenuIcon } from "@/components/threads/thread-tag";
import type { DropdownItem } from "@/components/ui/dropdown-menu";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	TAG_FILTER_ALL,
	TAG_FILTER_ANY,
	TAG_FILTER_NONE,
	type ThreadTagFilter,
} from "@/lib/thread-tags";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";

type Taggable = { id: string; tagId?: string | null };

/** The choices of a tag menu for conversations the viewer owns. `onTagged`
 * is for lists that keep their own copy of the conversations. */
export function useThreadTagItems(
	onTagged?: (threadIds: string[], tagId: string | null) => void,
): (threads: Taggable[]) => DropdownItem[] {
	const t = useTranslations("layout.threadTags");
	const tags = useThreadTagsStore((state) => state.tags);
	const setDialog = useThreadTagsStore((state) => state.setDialog);
	const setThreadTag = useThreadsStore((state) => state.setThreadTag);

	const apply = async (threads: Taggable[], tagId: string | null) => {
		const results = await Promise.allSettled(
			threads.map((thread) => setThreadTag(thread.id, tagId)),
		);
		const failure = results.find((result) => result.status === "rejected");
		if (failure) toast.error(getApiErrorMessage(failure.reason, t("applyError")));
		const changed = threads.filter((_, index) => results[index].status === "fulfilled");
		if (changed.length > 0) onTagged?.(changed.map((thread) => thread.id), tagId);
	};

	return (threads) => {
		const known = threads.map(
			(thread) => tags.find((tag) => tag.id === thread.tagId)?.id ?? null,
		);
		const shared = known.every((id) => id === known[0]) ? known[0] : undefined;
		return [
			...tags.map((tag) => ({
				label: tag.name,
				icon: <TagMenuIcon color={tag.color} />,
				active: shared === tag.id,
				onClick: () => {
					// Picking the current tag again takes it off.
					void apply(threads, shared === tag.id ? null : tag.id);
				},
			})),
			...(known.some((id) => id !== null)
				? [
						{
							label: t("remove"),
							icon: <CircleSlash2 />,
							onClick: () => {
								void apply(threads, null);
							},
						},
					]
				: []),
			...(tags.length > 0 ? [{ separator: true as const }] : []),
			{
				label: t("new"),
				icon: <Plus />,
				onClick: () => {
					setDialog({
						mode: "create",
						onCreated: (tag) => {
							void apply(threads, tag.id);
						},
					});
				},
			},
			...(tags.length > 0
				? [
						{
							label: t("manage"),
							icon: <Settings2 />,
							onClick: () => {
								setDialog({ mode: "manage" });
							},
						},
					]
				: []),
		];
	};
}

/** The same choices as one submenu entry, to sit next to "Rename". */
export function useThreadTagMenuItem(
	onTagged?: (threadIds: string[], tagId: string | null) => void,
): (threads: Taggable[], label?: string) => DropdownItem {
	const t = useTranslations("layout.threadTags");
	const itemsFor = useThreadTagItems(onTagged);
	return (threads, label) => ({
		label: label ?? t("tag"),
		icon: <Tag />,
		submenu: itemsFor(threads),
	});
}

export interface TagFilterOption {
	value: ThreadTagFilter;
	label: string;
	icon: LucideIcon;
	/** Shown as a dot instead of the icon. */
	color?: string;
}

export function useTagFilterOptions(): [TagFilterOption, ...TagFilterOption[]] {
	const t = useTranslations("layout.threadTags");
	const tags = useThreadTagsStore((state) => state.tags);
	return [
		{ value: TAG_FILTER_ALL, label: t("filter.all"), icon: Tag },
		{ value: TAG_FILTER_ANY, label: t("filter.any"), icon: Tags },
		{ value: TAG_FILTER_NONE, label: t("filter.none"), icon: CircleSlash2 },
		...tags.map((tag) => ({
			value: tag.id,
			label: tag.name,
			icon: Tag,
			color: tag.color,
		})),
	];
}
