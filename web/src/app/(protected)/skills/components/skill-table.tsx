"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Copy, Pencil, PencilLine, Trash2, Unplug } from "lucide-react";
import { toast } from "sonner";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { ContentLoader } from "@/components/ui/content-loader";
import {
	BulkConfirmDialog,
	type BulkConfirmItem,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Checkbox } from "@/components/ui/checkbox";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { RowActionLink } from "@/components/ui/row-action-link";
import { GroupedCardTree } from "@/components/ui/grouped-card-tree";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import { LONG_PRESS_TARGET_CLASS, useLongPress } from "@/hooks/use-long-press";
import { SkillAvatar } from "@/components/ui/skill-avatar";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ViewMode } from "@/components/ui/view-toggle";
import { useRowSelection } from "@/hooks/use-row-selection";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import * as skillsApi from "@/lib/api/resources/skills";
import { buildGroupTree, flattenGroupTree } from "@/lib/groups";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useSkillsStore } from "@/stores/skills-store";
import type { BoundAgent } from "@/types/agents";
import {
	isDetached,
	isSourced,
	repoLabel,
	shortRevision,
	SKILL_NAME_MAX,
	type SkillSummary,
} from "@/types/skills";
import { relativeTime } from "../lib/relative-time";
import { SkillRequirementChip } from "./skill-requirement-chip";
import { SourceHostTile } from "./source-host-tile";
import {
	composeSkillMarkdown,
	splitSkillMarkdown,
	yamlScalar,
} from "../lib/skill-form";

interface SkillTableProps {
	mode: ViewMode;
	skills: SkillSummary[];
	isLoading: boolean;
	search: string;
	onClearSearch: () => void;
	onDelete: (skill: SkillSummary) => void;
}

/**
 * The library as a table (design 23a/13b): mono teal name + description,
 * the requirement chip, how many agents use it, when it last changed, and a
 * row menu. Rows open the skill.
 */
/**
 * The agents a skill is enabled on, as overlapping avatars — a supervisor
 * and the subagents sharing its skill set look like the group they are,
 * which a bare "3 agents" never showed. Past four the rest become a count,
 * and every avatar carries its agent's name for anyone hovering.
 */
function UsedByAvatars({
	agents,
	interactive = false,
}: {
	agents: BoundAgent[];
	interactive?: boolean;
}) {
	const t = useTranslations("skills.table");
	const tc = useTranslations("common");
	if (agents.length === 0) {
		return <span className="text-[11px] text-ghost dark:text-panel-dim">{tc("none")}</span>;
	}
	const shown = agents.slice(0, 4);
	const rest = agents.length - shown.length;
	return (
		<span
			className="flex items-center gap-1"
			title={interactive ? undefined : agents.map((a) => a.name).join(", ")}
		>
			{shown.map((agent) => {
				const avatar = (
					<AgentAvatar
						agentId={agent.id}
						name={agent.name}
						imageRevision={agent.imageRevision}
						color={agent.color}
						emoji={agent.emoji}
						size="xs"
					/>
				);
				if (!interactive) {
					return (
						<span key={agent.id} className="flex">
							{avatar}
						</span>
					);
				}
				return (
					<Tooltip key={agent.id} delayDuration={250}>
						<TooltipTrigger asChild>
							<Link
								href={`/agents/${agent.id}`}
								aria-label={t("openAgent", { name: agent.name })}
								onClick={(event) => {
									event.stopPropagation();
								}}
								className="flex rounded-[5px] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
							>
								{avatar}
							</Link>
						</TooltipTrigger>
						<TooltipContent
							side="top"
							sideOffset={6}
							className="px-2 py-1 text-[10.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.18)]"
						>
							{agent.name}
						</TooltipContent>
					</Tooltip>
				);
			})}
			{rest > 0 && (
				interactive ? (
					<Tooltip delayDuration={250}>
						<TooltipTrigger asChild>
							<span className="ml-0.5 font-mono text-[11px] text-meta dark:text-panel-dim">
								+{rest}
							</span>
						</TooltipTrigger>
						<TooltipContent
							side="top"
							sideOffset={6}
							className="max-w-52 px-2 py-1 text-[10.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.18)]"
						>
							{agents
								.slice(shown.length)
								.map((agent) => agent.name)
								.join(", ")}
						</TooltipContent>
					</Tooltip>
				) : (
					<span className="ml-0.5 font-mono text-[11px] text-meta dark:text-panel-dim">
						+{rest}
					</span>
				)
			)}
		</span>
	);
}

