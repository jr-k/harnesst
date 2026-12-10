"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { canConfigureAgent, type Agent } from "@/types/agents";

const DESCRIPTION: Record<AttachableResource, (name: string) => string> = {
	mcpServer: (name) => `The agents you pick can use the tools of ${name}.`,
	skill: (name) => `The agents you pick can follow ${name}.`,
};

export const pluralAgents = (count: number) =>
	`${count} agent${count === 1 ? "" : "s"}`;

export interface AgentOperation {
	agentId: string;
	run: () => Promise<unknown>;
}

export interface AgentFailure {
	agentId: string;
	name: string;
	message: string;
}

/** Run one operation per agent; every one is attempted, failures are kept per agent. */
export async function settleAgentOperations(
	operations: AgentOperation[],
	agents: Agent[],
): Promise<{ changed: AgentOperation[]; failed: AgentFailure[] }> {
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
	return { changed, failed };
}

interface ManageAgentsDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	candidates: Agent[];
	value: string[];
	onChange: (agentIds: string[]) => void;
	/** Agents in the set the viewer cannot configure. */
	lockedCount: number;
	failures: AgentFailure[];
	isSubmitting: boolean;
	canSave: boolean;
	onSubmit: () => void;
	/** Notices about what the selection will change, under the picker. */
	children?: ReactNode;
}

/** Pick the agents a resource is enabled on, from the resource's side. */
export function ManageAgentsDialog({
	open,
	onOpenChange,
	title,
	description,
	candidates,
	value,
	onChange,
	lockedCount,
	failures,
	isSubmitting,
	canSave,
	onSubmit,
	children,
}: ManageAgentsDialogProps) {
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!isSubmitting) onOpenChange(next);
			}}
		>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>

				<div className="flex flex-col gap-4">
					<div>
						<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
							Agents
						</span>
						<AgentMultiPicker
							agents={candidates}
							value={value}
							onChange={onChange}
							disabled={isSubmitting}
						/>
						{lockedCount > 0 && (
							<p className="mt-1.5 text-[12px] text-meta dark:text-panel-dim">
								Also used by {pluralAgents(lockedCount)} you cannot configure.
							</p>
						)}
					</div>

					{children}

					{failures.length > 0 && (
						<div className="rounded-[10px] bg-destructive/10 px-4 py-3 text-[12.5px] text-destructive">
							<p className="font-semibold">
								Not updated on {pluralAgents(failures.length)}:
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
							onOpenChange(false);
						}}
					>
						Cancel
					</DialogButton>
					<DialogButton disabled={isSubmitting || !canSave} onClick={onSubmit}>
						{isSubmitting ? "Saving…" : failures.length > 0 ? "Retry" : "Save"}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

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
	const [failures, setFailures] = useState<AgentFailure[]>([]);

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
		const { changed, failed } = await settleAgentOperations(
			[
				...toAttach.map((agentId) => ({
					agentId,
					run: () =>
						attachToAgent(agentId, kind, resource.id, { enabledByDefault: false }),
				})),
				...toDetach.map((agentId) => ({
					agentId,
					run: () => detachFromAgent(agentId, kind, resource.id),
				})),
			],
			agents,
		);

		await Promise.allSettled([
			...changed.map((operation) => refreshAgent(operation.agentId)),
			...(kind === "skill" && changed.length > 0 ? [fetchSkills(true)] : []),
		]);
		setIsSubmitting(false);

		if (changed.length > 0) {
			const added = changed.filter((op) => toAttach.includes(op.agentId)).length;
			const removed = changed.length - added;
			const parts = [
				added > 0 ? `added to ${pluralAgents(added)}` : null,
				removed > 0 ? `removed from ${pluralAgents(removed)}` : null,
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
			<ManageAgentsDialog
				open={open}
				onOpenChange={setOpen}
				title={`Agents using ${resource.name}`}
				description={DESCRIPTION[kind](resource.name)}
				candidates={candidates}
				value={selectedIds}
				onChange={(ids) => {
					setSelectedIds(ids);
					setFailures([]);
				}}
				lockedCount={lockedCount}
				failures={failures}
				isSubmitting={isSubmitting}
				canSave={hasChanges}
				onSubmit={() => {
					void handleSubmit();
				}}
			/>
		</>
	);
}
