"use client";

import {
	forwardRef,
	type ComponentPropsWithoutRef,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
	AlarmClock,
	Check,
	CircleCheck,
	ChevronDown,
	ChevronRight,
	ArrowLeft,
	Folder,
	FolderOpen,
	FolderInput,
	FolderPlus,
	ListTree,
	Loader2,
	Mail,
	MailOpen,
	MessageSquare,
	MoreHorizontal,
	MoreVertical,
	Palette,
	Pencil,
	Search,
	SquarePen,
	Eraser,
	Trash2,
	Undo2,
} from "lucide-react";
import { toast } from "sonner";

import {
	HeaderReadOnly,
	SubpageHeader,
} from "@/components/layout/subpage-header";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { type BulkAction, BulkActionBar } from "@/components/ui/bulk-action-bar";
import {
	BulkConfirmDialog,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import {
	ProjectDndRow,
	type ProjectDropConfig,
} from "@/components/projects/project-dnd-row";
import { type DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import { EmojiPickerPopover } from "@/components/ui/emoji-picker-popover";
import {
	FolderColorPopover,
	FolderIcon,
	useFolderColorPicker,
} from "@/components/ui/folder-color";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import {
	ThreadAwaitingBadge,
	ThreadUnreadBadge,
} from "@/components/ui/thread-unread-badge";
import { UsageBadge } from "@/components/usage/usage-badge";
import { ProjectVisibilityEditor } from "@/components/sharing/project-visibility-editor";
import { isDesktop } from "@/lib/desktop";
import { ConversationCompletionButton } from "@/components/layout/app-sidebar/conversation-completion-button";
import { FolderDialog } from "@/components/layout/app-sidebar/folder-dialog";
import { TreeDrawer } from "@/components/layout/tree-drawer";
import {
	type BulkThread,
	ThreadBulkMenu,
} from "@/components/layout/app-sidebar/thread-bulk-menu";
import {
	RenameThreadDialog,
	type RenameThreadTarget,
} from "@/components/layout/app-sidebar/rename-thread-dialog";
import {
	ThreadPlacementDialog,
	type ThreadPlacementTarget,
} from "@/components/layout/app-sidebar/thread-placement-dialog";
import {
	TriggerPlacementDialog,
	type TriggerPlacementTarget,
} from "@/components/layout/app-sidebar/trigger-placement-dialog";
import { useRowSelection } from "@/hooks/use-row-selection";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as threadsApi from "@/lib/api/resources/threads";
import {
	cancelPreparedNavigation,
	navigateWithUnsavedChanges,
	prepareToDiscardUnsavedChanges,
} from "@/hooks/use-unsaved-changes-warning";
import {
	countProjectFolderContent,
	getProjectFolderAncestors,
	normalizeProjectTree,
	PROJECT_ROOT,
} from "@/lib/project-folders";
import type { ProjectDragItem } from "@/lib/project-dnd";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type {
	ProjectDetail,
	ProjectFolder,
	ProjectThread,
	ProjectTrigger,
} from "@/types/projects";
import {
	SettingsGroup,
	SettingsIconTile,
	SettingsSection,
} from "../../settings/settings-ui";
import { type ProjectTab, ProjectTabs } from "./project-tabs";

type ProjectView = "directory" | "split";

type FolderDialogState = {
	folder: ProjectFolder | null;
	parentId: string | null;
} | null;

// v2: every visit used to save the old "directory" default, which would
// otherwise keep hiding the tree now that it is the default.
const viewStorageKey = (workspaceId: string, projectId: string) =>
	`harnesst:project-view:v2:${workspaceId}:${projectId}`;

const PROJECT_TABS: ProjectTab[] = ["explorer", "prompt", "context"];

function titleOf(thread: ProjectThread): string {
	return thread.title?.trim() || "Untitled conversation";
}

function ProjectIdentityHeading({ project }: { project: ProjectDetail }) {
	const updateProject = useProjectsStore((state) => state.updateProject);
	const [name, setName] = useState(project.name);
	const [emoji, setEmoji] = useState(project.emoji);
	const [pickerOpen, setPickerOpen] = useState(false);
	const [pending, setPending] = useState(0);
	const committedNameRef = useRef(project.name);
	useEffect(() => {
		setName(project.name);
		committedNameRef.current = project.name;
	}, [project.name]);

	useEffect(() => {
		setEmoji(project.emoji);
	}, [project.emoji]);

	const saveName = async () => {
		const next = name.trim();
		if (!next) {
			setName(committedNameRef.current);
			return;
		}
		if (next === committedNameRef.current) {
			if (next !== name) setName(next);
			return;
		}
		const previous = committedNameRef.current;
		committedNameRef.current = next;
		setName(next);
		setPending((value) => value + 1);
		try {
			await updateProject(project.id, { name: next });
		} catch (error) {
			committedNameRef.current = previous;
			setName(previous);
			toast.error(
				getApiErrorMessage(error, "The project name could not be saved."),
			);
		} finally {
			setPending((value) => Math.max(0, value - 1));
		}
	};

	const saveEmoji = async (next: string | null) => {
		const previous = emoji;
		setEmoji(next);
		setPickerOpen(false);
		setPending((value) => value + 1);
		try {
			await updateProject(project.id, { emoji: next });
		} catch (error) {
			setEmoji(previous);
			toast.error(
				getApiErrorMessage(error, "The project icon could not be saved."),
			);
		} finally {
			setPending((value) => Math.max(0, value - 1));
		}
	};

	if (!project.canManage) {
		return (
			<h1 className="flex min-w-0 items-center gap-2 font-display text-[16px] font-semibold text-foreground">
				<span
					aria-hidden
					className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-border bg-card text-[16px] shadow-raised dark:border-white/10 dark:bg-white/[0.04]"
				>
					{project.emoji ?? <Folder className="size-4 text-brand" />}
				</span>
				<span className="truncate">{project.name}</span>
			</h1>
		);
	}

	return (
		<div className="flex min-w-0 items-center gap-1.5">
			<EmojiPickerPopover
				open={pickerOpen}
				onOpenChange={setPickerOpen}
				onSelect={(next) => {
					void saveEmoji(next);
				}}
				label="Change project emoji"
				header={
					emoji && (
						<button
							type="button"
							onClick={() => {
								void saveEmoji(null);
							}}
							className="flex h-9 w-full cursor-pointer items-center gap-2 border-b border-border bg-card px-3 text-left text-[11.5px] font-semibold text-label transition-colors hover:bg-hover dark:hover:bg-white/10"
						>
							<Folder className="size-3.5 text-brand" />
							Use folder icon
						</button>
					)
				}
			>
				<button
					type="button"
					aria-label="Change project emoji"
					onPointerDown={(event) => {
						event.preventDefault();
					}}
					onKeyDown={(event) => {
						if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
						event.preventDefault();
						setPickerOpen(true);
					}}
					className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-border bg-card text-[16px] shadow-raised outline-none transition-colors hover:border-border-hover hover:bg-hover focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-ring/30 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
				>
					{emoji ?? <Folder className="size-4 text-brand" />}
				</button>
			</EmojiPickerPopover>
			<input
				value={name}
				maxLength={255}
				aria-label="Project name"
				onChange={(event) => {
					setName(event.target.value);
				}}
				onBlur={() => {
					void saveName();
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						event.currentTarget.blur();
					}
					if (event.key === "Escape") {
						event.preventDefault();
						setName(committedNameRef.current);
						event.currentTarget.blur();
					}
				}}
				className="h-8 min-w-[4ch] max-w-full rounded-[8px] border border-transparent bg-transparent px-1.5 font-display text-[16px] font-semibold text-foreground outline-none transition-colors [field-sizing:content] hover:border-border focus:border-brand focus:bg-card"
			/>
			{pending > 0 && (
				<Loader2
					aria-label="Saving project identity"
					className="size-3.5 shrink-0 animate-spin text-meta"
				/>
			)}
		</div>
	);
}

function ProjectDescription({ project }: { project: ProjectDetail }) {
	const updateProject = useProjectsStore((state) => state.updateProject);
	const [description, setDescription] = useState(project.description);
	const [saving, setSaving] = useState(false);
	const committedDescriptionRef = useRef(project.description);
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		setDescription(project.description);
		committedDescriptionRef.current = project.description;
	}, [project.description]);

	useEffect(() => {
		const textarea = textareaRef.current;
		if (!textarea) return;
		textarea.style.height = "0px";
		textarea.style.height = `${textarea.scrollHeight}px`;
	}, [description]);

	const saveDescription = async () => {
		const next = description.trim();
		if (next === committedDescriptionRef.current) {
			if (next !== description) setDescription(next);
			return;
		}
		const previous = committedDescriptionRef.current;
		committedDescriptionRef.current = next;
		setDescription(next);
		setSaving(true);
		try {
			await updateProject(project.id, { description: next });
		} catch (error) {
			committedDescriptionRef.current = previous;
			setDescription(previous);
			toast.error(
				getApiErrorMessage(
					error,
					"The project description could not be saved.",
				),
			);
		} finally {
			setSaving(false);
		}
	};

	if (!project.canManage) {
		return project.description ? (
			<p className="mt-0.5 max-w-[720px] whitespace-pre-wrap text-[12.5px] leading-5 text-subtle dark:text-panel-body">
				{project.description}
			</p>
		) : (
			<p className="mt-0.5 text-[12.5px] leading-5 text-subtle dark:text-panel-body">
				Folders, conversations, and triggers at the top level of this
				project
			</p>
		);
	}

	return (
		<div className="relative -ml-1.5 w-full max-w-[720px]">
			<textarea
				ref={textareaRef}
				rows={1}
				maxLength={4_000}
				value={description}
				aria-label="Project description"
				placeholder="Add a project description"
				onChange={(event) => {
					setDescription(event.target.value);
				}}
				onBlur={() => {
					void saveDescription();
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						event.currentTarget.blur();
					}
					if (event.key === "Escape") {
						event.preventDefault();
						setDescription(committedDescriptionRef.current);
						event.currentTarget.blur();
					}
				}}
				className="block w-full resize-none overflow-hidden rounded-[7px] border border-transparent bg-transparent py-0.5 pl-1.5 pr-6 text-[12.5px] leading-5 text-subtle outline-none transition-colors placeholder:text-meta hover:border-border focus:border-brand focus:bg-card focus:text-foreground dark:text-panel-body"
			/>
			{saving && (
				<Loader2
					aria-label="Saving project description"
					className="absolute right-1 top-1 size-3.5 animate-spin text-meta"
				/>
			)}
		</div>
	);
}

