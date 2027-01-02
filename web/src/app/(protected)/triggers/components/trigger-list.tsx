"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	AlarmClock,
	Archive,
	ArchiveRestore,
	Bell,
	CircleCheck,
	Clock,
	Copy,
	FolderClosed,
	Pause,
	Play,
	Plus,
	Repeat1,
	Trash2,
	TriangleAlert,
	Webhook,
	type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import TriggerCard from "@/app/(protected)/triggers/components/trigger-card";
import { TriggerModel } from "@/app/(protected)/triggers/components/trigger-model";
import {
	BulkConfirmDialog,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { ContentLoader } from "@/components/ui/content-loader";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { UsageBadge } from "@/components/usage/usage-badge";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { RowActionLink } from "@/components/ui/row-action-link";
import { GroupedCardTree } from "@/components/ui/grouped-card-tree";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ViewMode } from "@/components/ui/view-toggle";
import { useArchiveTriggers } from "@/hooks/use-archive-triggers";
import { useRunTrigger } from "@/hooks/use-run-trigger";
import {
	describeSchedule,
	formatRunAt,
	parseCronExpression,
} from "@/lib/triggers/schedule";
import { buildGroupTree, flattenGroupTree } from "@/lib/groups";
import { useRowSelection } from "@/hooks/use-row-selection";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	matchesResourceScope,
	type ResourceScopeFilter,
} from "@/lib/resource-scope-filter";
import { useTriggersStore } from "@/stores/triggers-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useModelsStore } from "@/stores/models-store";
import { useProjectsStore } from "@/stores/projects-store";
import { getProjectFolderPath } from "@/lib/project-folders";
import type { ProjectTree } from "@/types/projects";
import type { Trigger } from "@/types/triggers";

export type TriggerListView = "active" | "paused" | "archived";

export const triggerListView = (trigger: Trigger): TriggerListView =>
	trigger.archivedAt ? "archived" : trigger.isActive ? "active" : "paused";

interface TriggerListProps {
	view: TriggerListView;
	mode: ViewMode;
	canCreate: boolean;
	search: string;
	scope: ResourceScopeFilter;
	filterTeamIds: string[];
	onClearSearch: () => void;
}

type TriggersT = ReturnType<typeof useTranslations<"triggers">>;

function triggerFrequency(trigger: Trigger, t: TriggersT): string {
	return trigger.triggerType === "schedule"
		? describeSchedule(parseCronExpression(trigger.cronExpression))
		: t("tabs.webhook");
}

interface TriggerPlacement {
	href: string;
	project: string;
	folder: string | null;
}

/** Null when the trigger has no project or its project is not visible. */
function triggerPlacement(
	trigger: Trigger,
	projects: ProjectTree[],
): TriggerPlacement | null {
	const project = projects.find((candidate) => candidate.id === trigger.projectId);
	if (!project) return null;
	const folder = project.folders.find(
		(candidate) => candidate.id === trigger.folderId,
	);
	return {
		href: folder
			? `/projects/${project.id}?folder=${folder.id}`
			: `/projects/${project.id}`,
		project: project.emoji ? `${project.emoji} ${project.name}` : project.name,
		folder: folder ? getProjectFolderPath(folder, project.folders) : null,
	};
}

function TriggerProjectCell({
	trigger,
	projects,
}: {
	trigger: Trigger;
	projects: ProjectTree[];
}) {
	const t = useTranslations("triggers.list");
	if (!trigger.projectId) {
		return (
			<span className="text-[11.5px] text-ghost dark:text-panel-dim">
				{t("noProject")}
			</span>
		);
	}
	const placement = triggerPlacement(trigger, projects);
	if (!placement) {
		return (
			<span className="text-[11.5px] text-meta dark:text-panel-dim">
				{t("projectNotVisible")}
			</span>
		);
	}
	return (
		<Link
			href={placement.href}
			title={
				placement.folder
					? `${placement.project} / ${placement.folder}`
					: placement.project
			}
			onClick={(event) => {
				event.stopPropagation();
			}}
			className="group flex min-w-0 items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
		>
			<FolderClosed className="size-3.5 shrink-0 text-meta group-hover:text-brand dark:group-hover:text-panel-terminal" />
			<span className="min-w-0">
				<span className="block truncate text-[12px] font-medium text-subtle group-hover:text-brand group-hover:underline dark:text-muted-foreground dark:group-hover:text-panel-terminal">
					{placement.project}
				</span>
				{placement.folder && (
					<span className="block truncate text-[11px] text-meta dark:text-panel-dim">
						{placement.folder}
					</span>
				)}
			</span>
		</Link>
	);
}

