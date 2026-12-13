"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, LockKeyhole } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
	ManageAgentsDialog,
	settleAgentOperations,
	type AgentFailure,
} from "@/components/editor/manage-agents-dialog";
import { applyScopeChanges } from "@/lib/api/resources/sharing";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { canConfigureAgent, type Agent } from "@/types/agents";
import type { Team } from "@/types/users";
import type { ResourceVisibility } from "@/types/visibility";

type FallbackVisibility = Extract<ResourceVisibility, "personal" | "workspace">;

const FALLBACKS = [
	{ value: "personal", labelKey: "fallbacks.personal", hintKey: "fallbacks.personalHint", Icon: LockKeyhole },
	{ value: "workspace", labelKey: "fallbacks.workspace", hintKey: "fallbacks.workspaceHint", Icon: Building2 },
] as const satisfies readonly {
	value: FallbackVisibility;
	labelKey: string;
	hintKey: string;
	Icon: typeof LockKeyhole;
}[];

const isInTeam = (agent: Agent, teamId: string) =>
	agent.visibility === "teams" && agent.teamIds.includes(teamId);

const names = (agents: Agent[], locale: string) =>
	new Intl.ListFormat(locale, { type: "conjunction" }).format(
		agents.map((agent) => agent.name),
	);

/** The agents the viewer can configure, to list in the picker. */
export function useConfigurableAgents(): Agent[] {
	const agents = useAgentsStore((state) => state.agents);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	useEffect(() => {
		fetchAgents().catch(() => {
			// surfaced by the store; with no agents nothing is offered
		});
	}, [fetchAgents]);
	return useMemo(
		() =>
			agents
				.filter(
					(agent) =>
						!agent.isArchived && canConfigureAgent(agent.currentUserPermission),
				)
				.sort((a, b) => a.name.localeCompare(b.name)),
		[agents],
	);
}

/**
 * Give a team the use of agents, or take it back. An agent shared with
 * teams gains or loses this one; any other agent is limited to it; an agent
 * losing its only team becomes personal or workspace-wide, as asked.
 */
