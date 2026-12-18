"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Code } from "lucide-react";
import { useTranslations } from "next-intl";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type SidebarMode = "threads" | "projects" | "code";

/** Conversations and projects share the pill, each sized by its label so
 *  "Conversations" and its unread count are not cut to half the width; code
 *  sits beside it as a round button, lined up under the new conversation one. */
export function SidebarModeToggle({
	value,
	onChange,
	unreadCount,
}: {
	value: SidebarMode;
	onChange: (mode: SidebarMode) => void;
	unreadCount: number;
}) {
	const t = useTranslations("layout.sidebar");
	const items = [
		{ key: "threads" as const, label: t("threads"), count: unreadCount },
		{ key: "projects" as const, label: t("projects"), count: 0 },
	];
	const codeActive = value === "code";
	const track = useRef<HTMLDivElement>(null);
	const segments = useRef(new Map<SidebarMode, HTMLButtonElement>());
	const [indicator, setIndicator] = useState<{ left: number; width: number }>();

	useLayoutEffect(() => {
		const measure = () => {
			const active = segments.current.get(value === "projects" ? "projects" : "threads");
			if (!active) return;
			setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
		};
		measure();
		const observer = new ResizeObserver(measure);
		if (track.current) observer.observe(track.current);
		for (const segment of segments.current.values()) observer.observe(segment);
		return () => {
			observer.disconnect();
		};
	}, [value, unreadCount]);

	return (
		<div role="radiogroup" aria-label={t("viewLabel")} className="flex items-center gap-2">
			<div
				ref={track}
				className="relative flex h-9 min-w-0 flex-1 rounded-full bg-black/[0.045] p-0.5 dark:bg-white/[0.06]"
			>
				{indicator && (
					<span
						aria-hidden
						className={cn(
							"pointer-events-none absolute inset-y-0.5 rounded-full bg-card shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-[left,width,opacity] duration-200 ease-out dark:bg-white/[0.12] dark:shadow-none",
							codeActive && "opacity-0",
						)}
						style={{ left: indicator.left, width: indicator.width }}
					/>
				)}
				{items.map((item) => (
					<button
						key={item.key}
						ref={(node) => {
							if (node) segments.current.set(item.key, node);
							else segments.current.delete(item.key);
						}}
						type="button"
						role="radio"
						aria-checked={value === item.key}
						onClick={() => {
							onChange(item.key);
						}}
						title={item.label}
						className={cn(
							"relative flex min-w-0 flex-auto cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
							value === item.key
								? "text-sidebar-foreground"
								: "text-sidebar-muted hover:text-sidebar-foreground",
						)}
					>
						<span className="min-w-0 truncate">{item.label}</span>
						{item.count > 0 && (
							<span
								title={t("unreadCount", { count: item.count })}
								className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-sidebar-accent px-1 text-[10.5px] font-semibold tabular-nums text-sidebar-foreground"
							>
								{item.count}
							</span>
						)}
					</button>
				))}
			</div>
			<Tooltip>
				<TooltipTrigger asChild>
					<button
						type="button"
						role="radio"
						aria-checked={codeActive}
						aria-label={t("code")}
						onClick={() => {
							onChange("code");
						}}
						className="flex size-9 shrink-0 cursor-pointer rounded-full bg-black/[0.045] p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring dark:bg-white/[0.06]"
					>
						<span
							className={cn(
								"flex size-full items-center justify-center rounded-full transition-[background-color,color,box-shadow] duration-200",
								codeActive
									? "bg-card text-sidebar-foreground shadow-[0_1px_3px_rgba(0,0,0,0.1)] dark:bg-white/[0.12] dark:shadow-none"
									: "text-sidebar-muted hover:text-sidebar-foreground",
							)}
						>
							<Code className="size-4" strokeWidth={2.25} />
						</span>
					</button>
				</TooltipTrigger>
				<TooltipContent side="bottom" sideOffset={6}>
					{t("code")}
				</TooltipContent>
			</Tooltip>
		</div>
	);
}
