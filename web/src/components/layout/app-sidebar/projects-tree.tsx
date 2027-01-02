"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { IntentPrefetchLink } from "@/components/ui/intent-prefetch-link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
	AlarmClock,
	Archive,
	ArchiveRestore,
	Check,
	CircleCheck,
	ChevronDown,
	ChevronRight,
	Folder,
	FolderInput,
	FolderPlus,
	Mail,
	MailOpen,
	MoreVertical,
	Palette,
	Pencil,
	Plus,
	SquarePen,
	Star,
	StarOff,
	Trash2,
	Undo2,
} from "lucide-react";
import { toast } from "sonner";

import { ThreadTagBadge } from "@/components/threads/thread-tag";
import { ProjectDndRow } from "@/components/projects/project-dnd-row";
import { type DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import {
	FolderColorPopover,
	FolderIcon,
	useFolderColorPicker,
} from "@/components/ui/folder-color";
import {
	ThreadAwaitingBadge,
	ThreadRunningBadge,
	ThreadUnreadBadge,
} from "@/components/ui/thread-unread-badge";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as threadsApi from "@/lib/api/resources/threads";
import {
	compareFolders,
	compareThreads,
	groupTriggerThreads,
	isListedTrigger,
	itemsUnderFolder,
	type ProjectTriggerGroup,
	TRIGGER_GROUP_PAGE_SIZE,
} from "@/lib/project-folders";
import { isDesktop } from "@/lib/desktop";
import {
	matchesTagFilter,
	TAG_FILTER_ALL,
	type ThreadTagFilter,
} from "@/lib/thread-tags";
import { cn } from "@/lib/utils";
import { navigateWithUnsavedChanges } from "@/hooks/use-unsaved-changes-warning";
import { useThreadTagMenuItem } from "@/hooks/use-thread-tag-menu";
import { useArchiveThreads } from "@/hooks/use-archive-threads";
import { useAgentsStore } from "@/stores/agents-store";
import { useArchiveTriggers } from "@/hooks/use-archive-triggers";
import { useArchivedThreadsStore } from "@/stores/archived-threads-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type {
	ArchivedProjectThread,
	Project,
	ProjectFolder,
	ProjectThread,
	ProjectTree,
	ProjectTrigger,
} from "@/types/projects";
import { ConversationCompletionButton } from "./conversation-completion-button";
import { FolderDialog } from "./folder-dialog";
import { ProjectDialog } from "./project-dialog";
import {
	useAccessMenuItem,
	useWorkspaceTeams,
	VisibilityIcon,
} from "./resource-access";
import {
	RenameThreadDialog,
	type RenameThreadTarget,
} from "./rename-thread-dialog";
import {
	ThreadPlacementDialog,
	type ThreadPlacementTarget,
} from "./thread-placement-dialog";
import {
	TriggerPlacementDialog,
	type TriggerPlacementTarget,
} from "./trigger-placement-dialog";

const expandedStorageKey = (workspaceId: string) =>
	`harnesst:projects-expanded:${workspaceId}`;

export type ThreadCompletionFilter = "mixed" | "uncompleted" | "completed";

function matchesCompletionFilter(
	thread: ProjectThread,
	filter: ThreadCompletionFilter,
) {
	if (filter === "mixed") return true;
	if (filter === "completed") return thread.completedAt !== null;
	return thread.completedAt === null;
}

/** Whether a trigger with no conversation to show keeps its row. One that no
 * longer fires has nothing to offer a list narrowed by completion. */
function showsEmptyTrigger(
	trigger: ProjectTrigger,
	filter: ThreadCompletionFilter,
	showArchived: boolean,
) {
	if (!isListedTrigger(trigger)) return showArchived;
	return trigger.isActive || filter === "mixed";
}

export type ProjectVisibilityFilter = "all" | Project["visibility"];

const NO_ARCHIVED_THREADS: ArchivedProjectThread[] = [];

const isArchived = (
	thread: ProjectThread | ArchivedProjectThread,
): thread is ArchivedProjectThread => "archivedAt" in thread;

type FolderDialogState = {
	project: ProjectTree;
	folder: ProjectFolder | null;
	parentId: string | null;
} | null;