function triggerOptions(
	trigger: Trigger,
	t: TriggersT,
): [string, LucideIcon, boolean][] {
	return [
		[t("options.pushNotifications"), Bell, trigger.notificationsEnabled],
		[t("options.runOnce"), Repeat1, trigger.runOnce],
		[t("options.autoComplete"), CircleCheck, trigger.autoComplete],
	];
}

function TriggerOptionIcons({ trigger }: { trigger: Trigger }) {
	const t = useTranslations("triggers");
	return (
		<div className="flex items-center gap-2.5">
			{triggerOptions(trigger, t).map(([label, Icon, enabled]) => (
				<Tooltip key={label} delayDuration={250}>
					<TooltipTrigger asChild>
						<span
							role="img"
							aria-label={t("list.optionState", { label, enabled: String(enabled) })}
							className="flex shrink-0"
						>
							<Icon
								aria-hidden="true"
								className={`size-3.5 ${
									enabled
										? "text-brand dark:text-panel-terminal"
										: "text-ghost opacity-60 dark:text-white/25"
								}`}
							/>
						</span>
					</TooltipTrigger>
					<TooltipContent
						side="top"
						sideOffset={6}
						className="px-2 py-1 text-[10.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.18)]"
					>
						{label}
						<span className="ml-1.5 opacity-60">
							{enabled ? t("list.on") : t("list.off")}
						</span>
					</TooltipContent>
				</Tooltip>
			))}
		</div>
	);
}

