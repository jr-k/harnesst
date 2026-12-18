"use client";

import type { ReactNode } from "react";
import { LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Wraps a control an admin turned off for this user. The control should be
 * disabled: the wrapper takes the hover and focus a disabled element drops. */
export function AdminLockedTooltip({
	feature,
	locked = true,
	side = "top",
	className,
	children,
}: {
	/** What the user lacks, e.g. "API keys". */
	feature: string;
	locked?: boolean;
	side?: "top" | "bottom" | "left" | "right";
	className?: string;
	children: ReactNode;
}) {
	const t = useTranslations("ui.adminLocked");
	if (!locked) return children;
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span
					tabIndex={0}
					aria-label={`${t("title")}. ${t("description", { feature })}`}
					className={cn(
						"inline-flex cursor-not-allowed rounded-[7px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
						className,
					)}
				>
					{children}
				</span>
			</TooltipTrigger>
			<TooltipContent
				side={side}
				sideOffset={8}
				className="max-w-[248px] rounded-[10px] px-3 py-2.5 text-left"
			>
				<p className="flex items-start gap-1.5 text-[12.5px] font-semibold">
					<LockKeyhole className="mt-0.5 size-3.5 shrink-0 opacity-80" aria-hidden />
					<span>{t("title")}</span>
				</p>
				<p className="mt-1 text-[11.5px] font-normal leading-4 opacity-75">
					{t("description", { feature })}
				</p>
			</TooltipContent>
		</Tooltip>
	);
}
