"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SegmentedTab<K extends string> {
	key: K;
	label: string;
	icon?: LucideIcon;
	count?: number | string;
	alert?: string;
}

interface SegmentedTabsProps<K extends string> {
	tabs: readonly SegmentedTab<K>[];
	value: K;
	onChange: (key: K) => void;
	className?: string;
	tabClassName?: string;
	idPrefix?: string;
}

/**
 * Toolbar-style tab strip: a recessed track with the active tab raised as a
 * card. Used where tabs switch the whole window, like a project view.
 */
export function SegmentedTabs<K extends string>({
	tabs,
	value,
	onChange,
	className,
	tabClassName,
	idPrefix,
}: SegmentedTabsProps<K>) {
	return (
		<div
			role="tablist"
			className={cn(
				"inline-flex h-10 min-w-0 items-center gap-0.5 rounded-[11px] border border-input bg-hover/70 p-[3px] dark:border-white/10 dark:bg-white/[0.04]",
				className,
			)}
		>
			{tabs.map((tab) => {
				const active = tab.key === value;
				return (
					<button
						key={tab.key}
						type="button"
						role="tab"
						id={idPrefix ? `${idPrefix}-tab-${tab.key}` : undefined}
						aria-controls={
							idPrefix ? `${idPrefix}-panel-${tab.key}` : undefined
						}
						aria-selected={active}
						tabIndex={active ? 0 : -1}
						onClick={() => {
							onChange(tab.key);
						}}
						onKeyDown={(event) => {
							if (
								!["ArrowLeft", "ArrowRight", "Home", "End"].includes(
									event.key,
								)
							) {
								return;
							}
							event.preventDefault();
							const currentIndex = tabs.findIndex(
								(candidate) => candidate.key === tab.key,
							);
							const nextIndex =
								event.key === "Home"
									? 0
									: event.key === "End"
										? tabs.length - 1
										: event.key === "ArrowRight"
											? (currentIndex + 1) % tabs.length
											: (currentIndex - 1 + tabs.length) % tabs.length;
							const next = tabs[nextIndex];
							if (!next) return;
							onChange(next.key);
							const tablist = event.currentTarget.parentElement;
							const buttons =
								tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
							buttons?.item(nextIndex).focus();
						}}
						className={cn(
							"relative inline-flex h-full min-w-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[8px] px-4 text-[13px] font-medium outline-none transition-[background-color,color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring/40",
							active
								? "bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.10),0_0_0_0.5px_rgba(0,0,0,0.06)] dark:bg-white/[0.12] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
								: "text-subtle hover:bg-card/60 hover:text-foreground dark:text-panel-body dark:hover:bg-white/[0.05]",
							tabClassName,
						)}
					>
						{tab.icon && (
							<tab.icon
								aria-hidden
								className={cn(
									"size-4 shrink-0",
									active
										? "text-brand dark:text-panel-terminal"
										: "text-meta dark:text-panel-dim",
								)}
							/>
						)}
						<span className="truncate">{tab.label}</span>
						{tab.count !== undefined && (
							<span
								className={cn(
									"rounded-full px-1.5 py-px font-mono text-[10.5px] leading-4 tabular-nums",
									active
										? "bg-brand/12 text-brand dark:bg-panel-terminal/15 dark:text-panel-terminal"
										: "bg-foreground/[0.06] text-meta dark:bg-white/[0.06] dark:text-panel-dim",
								)}
							>
								{tab.count}
							</span>
						)}
						{tab.alert && (
							<span
								title={tab.alert}
								role="img"
								aria-label={tab.alert}
								className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning"
							/>
						)}
					</button>
				);
			})}
		</div>
	);
}
