import type { ThreadTag } from "@/types/threads";

export const TAG_FILTER_ALL = "all";
export const TAG_FILTER_ANY = "any";
export const TAG_FILTER_NONE = "none";

/** "all", "any" (tagged), "none" (untagged), or a tag's id. */
export type ThreadTagFilter = string;

/** A saved filter may name a tag deleted since, or of another workspace. */
export function resolveTagFilter(
	filter: ThreadTagFilter | null,
	tags: ThreadTag[],
): ThreadTagFilter {
	return filter === TAG_FILTER_ANY ||
		filter === TAG_FILTER_NONE ||
		tags.some((tag) => tag.id === filter)
		? (filter ?? TAG_FILTER_ALL)
		: TAG_FILTER_ALL;
}

/** `tags` are the viewer's own: a conversation carrying someone else's tag
 * counts as untagged. `filter` must be resolved. */
export function matchesTagFilter(
	tagId: string | null | undefined,
	filter: ThreadTagFilter,
	tags: ThreadTag[],
): boolean {
	if (filter === TAG_FILTER_ALL) return true;
	const tagged = tagId != null && tags.some((tag) => tag.id === tagId);
	if (filter === TAG_FILTER_ANY) return tagged;
	if (filter === TAG_FILTER_NONE) return !tagged;
	return tagId === filter;
}

/** The server-side equivalent of `matchesTagFilter`. */
export function tagFilterParams(filter: ThreadTagFilter): {
	tagId?: string;
	tagged?: boolean;
} {
	if (filter === TAG_FILTER_ALL) return {};
	if (filter === TAG_FILTER_ANY) return { tagged: true };
	if (filter === TAG_FILTER_NONE) return { tagged: false };
	return { tagId: filter };
}