export function ProjectsTree({
	pathname,
	tagFilter,
	completionFilter,
	visibilityFilter,
	closeMobile,
}: {
	pathname: string;
	tagFilter: ThreadTagFilter;
	completionFilter: ThreadCompletionFilter;
	visibilityFilter: ProjectVisibilityFilter;
	closeMobile: () => void;
}) {
	const t = useTranslations("layout.projectsTree");
	const tThread = useTranslations("layout.thread");
	const router = useRouter();
	const confirm = useConfirmDialog();
	const workspaceId =
		useWorkspacesStore((state) => state.activeWorkspaceId) ?? "unknown";
	const projects = useProjectsStore((state) => state.tree);
	const showArchived = useArchivedThreadsStore((state) => state.showArchived);
	const loadedArchivedThreads = useProjectsStore(
		(state) => state.archivedThreads,
	);
	const archivedThreads = showArchived
		? loadedArchivedThreads
		: NO_ARCHIVED_THREADS;
	const projectOrder = useMemo(
		() => projects.map((project) => project.id),
		[projects],
	);
	const visibleProjects =
		visibilityFilter === "all"
			? projects
			: projects.filter((project) => project.visibility === visibilityFilter);
	const favoriteProjects = visibleProjects.filter(
		(project) => project.isFavorite,
	);
	const otherProjects = visibleProjects.filter(
		(project) => !project.isFavorite,
	);
	// Section labels only once something is pinned; otherwise the list reads
	// as before.
	const projectEntries: (
		| { kind: "label"; label: string }
		| { kind: "project"; project: ProjectTree }
	)[] =
		favoriteProjects.length === 0
			? otherProjects.map((project) => ({ kind: "project", project }))
			: [
					{ kind: "label", label: t("favorites") },
					...favoriteProjects.map((project) => ({
						kind: "project" as const,
						project,
					})),
					...(otherProjects.length > 0
						? [{ kind: "label" as const, label: t("allProjects") }]
						: []),
					...otherProjects.map((project) => ({
						kind: "project" as const,
						project,
					})),
				];
	const isLoading = useProjectsStore((state) => state.isLoading);
	const deleteProject = useProjectsStore((state) => state.deleteProject);
	const deleteFolder = useProjectsStore((state) => state.deleteFolder);
	const setProjectFavorite = useProjectsStore(
		(state) => state.setProjectFavorite,
	);
	const refreshTree = useProjectsStore((state) => state.refreshTree);
	const tags = useThreadTagsStore((state) => state.tags);
	const recentThreads = useThreadsStore((state) => state.threads);
	const setThreadCompleted = useThreadsStore(
		(state) => state.setThreadCompleted,
	);
	const removeStoredThread = useThreadsStore((state) => state.removeThread);
	const canDeleteThreads = useUserStore(
		(state) => state.user?.canDeleteThreads === true,
	);
	const archiveThreads = useArchiveThreads();
	const allAgents = useAgentsStore((state) => state.agents);
	const agents = useMemo(
		() =>
			allAgents.filter(
				(agent) => !agent.isArchived && agent.currentUserPermission != null,
			),
		[allAgents],
	);
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const [projectDialogOpen, setProjectDialogOpen] = useState(false);
	const [editingProject, setEditingProject] = useState<Project | null>(null);
	const [folderDialog, setFolderDialog] = useState<FolderDialogState>(null);
	const [movingThread, setMovingThread] =
		useState<ThreadPlacementTarget | null>(null);
	const [renamingThread, setRenamingThread] =
		useState<RenameThreadTarget | null>(null);
	const [movingTrigger, setMovingTrigger] =
		useState<TriggerPlacementTarget | null>(null);
	const teams = useWorkspaceTeams();
	const accessItem = useAccessMenuItem();
	const activeProjectId = pathname.match(/^\/projects\/([^/]+)/)?.[1] ?? null;

	useEffect(() => {
		let cancelled = false;
		try {
			const value = JSON.parse(
				window.localStorage.getItem(expandedStorageKey(workspaceId)) ?? "[]",
			) as unknown;
			const next = new Set(
				Array.isArray(value)
					? value.filter((item): item is string => typeof item === "string")
					: [],
			);
			if (activeProjectId) next.add(activeProjectId);
			queueMicrotask(() => {
				if (!cancelled) setExpanded(next);
			});
		} catch {
			queueMicrotask(() => {
				if (!cancelled) setExpanded(new Set());
			});
		}
		return () => {
			cancelled = true;
		};
	}, [activeProjectId, workspaceId]);

	const toggleExpanded = (id: string) => {
		setExpanded((current) => {
			const next = new Set(current);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			window.localStorage.setItem(
				expandedStorageKey(workspaceId),
				JSON.stringify([...next]),
			);
			return next;
		});
	};

	const startConversation = (projectId: string, folderId: string | null) => {
		const lastAgent = recentThreads[0]
			? agents.find((candidate) => candidate.id === recentThreads[0]?.agentId)
			: undefined;
		const agent = lastAgent ?? agents[0];
		if (!agent) return;
		const query = new URLSearchParams({ projectId });
		if (folderId) query.set("folderId", folderId);
		void navigateWithUnsavedChanges(() => {
			router.push(`/agents/${agent.id}/chat?${query.toString()}`);
		}).then((navigated) => {
			if (navigated) closeMobile();
		});
	};

	const removeProject = async (project: ProjectTree) => {
		const accepted = await confirm({
			title: t("deleteProject.title", { name: project.name }),
			description: t("deleteProject.description"),
			confirmLabel: t("deleteProject.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteProject(project.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteProject.error")));
		}
	};

	const toggleFavorite = async (project: ProjectTree) => {
		try {
			await setProjectFavorite(project.id, !project.isFavorite);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("favoriteError")));
		}
	};

	const accessMenuItem = (project: ProjectTree): DropdownItem =>
		accessItem(
			project,
			teams,
			project.canManage
				? () => {
						setEditingProject(project);
						setProjectDialogOpen(true);
					}
				: undefined,
		);

	const removeFolder = async (folder: ProjectFolder) => {
		const accepted = await confirm({
			title: t("deleteFolder.title", { name: folder.name }),
			description: t("deleteFolder.description"),
			confirmLabel: t("deleteFolder.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteFolder(folder.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteFolder.error")));
		}
	};

	const removeThread = async (project: ProjectTree, thread: ProjectThread) => {
		const accepted = await confirm({
			title: t("deleteThread.title"),
			description: t("deleteThread.description"),
			confirmLabel: tThread("delete"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await threadsApi.deleteThread(thread.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteThread.error")));
			return;
		}
		removeStoredThread(thread.id);
		if (pathname === `/agents/${thread.agentId}/chat/${thread.id}`) {
			router.push(`/projects/${project.id}`);
		}
		await refreshTree();
	};

	const toggleCompletion = async (thread: ProjectThread) => {
		try {
			await setThreadCompleted(thread.id, thread.completedAt === null);
			await refreshTree();
		} catch (error) {
			toast.error(getApiErrorMessage(error, tThread("updateError")));
		}
	};

	if (projects.length === 0 && !isLoading) {
		return (
			<div className="px-2 py-8 text-center group-data-[collapsible=icon]:hidden">
				<Folder className="mx-auto size-5 text-sidebar-muted-highlight" />
				<p className="mt-2 text-[12px] font-medium text-sidebar-muted">
					{t("empty")}
				</p>
				<button
					type="button"
					onClick={() => {
						setEditingProject(null);
						setProjectDialogOpen(true);
					}}
					className="mt-3 inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-sidebar-foreground"
				>
					<Plus className="size-3.5" />
					{t("createProject")}
				</button>
				<ProjectDialog
					open={projectDialogOpen}
					onOpenChange={setProjectDialogOpen}
					project={editingProject}
				/>
			</div>
		);
	}

	return (
		<>
			<ul className="flex flex-col gap-px">
				<li className="mb-1">
					<button
						type="button"
						onClick={() => {
							setEditingProject(null);
							setProjectDialogOpen(true);
						}}
						className="flex h-8 w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded-[7px] px-2 text-[11.5px] font-semibold text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
					>
						<Plus className="size-3.5" />
						{t("newProject")}
					</button>
				</li>
				{visibleProjects.length === 0 && (
					<li className="px-2 py-6 text-center text-[12px] text-sidebar-muted-highlight group-data-[collapsible=icon]:hidden">
						{t("noVisibilityMatch")}
					</li>
				)}
				{projectEntries.map((entry, index) => {
					if (entry.kind === "label") {
						return (
							<li
								key={`label:${entry.label}`}
								className={cn(
									"px-2 pb-1 font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:hidden",
									index === 0 ? "pt-1" : "pt-3",
								)}
							>
								{entry.label}
							</li>
						);
					}
					const { project } = entry;
					const isOpen = expanded.has(project.id);
					const isActive = activeProjectId === project.id;
					const projectArchivedThreads = archivedThreads.filter(
						(thread) => thread.projectId === project.id,
					);
					const shownThreads = [
						...project.threads,
						...projectArchivedThreads,
					].filter(
						(thread) =>
							matchesCompletionFilter(thread, completionFilter) &&
							matchesTagFilter(thread.tagId, tagFilter, tags),
					);
					const firedTriggerIds = new Set(
						shownThreads.map((thread) => thread.triggerId),
					);
					const count =
						shownThreads.length +
						(tagFilter === TAG_FILTER_ALL
							? project.triggers.filter(
									(trigger) =>
										firedTriggerIds.has(trigger.id) ||
										showsEmptyTrigger(trigger, completionFilter, showArchived),
								).length
							: 0);
					return (
						<li key={project.id} className="group/project">
							<ProjectDndRow
								drag={{ kind: "project", projectId: project.id, project }}
								drop={{
									key: `sidebar:project:${project.id}`,
									target: { kind: "project", projectId: project.id, order: projectOrder },
									project,
									onExpand: isOpen
										? undefined
										: () => {
												toggleExpanded(project.id);
											},
								}}
								className={cn(
									"flex h-9 items-center rounded-[7px] hover:bg-sidebar-hover",
									isActive && "bg-sidebar-accent",
								)}
							>
								<button
									type="button"
									aria-label={
										isOpen
											? t("collapse", { name: project.name })
											: t("expand", { name: project.name })
									}
									aria-expanded={isOpen}
									onClick={() => {
										toggleExpanded(project.id);
									}}
									className="ml-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-sidebar-muted hover:bg-sidebar-hover"
								>
									{isOpen ? (
										<ChevronDown className="size-3.5 shrink-0 text-sidebar-muted" />
									) : (
										<ChevronRight className="size-3.5 shrink-0 text-sidebar-muted" />
									)}
								</button>
								<Link
									href={`/projects/${project.id}`}
									onClick={closeMobile}
									className="flex min-w-0 flex-1 items-center gap-2 self-stretch pr-9 text-left"
								>
									<ProjectGlyph
										project={project}
										className="size-4 text-[14px]"
										folderClassName="text-sidebar-active-icon"
									/>
									<span
										className={cn(
											"truncate text-[12.5px] text-sidebar-foreground",
											isActive ? "font-semibold" : "font-medium",
										)}
									>
										{project.name}
									</span>
									{!isOpen && <ThreadRunningBadge threads={shownThreads} />}
									<span className="ml-auto font-mono text-[10px] text-sidebar-section-label">
										{count}
									</span>
								</Link>
								<VisibilityIcon
									resource={project}
									teams={teams}
									className="group-hover/project:opacity-0"
								/>
								<DropdownMenu
									side="right"
									align="start"
									trigger={
										<button
											type="button"
											aria-label={t("moreOptions", { name: project.name })}
											className="absolute right-1 z-10 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/project:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-sidebar-accent data-[state=open]:opacity-100"
										>
											<MoreVertical className="size-3.5" />
										</button>
									}
									items={[
										{
											label: t("newConversation"),
											icon: <SquarePen />,
											onClick: () => {
												startConversation(project.id, null);
											},
										},
										...(project.canManage
											? [
													{
														label: t("newFolder"),
														icon: <FolderPlus />,
														onClick: () => {
															setFolderDialog({
																project,
																folder: null,
																parentId: null,
															});
														},
													},
												]
											: []),
										{ separator: true },
										{
											label: project.isFavorite
												? t("removeFavorite")
												: t("addFavorite"),
											icon: project.isFavorite ? <StarOff /> : <Star />,
											onClick: () => {
												void toggleFavorite(project);
											},
										},
										...(isDesktop ? [] : [accessMenuItem(project)]),
										...(project.canManage
											? [
													{
														label: t("editProject"),
														icon: <Pencil />,
														onClick: () => {
															setEditingProject(project);
															setProjectDialogOpen(true);
														},
													},
													{ separator: true as const },
													{
														label: t("deleteProject.confirm"),
														icon: <Trash2 />,
														destructive: true,
														onClick: () => {
															void removeProject(project);
														},
													},
												]
											: []),
									]}
								/>
							</ProjectDndRow>
							{isOpen && (
								<div className="ml-[15px] border-l border-sidebar-border pl-1.5 pt-px">
									<ProjectResources
										project={project}
										archivedThreads={projectArchivedThreads}
										folderId={null}
										depth={0}
										tagFilter={tagFilter}
										completionFilter={completionFilter}
										expanded={expanded}
										pathname={pathname}
										onToggleExpanded={toggleExpanded}
										onStartConversation={startConversation}
										onEditFolder={(folder) => {
											setFolderDialog({ project, folder, parentId: null });
										}}
										onCreateFolder={(parentId) => {
											setFolderDialog({
												project,
												folder: null,
												parentId,
											});
										}}
										onDeleteFolder={(folder) => {
											void removeFolder(folder);
										}}
										onMoveThread={setMovingThread}
										onRenameThread={setRenamingThread}
										onMoveTrigger={setMovingTrigger}
										onToggleCompletion={(thread) => {
											void toggleCompletion(thread);
										}}
										onArchiveThread={(thread) => {
											void archiveThreads([thread.id], !isArchived(thread));
										}}
										onDeleteThread={
											canDeleteThreads
												? (thread) => {
														void removeThread(project, thread);
													}
												: undefined
										}
										closeMobile={closeMobile}
									/>
								</div>
							)}
						</li>
					);
				})}
			</ul>
			<ProjectDialog
				open={projectDialogOpen}
				onOpenChange={setProjectDialogOpen}
				project={editingProject}
			/>
			<FolderDialog
				open={folderDialog !== null}
				onOpenChange={(open) => {
					if (!open) setFolderDialog(null);
				}}
				project={folderDialog?.project ?? null}
				folder={folderDialog?.folder ?? null}
				initialParentId={folderDialog?.parentId ?? null}
			/>
			<ThreadPlacementDialog
				open={movingThread !== null}
				onOpenChange={(open) => {
					if (!open) setMovingThread(null);
				}}
				thread={movingThread}
			/>
			<RenameThreadDialog
				thread={renamingThread}
				onOpenChange={(open) => {
					if (!open) setRenamingThread(null);
				}}
			/>
			<TriggerPlacementDialog
				open={movingTrigger !== null}
				onOpenChange={(open) => {
					if (!open) setMovingTrigger(null);
				}}
				trigger={movingTrigger}
			/>
		</>
	);
}

function ProjectResources({
	project,
	archivedThreads,
	folderId,
	depth,
	tagFilter,
	completionFilter,
	expanded,
	pathname,
	onToggleExpanded,
	onStartConversation,
	onEditFolder,
	onCreateFolder,
	onDeleteFolder,
	onMoveThread,
	onRenameThread,
	onMoveTrigger,
	onToggleCompletion,
	onArchiveThread,
	onDeleteThread,
	closeMobile,
}: {
	project: ProjectTree;
	/** Kept out of `project`, whose content drag and drop ranks. */
	archivedThreads: ArchivedProjectThread[];
	folderId: string | null;
	depth: number;
	tagFilter: ThreadTagFilter;
	completionFilter: ThreadCompletionFilter;
	expanded: Set<string>;
	pathname: string;
	onToggleExpanded: (id: string) => void;
	onStartConversation: (projectId: string, folderId: string | null) => void;
	onEditFolder: (folder: ProjectFolder) => void;
	onCreateFolder: (parentId: string) => void;
	onDeleteFolder: (folder: ProjectFolder) => void;
	onMoveThread: (thread: ThreadPlacementTarget) => void;
	onRenameThread: (thread: RenameThreadTarget) => void;
	onMoveTrigger: (trigger: TriggerPlacementTarget) => void;
	onToggleCompletion: (thread: ProjectThread) => void;
	onArchiveThread: (thread: ProjectThread) => void;
	/** Unset when the user is not allowed to delete conversations. */
	onDeleteThread?: (thread: ProjectThread) => void;
	closeMobile: () => void;
}) {
	const t = useTranslations("layout.projectsTree");
	const tThread = useTranslations("layout.thread");
	const tc = useTranslations("common");
	const setThreadReadState = useThreadsStore(
		(state) => state.setThreadReadState,
	);
	const tags = useThreadTagsStore((state) => state.tags);
	const tagItem = useThreadTagMenuItem();
	const tTrigger = useTranslations("triggers");
	const archiveTriggers = useArchiveTriggers();
	const showArchived = useArchivedThreadsStore((state) => state.showArchived);
	const updateFolder = useProjectsStore((state) => state.updateFolder);
	const [shownByGroup, setShownByGroup] = useState<Record<string, number>>({});
	const { coloring, setColoring, request, onMenuCloseAutoFocus } =
		useFolderColorPicker<string>();
	const folders = useMemo(
		() =>
			project.folders
				.filter((folder) => folder.parentId === folderId)
				.sort(compareFolders),
		[folderId, project.folders],
	);
	const shownThreads = [...project.threads, ...archivedThreads].filter(
		(thread) =>
			matchesCompletionFilter(thread, completionFilter) &&
			matchesTagFilter(thread.tagId, tagFilter, tags),
	);
	const threads = shownThreads
		.filter((thread) => thread.folderId === folderId)
		.sort(compareThreads);
	const threadEntries = groupTriggerThreads(
		threads,
		`${project.id}:${folderId ?? "root"}`,
		tagFilter === TAG_FILTER_ALL
			? project.triggers.filter((trigger) => trigger.folderId === folderId)
			: [],
		(trigger) => showsEmptyTrigger(trigger, completionFilter, showArchived),
	);
	const toggleReadState = async (thread: ProjectThread) => {
		try {
			await setThreadReadState(thread.id, !thread.isUnread);
		} catch (error) {
			toast.error(getApiErrorMessage(error, tThread("updateError")));
		}
	};

	const saveFolderColor = (folder: ProjectFolder, color: string | null) => {
		updateFolder(folder.id, { color }).catch((error: unknown) => {
			toast.error(getApiErrorMessage(error, t("folderColorError")));
		});
	};

	const renderThread = (thread: ProjectThread, grouped = false) => {
		const owned = thread.canManage;
		const archived = isArchived(thread);
		const title = thread.title?.trim() || tThread("untitled");
		const active =
			pathname === `/agents/${thread.agentId}/chat/${thread.id}`;
		return (
			<li key={thread.id} className="group/resource">
				<ProjectDndRow
					drag={
						!archived && (owned || project.canManage)
							? { kind: "thread", projectId: project.id, thread }
							: null
					}
					drop={
						grouped || archived
							? null
							: {
									key: `sidebar:thread:${thread.id}`,
									target: { kind: "thread", projectId: project.id, thread },
									project,
								}
					}
					className="rounded-[6px]"
				>
					<IntentPrefetchLink
						href={`/agents/${thread.agentId}/chat/${thread.id}`}
						onClick={closeMobile}
						className={cn(
							"flex h-8 items-center gap-2 rounded-[6px] px-1.5 pr-7 text-[11.5px] hover:bg-sidebar-hover",
							active && "bg-sidebar-accent font-semibold",
						)}
					>
						{thread.canComplete ? (
							<ConversationCompletionButton
								completed={thread.completedAt !== null}
								onToggle={() => {
									onToggleCompletion(thread);
								}}
								className="size-4"
							/>
						) : (
							<span
								className={cn(
									"flex size-4 shrink-0 items-center justify-center rounded-full border",
									thread.completedAt
										? "border-emerald-600 bg-emerald-600 text-white"
										: "border-sidebar-muted-highlight text-transparent",
								)}
							>
								<Check className="size-2.5" strokeWidth={3} />
							</span>
						)}
						<span
							className={cn(
								"truncate",
								archived ? "text-sidebar-muted" : "text-sidebar-foreground",
							)}
						>
							{title}
						</span>
						{archived && (
							<Archive
								aria-label={tThread("archived")}
								className="size-3 shrink-0 text-sidebar-muted"
							>
								<title>{tThread("archived")}</title>
							</Archive>
						)}
						{thread.isUnread && <ThreadUnreadBadge />}
						<ThreadRunningBadge threads={[thread]} />
						<ThreadAwaitingBadge
							threadId={thread.id}
							lastRunStatus={thread.lastRunStatus}
						/>
						<ThreadTagBadge
							tagId={thread.tagId}
							className="ml-auto max-w-[45%] text-sidebar-muted"
						/>
					</IntentPrefetchLink>
					<DropdownMenu
						side="right"
						align="start"
						trigger={
							<button
								type="button"
								aria-label={t("moreOptions", { name: title })}
								className="absolute right-1 top-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/resource:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
							>
								<MoreVertical className="size-3.5" />
							</button>
						}
						items={[
							...(thread.completedAt === null
								? [
										{
											label: thread.isUnread
												? tThread("markRead")
												: tThread("markUnread"),
											icon: thread.isUnread ? <MailOpen /> : <Mail />,
											onClick: () => {
												void toggleReadState(thread);
											},
										},
									]
								: []),
							...(thread.canComplete
								? [
										{
											label:
												thread.completedAt === null
													? tThread("markComplete")
													: tThread("reopen"),
											icon:
												thread.completedAt === null ? (
													<CircleCheck />
												) : (
													<Undo2 />
												),
											onClick: () => {
												onToggleCompletion(thread);
											},
										},
									]
								: []),
							...(owned
								? [
										{
											label: tThread("move"),
											icon: <FolderInput />,
											onClick: () => {
												onMoveThread({
													id: thread.id,
													title,
													projectId: project.id,
													folderId: thread.folderId,
												});
											},
										},
										{
											label: tc("rename"),
											icon: <Pencil />,
											onClick: () => {
												onRenameThread({
													id: thread.id,
													title: thread.title,
												});
											},
										},
										tagItem([thread]),
									]
								: []),
							// `canDelete` is the owner-or-admin reach; the
							// deletion permission is checked separately.
							...(thread.canDelete
								? [
										{
											label: archived
												? tThread("unarchiveConversation")
												: tThread("archiveConversation"),
											icon: archived ? <ArchiveRestore /> : <Archive />,
											onClick: () => {
												onArchiveThread(thread);
											},
										},
									]
								: []),
							...(onDeleteThread && thread.canDelete
								? [
										{
											label: tThread("delete"),
											icon: <Trash2 />,
											destructive: true,
											onClick: () => {
												onDeleteThread(thread);
											},
										},
									]
								: []),
						]}
					/>
				</ProjectDndRow>
			</li>
		);
	};

	const renderTriggerGroup = (group: ProjectTriggerGroup) => {
		const isOpen = expanded.has(group.key);
		const name = group.name ?? t("triggerFallbackName");
		const { trigger } = group;
		const shown = Math.min(
			group.threads.length,
			shownByGroup[group.key] ?? TRIGGER_GROUP_PAGE_SIZE,
		);
		const remaining = group.threads.length - shown;
		return (
			<li key={group.key}>
				<div className="group/trigger relative flex h-8 items-center rounded-[6px] hover:bg-sidebar-hover">
					<button
						type="button"
						aria-expanded={isOpen}
						aria-label={isOpen ? t("collapse", { name }) : t("expand", { name })}
						onClick={() => {
							onToggleExpanded(group.key);
						}}
						className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 self-stretch px-1.5 pr-8 text-left"
					>
						{isOpen ? (
							<ChevronDown className="size-3 shrink-0 text-sidebar-muted" />
						) : (
							<ChevronRight className="size-3 shrink-0 text-sidebar-muted" />
						)}
						<AlarmClock className="size-3.5 shrink-0 text-sidebar-muted-highlight" />
						<span
							className={cn(
								"truncate text-[11.5px] font-medium",
								trigger?.archivedAt
									? "text-sidebar-muted"
									: "text-sidebar-foreground",
							)}
						>
							{name}
						</span>
						{trigger?.archivedAt && (
							<Archive
								aria-label={tTrigger("status.archived")}
								className="size-3 shrink-0 text-sidebar-muted"
							>
								<title>{tTrigger("status.archived")}</title>
							</Archive>
						)}
						{group.threads.some((thread) => thread.isUnread) && (
							<ThreadUnreadBadge />
						)}
						{!isOpen && <ThreadRunningBadge threads={group.threads} />}
						<span className="ml-auto pl-1 font-mono text-[10px] text-sidebar-section-label transition-opacity group-hover/trigger:opacity-0">
							{group.threads.length}
						</span>
					</button>
					<DropdownMenu
						side="right"
						align="start"
						trigger={
							<button
								type="button"
								aria-label={t("moreOptions", { name })}
								className="absolute right-1 top-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/trigger:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
							>
								<MoreVertical className="size-3.5" />
							</button>
						}
						items={[
							{
								label: t("openTrigger"),
								icon: <AlarmClock />,
								href: `/triggers/${group.triggerId}`,
							},
							...(trigger?.canManage
								? [
										{
											label: t("moveTrigger"),
											icon: <FolderInput />,
											onClick: () => {
												onMoveTrigger({
													id: trigger.id,
													name: trigger.name,
													projectId: project.id,
													folderId: trigger.folderId,
												});
											},
										},
										{
											label: trigger.archivedAt
												? tTrigger("actions.unarchiveTrigger")
												: tTrigger("actions.archiveTrigger"),
											icon: trigger.archivedAt ? (
												<ArchiveRestore />
											) : (
												<Archive />
											),
											onClick: () => {
												void archiveTriggers([trigger.id], !trigger.archivedAt);
											},
										},
									]
								: []),
						]}
					/>
				</div>
				{isOpen && (
					<div className="ml-[10px] border-l border-sidebar-border pl-1.5 pt-px">
						<ul className="flex flex-col gap-px">
							{group.threads
								.slice(0, shown)
								.map((thread) => renderThread(thread, true))}
							{remaining > 0 && (
								<li>
									<button
										type="button"
										onClick={() => {
											setShownByGroup((current) => ({
												...current,
												[group.key]: shown + TRIGGER_GROUP_PAGE_SIZE,
											}));
										}}
										className="flex h-7 w-full cursor-pointer items-center whitespace-nowrap rounded-[6px] px-1.5 text-[11px] text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
									>
										{t("showMore", {
											count: Math.min(remaining, TRIGGER_GROUP_PAGE_SIZE),
										})}
									</button>
								</li>
							)}
						</ul>
					</div>
				)}
			</li>
		);
	};

	return (
		<ul className="flex flex-col gap-px">
			{folders.map((folder) => {
				const isOpen = expanded.has(folder.id);
				return (
					<li key={folder.id} className="group/folder">
						<FolderColorPopover
							open={coloring === folder.id}
							onOpenChange={(open) => {
								setColoring(open ? folder.id : null);
							}}
							color={folder.color}
							onChange={(color) => {
								saveFolderColor(folder, color);
							}}
						>
							<ProjectDndRow
								drag={
									project.canManage
										? { kind: "folder", projectId: project.id, folder }
										: null
								}
								drop={{
									key: `sidebar:folder:${folder.id}`,
									target: { kind: "folder", projectId: project.id, folder },
									project,
									onExpand: isOpen
										? undefined
										: () => {
												onToggleExpanded(folder.id);
											},
								}}
								className="flex h-8 items-center rounded-[6px] hover:bg-sidebar-hover"
							>
								<button
									type="button"
									onClick={() => {
										onToggleExpanded(folder.id);
									}}
									className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-1.5 text-left"
								>
									{isOpen ? (
										<ChevronDown className="size-3 shrink-0 text-sidebar-muted" />
									) : (
										<ChevronRight className="size-3 shrink-0 text-sidebar-muted" />
									)}
									<FolderIcon
										color={folder.color}
										className="size-3.5 text-sidebar-muted-highlight"
									/>
									<span className="truncate text-[12px] font-medium text-sidebar-foreground">
										{folder.name}
									</span>
									{!isOpen && (
										<ThreadRunningBadge
											threads={itemsUnderFolder(
												folder.id,
												project.folders,
												shownThreads,
											)}
										/>
									)}
								</button>
								<DropdownMenu
									onCloseAutoFocus={onMenuCloseAutoFocus}
									side="right"
									align="start"
									trigger={
										<button
											type="button"
											aria-label={t("moreOptions", { name: folder.name })}
											className="absolute right-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/folder:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
										>
											<MoreVertical className="size-3.5" />
										</button>
									}
									items={[
										{
											label: t("newConversation"),
											icon: <SquarePen />,
											onClick: () => {
												onStartConversation(project.id, folder.id);
											},
										},
										...(project.canManage
											? [
													{
														label: t("newFolder"),
														icon: <FolderPlus />,
														onClick: () => {
															onCreateFolder(folder.id);
														},
													},
													{
														label: t("renameOrMove"),
														icon: <FolderInput />,
														onClick: () => {
															onEditFolder(folder);
														},
													},
													{
														label: t("changeColor"),
														icon: <Palette />,
														onClick: () => {
															request(folder.id);
														},
													},
													{
														label: t("deleteFolder.confirm"),
														icon: <Trash2 />,
														destructive: true,
														onClick: () => {
															onDeleteFolder(folder);
														},
													},
												]
											: []),
									]}
								/>
							</ProjectDndRow>
						</FolderColorPopover>
						{isOpen && (
							<div className="ml-[10px] border-l border-sidebar-border pl-1.5 pt-px">
								<ProjectResources
									project={project}
									archivedThreads={archivedThreads}
									folderId={folder.id}
									depth={depth + 1}
									tagFilter={tagFilter}
									completionFilter={completionFilter}
									expanded={expanded}
									pathname={pathname}
									onToggleExpanded={onToggleExpanded}
									onStartConversation={onStartConversation}
									onEditFolder={onEditFolder}
									onCreateFolder={onCreateFolder}
									onDeleteFolder={onDeleteFolder}
									onMoveThread={onMoveThread}
									onRenameThread={onRenameThread}
									onMoveTrigger={onMoveTrigger}
									onToggleCompletion={onToggleCompletion}
									onArchiveThread={onArchiveThread}
									onDeleteThread={onDeleteThread}
									closeMobile={closeMobile}
								/>
							</div>
						)}
					</li>
				);
			})}
			{threadEntries.map((entry) =>
				entry.kind === "thread"
					? renderThread(entry.thread)
					: renderTriggerGroup(entry.group),
			)}
		</ul>
	);
}