/**
 * Where a skill comes from — and so where it is edited. Three kinds, said in
 * the same place rather than left to be inferred from a missing line: a
 * skill written in the app, one pinned to a connected repository (with its
 * host's mark and the commit it is pinned to), and one whose repository has
 * been disconnected — still pinned, still running, its content edited
 * nowhere until it is connected again.
 */
function SourceCell({ skill }: { skill: SkillSummary }) {
	const t = useTranslations("skills.table.source");
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const origin = {
		hasPath: skill.sourcePath ? "yes" : "no",
		path: skill.sourcePath ?? "",
		hasRevision: skill.sourceRevision ? "yes" : "no",
		revision: shortRevision(skill.sourceRevision),
	};
	if (!isSourced(skill)) {
		return (
			<span className="flex min-w-0 items-center gap-1.5" title={t("inAppTitle", { appName })}>
				<PencilLine className="size-3.5 shrink-0 text-meta dark:text-panel-dim" />
				<span className="truncate text-[11px] text-meta dark:text-panel-dim">{t("inApp")}</span>
			</span>
		);
	}
	if (isDetached(skill)) {
		// The repository is named even though it is gone: `sourceUrl` outlives
		// the link precisely so "connect it again" is an instruction and not a
		// riddle. Without it the row said only "disconnected", and the one
		// action it suggested needed a URL nothing on the page still held.
		const repo = repoLabel(skill.sourceUrl);
		return (
			<span
				className="flex min-w-0 items-center gap-1.5"
				title={t("detachedTitle", {
					...origin,
					source: skill.sourceUrl ?? t("aRepository"),
				})}
			>
				<Unplug className="size-3.5 shrink-0 text-meta dark:text-panel-dim" />
				<span className="min-w-0">
					<span className="block truncate text-[11px] text-meta dark:text-panel-dim">
						{repo || t("disconnected")}
					</span>
					<span className="block truncate text-[10px] text-meta dark:text-panel-dim">
						{repo ? (
							t("disconnected")
						) : (
							<span className="font-mono">{shortRevision(skill.sourceRevision)}</span>
						)}
					</span>
				</span>
			</span>
		);
	}
	return (
		<span
			className="flex min-w-0 items-center gap-2"
			title={t("syncedTitle", {
				...origin,
				source: skill.sourceName ?? t("aRepository"),
			})}
		>
			<SourceHostTile kind={skill.sourceKind ?? "github"} size={20} />
			<span className="min-w-0">
				<span className="block truncate text-[11px] text-foreground">
					{skill.sourceName ?? t("repository")}
				</span>
				{skill.sourceRevision && (
					<span className="block truncate font-mono text-[10px] text-meta dark:text-panel-dim">
						{shortRevision(skill.sourceRevision)}
					</span>
				)}
			</span>
		</span>
	);
}

