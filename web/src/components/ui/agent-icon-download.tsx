"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	type AgentIconFormat,
	type AgentIconSource,
	downloadAgentIcon,
} from "@/lib/agent-icon";
import { cn } from "@/lib/utils";

/** Saves the agent's avatar as an icon file, generated on the spot. */
export function AgentIconDownload({
	agent,
	format = "png",
	label,
	className,
}: {
	agent: AgentIconSource;
	format?: AgentIconFormat;
	label?: string;
	className?: string;
}) {
	const t = useTranslations("ui.agentIcon");
	const [busy, setBusy] = useState(false);
	return (
		<button
			type="button"
			disabled={busy}
			onClick={() => {
				setBusy(true);
				void downloadAgentIcon(agent, format)
					.catch(() => {
						toast.error(t("failed"));
					})
					.finally(() => {
						setBusy(false);
					});
			}}
			className={cn(
				"inline-flex cursor-pointer items-center gap-1.5 disabled:cursor-default disabled:opacity-60",
				className,
			)}
		>
			{busy ? (
				<Loader2 className="size-3.5 animate-spin" />
			) : (
				<Download className="size-3.5" />
			)}
			{label ?? (format === "jpeg" ? t("downloadJpg") : t("downloadPng"))}
		</button>
	);
}

/** The agent's avatar beside a one-click download of its icon file. */
export function AgentIconDownloadTile({
	agent,
	format = "png",
}: {
	agent: AgentIconSource;
	format?: AgentIconFormat;
}) {
	const t = useTranslations("ui.agentIcon");
	return (
		<div className="flex items-center gap-3 rounded-[10px] border border-border bg-background p-3 dark:border-white/10">
			<AgentAvatar
				agentId={agent.id}
				name={agent.name}
				emoji={agent.emoji}
				color={agent.color}
				imageRevision={agent.imageRevision}
				size="lg"
			/>
			<div className="min-w-0 flex-1">
				<p className="truncate text-[12.5px] font-semibold text-foreground">
					{t("title", { name: agent.name || t("fallbackName") })}
				</p>
				<p className="text-[11px] text-meta">
					{t("size", { format: format === "jpeg" ? "JPG" : "PNG" })}
				</p>
			</div>
			<AgentIconDownload
				agent={agent}
				format={format}
				className="h-8 shrink-0 rounded-[7px] bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
			/>
		</div>
	);
}
