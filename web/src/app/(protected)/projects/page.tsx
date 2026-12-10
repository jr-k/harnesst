"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
	Building2,
	Folder,
	GripVertical,
	LockKeyhole,
	MoreHorizontal,
	Pencil,
	Plus,
	Trash2,
	Users,
} from "lucide-react";
import { toast } from "sonner";

import { ProjectDialog } from "@/components/layout/app-sidebar/project-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { ProjectDndRow } from "@/components/projects/project-dnd-row";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useProjectsStore } from "@/stores/projects-store";
import type { Project, ProjectTree } from "@/types/projects";

const VISIBILITY = {
	personal: { label: "Personal", icon: LockKeyhole },
	teams: { label: "Teams", icon: Users },
	workspace: { label: "Workspace", icon: Building2 },
} as const;

const plural = (count: number, word: string) =>
	`${count} ${word}${count === 1 ? "" : "s"}`;

export default function ProjectsPage() {
	const confirm = useConfirmDialog();
	const projects = useProjectsStore((state) => state.tree);
	const isInitialized = useProjectsStore((state) => state.isInitialized);
	const deleteProject = useProjectsStore((state) => state.deleteProject);
	const [search, setSearch] = useQueryParamState("q");
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<Project | null>(null);

	const order = useMemo(() => projects.map((project) => project.id), [projects]);
	const needle = search.trim().toLocaleLowerCase();
	const shown = needle
		? projects.filter(
				(project) =>
					project.name.toLocaleLowerCase().includes(needle) ||
					project.description.toLocaleLowerCase().includes(needle),
			)
		: projects;

	const openDialog = (project: Project | null) => {
		setEditing(project);
		setDialogOpen(true);
	};

	const remove = async (project: ProjectTree) => {
		const accepted = await confirm({
			title: `Delete ${project.name}?`,
			description:
				"Conversations and triggers will be detached from this project. This cannot be undone.",
			confirmLabel: "Delete project",
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteProject(project.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, "The project could not be deleted."));
		}
	};

	return (
		<WorkspacePage
			slug="projects"
			title="Projects"
			intro="Conversations, triggers and shared context grouped by project. Drag a project to change its place in your list and in the sidebar."
			search={{
				placeholder: "Search projects…",
				value: search,
				onChange: setSearch,
			}}
			actions={
				<WorkspaceTopBarButton
					aria-label="New project"
					title="New project"
					className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
					onClick={() => {
						openDialog(null);
					}}
				>
					<Plus className="size-3.5" />
					<span className="hidden lg:inline">New project</span>
				</WorkspaceTopBarButton>
			}
		>
			{!isInitialized ? (
				<div className="h-40 animate-pulse rounded-[10px] border border-border bg-card dark:border-white/[0.07]" />
			) : projects.length === 0 ? (
				<div className="flex flex-col items-center rounded-[10px] border border-border bg-card px-6 py-12 text-center dark:border-white/[0.07]">
					<Folder className="size-6 text-faint" />
					<p className="mt-3 text-[13px] font-semibold text-foreground">
						No projects yet
					</p>
					<p className="mt-1 max-w-72 text-[12px] leading-5 text-meta">
						A project keeps related conversations, triggers and context files together.
					</p>
					<button
						type="button"
						onClick={() => {
							openDialog(null);
						}}
						className="mt-4 inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
					>
						<Plus className="size-3.5" />
						Create project
					</button>
				</div>
			) : shown.length === 0 ? (
				<p className="rounded-[10px] border border-border bg-card px-4 py-6 text-center text-[12.5px] text-meta dark:border-white/[0.07]">
					No project matches this search.
				</p>
			) : (
				<ul className="overflow-hidden rounded-[10px] border border-border bg-card dark:border-white/[0.07]">
					{shown.map((project) => {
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
										{project.emoji ? (
											<span
												aria-hidden
												className="flex size-5 shrink-0 items-center justify-center text-[16px]"
											>
												{project.emoji}
											</span>
										) : (
											<Folder className="size-[18px] shrink-0 text-meta" />
										)}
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
											{plural(project.threads.length, "conversation")}
											{project.triggers.length > 0 &&
												` / ${plural(project.triggers.length, "trigger")}`}
										</span>
										<span className="flex w-24 shrink-0 items-center gap-1.5 text-[12px] text-meta max-sm:w-auto">
											<VisibilityIcon className="size-3.5 shrink-0" />
											<span className="max-sm:hidden">{visibility.label}</span>
										</span>
									</Link>
									<div className="w-10 shrink-0 pr-2">
										{project.canManage && (
											<DropdownMenu
												align="end"
												trigger={
													<button
														type="button"
														aria-label={`More options for ${project.name}`}
														className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-meta opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/project:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100 dark:hover:bg-white/10"
													>
														<MoreHorizontal className="size-4" />
													</button>
												}
												items={[
													{
														label: "Edit project",
														icon: <Pencil />,
														onClick: () => {
															openDialog(project);
														},
													},
													{
														label: "Delete project",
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
					})}
				</ul>
			)}
			<ProjectDialog open={dialogOpen} onOpenChange={setDialogOpen} project={editing} />
		</WorkspacePage>
	);
}
