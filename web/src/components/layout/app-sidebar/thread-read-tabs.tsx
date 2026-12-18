"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

export type ThreadReadFilter = "all" | "unread";

export function ThreadReadTabs({
	value,
	onChange,
	unreadCount,
}: {
	value: ThreadReadFilter;
	onChange: (filter: ThreadReadFilter) => void;
	unreadCount: number;
}) {
	const t = useTranslations("layout.sidebar.readTabs");
	const tabs = [
		{ key: "all" as const, label: t("all"), count: 0 },
		{ key: "unread" as const, label: t("unread"), count: unreadCount },
	];

	return (
		<div role="tablist" aria-label={t("label")} className="flex items-stretch gap-3">
			{tabs.map((tab) => (
				<button
					key={tab.key}
					type="button"
					role="tab"
					aria-selected={value === tab.key}
					onClick={() => {
						onChange(tab.key);
					}}
					className={cn(
						"relative flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
						"after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors",
						value === tab.key
							? "text-sidebar-foreground after:bg-sidebar-foreground"
							: "text-sidebar-muted-highlight after:bg-transparent hover:text-sidebar-foreground",
					)}
				>
					{tab.label}
					{tab.count > 0 && (
						<span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-sidebar-accent px-1 text-[10.5px] font-semibold tabular-nums text-sidebar-foreground">
							{tab.count}
						</span>
					)}
				</button>
			))}
		</div>
	);
}
