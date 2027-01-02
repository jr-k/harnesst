"use client";

import { type ReactNode, useMemo, useState } from "react";
import Link from "next/link";
import {
	Building2,
	ChevronRight,
	Folder,
	GripVertical,
	LockKeyhole,
	MoreHorizontal,
	Pencil,
	Plus,
	Trash2,
	Users,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { isListedTrigger } from "@/lib/project-folders";
import { toast } from "sonner";

import { ProjectDialog } from "@/components/layout/app-sidebar/project-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { ProjectDndRow } from "@/components/projects/project-dnd-row";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { GroupExpansionToggle } from "@/components/ui/group-expansion-toggle";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { getApiErrorMessage } from "@/lib/api/errors";
import { groupTreeStorageKeys, useGroupExpanded } from "@/lib/group-expansion";
import { buildGroupTree, type GroupNode } from "@/lib/groups";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type { Project, ProjectTree } from "@/types/projects";

const VISIBILITY = {
	personal: { labelKey: "personal", icon: LockKeyhole },
	teams: { labelKey: "teams", icon: Users },
	workspace: { labelKey: "workspace", icon: Building2 },
} as const;

const GROUP_STORAGE_KEY = "projects:list-group";

/** Groups list their projects in the user's own order, not by name. */
function keepUserOrder(
	node: GroupNode<ProjectTree>,
	rank: Map<string, number>,
): GroupNode<ProjectTree> {
	return {
		...node,
		items: [...node.items].sort(
			(a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0),
		),
		children: node.children.map((child) => keepUserOrder(child, rank)),
	};
}

function ProjectGroupRows({
	node,
	storageKey,
	renderRow,
}: {
	node: GroupNode<ProjectTree>;
	storageKey: string;
	renderRow: (project: ProjectTree, depth: number) => ReactNode;
}) {
	const [expanded, toggle] = useGroupExpanded(storageKey);
	return (
		<>
			<li className="border-b border-hairline last:border-b-0 dark:border-white/5">
				<button
					type="button"
					aria-expanded={expanded}
					onClick={toggle}
					style={{ paddingLeft: `${18 + node.depth * 20}px` }}
					className="flex w-full cursor-pointer items-center gap-2 bg-sidebar py-[9px] pr-[18px] text-left transition-colors hover:bg-hover dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
				>
					<ChevronRight
						className={cn(
							"size-3.5 shrink-0 text-meta transition-transform",
							expanded && "rotate-90",
						)}
					/>
					<Folder className="size-3.5 shrink-0 text-meta" />
					<span className="min-w-0 truncate text-[12px] font-medium text-subtle dark:text-panel-dim">
						{node.name}
					</span>
					<span className="font-mono text-[10.5px] text-meta dark:text-panel-dim">
						{node.count}
					</span>
				</button>
			</li>
			{expanded && (
				<>
					{node.items.map((project) => renderRow(project, node.depth + 1))}
					{node.children.map((child) => (
						<ProjectGroupRows
							key={child.path}
							node={child}
							storageKey={`${storageKey}:${child.path}`}
							renderRow={renderRow}
						/>
					))}
				</>
			)}
		</>
	);
}

export default function ProjectsPage() {
	const t = useTranslations("projects.list");
	const tGroups = useTranslations("ui.groups");
	const confirm = useConfirmDialog();
	const projects = useProjectsStore((state) => state.tree);
	const isInitialized = useProjectsStore((state) => state.isInitialized);
	const deleteProject = useProjectsStore((state) => state.deleteProject);
	const [search, setSearch] = useQueryParamState("q");
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<Project | null>(null);

	const order = useMemo(() => projects.map((project) => project.id), [projects]);
	const needle = search.trim().toLocaleLowerCase();
	const shown = useMemo(
		() =>
			needle
				? projects.filter(
						(project) =>
							project.name.toLocaleLowerCase().includes(needle) ||
							project.description.toLocaleLowerCase().includes(needle) ||
							(project.group ?? "").toLocaleLowerCase().includes(needle),
					)
				: projects,
		[needle, projects],
	);
	const groupTree = useMemo(() => {
		const rank = new Map(order.map((id, index) => [id, index]));
		const tree = buildGroupTree(shown);
		return {
			groups: tree.groups.map((group) => keepUserOrder(group, rank)),
			ungrouped: shown.filter((project) => !project.group),
		};
	}, [order, shown]);

	const openDialog = (project: Project | null) => {
		setEditing(project);
		setDialogOpen(true);
	};

	const remove = async (project: ProjectTree) => {
		const accepted = await confirm({
			title: t("deleteConfirm.title", { name: project.name }),
			description: t("deleteConfirm.description"),
			confirmLabel: t("deleteProject"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteProject(project.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteFailed")));
		}
	};

	const listClass =
		"overflow-hidden rounded-[10px] border border-border bg-card dark:border-white/[0.07]";

	const renderRow = (project: ProjectTree, depth = 0) => {
		const visibility = VISIBILITY[project.visibility];
		const VisibilityIcon = visibility.icon;
		return (
			<li
				key={project.id}
				className="group/project border-b border-border last:border-b-0 dark:border-white/[0.07]"
			>
				<ProjectDndRow
					drag={{ kind: "project", projectId: project.id, project }}
					drop={{
						key: `page:project:${project.id}`,
						target: { kind: "project", projectId: project.id, order },
						project,
					}}
					style={depth > 0 ? { paddingLeft: `${depth * 20}px` } : undefined}
					lineInset={depth * 20}
					className="flex items-center transition-colors hover:bg-hover dark:hover:bg-white/[0.03]"
				>
					<span
						aria-hidden
						className="flex w-7 shrink-0 cursor-grab justify-center self-stretch pl-1 text-faint opacity-0 transition-opacity group-hover/project:opacity-100 max-md:hidden"
					>
						<GripVertical className="size-3.5 self-center" />
					</span>
					<Link
						href={`/projects/${project.id}`}
						className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-2 max-md:pl-4"
					>
						<ProjectGlyph
							project={project}
							className="size-5 text-[16px]"
							folderClassName="size-[18px] text-meta"
						/>
						<span className="min-w-0 flex-1">
							<span className="block truncate text-[13px] font-medium text-foreground">
								{project.name}
							</span>
							{project.description && (
								<span className="mt-0.5 block truncate text-[12px] text-meta">
									{project.description}
								</span>
							)}
						</span>
						<span className="hidden shrink-0 text-[12px] text-meta tabular-nums sm:block">
							{project.triggers.some(isListedTrigger)
								? t("countsWithTriggers", {
										conversations: project.threads.length,
										triggers: project.triggers.filter(isListedTrigger).length,
									})
								: t("counts", { conversations: project.threads.length })}
						</span>
						<span className="flex w-24 shrink-0 items-center gap-1.5 text-[12px] text-meta max-sm:w-auto">
							<VisibilityIcon className="size-3.5 shrink-0" />
							<span className="max-sm:hidden">
								{t(`visibility.${visibility.labelKey}`)}
							</span>
						</span>
					</Link>
					<div className="w-10 shrink-0 pr-2">
						{project.canManage && (
							<DropdownMenu
								align="end"
								trigger={
									<button
										type="button"
										aria-label={t("moreOptions", { name: project.name })}
										className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/project:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
									>
										<MoreHorizontal className="size-4" />
									</button>
								}
								items={[
									{
										label: t("editProject"),
										icon: <Pencil />,
										onClick: () => {
											openDialog(project);
										},
									},
									{
										label: t("deleteProject"),
										icon: <Trash2 />,
										destructive: true,
										onClick: () => {
											void remove(project);
										},
									},
								]}
							/>
						)}
					</div>
				</ProjectDndRow>
			</li>
		);
	};

	return (
		<WorkspacePage
			slug="projects"
			title={t("title")}
			intro={t("intro")}
			search={{
				placeholder: t("searchPlaceholder"),
				value: search,
				onChange: setSearch,
			}}
			actions={
				<WorkspaceTopBarButton
					aria-label={t("newProject")}
					title={t("newProject")}
					className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
					onClick={() => {
						openDialog(null);
					}}
				>
					<Plus className="size-3.5" />
					<span className="hidden lg:inline">{t("newProject")}</span>
				</WorkspaceTopBarButton>
			}
		>
			{!isInitialized ? (
				<div className="h-40 animate-pulse rounded-[10px] border border-border bg-card dark:border-white/[0.07]" />
			) : projects.length === 0 ? (
				<div className="flex flex-col items-center rounded-[10px] border border-border bg-card px-6 py-12 text-center dark:border-white/[0.07]">
					<Folder className="size-6 text-faint" />
					<p className="mt-3 text-[13px] font-semibold text-foreground">
						{t("empty.title")}
					</p>
					<p className="mt-1 max-w-72 text-[12px] leading-5 text-meta">
						{t("empty.description")}
					</p>
					<button
						type="button"
						onClick={() => {
							openDialog(null);
						}}
						className="mt-4 inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
					>
						<Plus className="size-3.5" />
						{t("createProject")}
					</button>
				</div>
			) : shown.length === 0 ? (
				<p className="rounded-[10px] border border-border bg-card px-4 py-6 text-center text-[12.5px] text-meta dark:border-white/[0.07]">
					{t("noMatch")}
				</p>
			) : groupTree.groups.length === 0 ? (
				<ul className={listClass}>{shown.map((project) => renderRow(project))}</ul>
			) : (
				<>
					<GroupExpansionToggle
						storageKeys={groupTreeStorageKeys(
							groupTree,
							(path) => `${GROUP_STORAGE_KEY}:${path}`,
						)}
						className="mb-2"
					/>
					<ul className={listClass}>
						{groupTree.groups.map((group) => (
							<ProjectGroupRows
								key={group.path}
								node={group}
								storageKey={`${GROUP_STORAGE_KEY}:${group.path}`}
								renderRow={renderRow}
							/>
						))}
						{groupTree.ungrouped.length > 0 && (
							<ProjectGroupRows
								node={{
									name: tGroups("defaultGroup"),
									path: "__ungrouped__",
									depth: 0,
									items: groupTree.ungrouped,
									children: [],
									count: groupTree.ungrouped.length,
								}}
								storageKey={`${GROUP_STORAGE_KEY}:__ungrouped__`}
								renderRow={renderRow}
							/>
						)}
					</ul>
				</>
			)}
			<ProjectDialog open={dialogOpen} onOpenChange={setDialogOpen} project={editing} />
		</WorkspacePage>
	);
}
