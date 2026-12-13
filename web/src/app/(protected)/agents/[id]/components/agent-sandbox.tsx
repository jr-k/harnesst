"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { humanizeToolName } from "@/components/ai-elements/chain-of-thought";
import { SandboxIcon } from "@/components/sandbox-icon";
import { Switch } from "@/components/ui/switch";
import { SANDBOX_PROVIDER_LABELS } from "@/lib/sandbox-providers";
import type { Sandbox } from "@/types/sandboxes";

// The filesystem tools deepagents gives a sandboxed agent. The sandbox
// itself is opened by the runtime before every run — there is no tool for it.
const SANDBOX_TOOLS = [
	"execute",
	"ls",
	"read_file",
	"write_file",
	"edit_file",
	"glob",
	"grep",
] as const;

interface AgentSandboxProps {
	sandbox: Sandbox;
	enabledByDefault: boolean;
	readOnly?: boolean;
	canToggleDefault?: boolean;
	mode?: "agent" | "trigger";
	/** The agent is in Lazy mode, which enables every sandbox: shown on and locked. */
	defaultsOverridden?: boolean;
	onDefaultEnabledChange?: (enabled: boolean) => void;
	/** Draft update: detach this sandbox from the agent. */
	onRemove?: () => void;
}

export default function AgentSandbox({
	sandbox,
	enabledByDefault,
	readOnly,
	canToggleDefault,
	mode = "agent",
	defaultsOverridden = false,
	onDefaultEnabledChange,
	onRemove,
}: AgentSandboxProps) {
	// Matches the MCP server cards: collapsed on page open.
	const [isExpanded, setIsExpanded] = useState(false);
	const t = useTranslations("agents.sandbox");
	const tShared = useTranslations("agents.common");

	return (
		<div
			className={`overflow-hidden rounded-[10px] border border-border bg-card transition-opacity ${
				mode === "trigger" && !enabledByDefault ? "opacity-50" : ""
			}`}
		>
			<button
				type="button"
				onClick={() => {
					setIsExpanded(!isExpanded);
				}}
				aria-label={isExpanded ? tShared("collapse") : tShared("expand")}
				aria-expanded={isExpanded}
				className="flex w-full cursor-pointer items-center gap-2.5 bg-card px-4 py-3 text-left"
			>
				<span className="flex size-[26px] shrink-0 items-center justify-center rounded-[6px] border border-border bg-card">
					<SandboxIcon
						sandboxId={sandbox.id}
						imageRevision={sandbox.imageRevision}
						provider={sandbox.provider}
						size={14}
					/>
				</span>
				<span className="truncate text-[13.5px] font-semibold text-foreground">
					{sandbox.name}
				</span>
				<span className="shrink-0 rounded-[4px] bg-hover px-2 py-0.5 text-[9.5px] font-semibold text-subtle dark:bg-white/10 dark:text-panel-dim">
					{SANDBOX_PROVIDER_LABELS[sandbox.provider]}
				</span>
				<ChevronRight
					aria-hidden="true"
					className={`ml-auto mr-1 size-4 text-meta transition-all dark:text-panel-dim ${
						isExpanded ? "rotate-90" : ""
					}`}
				/>
			</button>

			{isExpanded && (
				<div className="border-t border-hover dark:border-white/5">
					<div className="flex items-center gap-3 border-b border-hover bg-hover px-4 py-3 dark:border-white/5 dark:bg-white/5">
						<div className="min-w-0 flex-1">
							<p className="text-[12.5px] font-semibold text-foreground">
								{mode === "trigger" ? tShared("thisTrigger") : tShared("newConversations")}
							</p>
							<p className="mt-0.5 text-[11.5px] text-muted-foreground">
								{mode === "trigger"
									? t("allowDuringRuns")
									: defaultsOverridden
										? tShared("lazyEnablesIt")
										: t("enableByDefault")}
							</p>
						</div>
						<Switch
							checked={defaultsOverridden || enabledByDefault}
							disabled={
								defaultsOverridden ||
								canToggleDefault === false ||
								(readOnly && !canToggleDefault)
							}
							onCheckedChange={(checked) => {
								onDefaultEnabledChange?.(checked);
							}}
							aria-label={
								mode === "trigger"
									? tShared("allowForTrigger", { name: sandbox.name })
									: tShared("enableByDefaultAria", { name: sandbox.name })
							}
						/>
					</div>
					<div className="max-h-80 overflow-y-auto [scrollbar-width:thin]">
						{SANDBOX_TOOLS.map((tool) => (
							<div
								key={tool}
								className="border-b border-hover px-4 py-2.5 last:border-b-0 dark:border-white/5"
							>
								<span className="block truncate text-[13.5px] font-semibold text-foreground">
									{humanizeToolName(tool)}
								</span>
								<span className="mt-px block text-xs text-muted-foreground">
									{t(`tools.${tool}`)}
								</span>
							</div>
						))}
					</div>
					{!readOnly && (
						<div className="flex justify-center border-t border-hover px-4 py-2 dark:border-white/5">
							<button
								className="cursor-pointer rounded-[7px] px-3 py-1.5 text-[12.5px] font-semibold text-[#B04A3A] transition-colors hover:bg-[#FBEFED] dark:hover:bg-[#B04A3A]/10"
								onClick={() => {
									onRemove?.();
								}}
							>
								{t("disable", { name: sandbox.name })}
							</button>
						</div>
					)}
				</div>
			)}
		</div>
	);
}