function ProjectViewToggle({
	value,
	onChange,
}: {
	value: ProjectView;
	onChange: (value: ProjectView) => void;
}) {
	return (
		<div className="inline-flex shrink-0 rounded-[9px] border border-input bg-hover/60 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
			{[
				{
					value: "directory" as const,
					label: "Directory view",
					icon: Folder,
				},
				{
					value: "split" as const,
					label: "Split tree view",
					icon: ListTree,
				},
			].map((option) => (
				<button
					key={option.value}
					type="button"
					title={option.label}
					aria-label={option.label}
					aria-pressed={value === option.value}
					onClick={() => {
						onChange(option.value);
					}}
					className={cn(
						"flex size-7 cursor-pointer items-center justify-center rounded-[7px] transition-colors",
						value === option.value
							? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
							: "text-subtle hover:text-foreground dark:text-panel-body",
					)}
				>
					<option.icon className="size-3.5" />
				</button>
			))}
		</div>
	);
}

const ResourceMenuButton = forwardRef<
	HTMLButtonElement,
	{ label: string } & ComponentPropsWithoutRef<"button">
>(function ResourceMenuButton({ label, className, ...props }, ref) {
	return (
		<button
			ref={ref}
			type="button"
			aria-label={`More options for ${label}`}
			className={cn(
				"flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground data-[state=open]:bg-hover dark:hover:bg-white/10 dark:data-[state=open]:bg-white/10",
				className,
			)}
			{...props}
		>
			<MoreVertical className="size-4" />
		</button>
	);
});

const primaryButtonClass =
	"inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-foreground px-3.5 text-[12.5px] font-medium text-background transition-opacity hover:opacity-90";
const secondaryButtonClass =
	"inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground shadow-raised transition-colors hover:border-border-hover hover:bg-hover dark:border-white/10 dark:bg-white/[0.05] dark:hover:bg-white/[0.08]";

const rowClass =
	"group flex min-h-[56px] items-center gap-3 px-3 transition-colors hover:bg-hover/50 dark:hover:bg-white/[0.03]";

