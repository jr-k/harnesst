"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { useThreadTagsStore } from "@/stores/thread-tags-store";

export function TagDot({ color, className }: { color: string; className?: string }) {
	return (
		<span
			aria-hidden
			className={cn(
				"size-2 shrink-0 rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/20",
				className,
			)}
			style={{ backgroundColor: color }}
		/>
	);
}

/** The dot in the 15px box menus give their icons. */
export function TagMenuIcon({ color }: { color: string }) {
	return (
		<span className="flex size-[15px] items-center justify-center">
			<TagDot color={color} className="size-2.5" />
		</span>
	);
}

/** A conversation's tag: its dot and, unless `dotOnly`, its name in small.
 * Renders nothing without a tag, or for a tag that is not the viewer's. */
export function ThreadTagBadge({
	tagId,
	dotOnly = false,
	className,
}: {
	tagId: string | null | undefined;
	dotOnly?: boolean;
	className?: string;
}) {
	const t = useTranslations("layout.threadTags");
	const tag = useThreadTagsStore((state) =>
		tagId ? state.tags.find((item) => item.id === tagId) : undefined,
	);
	if (!tag) return null;
	const label = t("tagged", { name: tag.name });
	if (dotOnly) {
		return (
			<span role="img" aria-label={label} title={tag.name} className={cn("flex shrink-0", className)}>
				<TagDot color={tag.color} />
			</span>
		);
	}
	return (
		<span
			title={label}
			className={cn(
				"inline-flex min-w-0 max-w-[140px] shrink-0 items-center gap-1 text-[10.5px] leading-4 font-medium text-meta dark:text-panel-dim",
				className,
			)}
		>
			<TagDot color={tag.color} />
			<span className="truncate">{tag.name}</span>
		</span>
	);
}