export default function TriggerList({
	view,
	mode,
	canCreate,
	search,
	scope,
	filterTeamIds,
	onClearSearch,
}: TriggerListProps) {
	const t = useTranslations("triggers.list");
	const tt = useTranslations("triggers");
	const tc = useTranslations("common");
	const router = useRouter();
	const triggers = useTriggersStore((state) => state.triggers);
	const isInitialized = useTriggersStore((state) => state.isInitialized);
	const fetchTriggers = useTriggersStore((state) => state.fetchTriggers);
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const createTrigger = useTriggersStore((state) => state.createTrigger);
	const deleteTrigger = useTriggersStore((state) => state.deleteTrigger);
	const agents = useAgentsStore((state) => state.agents);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const projects = useProjectsStore((state) => state.tree);
	const fetchProjects = useProjectsStore((state) => state.fetchProjects);
	const confirmDialog = useConfirmDialog();
	const runTrigger = useRunTrigger();
	const archiveTriggers = useArchiveTriggers();
	const [bulkOpen, setBulkOpen] = useState(false);

	useEffect(() => {
		fetchTriggers().catch(() => {});
		fetchAgents().catch(() => {});
		fetchModels().catch(() => {});
		fetchProjects().catch(() => {});
	}, [fetchTriggers, fetchAgents, fetchModels, fetchProjects]);

	const query = search.trim().toLowerCase();
	const visibleTriggers = triggers.filter((trigger) => {
		if (triggerListView(trigger) !== view) return false;
		if (!matchesResourceScope(trigger, scope, filterTeamIds)) return false;
		if (!query) return true;
		const agentName = agents.find(
			(candidate) => candidate.id === trigger.agentId,
		)?.name;
		const placement = triggerPlacement(trigger, projects);
		return [
			trigger.name,
			trigger.instructions,
			trigger.group,
			trigger.timezone,
			triggerFrequency(trigger, tt),
			agentName,
			placement?.project,
			placement?.folder,
		].some((value) => value?.toLowerCase().includes(query));
	});
	const groupTree = useMemo(
		() => buildGroupTree(visibleTriggers),
		[visibleTriggers],
	);
	const orderedTriggers = useMemo(() => flattenGroupTree(groupTree), [groupTree]);
	const manageableTriggerIds = orderedTriggers
		.filter((trigger) => trigger.canManage)
		.map((trigger) => trigger.id);
	const selection = useRowSelection({
		orderedIds: orderedTriggers.map((trigger) => trigger.id),
		eligibleIds: manageableTriggerIds,
	});
	const selectedTriggers = orderedTriggers.filter((trigger) =>
		selection.selectedIds.has(trigger.id),
	);

	const handleDelete = async (id: string) => {
		if (
			!(await confirmDialog({
				title: tt("deleteDialog.title"),
				description: tt("deleteDialog.description"),
				confirmLabel: tt("deleteDialog.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		deleteTrigger(id).catch((error) => {
			console.error("Error deleting trigger:", error);
			toast.error(tt("errors.deleteRetry"));
		});
	};

	const handleDuplicate = async (trigger: Trigger) => {
		if (!canCreate) return;
		try {
			const base = {
				name: t("copyName", { name: trigger.name }),
				group: trigger.group,
				instructions: trigger.instructions,
				agentId: trigger.agentId,
				modelId: trigger.modelId,
				reasoningEffort: trigger.reasoningEffort,
				isActive: false,
				runOnce: trigger.runOnce,
				autoComplete: trigger.autoComplete,
				visibility: trigger.visibility,
				teamIds: trigger.teamIds,
			};
			const created =
				trigger.triggerType === "schedule"
					? await createTrigger({
							...base,
							triggerType: "schedule",
							cronExpression: trigger.cronExpression,
							timezone: trigger.timezone,
						})
					: await createTrigger({
							...base,
							triggerType: "webhook",
						});
			toast.success(t("duplicated", { name: created.name }));
			router.push(`/triggers/${created.id}`);
		} catch (error: unknown) {
			toast.error(getApiErrorMessage(error, t("duplicateError")));
		}
	};

	const handleRunNow = (trigger: Trigger) => {
		runTrigger(trigger).catch((error: unknown) => {
			console.error("Error running trigger:", error);
			toast.error(tt("errors.runRetry"));
		});
	};

	const handleToggleActive = (trigger: Trigger) => {
		updateTrigger(trigger.id, { isActive: !trigger.isActive }).catch(
			(error: unknown) => {
				console.error("Error updating trigger:", error);
				toast.error(tt("errors.updateRetry"));
			},
		);
	};

	const columns: DataTableColumn<Trigger>[] = [
		{
			key: "name",
			header: selection.selectionMode ? (
				""
			) : (
				<span className="flex items-center gap-2.5">
					<Checkbox
						checked={false}
						aria-label={t("selectAllTriggers")}
						onCheckedChange={selection.toggleAll}
					/>
					<button
						type="button"
						onClick={selection.toggleAll}
						className="cursor-pointer whitespace-nowrap text-[12px]! font-semibold text-foreground hover:text-brand"
					>
						{t("selectAll")}
					</button>
				</span>
			),
			width: "minmax(220px, 1.5fr)",
			sortValue: (trigger) => trigger.name,
			sortLabel: tc("name"),
			cell: (trigger) => (
				<div className="flex min-w-0 items-center gap-2.5">
					<SelectableLeading
						selected={selection.isSelected(trigger.id)}
						selectionMode={selection.selectionMode}
						disabled={!trigger.canManage}
						label={tt("selectTrigger", { name: trigger.name })}
						onToggle={(shiftKey) => {
							selection.toggle(trigger.id, shiftKey);
						}}
						className="size-[18px]"
					>
						<span
							className={`block size-2 rounded-full ${
								trigger.isActive ? "bg-success" : "bg-faint"
							}`}
						/>
					</SelectableLeading>
					<div className="min-w-0">
						<div className="flex min-w-0 items-center gap-2">
							<span className="truncate text-[12.5px] font-semibold text-foreground">
								{trigger.name}
							</span>
							{!trigger.modelAvailable && (
								<TriangleAlert
									className="size-3.5 shrink-0 text-warning"
									aria-label={tt("modelUnavailable")}
								/>
							)}
						</div>
						<p className="mt-px truncate text-[11.5px] text-meta dark:text-panel-dim">
							{trigger.instructions}
						</p>
					</div>
				</div>
			),
		},
		{
			key: "agent",
			header: t("columns.agent"),
			width: "200px",
			sortValue: (trigger) =>
				agents.find((candidate) => candidate.id === trigger.agentId)?.name,
			cell: (trigger) => {
				const agent = agents.find((candidate) => candidate.id === trigger.agentId);
				return (
					<div className="flex min-w-0 items-center gap-2">
						<AgentAvatar
							agentId={agent?.id}
							name={agent?.name}
							imageRevision={agent?.imageRevision}
							color={agent?.color}
							emoji={agent?.emoji}
							size="xs"
						/>
						<div className="min-w-0">
							<span className="block truncate text-[12px] font-medium text-subtle dark:text-muted-foreground">
								{agent?.name ?? tt("unknownAgent")}
							</span>
							<TriggerModel
								trigger={trigger}
								className="mt-px text-[11px] text-meta dark:text-panel-dim"
							/>
						</div>
					</div>
				);
			},
		},
		{
			key: "project",
			header: t("columns.project"),
			width: "170px",
			sortValue: (trigger) => triggerPlacement(trigger, projects)?.project,
			cell: (trigger) => (
				<TriggerProjectCell trigger={trigger} projects={projects} />
			),
		},
		{
			key: "frequency",
			header: t("columns.frequency"),
			width: "180px",
			sortValue: (trigger) => triggerFrequency(trigger, tt),
			cell: (trigger) => (
				<div className="flex min-w-0 items-center gap-2 text-[11.5px] text-subtle dark:text-muted-foreground">
					{trigger.triggerType === "schedule" ? (
						<Clock className="size-3.5 shrink-0 text-meta" />
					) : (
						<Webhook className="size-3.5 shrink-0 text-meta" />
					)}
					<span className="truncate">{triggerFrequency(trigger, tt)}</span>
				</div>
			),
		},
		{
			key: "nextRun",
			header: t("columns.nextRun"),
			width: "160px",
			sortValue: (trigger) =>
				trigger.triggerType === "schedule" && trigger.nextRunAt
					? new Date(trigger.nextRunAt)
					: null,
			cell: (trigger) => (
				<span className="font-mono text-[11px] text-meta dark:text-panel-dim">
					{trigger.archivedAt
						? tt("status.archived")
						: trigger.triggerType === "webhook"
							? trigger.isActive
								? t("onRequest")
								: tt("status.paused")
							: trigger.nextRunAt
								? formatRunAt(trigger.nextRunAt, trigger.timezone)
								: tt("status.paused")}
				</span>
			),
		},
		{
			key: "visibility",
			header: t("columns.visibility"),
			width: "164px",
			sortValue: (trigger) => trigger.visibility,
			cell: (trigger) => (
				<VisibilityBadge
					visibility={trigger.visibility}
					teamIds={trigger.teamIds}
				/>
			),
		},
		{
			key: "options",
			header: t("columns.options"),
			width: "84px",
			cell: (trigger) => <TriggerOptionIcons trigger={trigger} />,
		},
		{
			key: "usage",
			header: t("columns.usage"),
			width: "140px",
			hideBelowLg: true,
			cell: (trigger) => (
				<UsageBadge
					dimension="trigger"
					id={trigger.id}
					title={trigger.name}
					variant="pill"
				/>
			),
		},
		{
			key: "actions",
			header: "",
			width: "96px",
			mobileWidth: "auto",
			cell: (trigger) => (
				<div
					className="flex items-center justify-end gap-1.5"
					// The row itself is clickable — keep action clicks off it.
					onClick={(event) => {
						event.stopPropagation();
					}}
				>
					<RowActionLink
						href={
							trigger.canManage
								? `/triggers/${trigger.id}?edit=1`
								: `/triggers/${trigger.id}`
						}
					>
						{trigger.canManage ? tc("edit") : tc("open")}
					</RowActionLink>
					{trigger.canManage && (
						<DropdownMenu
							items={[
								...(trigger.archivedAt
									? []
									: [
											{
												label: tt("actions.runNow"),
												icon: <Play />,
												onClick: () => {
													handleRunNow(trigger);
												},
											},
											{
												label: trigger.isActive
													? tt("actions.pause")
													: tt("actions.resume"),
												icon: trigger.isActive ? <Pause /> : <Play />,
												onClick: () => {
													handleToggleActive(trigger);
												},
											},
										]),
								...(canCreate
									? [
											{
												label: tt("actions.duplicate"),
												icon: <Copy />,
												onClick: () => {
													void handleDuplicate(trigger);
												},
											},
										]
									: []),
								{
									label: trigger.archivedAt
										? tt("actions.unarchive")
										: tt("actions.archive"),
									icon: trigger.archivedAt ? <ArchiveRestore /> : <Archive />,
									onClick: () => {
										void archiveTriggers([trigger.id], !trigger.archivedAt);
									},
								},
								{ separator: true as const },
								{
									label: tc("delete"),
									icon: <Trash2 />,
									destructive: true,
									onClick: () => {
										void handleDelete(trigger.id);
									},
								},
							]}
						/>
					)}
				</div>
			),
		},
	];

	const bulkControls = (
		<>
			<BulkActionBar
				selectedCount={selection.selectedCount}
				totalCount={manageableTriggerIds.length}
				allSelected={selection.allSelected}
				someSelected={selection.someSelected}
				onToggleAll={selection.toggleAll}
				onClear={selection.clear}
				actions={[
					{
						label:
							view === "archived"
								? tt("actions.unarchive")
								: tt("actions.archive"),
						icon:
							view === "archived" ? (
								<ArchiveRestore className="size-3.5" />
							) : (
								<Archive className="size-3.5" />
							),
						onClick: () => {
							void archiveTriggers(
								selectedTriggers.map((trigger) => trigger.id),
								view !== "archived",
							).then(selection.remove);
						},
					},
					{
						label: tc("delete"),
						icon: <Trash2 className="size-3.5" />,
						destructive: true,
						onClick: () => {
							setBulkOpen(true);
						},
					},
				]}
				showWhenEmpty={mode === "cards"}
			/>
			<BulkConfirmDialog
				open={bulkOpen}
				onOpenChange={setBulkOpen}
				title={t("bulkDelete.title")}
				description={t("bulkDelete.description")}
				items={selectedTriggers.map((trigger) => ({
					id: trigger.id,
					name: trigger.name,
				}))}
				confirmLabel={tc("delete")}
				busyLabel={tc("deleting")}
				onConfirm={async (items) => {
					const results = await Promise.allSettled(
						items.map((item) => deleteTrigger(item.id)),
					);
					const succeeded: string[] = [];
					const failures: BulkFailure[] = [];
					results.forEach((result, index) => {
						const item = items.at(index);
						if (!item) return;
						if (result.status === "fulfilled") succeeded.push(item.id);
						else
							failures.push({
								id: item.id,
								name: item.name,
								message: getApiErrorMessage(
									result.reason,
									t("bulkDelete.failed"),
								),
							});
					});
					selection.remove(succeeded);
					return failures;
				}}
			/>
		</>
	);

	if (!isInitialized) {
		return mode === "table" ? (
			<DataTable
				columns={columns}
				rows={[]}
				rowKey={(trigger) => trigger.id}
				isLoading
				scrollBody
				minTableWidth="1522px"
				bleedOnNarrow
			/>
		) : (
			<ContentLoader />
		);
	}

	if (triggers.length === 0) {
		return (
			<div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-hairline dark:border-white/10 py-20">
				<div className="flex items-center justify-center size-12 rounded-2xl bg-hover dark:bg-emerald-950/40">
					<AlarmClock className="size-6 text-success dark:text-emerald-400" />
				</div>
				<div className="text-center">
					<p className="font-[family-name:var(--font-jakarta-sans)] text-[16px] font-bold text-ink dark:text-foreground">
						{t("empty.title")}
					</p>
					<p className="mt-1 font-[family-name:var(--font-dm-sans)] text-[13.5px] text-label dark:text-muted-foreground">
						{t("empty.description")}
					</p>
				</div>
				{canCreate && (
					<Link
						href="/triggers/new"
						className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-foreground px-3.5 py-[7px] text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
					>
						<Plus className="size-4" />
						{tt("actions.new")}
					</Link>
				)}
			</div>
		);
	}

	if (visibleTriggers.length === 0) {
		return (
			<div className="py-16 text-center font-[family-name:var(--font-dm-sans)] text-[13.5px] text-meta dark:text-muted-foreground">
				{query ? (
					<>
						{t("noMatch", { search })}{" "}
						<button
							type="button"
							onClick={onClearSearch}
							className="cursor-pointer whitespace-nowrap font-semibold text-brand hover:underline dark:text-panel-terminal"
						>
							{t("clearSearch")}
						</button>
					</>
				) : scope !== "all" ? (
					t("noScopeMatch")
				) : view === "active" ? (
					t("noActive")
				) : view === "paused" ? (
					t("noPaused")
				) : (
					t("noArchived")
				)}
			</div>
		);
	}

	if (mode === "table") {
		return (
			<>
				{bulkControls}
				<DataTable
					columns={columns}
					rows={visibleTriggers}
					rowKey={(trigger) => trigger.id}
					isRowSelected={(trigger) => selection.isSelected(trigger.id)}
					selectionMode={selection.selectionMode}
					isRowSelectable={(trigger) => trigger.canManage}
					onRowSelectionClick={(trigger, shiftKey) => {
						selection.toggle(trigger.id, shiftKey);
					}}
					scrollBody
					minTableWidth="1522px"
					bleedOnNarrow
					groupTree={{
						...groupTree,
						storageKey: `triggers:${view}:table-group`,
					}}
					onRowClick={(trigger) => {
						router.push(`/triggers/${trigger.id}`);
					}}
				/>
			</>
		);
	}

	return (
		<>
			{bulkControls}
			<GroupedCardTree
				tree={groupTree}
				storageKey={`triggers:${view}:card-group`}
				renderItem={(trigger) => (
					<TriggerCard
						key={trigger.id}
						trigger={trigger}
						selected={selection.isSelected(trigger.id)}
						selectionMode={selection.selectionMode}
						onToggleSelection={(shiftKey) => {
							selection.toggle(trigger.id, shiftKey);
						}}
						onDuplicate={(candidate) => {
							void handleDuplicate(candidate);
						}}
						canCreate={canCreate}
						onDelete={(id) => {
							void handleDelete(id);
						}}
					/>
				)}
			/>
		</>
	);
}
