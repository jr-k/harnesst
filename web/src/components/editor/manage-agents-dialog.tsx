"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { AgentMultiPicker } from "@/components/editor/agent-multi-picker";
import type { AttachedResource } from "@/components/editor/add-to-agents-dialog";
import { getApiErrorMessage } from "@/lib/api/errors";
import { audienceContains } from "@/lib/audience";
import {
	attachToAgent,
	detachFromAgent,
	type AttachableResource,
} from "@/lib/api/resources/agents";
import { useAgentsStore } from "@/stores/agents-store";
import { useSkillsStore } from "@/stores/skills-store";
import { canConfigureAgent } from "@/types/agents";

const DESCRIPTION: Record<AttachableResource, (name: string) => string> = {
	mcpServer: (name) => `The agents you pick can use the tools of ${name}.`,
	skill: (name) => `The agents you pick can follow ${name}.`,
};

const plural = (count: number) => `${count} agent${count === 1 ? "" : "s"}`;

interface ManageAgentsButtonProps {
	kind: AttachableResource;
	resource: AttachedResource;
	/** The agents the resource is enabled on now. */
	boundAgentIds: string[];
	/** After a save that changed at least one agent. */
	onChanged: () => void;
}

/**
 * Enable or disable a resource on the agents the viewer can configure, from
 * the resource's own page. Renders nothing when there is no such agent.
 */
export function ManageAgentsButton({
	kind,
	resource,
	boundAgentIds,
	onChanged,
}: ManageAgentsButtonProps) {
	const agents = useAgentsStore((state) => state.agents);
	const isInitialized = useAgentsStore((state) => state.isInitialized);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const refreshAgent = useAgentsStore((state) => state.refreshAgent);
	const fetchSkills = useSkillsStore((state) => state.fetchSkills);

	const [open, setOpen] = useState(false);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [failures, setFailures] = useState<
		{ agentId: string; name: string; message: string }[]
	>([]);

	useEffect(() => {
		fetchAgents().catch(() => {
			// surfaced by the store; with no agents the button stays hidden
		});
	}, [fetchAgents]);

	const bound = useMemo(() => new Set(boundAgentIds), [boundAgentIds]);
	// A bound agent stays listed even when the audiences no longer match, so
	// it can still be removed.
	const candidates = useMemo(
		() =>
			agents
				.filter(
					(agent) =>
						!agent.isArchived &&
						canConfigureAgent(agent.currentUserPermission) &&
						(bound.has(agent.id) || audienceContains(agent, resource)),
				)
				.sort((a, b) => a.name.localeCompare(b.name)),
		[agents, bound, resource],
	);
	const candidateIds = new Set(candidates.map((agent) => agent.id));
	const lockedCount = boundAgentIds.filter((id) => !candidateIds.has(id)).length;

	const toAttach = selectedIds.filter((id) => !bound.has(id));
	const toDetach = candidates
		.filter((agent) => bound.has(agent.id) && !selectedIds.includes(agent.id))
		.map((agent) => agent.id);
	const hasChanges = toAttach.length > 0 || toDetach.length > 0;

	if (!isInitialized || candidates.length === 0) return null;

	const openDialog = () => {
		setSelectedIds(boundAgentIds.filter((id) => candidateIds.has(id)));
		setFailures([]);
		setOpen(true);
	};

	const handleSubmit = async () => {
		if (!hasChanges) return;
		setIsSubmitting(true);
		setFailures([]);
		const operations = [
			...toAttach.map((agentId) => ({
				agentId,
				run: () =>
					attachToAgent(agentId, kind, resource.id, { enabledByDefault: false }),
			})),
			...toDetach.map((agentId) => ({
				agentId,
				run: () => detachFromAgent(agentId, kind, resource.id),
			})),
		];
		const results = await Promise.allSettled(
			operations.map((operation) => operation.run()),
		);
		const changed = operations.filter(
			(_, index) => results[index]?.status === "fulfilled",
		);
		const failed = operations.flatMap((operation, index) => {
			const result = results[index];
			if (result?.status !== "rejected") return [];
			return [
				{
					agentId: operation.agentId,
					name:
						agents.find((agent) => agent.id === operation.agentId)?.name ??
						"Agent",
					message: getApiErrorMessage(result.reason, "Could not update it."),
				},
			];
		});

		await Promise.allSettled([
			...changed.map((operation) => refreshAgent(operation.agentId)),
			...(kind === "skill" && changed.length > 0 ? [fetchSkills(true)] : []),
		]);
		setIsSubmitting(false);

		if (changed.length > 0) {
			const added = changed.filter((op) => toAttach.includes(op.agentId)).length;
			const removed = changed.length - added;
			const parts = [
				added > 0 ? `added to ${plural(added)}` : null,
				removed > 0 ? `removed from ${plural(removed)}` : null,
			].filter(Boolean);
			toast.success(`${resource.name} ${parts.join(" and ")}.`);
			onChanged();
		}
		if (failed.length === 0) {
			setOpen(false);
			return;
		}
		setFailures(failed);
	};

	return (
		<>
			<button
				type="button"
				className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[12.5px] font-semibold text-brand transition-opacity hover:opacity-80 dark:text-panel-terminal"
				onClick={openDialog}
			>
				{boundAgentIds.length === 0 && <Plus className="size-3" />}
				{boundAgentIds.length === 0 ? "Add to agents" : "Manage agents"}
			</button>
			<Dialog
				open={open}
				onOpenChange={(next) => {
					if (!isSubmitting) setOpen(next);
				}}
			>
				<DialogContent className="sm:max-w-[520px]">
					<DialogHeader>
						<DialogTitle>Agents using {resource.name}</DialogTitle>
						<DialogDescription>{DESCRIPTION[kind](resource.name)}</DialogDescription>
					</DialogHeader>

					<div className="flex flex-col gap-4">
						<div>
							<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
								Agents
							</span>
							<AgentMultiPicker
								agents={candidates}
								value={selectedIds}
								onChange={(ids) => {
									setSelectedIds(ids);
									setFailures([]);
								}}
								disabled={isSubmitting}
							/>
							{lockedCount > 0 && (
								<p className="mt-1.5 text-[12px] text-meta dark:text-panel-dim">
									Also used by {plural(lockedCount)} you cannot configure.
								</p>
							)}
						</div>

						{failures.length > 0 && (
							<div className="rounded-[10px] bg-destructive/10 px-4 py-3 text-[12.5px] text-destructive">
								<p className="font-semibold">
									Not updated on {plural(failures.length)}:
								</p>
								<ul className="mt-1 space-y-0.5">
									{failures.map((failure) => (
										<li key={failure.agentId}>
											{failure.name}: {failure.message}
										</li>
									))}
								</ul>
							</div>
						)}
					</div>

					<DialogFooter>
						<DialogButton
							variant="outline"
							disabled={isSubmitting}
							onClick={() => {
								setOpen(false);
							}}
						>
							Cancel
						</DialogButton>
						<DialogButton
							disabled={isSubmitting || !hasChanges}
							onClick={() => {
								void handleSubmit();
							}}
						>
							{isSubmitting ? "Saving…" : failures.length > 0 ? "Retry" : "Save"}
						</DialogButton>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}