export function TeamAgentsDialog({
	team,
	onOpenChange,
}: {
	team: Team | null;
	onOpenChange: (open: boolean) => void;
}) {
	const t = useTranslations("users.teamAgents");
	const locale = useLocale();
	const agents = useAgentsStore((state) => state.agents);
	const refreshAgent = useAgentsStore((state) => state.refreshAgent);
	const candidates = useConfigurableAgents();

	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [fallback, setFallback] = useState<FallbackVisibility | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [failures, setFailures] = useState<AgentFailure[]>([]);
	const [openedFor, setOpenedFor] = useState<string | null>(null);
	// Kept after closing, so the dialog does not change while it fades out.
	const [shown, setShown] = useState<Team | null>(null);
	const teamId = shown?.id ?? "";

	if (team && openedFor !== team.id) {
		setOpenedFor(team.id);
		setShown(team);
		setSelectedIds(
			candidates.filter((agent) => isInTeam(agent, team.id)).map((agent) => agent.id),
		);
		setFallback(null);
		setFailures([]);
	}
	if (!team && openedFor !== null) setOpenedFor(null);

	const candidateIds = new Set(candidates.map((agent) => agent.id));
	const lockedCount = agents.filter(
		(agent) => !agent.isArchived && isInTeam(agent, teamId) && !candidateIds.has(agent.id),
	).length;
	const toAdd = candidates.filter(
		(agent) => selectedIds.includes(agent.id) && !isInTeam(agent, teamId),
	);
	const toRemove = candidates.filter(
		(agent) => !selectedIds.includes(agent.id) && isInTeam(agent, teamId),
	);
	const narrowed = toAdd.filter((agent) => agent.visibility === "workspace");
	const orphaned = toRemove.filter((agent) => agent.teamIds.length === 1);
	const hasChanges = toAdd.length > 0 || toRemove.length > 0;

	const handleSubmit = async () => {
		if (!shown || !hasChanges || (orphaned.length > 0 && !fallback)) return;
		const team = shown;
		setIsSubmitting(true);
		setFailures([]);
		const scopeOf = (agent: Agent, adding: boolean) => {
			if (adding) {
				return agent.visibility === "teams"
					? { visibility: "teams" as const, teamIds: [...agent.teamIds, team.id] }
					: { visibility: "teams" as const, teamIds: [team.id] };
			}
			const teamIds = agent.teamIds.filter((id) => id !== team.id);
			return teamIds.length > 0
				? { visibility: "teams" as const, teamIds }
				: { visibility: fallback ?? "personal", teamIds: [] };
		};
		const operations = [
			...toAdd.map((agent) => ({ agent, adding: true })),
			...toRemove.map((agent) => ({ agent, adding: false })),
		].map(({ agent, adding }) => ({
			agentId: agent.id,
			run: () =>
				applyScopeChanges([{ kind: "agent", id: agent.id, ...scopeOf(agent, adding) }]),
		}));
		const { changed, failed } = await settleAgentOperations(operations, agents);
		await Promise.allSettled(changed.map((operation) => refreshAgent(operation.agentId)));
		setIsSubmitting(false);

		if (changed.length > 0) {
			const addedIds = new Set(toAdd.map((agent) => agent.id));
			const added = changed.filter((op) => addedIds.has(op.agentId)).length;
			const removed = changed.length - added;
			toast.success(
				added > 0 && removed > 0
					? t("toastAddedAndRemoved", { team: team.name, added, removed })
					: added > 0
						? t("toastAdded", { team: team.name, count: added })
						: t("toastRemoved", { team: team.name, count: removed }),
			);
		}
		if (failed.length === 0) {
			onOpenChange(false);
			return;
		}
		setFailures(failed);
	};

	return (
		<ManageAgentsDialog
			open={team !== null}
			onOpenChange={onOpenChange}
			title={shown ? t("title", { team: shown.name }) : t("titleFallback")}
			description={t("description")}
			candidates={candidates}
			value={selectedIds}
			onChange={(ids) => {
				setSelectedIds(ids);
				setFailures([]);
			}}
			lockedCount={lockedCount}
			failures={failures}
			isSubmitting={isSubmitting}
			canSave={hasChanges && (orphaned.length === 0 || fallback !== null)}
			onSubmit={() => {
				void handleSubmit();
			}}
		>
			{narrowed.length > 0 && (
				<div className="rounded-[10px] bg-warning/10 px-4 py-3 text-[12.5px] text-foreground">
					{t("narrowed", {
						names: names(narrowed, locale),
						count: narrowed.length,
						team: shown?.name ?? "",
					})}
				</div>
			)}
			{orphaned.length > 0 && (
				<div>
					<p className="mb-2 text-[12.5px] text-foreground">
						{t("orphaned", { names: names(orphaned, locale), count: orphaned.length })}
					</p>
					<div className="grid grid-cols-2 gap-2">
						{FALLBACKS.map(({ value, labelKey, hintKey, Icon }) => (
							<button
								key={value}
								type="button"
								aria-pressed={fallback === value}
								disabled={isSubmitting}
								onClick={() => {
									setFallback(value);
								}}
								className={cn(
									"flex cursor-pointer items-center gap-2.5 rounded-[8px] border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-default",
									fallback === value
										? "border-brand bg-brand/5"
										: "border-input bg-card hover:border-border-hover",
								)}
							>
								<Icon className="size-4 shrink-0 text-meta" />
								<span className="min-w-0">
									<span className="block text-[12.5px] font-semibold text-foreground">
										{t(labelKey)}
									</span>
									<span className="block text-[11.5px] text-meta dark:text-panel-dim">
										{t(hintKey)}
									</span>
								</span>
							</button>
						))}
					</div>
				</div>
			)}
		</ManageAgentsDialog>
	);
}