function pluralize(count: number, noun: string) {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

type FolderActions = {
	onCreate: () => void;
	onEdit: () => void;
	/** Unset when the user is not allowed to delete conversations. */
	onEmpty?: () => void;
	onDelete: () => void;
	onColor: (color: string | null) => void;
};

type ThreadActions = {
	onToggleCompletion: () => void;
	onToggleReadState: () => void;
	/** Unset when the user is not allowed to delete this conversation. */
	onDelete?: () => void;
	onMove: () => void;
	onRename: () => void;
};

function folderMenuItems(
	actions: FolderActions,
	onRequestColor: () => void,
): DropdownItem[] {
	return [
		{ label: "New folder", icon: <FolderPlus />, onClick: actions.onCreate },
		{ label: "Rename or move", icon: <FolderInput />, onClick: actions.onEdit },
		{ label: "Change color", icon: <Palette />, onClick: onRequestColor },
		...(actions.onEmpty
			? [
					{
						label: "Empty folder",
						icon: <Eraser />,
						destructive: true,
						onClick: actions.onEmpty,
					},
				]
			: []),
		{
			label: "Delete folder",
			icon: <Trash2 />,
			destructive: true,
			onClick: actions.onDelete,
		},
	];
}

function threadMenuItems(
	thread: ProjectThread,
	actions: ThreadActions,
): DropdownItem[] {
	return [
		...(thread.completedAt === null
			? [
					{
						label: thread.isUnread ? "Mark as read" : "Mark as unread",
						icon: thread.isUnread ? <MailOpen /> : <Mail />,
						onClick: actions.onToggleReadState,
					},
				]
			: []),
		...(thread.canComplete
			? [
					{
						label: thread.completedAt === null ? "Mark as complete" : "Reopen",
						icon: thread.completedAt === null ? <CircleCheck /> : <Undo2 />,
						onClick: actions.onToggleCompletion,
					},
				]
			: []),
		...(thread.canManage
			? [
					{
						label: "Move or detach conversation",
						icon: <FolderInput />,
						onClick: actions.onMove,
					},
					{ label: "Rename", icon: <Pencil />, onClick: actions.onRename },
				]
			: []),
		...(actions.onDelete
			? [
					{
						label: "Delete conversation",
						icon: <Trash2 />,
						destructive: true,
						onClick: actions.onDelete,
					},
				]
			: []),
	];
}

function FolderRow({
	folder,
	summary,
	onOpen,
	actions,
	canManage,
	drag,
	drop,
}: {
	folder: ProjectFolder;
	summary: string;
	onOpen: () => void;
	actions: FolderActions;
	canManage: boolean;
	drag?: ProjectDragItem | null;
	drop?: ProjectDropConfig | null;
}) {
	const { coloring, setColoring, request, onMenuCloseAutoFocus } =
		useFolderColorPicker<true>();
	return (
		<FolderColorPopover
			open={coloring === true}
			onOpenChange={(open) => {
				setColoring(open ? true : null);
			}}
			color={folder.color}
			onChange={actions.onColor}
		>
			<ProjectDndRow drag={drag} drop={drop} className={rowClass}>
				<button
					type="button"
					onClick={onOpen}
					className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch py-2.5 text-left"
				>
					<span className="flex size-8 shrink-0 items-center justify-center">
						<FolderIcon
							color={folder.color}
							className="size-5 text-brand dark:text-panel-terminal"
						/>
					</span>
					<span className="min-w-0 flex-1">
						<span className="block truncate text-[13.5px] font-medium text-foreground">
							{folder.name}
						</span>
						<span className="mt-0.5 block truncate text-[12px] text-subtle dark:text-panel-body">
							{summary}
						</span>
					</span>
					<ChevronRight className="size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5" />
				</button>
				{canManage && (
					<DropdownMenu
						onCloseAutoFocus={onMenuCloseAutoFocus}
						trigger={<ResourceMenuButton label={folder.name} />}
						items={folderMenuItems(actions, () => {
							request(true);
						})}
					/>
				)}
			</ProjectDndRow>
		</FolderColorPopover>
	);
}

function ThreadRow({
	thread,
	meta,
	selectable,
	selected,
	selectionMode,
	onToggleSelected,
	actions,
	drag,
	drop,
}: {
	thread: ProjectThread;
	meta: string;
	selectable: boolean;
	selected: boolean;
	selectionMode: boolean;
	onToggleSelected: (shiftKey: boolean) => void;
	actions: ThreadActions;
	drag?: ProjectDragItem | null;
	drop?: ProjectDropConfig | null;
}) {
	const title = titleOf(thread);
	return (
		<ProjectDndRow
			drag={drag}
			drop={drop}
			className={cn(
				rowClass,
				selected && "bg-brand/[0.06] hover:bg-brand/[0.08] dark:bg-panel-terminal/[0.08]",
			)}
		>
			<SelectableLeading
				selected={selected}
				selectionMode={selectionMode}
				disabled={!selectable}
				label={`Select ${title}`}
				onToggle={onToggleSelected}
				className="size-8"
			>
				<SettingsIconTile>
					<MessageSquare className="size-4" />
				</SettingsIconTile>
			</SelectableLeading>
			<Link
				href={`/agents/${thread.agentId}/chat/${thread.id}`}
				prefetch={false}
				onClick={(event) => {
					if (!selectionMode || !selectable) return;
					event.preventDefault();
					onToggleSelected(event.shiftKey);
				}}
				className="min-w-0 flex-1 self-stretch py-2.5"
			>
				<span className="flex items-center gap-1.5">
					<span
						className={cn(
							"truncate text-[13.5px] font-medium",
							thread.completedAt
								? "text-subtle dark:text-panel-body"
								: "text-foreground",
						)}
					>
						{title}
					</span>
					{thread.isUnread && <ThreadUnreadBadge />}
					<ThreadAwaitingBadge
						threadId={thread.id}
						lastRunStatus={thread.lastRunStatus}
					/>
				</span>
				<span className="mt-0.5 block truncate text-[12px] text-subtle dark:text-panel-body">
					{meta}
				</span>
			</Link>
			<span className="flex size-8 shrink-0 items-center justify-center">
				{thread.canComplete ? (
					<ConversationCompletionButton
						completed={thread.completedAt !== null}
						onToggle={actions.onToggleCompletion}
						className="size-5"
					/>
				) : (
					<span
						className={cn(
							"flex size-5 shrink-0 items-center justify-center rounded-full border",
							thread.completedAt
								? "border-emerald-600 bg-emerald-600 text-white"
								: "border-border text-transparent",
						)}
					>
						<Check className="size-3" />
					</span>
				)}
			</span>
			<DropdownMenu
				trigger={<ResourceMenuButton label={title} />}
				items={threadMenuItems(thread, actions)}
			/>
		</ProjectDndRow>
	);
}

function TriggerRow({
	trigger,
	onMove,
}: {
	trigger: ProjectTrigger;
	onMove: () => void;
}) {
	return (
		<div className={rowClass}>
			<SettingsIconTile className="border-warning/20 bg-warning-bg text-warning">
				<AlarmClock className="size-4" />
			</SettingsIconTile>
			<Link
				href={`/triggers/${trigger.id}`}
				className="min-w-0 flex-1 self-stretch py-2.5"
			>
				<span className="block truncate text-[13.5px] font-medium text-foreground">
					{trigger.name}
				</span>
				<span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-subtle dark:text-panel-body">
					<span
						aria-hidden
						className={cn(
							"size-1.5 rounded-full",
							trigger.isActive ? "bg-emerald-500" : "bg-faint",
						)}
					/>
					{trigger.isActive ? "Active" : "Paused"}
				</span>
			</Link>
			{trigger.canManage && (
				<DropdownMenu
					trigger={<ResourceMenuButton label={trigger.name} />}
					items={[
						{
							label: "Move or detach trigger",
							icon: <FolderInput />,
							onClick: onMove,
						},
					]}
				/>
			)}
		</div>
	);
}

const treeMenuButtonClass =
	"mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta opacity-0 outline-none transition-[opacity,colors] group-hover:opacity-100 hover:bg-black/[0.05] hover:text-foreground focus-visible:opacity-100 data-[state=open]:bg-black/[0.05] data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100 dark:hover:bg-white/10 dark:data-[state=open]:bg-white/10";

function ProjectTreeNavigation({
	detail,
	rootLabel,
	selectedFolderId,
	expanded,
	onSelect,
	onToggle,
	folderActions,
	threadActions,
	onCloseDrawer,
}: {
	detail: ProjectDetail;
	rootLabel: string;
	selectedFolderId: string | null;
	expanded: Set<string>;
	onSelect: (id: string | null) => void;
	onToggle: (id: string) => void;
	folderActions: (folder: ProjectFolder) => FolderActions;
	threadActions: (thread: ProjectThread) => ThreadActions;
	/** Before an action that opens a dialog, on screens where the tree is a drawer. */
	onCloseDrawer: () => void;
}) {
	const normalized = useMemo(() => normalizeProjectTree(detail), [detail]);
	const treeRef = useRef<HTMLUListElement>(null);
	const { coloring, setColoring, request, onMenuCloseAutoFocus } =
		useFolderColorPicker<string>();
	const leaving = (action: () => void) => () => {
		onCloseDrawer();
		action();
	};

	const handleTreeKey = (
		event: React.KeyboardEvent<HTMLElement>,
		node: {
			id: string;
			parentKey: string;
			/** Set for a folder, the only node that collapses. */
			folderId: string | null;
			hasChildren: boolean;
			isOpen: boolean;
		},
	) => {
		const nodes = Array.from(
			treeRef.current?.querySelectorAll<HTMLElement>("[data-tree-id]") ?? [],
		);
		const index = nodes.indexOf(event.currentTarget);
		if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
			event.preventDefault();
			const nextIndex =
				event.key === "Home"
					? 0
					: event.key === "End"
						? nodes.length - 1
						: event.key === "ArrowDown"
							? Math.min(nodes.length - 1, index + 1)
							: Math.max(0, index - 1);
			nodes[nextIndex]?.focus();
			return;
		}
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			if (node.folderId && node.isOpen) {
				onToggle(node.folderId);
				return;
			}
			nodes
				.find((candidate) => candidate.dataset.treeId === node.parentKey)
				?.focus();
			return;
		}
		if (event.key === "ArrowRight" && node.hasChildren) {
			event.preventDefault();
			if (node.folderId && !node.isOpen) {
				onToggle(node.folderId);
				return;
			}
			nodes
				.find((candidate) => candidate.dataset.treeParent === node.id)
				?.focus();
		}
	};

	const childCount = (key: string) =>
		(normalized.foldersByParent.get(key)?.length ?? 0) +
		(normalized.threadsByFolder.get(key)?.length ?? 0);

	const renderThreads = (parentKey: string, depth: number) =>
		(normalized.threadsByFolder.get(parentKey) ?? []).map((thread) => {
			const title = titleOf(thread);
			const actions = threadActions(thread);
			return (
				<li key={thread.id} role="treeitem" aria-selected={false}>
					<ProjectDndRow
						drag={
							thread.canManage || detail.canManage
								? { kind: "thread", projectId: detail.id, thread }
								: null
						}
						drop={{
							key: `tree:thread:${thread.id}`,
							target: { kind: "thread", projectId: detail.id, thread },
							project: detail,
						}}
						lineInset={depth * 12 + 4}
						className="group flex h-8 items-center rounded-[8px] transition-colors hover:bg-hover dark:hover:bg-white/[0.06]"
						style={{ paddingLeft: `${depth * 12 + 4}px` }}
					>
						<span className="size-6 shrink-0" />
						{thread.canComplete ? (
							<ConversationCompletionButton
								completed={thread.completedAt !== null}
								onToggle={actions.onToggleCompletion}
								className="mr-2 size-4"
							/>
						) : (
							<span
								className={cn(
									"mr-2 flex size-4 shrink-0 items-center justify-center rounded-full border",
									thread.completedAt
										? "border-emerald-600 bg-emerald-600 text-white"
										: "border-border text-transparent",
								)}
							>
								<Check className="size-2.5" strokeWidth={3} />
							</span>
						)}
						<Link
							href={`/agents/${thread.agentId}/chat/${thread.id}`}
							prefetch={false}
							title={title}
							data-tree-id={thread.id}
							data-tree-parent={parentKey}
							tabIndex={-1}
							onKeyDown={(event) => {
								handleTreeKey(event, {
									id: thread.id,
									parentKey,
									folderId: null,
									hasChildren: false,
									isOpen: false,
								});
							}}
							className="flex min-w-0 flex-1 items-center gap-2 self-stretch pr-1.5 outline-none"
						>
							<span
								className={cn(
									"truncate text-[12.5px]",
									thread.completedAt
										? "text-meta"
										: "text-subtle dark:text-panel-body",
								)}
							>
								{title}
							</span>
							{thread.isUnread && <ThreadUnreadBadge />}
							<ThreadAwaitingBadge
								threadId={thread.id}
								lastRunStatus={thread.lastRunStatus}
							/>
						</Link>
						<DropdownMenu
							trigger={
								<button
									type="button"
									tabIndex={-1}
									aria-label={`More options for ${title}`}
									className={treeMenuButtonClass}
								>
									<MoreHorizontal className="size-3.5" />
								</button>
							}
							items={threadMenuItems(thread, {
								...actions,
								onMove: leaving(actions.onMove),
								onRename: leaving(actions.onRename),
								onDelete: actions.onDelete && leaving(actions.onDelete),
							})}
						/>
					</ProjectDndRow>
				</li>
			);
		});

	const renderFolders = (parentId: string | null, depth: number) =>
		(normalized.foldersByParent.get(parentId ?? PROJECT_ROOT) ?? []).map(
			(folder) => {
				const children = childCount(folder.id);
				const isOpen = expanded.has(folder.id);
				const isSelected = selectedFolderId === folder.id;
				const actions = folderActions(folder);
				return (
					<li
						key={folder.id}
						role="treeitem"
						aria-selected={isSelected}
						aria-expanded={children > 0 ? isOpen : undefined}
					>
						<FolderColorPopover
							open={coloring === folder.id}
							onOpenChange={(open) => {
								setColoring(open ? folder.id : null);
							}}
							color={folder.color}
							onChange={actions.onColor}
						>
							<ProjectDndRow
								drag={
									detail.canManage
										? { kind: "folder", projectId: detail.id, folder }
										: null
								}
								drop={{
									key: `tree:folder:${folder.id}`,
									target: { kind: "folder", projectId: detail.id, folder },
									project: detail,
									onExpand:
										children > 0 && !isOpen
											? () => {
													onToggle(folder.id);
												}
											: undefined,
								}}
								lineInset={depth * 12 + 4}
								className={cn(
									"group flex h-8 items-center rounded-[8px] transition-colors hover:bg-hover dark:hover:bg-white/[0.06]",
									isSelected &&
										"bg-hover shadow-[inset_0_0_0_1px_var(--color-border)] dark:bg-white/[0.08] dark:shadow-none",
								)}
								style={{ paddingLeft: `${depth * 12 + 4}px` }}
							>
								<button
									type="button"
									tabIndex={-1}
									aria-label={`${isOpen ? "Collapse" : "Expand"} ${folder.name}`}
									disabled={children === 0}
									onClick={() => {
										onToggle(folder.id);
									}}
									className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta outline-none disabled:cursor-default disabled:opacity-30"
								>
									{isOpen ? (
										<ChevronDown className="size-3.5" />
									) : (
										<ChevronRight className="size-3.5" />
									)}
								</button>
								<button
									type="button"
									data-tree-id={folder.id}
									data-tree-parent={folder.parentId ?? PROJECT_ROOT}
									tabIndex={isSelected ? 0 : -1}
									onClick={() => {
										onSelect(folder.id);
									}}
									onKeyDown={(event) => {
										handleTreeKey(event, {
											id: folder.id,
											parentKey: folder.parentId ?? PROJECT_ROOT,
											folderId: folder.id,
											hasChildren: children > 0,
											isOpen,
										});
									}}
									className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch text-left outline-none"
								>
									<FolderIcon
										color={folder.color}
										className="size-3.5 text-brand dark:text-panel-terminal"
									/>
									<span
										className={cn(
											"truncate text-[12.5px] text-foreground",
											isSelected ? "font-semibold" : "font-medium",
										)}
									>
										{folder.name}
									</span>
								</button>
								{detail.canManage && (
									<DropdownMenu
										onCloseAutoFocus={onMenuCloseAutoFocus}
										trigger={
											<button
												type="button"
												tabIndex={-1}
												aria-label={`More options for ${folder.name}`}
												className={treeMenuButtonClass}
											>
												<MoreHorizontal className="size-3.5" />
											</button>
										}
										items={folderMenuItems(
											{
												...actions,
												onCreate: leaving(actions.onCreate),
												onEdit: leaving(actions.onEdit),
												onEmpty: actions.onEmpty && leaving(actions.onEmpty),
												onDelete: leaving(actions.onDelete),
											},
											() => {
												request(folder.id);
											},
										)}
									/>
								)}
							</ProjectDndRow>
						</FolderColorPopover>
						{isOpen && children > 0 && (
							<ul role="group" className="space-y-px pt-px">
								{renderFolders(folder.id, depth + 1)}
								{renderThreads(folder.id, depth + 1)}
							</ul>
						)}
					</li>
				);
			},
		);

	return (
		<ul
			ref={treeRef}
			role="tree"
			aria-label="Project content"
			className="space-y-px"
		>
			<li role="treeitem" aria-selected={selectedFolderId === null}>
				<ProjectDndRow
					drop={{
						key: `tree:root:${detail.id}`,
						target: { kind: "level", projectId: detail.id, folderId: null },
						project: detail,
					}}
					className="rounded-[8px]"
				>
					<button
						type="button"
						data-tree-id={PROJECT_ROOT}
						data-tree-parent=""
						tabIndex={selectedFolderId === null ? 0 : -1}
						onClick={() => {
							onSelect(null);
						}}
						onKeyDown={(event) => {
							handleTreeKey(event, {
								id: PROJECT_ROOT,
								parentKey: "",
								folderId: null,
								hasChildren: childCount(PROJECT_ROOT) > 0,
								isOpen: true,
							});
						}}
						className={cn(
							"flex h-8 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2 text-left outline-none transition-colors hover:bg-hover dark:hover:bg-white/[0.06]",
							selectedFolderId === null &&
								"bg-hover shadow-[inset_0_0_0_1px_var(--color-border)] dark:bg-white/[0.08] dark:shadow-none",
						)}
					>
						<FolderOpen className="size-3.5 text-brand dark:text-panel-terminal" />
						<span className="truncate text-[12.5px] font-semibold text-foreground">
							{rootLabel}
						</span>
					</button>
				</ProjectDndRow>
			</li>
			{renderFolders(null, 0)}
			{renderThreads(PROJECT_ROOT, 0)}
		</ul>
	);
}