export default function SkillTable({
	mode,
	skills,
	isLoading,
	search,
	onClearSearch,
	onDelete,
}: SkillTableProps) {
	const t = useTranslations("skills.table");
	const ts = useTranslations("skills");
	const tc = useTranslations("common");
	const router = useRouter();
	const groupTree = buildGroupTree(skills);
	const deleteSkill = useSkillsStore((state) => state.deleteSkill);
	const removeSkillBinding = useAgentsStore((state) => state.removeSkillBinding);
	const getSkill = useSkillsStore((state) => state.getSkill);
	const createSkill = useSkillsStore((state) => state.createSkill);
	const workspaceSkills = useSkillsStore((state) => state.skills);
	const [bulkOpen, setBulkOpen] = useState(false);
	const [bulkItems, setBulkItems] = useState<BulkConfirmItem[]>([]);
	const [bulkDetachesAgents, setBulkDetachesAgents] = useState(false);
	const orderedSkills = flattenGroupTree(groupTree);
	const longPress = useLongPress();
	const selection = useRowSelection({
		orderedIds: orderedSkills.map((skill) => skill.id),
		eligibleIds: orderedSkills
			.filter((skill) => skill.canManage)
			.map((skill) => skill.id),
	});
	const selectedSkills = orderedSkills.filter((skill) =>
		selection.selectedIds.has(skill.id),
	);
	const prepareBulkDelete = async () => {
		const checks = await Promise.allSettled(
			selectedSkills.map((skill) => skillsApi.listSkillAgents(skill.id)),
		);
		let hasAssignments = false;
		setBulkItems(
			selectedSkills.map((skill, index) => {
				const result = checks.at(index);
				if (!result || result.status === "rejected") {
					return {
						id: skill.id,
						name: skill.name,
						blockedReason: t("bulk.verifyFailed"),
					};
				}
				const count = result.value.length;
				if (count > 0) hasAssignments = true;
				return {
					id: skill.id,
					name: skill.name,
					note: count > 0 ? t("bulk.willDetach", { count }) : undefined,
				};
			}),
		);
		setBulkDetachesAgents(hasAssignments);
		setBulkOpen(true);
	};

	const duplicateSkill = async (skill: SkillSummary) => {
		try {
			const full = await getSkill(skill.id);
			if (full.files.length > 0) {
				toast.error(t("duplicate.hasFiles"));
				return;
			}
			const names = new Set(workspaceSkills.map((candidate) => candidate.name));
			for (let copyNumber = 1; copyNumber <= 999; copyNumber += 1) {
				const suffix =
					copyNumber === 1 ? "-copy" : `-copy-${copyNumber}`;
				const copyName = `${skill.name.slice(
					0,
					SKILL_NAME_MAX - suffix.length,
				)}${suffix}`;
				if (names.has(copyName)) continue;
				const fields = splitSkillMarkdown(full.content);
				const content = fields
					? composeSkillMarkdown({ ...fields, name: copyName })
					: full.content.replace(
							/^name:[ \t]*.*$/m,
							`name: ${yamlScalar(copyName)}`,
						);
				try {
					const created = await createSkill({
						content,
						files: [],
						group: full.group,
						emoji: full.emoji,
						color: full.color,
						visibility: full.visibility,
						teamIds: full.teamIds,
					});
					toast.success(t("duplicate.success", { name: created.name }));
					router.push(`/skills/${created.id}?edit=1`);
					return;
				} catch (error: unknown) {
					if (toApiError(error).status !== 409) throw error;
					names.add(copyName);
				}
			}
			throw new Error(t("duplicate.noName"));
		} catch (error: unknown) {
			toast.error(getApiErrorMessage(error, t("duplicate.error")));
		}
	};

	const masterCheckbox = !selection.selectionMode ? (
		<Checkbox
			checked={
				selection.allSelected
					? true
					: selection.someSelected
						? "indeterminate"
						: false
			}
			aria-label={selection.allSelected ? t("unselectAll") : t("selectAllAria")}
			onCheckedChange={selection.toggleAll}
		/>
	) : null;

	const columns: DataTableColumn<SkillSummary>[] = [
		{
			key: "name",
			header: selection.selectionMode ? (
				""
			) : (
				<span className="flex items-center gap-2.5">
					{masterCheckbox}
					<button
						type="button"
						onClick={selection.toggleAll}
						className="cursor-pointer text-[12px]! font-semibold text-foreground hover:text-brand"
					>
						{t("selectAll")}
					</button>
				</span>
			),
			width: "minmax(220px, 1.5fr)",
			sortValue: (skill) => skill.name,
			sortLabel: tc("name"),
			cell: (skill) => (
				<div className="flex min-w-0 items-center gap-2.5">
					<SelectableLeading
						selected={selection.isSelected(skill.id)}
						selectionMode={selection.selectionMode}
						disabled={!skill.canManage}
						label={t("selectOne", { name: skill.name })}
						onToggle={(shiftKey) => {
							selection.toggle(skill.id, shiftKey);
						}}
						className="size-6"
					>
						<SkillAvatar
							skillId={skill.id}
							name={skill.name}
							emoji={skill.emoji}
							color={skill.color}
							imageRevision={skill.imageRevision}
							size="xs"
						/>
					</SelectableLeading>
					<div className="min-w-0">
						<div className="flex min-w-0 items-center gap-2">
							<span className="truncate text-[12.5px] font-semibold text-foreground dark:text-foreground">
								{skill.name}
							</span>
							{skill.missingUpstream && (
								<span
									title={t("goneUpstreamTitle")}
									className="shrink-0 whitespace-nowrap rounded-[4px] bg-neutral-bg px-1.5 py-px text-[9px] font-semibold text-subtle dark:bg-white/10"
								>
									{t("goneUpstream")}
								</span>
							)}
						</div>
						<div className="mt-px truncate text-[12px] text-subtle dark:text-muted-foreground">
							{skill.description}
						</div>
					</div>
				</div>
			),
		},
		{
			key: "source",
			header: t("columns.source"),
			width: "200px",
			mobileWidth: "auto",
			sortValue: (skill) =>
				isSourced(skill) ? repoLabel(skill.sourceUrl) : "in-app",
			cell: (skill) => <SourceCell skill={skill} />,
		},
		{
			key: "visibility",
			header: t("columns.visibility"),
			width: "164px",
			sortValue: (skill) => skill.visibility,
			cell: (skill) => (
				<VisibilityBadge
					visibility={skill.visibility}
					teamIds={skill.teamIds}
				/>
			),
		},
		{
			key: "requires",
			header: t("columns.requires"),
			width: "128px",
			// The constraint, not a boolean. Almost every skill runs anywhere, so
			// a `false` column would be a column of "no" with the answer hidden
			// among it; marking only the exceptions means the eye lands on the
			// rows that actually restrict which agent can use them. Same rule the
			// chip follows everywhere else it appears.
			sortValue: (skill) => skill.scriptCount,
			cell: (skill) =>
				skill.scriptCount > 0 ? (
					<SkillRequirementChip scriptCount={skill.scriptCount} />
				) : (
					<span
						title={t("instructionsOnlyTitle")}
						className="text-[11px] text-ghost dark:text-panel-dim"
					>
						{tc("none")}
					</span>
				),
		},
		{
			key: "used",
			header: t("columns.usedBy"),
			width: "110px",
			sortValue: (skill) => skill.agents.length,
			cell: (skill) => <UsedByAvatars agents={skill.agents} interactive />,
		},
		{
			key: "updated",
			header: t("columns.updated"),
			width: "100px",
			sortValue: (skill) => new Date(skill.updatedAt),
			cell: (skill) => (
				<span className="font-mono text-[11px] text-meta dark:text-panel-dim">
					{relativeTime(skill.updatedAt)}
				</span>
			),
		},
		{
			key: "actions",
			header: "",
			width: "96px",
			mobileWidth: "auto",
			cell: (skill) => {
				const canEdit = skill.canEdit || skill.canManage;
				const menuItems = [
					...(skill.fileCount === 0 && canEdit
						? [
								{
									label: t("duplicate.action"),
									icon: <Copy />,
									onClick: () => {
										void duplicateSkill(skill);
									},
								},
							]
						: []),
					...(skill.canManage
						? [
								...(skill.fileCount === 0 ? [{ separator: true as const }] : []),
								{
									label: ts("delete.confirm"),
									icon: <Trash2 />,
									destructive: true,
									onClick: () => {
										onDelete(skill);
									},
								},
							]
						: []),
				];
				return (
					<div
						className="flex items-center justify-end gap-1.5"
						// The row itself is clickable — keep action clicks off it.
						onClick={(e) => {
							e.stopPropagation();
						}}
					>
						<RowActionLink
							href={`/skills/${skill.id}${canEdit ? "?edit=1" : ""}`}
						>
							{canEdit ? tc("edit") : tc("open")}
						</RowActionLink>
						{menuItems.length > 0 && <DropdownMenu items={menuItems} />}
					</div>
				);
			},
		},
	];

	const emptyMessage = search ? (
		<span>
			{t("noMatch", { search })}{" "}
			<button
				type="button"
				onClick={onClearSearch}
				className="cursor-pointer font-semibold text-brand hover:underline dark:text-panel-terminal"
			>
				{t("clearSearch")}
			</button>
		</span>
	) : (
		t("noSkills")
	);

	const bulkConfirmCopy = {
		title: t("bulk.title"),
		description: t("bulk.description"),
		confirmLabel: tc("delete"),
		busyLabel: tc("deleting"),
		acknowledgement: bulkDetachesAgents ? t("bulk.acknowledgement") : undefined,
	};

	if (mode === "cards") {
		if (isLoading) return <ContentLoader />;
		if (skills.length === 0) {
			return (
				<div className="flex min-h-48 items-center justify-center rounded-[10px] border border-dashed border-border px-6 text-center text-[13px] text-subtle">
					{emptyMessage}
				</div>
			);
		}

		return (
			<>
				<BulkActionBar
					selectedCount={selection.selectedCount}
					totalCount={orderedSkills.filter((skill) => skill.canManage).length}
					allSelected={selection.allSelected}
					someSelected={selection.someSelected}
					onToggleAll={selection.toggleAll}
					onClear={selection.clear}
					actionLabel={tc("delete")}
					onAction={() => {
						void prepareBulkDelete();
					}}
					showWhenEmpty
				/>
				<GroupedCardTree
				tree={groupTree}
				storageKey="skills:card-group"
				renderItem={(skill, index) => (
					<article
						key={skill.id}
						className={`group relative flex min-h-[200px] animate-in flex-col rounded-xl border bg-white p-4 fade-in slide-in-from-bottom-3 transition-[border-color,box-shadow] duration-400 ease-out hover:shadow-[0_3px_10px_rgba(0,0,0,0.06)] dark:bg-card ${
							selection.isSelected(skill.id)
								? "border-brand/45 shadow-[inset_0_0_0_1px_rgba(227,143,87,0.12)] dark:border-brand/60"
								: "border-hairline hover:border-border-hover dark:border-white/10 dark:hover:border-white/20"
						}`}
						style={{
							animationDelay: `${index * 40}ms`,
							animationFillMode: "both",
						}}
					>
						<Link
							href={`/skills/${skill.id}`}
							{...longPress.bind(
								skill.canManage
									? () => {
											if (!selection.isSelected(skill.id)) {
												selection.toggle(skill.id);
											}
										}
									: undefined,
							)}
							onClickCapture={longPress.onClickCapture}
							onClick={(event) => {
								if (!selection.selectionMode || !skill.canManage) return;
								event.preventDefault();
								selection.toggle(skill.id, event.shiftKey);
							}}
							className={`absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
								skill.canManage ? LONG_PRESS_TARGET_CLASS : ""
							}`}
						>
							<span className="sr-only">{t("openSkill", { name: skill.name })}</span>
						</Link>
						<div className="pointer-events-none flex min-w-0 flex-wrap items-start justify-between gap-2">
							<div className="flex min-w-[120px] flex-1 items-start gap-2.5">
								<SelectableLeading
									selected={selection.isSelected(skill.id)}
									selectionMode={selection.selectionMode}
									disabled={!skill.canManage}
									label={t("selectOne", { name: skill.name })}
									onToggle={(shiftKey) => {
										selection.toggle(skill.id, shiftKey);
									}}
									className="pointer-events-auto z-10 size-8"
								>
									<SkillAvatar
										skillId={skill.id}
										name={skill.name}
										emoji={skill.emoji}
										color={skill.color}
										imageRevision={skill.imageRevision}
										size="sm"
									/>
								</SelectableLeading>
								<div className="min-w-0">
									<h2 className="truncate font-mono text-[13.5px] font-semibold text-foreground dark:text-foreground">
										{skill.name}
									</h2>
									<div className="mt-2">
										<SourceCell skill={skill} />
									</div>
								</div>
							</div>
							<div className="ml-auto flex max-w-full shrink-0 flex-wrap justify-end gap-1">
								{skill.missingUpstream && (
									<span className="whitespace-nowrap rounded-[4px] bg-neutral-bg px-1.5 py-px text-[9px] font-semibold text-subtle dark:bg-white/10">
										{t("goneUpstream")}
									</span>
								)}
							</div>
						</div>
						<p className="pointer-events-none mt-3 line-clamp-3 min-h-[57px] flex-1 text-[12.5px] leading-[1.5] text-subtle dark:text-muted-foreground">
							{skill.description}
						</p>
						<div className="pointer-events-none mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 dark:border-white/5">
							<div>
								{skill.scriptCount > 0 ? (
									<SkillRequirementChip scriptCount={skill.scriptCount} />
								) : (
									<span className="text-[11px] text-ghost dark:text-panel-dim">
										{t("instructionsOnly")}
									</span>
								)}
							</div>
							<UsedByAvatars agents={skill.agents} />
						</div>
						<div className="relative z-10 mt-3 flex items-center justify-between">
							<span className="pointer-events-none font-mono text-[10.5px] text-meta dark:text-panel-dim">
								{t("updatedAgo", { time: relativeTime(skill.updatedAt) })}
							</span>
							<DropdownMenu
								items={[
									{
										label:
											skill.canEdit || skill.canManage ? tc("edit") : tc("open"),
										icon: <Pencil />,
										href: `/skills/${skill.id}${
											skill.canEdit || skill.canManage ? "?edit=1" : ""
										}`,
									},
									...(skill.fileCount === 0 &&
									(skill.canEdit || skill.canManage)
										? [
												{
													label: t("duplicate.action"),
													icon: <Copy />,
													onClick: () => {
														void duplicateSkill(skill);
													},
												},
											]
										: []),
									...(skill.canManage
										? [
												{ separator: true as const },
												{
													label: ts("delete.confirm"),
													icon: <Trash2 />,
													destructive: true,
													onClick: () => {
														onDelete(skill);
													},
												},
											]
										: []),
								]}
							/>
						</div>
					</article>
				)}
				/>
				<BulkConfirmDialog
					open={bulkOpen}
					onOpenChange={setBulkOpen}
					{...bulkConfirmCopy}
					items={bulkItems}
					onConfirm={async (items) => {
						const results = await Promise.allSettled(
							items.map((item) =>
								deleteSkill(item.id, { detachAgents: true }),
							),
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
									message: getApiErrorMessage(result.reason, t("bulk.deleteFailed")),
								});
						});
						succeeded.forEach(removeSkillBinding);
						selection.remove(succeeded);
						return failures;
					}}
				/>
			</>
		);
	}

	return (
		<>
			<BulkActionBar
				selectedCount={selection.selectedCount}
				totalCount={orderedSkills.filter((skill) => skill.canManage).length}
				allSelected={selection.allSelected}
				someSelected={selection.someSelected}
				onToggleAll={selection.toggleAll}
				onClear={selection.clear}
				actionLabel={tc("delete")}
				onAction={() => {
					void prepareBulkDelete();
				}}
			/>
			<DataTable
				columns={columns}
				rows={skills}
				rowKey={(skill) => skill.id}
				isLoading={isLoading}
				isRowSelected={(skill) => selection.isSelected(skill.id)}
				selectionMode={selection.selectionMode}
				isRowSelectable={(skill) => skill.canManage}
				onRowSelectionClick={(skill, shiftKey) => {
					selection.toggle(skill.id, shiftKey);
				}}
				scrollBody
				minTableWidth="1112px"
				bleedOnNarrow
				groupTree={{
					...groupTree,
					storageKey: "skills:table-group",
				}}
				onRowClick={(skill) => {
					router.push(`/skills/${skill.id}`);
				}}
				emptyMessage={emptyMessage}
			/>
			<BulkConfirmDialog
				open={bulkOpen}
				onOpenChange={setBulkOpen}
				{...bulkConfirmCopy}
				items={bulkItems}
				onConfirm={async (items) => {
					const results = await Promise.allSettled(
						items.map((item) =>
							deleteSkill(item.id, { detachAgents: true }),
						),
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
								message: getApiErrorMessage(result.reason, t("bulk.deleteFailed")),
							});
					});
					succeeded.forEach(removeSkillBinding);
					selection.remove(succeeded);
					return failures;
				}}
			/>
		</>
	);
}
