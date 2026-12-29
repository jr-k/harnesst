"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";

import { TagDot, TagMenuIcon } from "@/components/threads/thread-tag";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useTagFilterOptions } from "@/hooks/use-thread-tag-menu";
import { TAG_FILTER_ALL, type ThreadTagFilter } from "@/lib/thread-tags";
import { cn } from "@/lib/utils";
import { useThreadTagsStore } from "@/stores/thread-tags-store";

/** Filters a list of conversations by tag. Hidden until the user has one. */
export function ThreadTagFilterButton({
	value,
	onChange,
	compact = false,
	className,
}: {
	/** Resolved with `resolveTagFilter`. */
	value: ThreadTagFilter;
	onChange: (value: ThreadTagFilter) => void;
	compact?: boolean;
	className?: string;
}) {
	const t = useTranslations("layout.threadTags");
	const hasTags = useThreadTagsStore((state) => state.tags.length > 0);
	const options = useTagFilterOptions();
	if (!hasTags) return null;
	const current = options.find((option) => option.value === value) ?? options[0];
	const active = current.value !== TAG_FILTER_ALL;
	const label = `${t("filter.name")}: ${current.label}`;
	return (
		<DropdownMenu
			trigger={
				<button
					type="button"
					title={label}
					aria-label={label}
					className={cn(
						"flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-input bg-card font-medium shadow-raised transition-colors hover:border-border-hover hover:text-foreground data-[state=open]:border-border-hover dark:border-white/10 dark:bg-white/[0.05]",
						compact ? "h-6 px-1.5 text-[11px]" : "h-8 px-2.5 text-[12.5px]",
						active ? "text-foreground" : "text-subtle dark:text-panel-body",
						className,
					)}
				>
					{current.color ? (
						<TagDot color={current.color} />
					) : (
						<current.icon className={compact ? "size-3" : "size-3.5"} />
					)}
					<span className="max-w-[120px] truncate">
						{active ? current.label : t("filter.name")}
					</span>
					<ChevronDown className="size-3 text-meta" />
				</button>
			}
			items={options.map((option) => ({
				label: option.label,
				icon: option.color ? <TagMenuIcon color={option.color} /> : <option.icon />,
				active: option.value === current.value,
				onClick: () => {
					onChange(option.value);
				},
			}))}
		/>
	);
}