export default function ProjectDetailView({
	initialDetail,
}: {
	initialDetail: ProjectDetail;
}) {
	const router = useRouter();
	const searchParams = useSearchParams();
	const confirm = useConfirmDialog();
	const workspaceId =
		useWorkspacesStore((state) => state.activeWorkspaceId) ??
		initialDetail.workspaceId;
	const cachedDetail = useProjectsStore(
		(state) => state.detailsById[initialDetail.id],
	);
	const accessLost = useProjectsStore(
		(state) => state.detailAccessLostById[initialDetail.id] ?? false,
	);
	const detail = cachedDetail ?? initialDetail;
	const setProjectDetail = useProjectsStore((state) => state.setProjectDetail);
	const mountProjectDetail = useProjectsStore(
		(state) => state.mountProjectDetail,
	);
	const unmountProjectDetail = useProjectsStore(
		(state) => state.unmountProjectDetail,
	);
	const deleteProject = useProjectsStore((state) => state.deleteProject);
	const deleteFolder = useProjectsStore((state) => state.deleteFolder);
	const updateFolder = useProjectsStore((state) => state.updateFolder);
	const emptyFolder = useProjectsStore((state) => state.emptyFolder);
	const canDeleteThreads = useUserStore(
		(state) => state.user?.canDeleteThreads === true,
	);
	const refreshDetail = useProjectsStore((state) => state.refreshProjectDetail);
	const recentThreads = useThreadsStore((state) => state.threads);
	const removeStoredThread = useThreadsStore((state) => state.removeThread);
	const setThreadCompleted = useThreadsStore(
		(state) => state.setThreadCompleted,
	);
	const setThreadReadState = useThreadsStore(
		(state) => state.setThreadReadState,
	);
	const allAgents = useAgentsStore((state) => state.agents);
	const agents = useMemo(
		() =>
			allAgents.filter(
				(agent) => !agent.isArchived && agent.currentUserPermission != null,
			),
		[allAgents],
	);
	const normalized = useMemo(() => normalizeProjectTree(detail), [detail]);
	const requestedFolderId = searchParams.get("folder");
	const selectedFolderId =
		requestedFolderId && normalized.foldersById.has(requestedFolderId)
			? requestedFolderId
			: null;
	const requestedView = searchParams.get("view");
	const [storedView, setStoredView] = useState<ProjectView>(
		requestedView === "directory" ? "directory" : "split",
	);
	const requestedTab = searchParams.get("tab");
	const tab: ProjectTab = PROJECT_TABS.includes(requestedTab as ProjectTab)
		? (requestedTab as ProjectTab)
		: "explorer";
	const requestedContextFileId = searchParams.get("file");
	const view: ProjectView =
		requestedView === "directory" || requestedView === "split"
			? requestedView
			: storedView;
	const [query, setQuery] = useState("");
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const [treeOpen, setTreeOpen] = useState(false);
	const [folderDialog, setFolderDialog] = useState<FolderDialogState>(null);
	const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
	// Set when deleting one conversation from its menu instead of the selection.
	const [deleteTarget, setDeleteTarget] = useState<ProjectThread | null>(null);
	const [movingThread, setMovingThread] =
		useState<ThreadPlacementTarget | null>(null);
	const [renamingThread, setRenamingThread] =
		useState<RenameThreadTarget | null>(null);
	const [movingTrigger, setMovingTrigger] =
		useState<TriggerPlacementTarget | null>(null);
	useEffect(() => {
		setProjectDetail(initialDetail);
		mountProjectDetail(initialDetail.id);
		return () => {
			unmountProjectDetail(initialDetail.id);
		};
	}, [
		initialDetail,
		mountProjectDetail,
		setProjectDetail,
		unmountProjectDetail,
	]);

	useEffect(() => {
		if (requestedView === "directory" || requestedView === "split") {
			window.localStorage.setItem(
				viewStorageKey(workspaceId, detail.id),
				requestedView,
			);
			return;
		}
		const stored = window.localStorage.getItem(
			viewStorageKey(workspaceId, detail.id),
		);
		const next = stored === "directory" ? "directory" : "split";
		const params = new URLSearchParams(searchParams.toString());
		params.set("view", next);
		queueMicrotask(() => {
			setStoredView(next);
			router.replace(`?${params.toString()}`, { scroll: false });
		});
	}, [detail.id, requestedView, router, searchParams, workspaceId]);

	// The selected folder's path opens once per selection, then stays the
	// user's to collapse.
	const [revealedFolderId, setRevealedFolderId] = useState<string | null>(
		null,
	);
	if (selectedFolderId !== revealedFolderId) {
		const path = getProjectFolderAncestors(
			selectedFolderId,
			normalized.foldersById,
		);
		if (selectedFolderId === null || path.length > 0) {
			setRevealedFolderId(selectedFolderId);
			if (path.some((folder) => !expanded.has(folder.id))) {
				setExpanded(
					(current) =>
						new Set([...current, ...path.map((folder) => folder.id)]),
				);
			}
		}
	}

	const updateQuery = (
		updates: Partial<{ folder: string | null; view: ProjectView }>,
	) => {
		const params = new URLSearchParams(searchParams.toString());
		if ("folder" in updates) {
			if (updates.folder) params.set("folder", updates.folder);
			else params.delete("folder");
		}
		if (updates.view) params.set("view", updates.view);
		router.replace(`?${params.toString()}`, { scroll: false });
	};

	const setTab = (next: ProjectTab) => {
		const params = new URLSearchParams(searchParams.toString());
		if (next === "explorer") params.delete("tab");
		else params.set("tab", next);
		router.replace(`?${params.toString()}`, { scroll: false });
	};

	const setView = (next: ProjectView) => {
		setStoredView(next);
		window.localStorage.setItem(viewStorageKey(workspaceId, detail.id), next);
		updateQuery({ view: next });
	};

	const startConversation = (folderId: string | null) => {
		const lastAgent = recentThreads[0]
			? agents.find((candidate) => candidate.id === recentThreads[0]?.agentId)
			: undefined;
		const agent = lastAgent ?? agents[0];
		if (!agent) {
			toast.error("Create or request access to an agent first.");
			return;
		}
		const params = new URLSearchParams({ projectId: detail.id });
		if (folderId) params.set("folderId", folderId);
		void navigateWithUnsavedChanges(() => {
			router.push(`/agents/${agent.id}/chat?${params.toString()}`);
		});
	};

	const removeFolder = async (folder: ProjectFolder) => {
		const accepted = await confirm({
			title: `Delete ${folder.name}?`,
			description:
				"Its conversations, triggers, and child folders will move up one level.",
			confirmLabel: "Delete folder",
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteFolder(folder.id);
			await refreshDetail(detail.id);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, "The folder could not be deleted."),
			);
		}
	};

	const emptyFolderContent = async (folder: ProjectFolder) => {
		const count = countProjectFolderContent(folder.id, normalized);
		const entries: [number, string][] = [
			[count.threads, "conversation"],
			[count.triggers, "trigger"],
			[count.folders, "folder"],
		];
		const parts = entries
			.filter(([total]) => total > 0)
			.map(([total, noun]) => `${total} ${noun}${total === 1 ? "" : "s"}`);
		if (parts.length === 0) {
			toast.info(`${folder.name} is already empty.`);
			return;
		}
		const summary =
			parts.length === 1
				? parts[0]
				: `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
		const accepted = await confirm({
			title: `Empty ${folder.name}?`,
			description: `This permanently deletes ${summary} inside it, including everything in child folders. The folder itself stays. This cannot be undone.`,
			confirmLabel: "Empty folder",
			destructive: true,
		});
		if (!accepted) return;
		try {
			await emptyFolder(folder.id);
			toast.success(`${folder.name} was emptied.`);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, "The folder could not be emptied."),
			);
		}
	};

	const removeProject = async () => {
		const accepted = await confirm({
			title: `Delete ${detail.name}?`,
			description:
				"Conversations and triggers will be detached from this project. This cannot be undone.",
			confirmLabel: "Delete project",
			destructive: true,
		});
		if (!accepted) return;
		if (!(await prepareToDiscardUnsavedChanges())) return;
		try {
			await deleteProject(detail.id);
			router.push("/");
		} catch (error) {
			cancelPreparedNavigation();
			toast.error(
				getApiErrorMessage(error, "The project could not be deleted."),
			);
		}
	};

	const toggleCompletion = async (thread: ProjectThread) => {
		try {
			await setThreadCompleted(thread.id, thread.completedAt === null);
			await refreshDetail(detail.id);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, "The conversation could not be updated."),
			);
		}
	};

	const toggleReadState = async (thread: ProjectThread) => {
		try {
			await setThreadReadState(thread.id, !thread.isUnread);
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, "The conversation could not be updated."),
			);
		}
	};

	const currentKey = selectedFolderId ?? PROJECT_ROOT;
	const folders = normalized.foldersByParent.get(currentKey) ?? [];
	const threads = normalized.threadsByFolder.get(currentKey) ?? [];
	const triggers = normalized.triggersByFolder.get(currentKey) ?? [];
	const breadcrumbs = getProjectFolderAncestors(
		selectedFolderId,
		normalized.foldersById,
	);
	const parentFolderId = selectedFolderId
		? (normalized.foldersById.get(selectedFolderId)?.parentId ?? null)
		: null;
	const folderHref = (folderId: string | null) => {
		const params = new URLSearchParams(searchParams.toString());
		if (folderId) params.set("folder", folderId);
		else params.delete("folder");
		return `/projects/${detail.id}?${params.toString()}`;
	};
	const needle = query.trim().toLocaleLowerCase();
	const searchFolders = needle
		? detail.folders.filter((folder) =>
				folder.name.toLocaleLowerCase().includes(needle),
			)
		: [];
	const searchThreads = needle
		? detail.threads.filter((thread) =>
				titleOf(thread).toLocaleLowerCase().includes(needle),
			)
		: [];
	const searchTriggers = needle
		? detail.triggers.filter((trigger) =>
				trigger.name.toLocaleLowerCase().includes(needle),
			)
		: [];

	const visibleThreads = needle ? searchThreads : threads;
	const isDeletable = (thread: ProjectThread) =>
		canDeleteThreads && thread.canDelete;
	// Completed conversations have no read state.
	const isSelectable = (thread: ProjectThread) =>
		thread.completedAt === null ||
		thread.canComplete ||
		thread.canManage ||
		isDeletable(thread);
	const selectableThreadIds = visibleThreads
		.filter(isSelectable)
		.map((thread) => thread.id);
	const selection = useRowSelection({
		orderedIds: visibleThreads.map((thread) => thread.id),
		eligibleIds: selectableThreadIds,
	});
	const selectedThreads = visibleThreads.filter((thread) =>
		selection.isSelected(thread.id),
	);
	const threadsToDelete = deleteTarget
		? [deleteTarget]
		: selectedThreads.filter(isDeletable);

	const withCount = (label: string, count: number) =>
		count === selectedThreads.length ? label : `${label} (${count})`;
	const bulkThreads: BulkThread[] = selectedThreads.map((thread) => ({
		id: thread.id,
		title: titleOf(thread),
		completedAt: thread.completedAt,
		isUnread: thread.isUnread,
		projectId: detail.id,
		folderId: thread.folderId,
		canComplete: thread.canComplete,
		canMove: thread.canManage,
	}));
	const deletableSelected = selectedThreads.filter(isDeletable);
	const bulkActions: BulkAction[] = [
		...(deletableSelected.length > 0
			? [
					{
						label: withCount("Delete", deletableSelected.length),
						icon: <Trash2 />,
						destructive: true,
						onClick: () => {
							setDeleteTarget(null);
							setBulkDeleteOpen(true);
						},
					},
				]
			: []),
	];

	const agentNames = new Map(allAgents.map((agent) => [agent.id, agent.name]));
	const folderSummary = (folder: ProjectFolder) => {
		const parts = [
			pluralize(normalized.foldersByParent.get(folder.id)?.length ?? 0, "folder"),
			pluralize(
				normalized.threadsByFolder.get(folder.id)?.length ?? 0,
				"conversation",
			),
		];
		const triggerCount = normalized.triggersByFolder.get(folder.id)?.length ?? 0;
		if (triggerCount > 0) parts.push(pluralize(triggerCount, "trigger"));
		return parts.join(" / ");
	};
	const threadMeta = (thread: ProjectThread) =>
		[
			agentNames.get(thread.agentId) ?? "Unknown agent",
			new Date(thread.createdAt).toLocaleDateString(undefined, {
				month: "short",
				day: "numeric",
			}),
			...(thread.completedAt ? ["Completed"] : []),
		].join(" / ");

	const folderActions = (folder: ProjectFolder): FolderActions => ({
		onCreate: () => {
			setFolderDialog({ folder: null, parentId: folder.id });
		},
		onEdit: () => {
			setFolderDialog({ folder, parentId: folder.parentId });
		},
		onEmpty: canDeleteThreads
			? () => {
					void emptyFolderContent(folder);
				}
			: undefined,
		onDelete: () => {
			void removeFolder(folder);
		},
		onColor: (color) => {
			updateFolder(folder.id, { color }).catch((error: unknown) => {
				toast.error(getApiErrorMessage(error, "The folder color could not be saved."));
			});
		},
	});
	const threadActions = (thread: ProjectThread): ThreadActions => ({
		onToggleCompletion: () => {
			void toggleCompletion(thread);
		},
		onToggleReadState: () => {
			void toggleReadState(thread);
		},
		onDelete:
			canDeleteThreads && thread.canDelete
				? () => {
						setDeleteTarget(thread);
						setBulkDeleteOpen(true);
					}
				: undefined,
		onMove: () => {
			setMovingThread({
				id: thread.id,
				title: titleOf(thread),
				projectId: detail.id,
				folderId: thread.folderId,
			});
		},
		onRename: () => {
			setRenamingThread({ id: thread.id, title: thread.title });
		},
	});

	// Search results mix levels, so they are not arranged by hand.
	const arranging = !needle;
	const renderFolder = (folder: ProjectFolder) => (
		<FolderRow
			key={folder.id}
			folder={folder}
			summary={folderSummary(folder)}
			canManage={detail.canManage}
			drag={
				arranging && detail.canManage
					? { kind: "folder", projectId: detail.id, folder }
					: null
			}
			drop={
				arranging
					? {
							key: `view:folder:${folder.id}`,
							target: { kind: "folder", projectId: detail.id, folder },
							project: detail,
						}
					: null
			}
			onOpen={() => {
				updateQuery({ folder: folder.id });
			}}
			actions={folderActions(folder)}
		/>
	);
	const renderThread = (thread: ProjectThread) => (
		<ThreadRow
			key={thread.id}
			thread={thread}
			meta={threadMeta(thread)}
			selectable={isSelectable(thread)}
			selected={selection.isSelected(thread.id)}
			selectionMode={selection.selectionMode}
			onToggleSelected={(shiftKey) => {
				selection.toggle(thread.id, shiftKey);
			}}
			actions={threadActions(thread)}
			drag={
				arranging && (thread.canManage || detail.canManage)
					? { kind: "thread", projectId: detail.id, thread }
					: null
			}
			drop={
				arranging
					? {
							key: `view:thread:${thread.id}`,
							target: { kind: "thread", projectId: detail.id, thread },
							project: detail,
						}
					: null
			}
		/>
	);
	const renderTrigger = (trigger: ProjectTrigger) => (
		<TriggerRow
			key={trigger.id}
			trigger={trigger}
			onMove={() => {
				setMovingTrigger({
					id: trigger.id,
					name: trigger.name,
					projectId: detail.id,
					folderId: trigger.folderId,
				});
			}}
		/>
	);

	const bulkBar = selectableThreadIds.length > 0 && (
		<BulkActionBar
			selectedCount={selection.selectedCount}
			totalCount={selectableThreadIds.length}
			allSelected={selection.allSelected}
			someSelected={selection.someSelected}
			onToggleAll={selection.toggleAll}
			onClear={selection.clear}
			menu={
				bulkThreads.length > 0 && (
					<ThreadBulkMenu
						threads={bulkThreads}
						trigger={
							<button
								type="button"
								title="Bulk options"
								aria-label={`Bulk options for ${bulkThreads.length} selected conversation${
									bulkThreads.length === 1 ? "" : "s"
								}`}
								className="inline-flex size-[30px] cursor-pointer items-center justify-center rounded-[7px] border border-border bg-card text-foreground transition-[border-color,transform] hover:border-border-hover active:translate-y-px data-[state=open]:border-border-hover dark:border-white/10 dark:hover:border-white/20"
							>
								<MoreHorizontal className="size-3.5" />
							</button>
						}
						onUpdated={() => {
							void refreshDetail(detail.id);
						}}
					/>
				)
			}
			actions={bulkActions}
			showWhenEmpty
		/>
	);
	const resourceSection = (
		title: string,
		items: ReactNode[],
		leading?: ReactNode,
	) =>
		items.length > 0 && (
			<SettingsSection
				title={
					<span className="flex items-baseline gap-2">
						{title}
						<span className="font-mono text-[11.5px] font-normal text-meta dark:text-panel-dim">
							{items.length}
						</span>
					</span>
				}
				bare
			>
				{leading}
				<SettingsGroup>{items}</SettingsGroup>
			</SettingsSection>
		);
	const shownFolders = needle ? searchFolders : folders;
	const shownTriggers = needle ? searchTriggers : triggers;
	const isEmptyView =
		shownFolders.length + visibleThreads.length + shownTriggers.length === 0;

	const resourceList = isEmptyView ? (
		<div className="flex min-h-72 flex-col items-center justify-center rounded-[14px] border border-dashed border-border px-6 py-12 text-center dark:border-white/10">
			<SettingsIconTile className="size-11 rounded-[12px]">
				{needle ? (
					<Search className="size-[18px]" />
				) : (
					<FolderOpen className="size-[18px]" />
				)}
			</SettingsIconTile>
			<p className="mt-4 text-[14px] font-semibold text-foreground">
				{needle
					? "No project resources found"
					: selectedFolderId
						? "This folder is empty"
						: "Nothing in this project yet"}
			</p>
			<p className="mt-1 max-w-sm text-[12.5px] leading-5 text-subtle text-pretty dark:text-panel-body">
				{needle
					? "Try another folder, conversation, or trigger name."
					: "Start a conversation or create a folder to organize project work."}
			</p>
			{!needle && (
				<div className="mt-5 flex flex-wrap justify-center gap-2">
					{detail.canManage && (
						<button
							type="button"
							onClick={() => {
								setFolderDialog({ folder: null, parentId: selectedFolderId });
							}}
							className={secondaryButtonClass}
						>
							<FolderPlus className="size-3.5" />
							New folder
						</button>
					)}
					<button
						type="button"
						onClick={() => {
							startConversation(selectedFolderId);
						}}
						className={primaryButtonClass}
					>
						<SquarePen className="size-3.5" />
						New conversation
					</button>
				</div>
			)}
		</div>
	) : (
		<>
			{resourceSection("Folders", shownFolders.map(renderFolder))}
			{resourceSection(
				"Conversations",
				visibleThreads.map(renderThread),
				bulkBar && <div className="mb-2">{bulkBar}</div>,
			)}
			{resourceSection("Triggers", shownTriggers.map(renderTrigger))}
		</>
	);

	const projectTree = (
		<ProjectTreeNavigation
			detail={detail}
			rootLabel={detail.name}
			selectedFolderId={selectedFolderId}
			expanded={expanded}
			onSelect={(id) => {
				updateQuery({ folder: id });
				setTreeOpen(false);
			}}
			onToggle={(id) => {
				setExpanded((current) => {
					const next = new Set(current);
					if (next.has(id)) next.delete(id);
					else next.add(id);
					return next;
				});
			}}
			folderActions={folderActions}
			threadActions={threadActions}
			onCloseDrawer={() => {
				setTreeOpen(false);
			}}
		/>
	);

	const parentName =
		(parentFolderId && normalized.foldersById.get(parentFolderId)?.name) ||
		detail.name;

	return (
		<>
			{accessLost && (
				<div className="fixed inset-0 z-[70] flex items-center justify-center bg-background px-6">
					<div className="max-w-sm text-center">
						<h1 className="mt-4 font-display text-[20px] font-semibold text-foreground">
							Project access changed
						</h1>
						<p className="mt-2 text-[12.5px] leading-5 text-meta">
							This project was removed or is no longer available in the current
							workspace.
						</p>
						<Link
							href="/"
							className="mt-5 inline-flex items-center whitespace-nowrap rounded-[7px] bg-foreground px-4 py-2 text-[12.5px] font-semibold text-background"
						>
							Return to workspace
						</Link>
					</div>
				</div>
			)}
			<div
				aria-hidden={accessLost}
				inert={accessLost}
				className={cn(
					"flex h-svh min-w-0 flex-1 flex-col bg-background animate-in fade-in duration-300",
					accessLost && "invisible",
				)}
			>
				<SubpageHeader
					trail={[
						{ label: "workspace", href: "/" },
						{ label: "projects", href: "/projects" },
						{
							label: detail.emoji
								? `${detail.emoji} ${detail.name}`
								: detail.name,
							href: selectedFolderId ? folderHref(null) : undefined,
						},
						...breadcrumbs.map((folder) => ({
							label: folder.name,
							href:
								folder.id === selectedFolderId
									? undefined
									: folderHref(folder.id),
						})),
					]}
				>
					<UsageBadge
						dimension="project"
						id={detail.id}
						title={detail.name}
						variant="header"
						className="hidden lg:flex"
					/>
					{detail.canManage ? (
						<DropdownMenu
							items={[
								{
									label: "Delete project",
									icon: <Trash2 />,
									destructive: true,
									onClick: () => {
										void removeProject();
									},
								},
							]}
						/>
					) : (
						<HeaderReadOnly title="You can view this project but cannot change it." />
					)}
				</SubpageHeader>

				<ProjectTabs
					detail={detail}
					tab={tab}
					onTabChange={setTab}
					contextFileId={requestedContextFileId}
					leading={
						<>
							<ProjectIdentityHeading project={detail} />
							{detail.canManage && !isDesktop && (
								<span className="shrink-0 max-sm:hidden">
									<ProjectVisibilityEditor project={detail} />
								</span>
							)}
						</>
					}
					trailing={
						<>
							{detail.canManage && (
								<button
									type="button"
									aria-label="New folder"
									title="New folder"
									onClick={() => {
										setFolderDialog({
											folder: null,
											parentId: tab === "explorer" ? selectedFolderId : null,
										});
									}}
									className={cn(secondaryButtonClass, "px-2.5")}
								>
									<FolderPlus className="size-3.5" />
								</button>
							)}
							<button
								type="button"
								onClick={() => {
									startConversation(tab === "explorer" ? selectedFolderId : null);
								}}
								className={primaryButtonClass}
							>
								<SquarePen className="size-3.5" />
								<span className="max-sm:hidden">New conversation</span>
								<span className="sm:hidden">New</span>
							</button>
						</>
					}
					explorer={
						<div className="flex min-h-0 min-w-0 flex-1">
							{view === "split" && (
								<aside className="hidden w-[248px] shrink-0 flex-col border-r border-border bg-sidebar/40 md:flex dark:border-white/[0.06] dark:bg-white/[0.012]">
									<div className="flex h-11 shrink-0 items-center justify-between gap-2 pr-2.5 pl-4">
										<span className="text-[12px] font-medium text-meta dark:text-panel-dim">
											Folders
										</span>
										{detail.canManage && (
											<button
												type="button"
												aria-label="New folder"
												title="New folder"
												onClick={() => {
													setFolderDialog({
														folder: null,
														parentId: selectedFolderId,
													});
												}}
												className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/[0.06]"
											>
												<FolderPlus className="size-3.5" />
											</button>
										)}
									</div>
									<div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
										{projectTree}
									</div>
								</aside>
							)}
							<TreeDrawer
								open={treeOpen}
								onOpenChange={setTreeOpen}
								below="md"
								active={tab === "explorer"}
								title="Project tree"
								description="Browse the folders and conversations of this project."
							>
								{projectTree}
							</TreeDrawer>
							<main className="relative min-w-0 flex-1 overflow-y-auto">
								<div className="px-4 py-5 sm:px-8">
									<div className="mb-6 flex flex-wrap items-start gap-x-4 gap-y-3">
										<div className="flex min-w-0 flex-1 items-center gap-2.5">
											{selectedFolderId !== null && !needle && (
												<ProjectDndRow
													drop={{
														key: `view:up:${selectedFolderId}`,
														target: {
															kind: "level",
															projectId: detail.id,
															folderId: parentFolderId,
														},
														project: detail,
													}}
													className="shrink-0 rounded-[8px]"
												>
													<button
														type="button"
														onClick={() => {
															updateQuery({ folder: parentFolderId });
														}}
														aria-label={`Back to ${parentName}`}
														title={`Back to ${parentName}`}
														className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-input bg-card text-subtle shadow-raised transition-colors hover:border-border-hover hover:text-foreground dark:border-white/10 dark:bg-white/[0.05] dark:text-panel-body"
													>
														<ArrowLeft className="size-3.5" />
													</button>
												</ProjectDndRow>
											)}
											<div className="min-w-0 flex-1">
												<h2 className="truncate text-[16px] font-semibold text-foreground">
													{needle
														? "Search results"
														: selectedFolderId
															? normalized.foldersById.get(selectedFolderId)?.name
															: "All content"}
												</h2>
												{needle || selectedFolderId ? (
													<p className="mt-0.5 truncate text-[12.5px] text-subtle dark:text-panel-body">
														{needle
															? `${pluralize(shownFolders.length + visibleThreads.length + shownTriggers.length, "result")} for "${query.trim()}"`
															: `In ${[detail.name, ...breadcrumbs.slice(0, -1).map((folder) => folder.name)].join(" / ")}`}
													</p>
												) : (
													<ProjectDescription project={detail} />
												)}
											</div>
										</div>
										<div className="flex w-full items-center gap-2 sm:w-auto">
											<div className="relative min-w-0 flex-1 sm:w-[260px] sm:flex-none">
												<Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-meta" />
												<input
													value={query}
													onChange={(event) => {
														setQuery(event.target.value);
													}}
													onKeyDown={(event) => {
														if (event.key === "Escape") setQuery("");
													}}
													placeholder="Search this project"
													aria-label="Search folders, conversations, and triggers"
													className="h-8 w-full rounded-[8px] border border-input bg-card pr-3 pl-8 text-[12.5px] text-foreground shadow-raised outline-none transition-colors placeholder:text-meta hover:border-border-hover focus:border-brand dark:border-white/10 dark:bg-white/[0.05]"
												/>
											</div>
											<button
												type="button"
												aria-label="Open project tree"
												title="Project tree"
												onClick={() => {
													setTreeOpen(true);
												}}
												className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-input bg-card text-subtle shadow-raised transition-colors hover:text-foreground md:hidden dark:border-white/10 dark:bg-white/[0.05]"
											>
												<ListTree className="size-4" />
											</button>
											<div className="hidden md:contents">
												<ProjectViewToggle value={view} onChange={setView} />
											</div>
										</div>
									</div>
									{resourceList}
								</div>
							</main>
						</div>
					}
				/>
				<FolderDialog
					open={folderDialog !== null}
					onOpenChange={(open) => {
						if (!open) setFolderDialog(null);
					}}
					project={detail}
					folder={folderDialog?.folder ?? null}
					initialParentId={folderDialog?.parentId ?? null}
				/>
				<ThreadPlacementDialog
					open={movingThread !== null}
					onOpenChange={(open) => {
						if (!open) {
							setMovingThread(null);
							void refreshDetail(detail.id);
						}
					}}
					thread={movingThread}
				/>
				<RenameThreadDialog
					thread={renamingThread}
					onOpenChange={(open) => {
						if (!open) setRenamingThread(null);
					}}
					onRenamed={() => {
						void refreshDetail(detail.id);
					}}
				/>
				<BulkConfirmDialog
					open={bulkDeleteOpen}
					onOpenChange={setBulkDeleteOpen}
					title={
						deleteTarget
							? "Delete this conversation?"
							: "Delete selected conversations?"
					}
					description="Messages and run history will be removed permanently. This cannot be undone."
					items={threadsToDelete.map((thread) => ({
						id: thread.id,
						name: titleOf(thread),
					}))}
					confirmLabel="Delete"
					busyLabel="Deleting…"
					onConfirm={async (items) => {
						const results = await Promise.allSettled(
							items.map((item) => threadsApi.deleteThread(item.id)),
						);
						const succeeded: string[] = [];
						const failures: BulkFailure[] = [];
						results.forEach((result, index) => {
							const item = items.at(index);
							if (!item) return;
							if (result.status === "fulfilled") {
								succeeded.push(item.id);
								removeStoredThread(item.id);
							} else {
								failures.push({
									id: item.id,
									name: item.name,
									message: getApiErrorMessage(result.reason, "Delete failed."),
								});
							}
						});
						if (succeeded.length > 0) {
							selection.remove(succeeded);
							await refreshDetail(detail.id);
						}
						return failures;
					}}
				/>
				<TriggerPlacementDialog
					open={movingTrigger !== null}
					onOpenChange={(open) => {
						if (!open) {
							setMovingTrigger(null);
							void refreshDetail(detail.id);
						}
					}}
					trigger={movingTrigger}
				/>
			</div>
		</>
	);
}
