"use client";

import {
	type CSSProperties,
	type DragEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ChevronDown,
	ChevronRight,
	ChevronsDownUp,
	ChevronsUpDown,
	CircleAlert,
	ClipboardCopy,
	CopyPlus,
	Download,
	FilePlus2,
	FileText,
	Files,
	FolderInput,
	FolderPlus,
	ListChecks,
	ListFilter,
	ListPlus,
	ListTree,
	Loader2,
	MoreHorizontal,
	Palette,
	Plus,
	RefreshCw,
	Search,
	Sheet,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { nanoid } from "nanoid";
import { toast } from "sonner";

import { TreeDrawer } from "@/components/layout/tree-drawer";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { type DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import {
	FolderColorPopover,
	FolderIcon,
	useFolderColorPicker,
} from "@/components/ui/folder-color";
import {
	Sheet as SidePanel,
	SheetContent as SidePanelContent,
	SheetTitle as SidePanelTitle,
} from "@/components/ui/sheet";
import { formatBytes } from "@/app/(protected)/skills/lib/skill-form";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import {
	projectContextOriginalUrl,
	readProjectContextOriginal,
} from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type {
	ProjectContextFile,
	ProjectContextFileKind,
	ProjectContextFileSummary,
	ProjectDetail,
	ProjectTable,
	ProjectTableOperation,
	ProjectTodoStatus,
} from "@/types/projects";
import {
	ContextFolderDialog,
	type ContextFolderDialogState,
} from "./context-folder-dialog";
import { DocumentView } from "./context-document";
import { documentMeta } from "./context-document-format";
import { contextFileIcon } from "./context-file-picker-dialog";
import { ContextFileViewer } from "./context-file-viewer";
import { TableGrid } from "./context-table";
import {
	applyTableOperations,
	emptyDraftTable,
	TableError,
} from "./context-table-ops";
import { TodoList, type TodoListItem } from "./context-todo-list";
import {
	ancestorPaths,
	availableFilePath,
	availableUploadPath,
	basename,
	buildContextTree,
	canDropAt,
	type ContextDragItem,
	type ContextDrop,
	type ContextTreeFolder,
	contextFolderPaths,
	countContextFolder,
	dirname,
	dragItemPath,
	filterContextTree,
	findContextFolder,
	isWithin,
	movedPath,
	sameDrop,
} from "./context-tree";
import { MarkdownPreview, ModeToggle, type ViewMode } from "./markdown-view";
import {
	editorCardClass,
	editorFieldClass,
	fieldClass,
	PanelActions,
} from "./panel-actions";


const SIDEBAR_WIDTH_STORAGE_KEY = "harnesst:project-context-sidebar-width";
const collapsedStorageKey = (projectId: string) =>
	`harnesst:project-context-collapsed:${projectId}`;
const filtersStorageKey = (projectId: string) =>
	`harnesst:project-context-filters:${projectId}`;

type KindFilter = "all" | ProjectContextFileKind;
/** Documents are uploaded, never drafted. */
type DraftKind = Exclude<ProjectContextFileKind, "document">;
type ContextFilters = { query: string; kind: KindFilter };

const NO_FILTERS: ContextFilters = { query: "", kind: "all" };

/** Bytes across every queued file; `done` counts the files already answered. */
type UploadProgress = {
	total: number;
	done: number;
	files: number;
	finished: number;
	current: { name: string; loaded: number; size: number } | null;
};

/** `needle` is the trimmed, lowercased search; it matches anywhere in the path. */
function matchesFilters(
	file: { path: string; kind: ProjectContextFileKind },
	kind: KindFilter,
	needle: string,
): boolean {
	return (
		(kind === "all" || file.kind === kind) &&
		file.path.toLocaleLowerCase().includes(needle)
	);
}

function parseFilters(raw: string | null): ContextFilters {
	try {
		const value = JSON.parse(raw ?? "null") as Partial<ContextFilters> | null;
		return {
			query: typeof value?.query === "string" ? value.query : "",
			kind:
				value?.kind === "markdown" ||
				value?.kind === "todo" ||
				value?.kind === "table" ||
				value?.kind === "document"
					? value.kind
					: "all",
		};
	} catch {
		return NO_FILTERS;
	}
}

const KIND_FILTERS = [
	{ value: "all", labelKey: "all", icon: <Files /> },
	{ value: "markdown", labelKey: "markdown", icon: <FileText /> },
	{ value: "todo", labelKey: "todo", icon: <ListChecks /> },
	{ value: "table", labelKey: "table", icon: <Sheet /> },
	{ value: "document", labelKey: "document", icon: <Upload /> },
] as const satisfies readonly { value: KindFilter; labelKey: string; icon: ReactNode }[];

const EMPTY_TABLE: ProjectTable = { columns: [], rows: [] };

const FILE_STEMS: Record<DraftKind, string> = {
	markdown: "context",
	todo: "todo",
	table: "table",
};

/** Only a document keeps its own extension; every other file is Markdown. */
const isValidPath = (path: string, loaded: ProjectContextFile | null) => {
	if (!path) return false;
	if (loaded?.kind !== "document") return path.endsWith(".md");
	const extension = (name: string) =>
		name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
	return extension(basename(path)) === extension(basename(loaded.path));
};

function Highlighted({ text, query }: { text: string; query: string }) {
	const start = query ? text.toLocaleLowerCase().indexOf(query) : -1;
	if (start < 0) return text;
	return (
		<>
			{text.slice(0, start)}
			<mark className="rounded-[3px] bg-brand-chip text-inherit">
				{text.slice(start, start + query.length)}
			</mark>
			{text.slice(start + query.length)}
		</>
	);
}
function HomeTitle({
	path,
	kind,
	mediaType,
}: {
	path: string;
	kind: ProjectContextFileKind;
	mediaType?: string | null;
}) {
	const { icon: Icon, tone } = contextFileIcon({ kind, mediaType });
	const folder = dirname(path);
	return (
		<div className="flex min-w-0 flex-1 items-center gap-2.5">
			<Icon className={cn("size-[18px] shrink-0", tone)} />
			<div className="min-w-0">
				<h2
					title={path}
					className="truncate text-[16px] font-semibold text-foreground"
				>
					{basename(path).replace(/\.md$/, "")}
				</h2>
				{folder && (
					<p className="truncate text-[12px] text-subtle dark:text-panel-body">
						{folder}
					</p>
				)}
			</div>
		</div>
	);
}

/** Over the middle of the editor side while files upload. Once a file is
 *  sent, the server still converts it: the bar waits on that. */
function UploadProgressCard({ progress }: { progress: UploadProgress }) {
	const t = useTranslations("projects.context");
	const { current } = progress;
	const sent = progress.done + (current?.loaded ?? 0);
	const percent =
		progress.total > 0 ? Math.min(100, Math.round((sent / progress.total) * 100)) : 0;
	const processing = current !== null && current.loaded >= current.size;
	return (
		<div
			role="status"
			className="absolute top-1/2 left-1/2 z-10 w-[min(360px,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-border bg-card px-4 py-3.5 shadow-raised dark:border-white/10"
		>
			<div className="flex items-center gap-2">
				<Loader2 className="size-3.5 shrink-0 animate-spin text-brand dark:text-panel-terminal" />
				<p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground">
					{current
						? t(processing ? "uploadProcessing" : "uploadSending", {
								name: current.name,
							})
						: t("uploadProgressTitle")}
				</p>
				<span className="shrink-0 font-mono text-[11px] text-meta">{percent}%</span>
			</div>
			<div
				role="progressbar"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={percent}
				aria-label={t("uploadProgressTitle")}
				className="mt-2.5 h-1.5 overflow-hidden rounded-[3px] bg-hover dark:bg-white/10"
			>
				<div
					className="h-full rounded-[3px] bg-brand transition-[width] duration-300 dark:bg-panel-terminal"
					style={{ width: `${percent}%` }}
				/>
			</div>
			<p className="mt-2 text-[11px] text-meta">
				{[
					...(progress.files > 1
						? [
								t("uploadFileCount", {
									current: Math.min(progress.finished + 1, progress.files),
									total: progress.files,
								}),
							]
						: []),
					t("uploadBytes", {
						loaded: formatBytes(sent),
						total: formatBytes(progress.total),
					}),
				].join(" / ")}
			</p>
		</div>
	);
}

const SIDEBAR_MIN_WIDTH = 150;
const SIDEBAR_DEFAULT_WIDTH = 220;
const EDITOR_MIN_WIDTH = 220;

const PENDING_PREFIX = "pending-";

const menuButtonClass =
	"flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta transition-[opacity,colors] hover:bg-hover hover:text-foreground data-[state=open]:bg-hover data-[state=open]:opacity-100 dark:hover:bg-white/10 dark:data-[state=open]:bg-white/10";

/** Same placement as the server's todo move: right before `beforeId`, or last. */
function moveBefore<T extends { id: string }>(
	items: T[],
	id: string,
	beforeId: string | null,
): T[] {
	const moving = items.find((item) => item.id === id);
	if (!moving || beforeId === id) return items;
	const rest = items.filter((item) => item.id !== id);
	const index = rest.findIndex((item) => item.id === beforeId);
	rest.splice(index < 0 ? rest.length : index, 0, moving);
	return rest;
}

function clampSidebarWidth(width: number, containerWidth: number): number {
	return Math.round(
		Math.min(
			Math.max(width, SIDEBAR_MIN_WIDTH),
			Math.max(SIDEBAR_MIN_WIDTH, containerWidth - EDITOR_MIN_WIDTH),
		),
	);
}

const EXPAND_DELAY_MS = 600;

const dropTargetClass =
	"rounded-[8px] bg-brand/[0.09] ring-1 ring-inset ring-brand/45 dark:bg-panel-terminal/10 dark:ring-panel-terminal/45";

export function ContextTreeView({
	root,
	selectedId,
	collapsed,
	query,
	canManage,
	onToggle,
	onSelect,
	onNewFile,
	onNewFolder,
	onMoveFolder,
	onDeleteFolder,
	onColorFolder,
	onDrop,
	onExpand,
	onUpload,
	onUploadFiles,
	fileMenu,
	onFileMenuCloseAutoFocus,
}: {
	root: ContextTreeFolder;
	selectedId: string | null;
	collapsed: Set<string>;
	/** Lowercased search, highlighted in names. */
	query: string;
	canManage: boolean;
	onToggle: (folder: ContextTreeFolder, deep: boolean) => void;
	onSelect: (id: string) => void;
	onNewFile: (kind: DraftKind, folder: string) => void;
	onNewFolder: (parent: string) => void;
	onMoveFolder: (folder: ContextTreeFolder) => void;
	onDeleteFolder: (folder: ContextTreeFolder) => void;
	onColorFolder: (folder: ContextTreeFolder, color: string | null) => void;
	/** Moves or reorders a dragged file or folder. */
	onDrop?: (item: ContextDragItem, drop: ContextDrop) => void;
	/** Opens a closed folder hovered for a moment during a drag. */
	onExpand?: (path: string) => void;
	/** Picks files from the computer, for `folder`. */
	onUpload?: (folder: string) => void;
	/** Files dropped from the computer into `folder`. */
	onUploadFiles?: (files: File[], folder: string) => void;
	/** The actions of a file row's menu; no menu without it. */
	fileMenu?: (file: ProjectContextFileSummary) => DropdownItem[];
	onFileMenuCloseAutoFocus?: (event: Event) => void;
}) {
	const t = useTranslations("projects.context.tree");
	const indent = (depth: number) => ({ paddingLeft: `${depth * 12 + 4}px` });
	const { coloring, setColoring, request, onMenuCloseAutoFocus } =
		useFolderColorPicker<string>();
	const canDrag = canManage && onDrop !== undefined;
	const [dragging, setDragging] = useState<ContextDragItem | null>(null);
	const [over, setOver] = useState<ContextDrop | null>(null);
	const showOver = (next: ContextDrop | null) => {
		setOver((current) => (sameDrop(current, next) ? current : next));
	};

	const expandRef = useRef(onExpand);
	useEffect(() => {
		expandRef.current = onExpand;
	});
	const intoFolder = over && !over.anchor ? over.parent : null;
	const expandable =
		intoFolder !== null && intoFolder !== "" && collapsed.has(intoFolder);
	useEffect(() => {
		if (!expandable || intoFolder === null) return;
		const timer = window.setTimeout(() => {
			expandRef.current?.(intoFolder);
		}, EXPAND_DELAY_MS);
		return () => {
			window.clearTimeout(timer);
		};
	}, [expandable, intoFolder]);

	const endDrag = () => {
		setDragging(null);
		setOver(null);
	};

	const land = (event: DragEvent<HTMLElement>, drop: ContextDrop) => {
		event.preventDefault();
		event.stopPropagation();
		const item = dragging;
		endDrag();
		if (item && canDropAt(item, drop)) onDrop?.(item, drop);
	};

	const dragProps = (item: ContextDragItem) =>
		canDrag
			? {
					draggable: true,
					onDragStart: (event: DragEvent<HTMLElement>) => {
						event.stopPropagation();
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", dragItemPath(item));
						// After the browser took its snapshot, so the image is not dimmed.
						requestAnimationFrame(() => {
							setDragging(item);
						});
					},
					onDragEnd: endDrag,
				}
			: {};

	/** Files from the computer, dropped into `parent`. */
	const uploadDropProps = (parent: string) => {
		if (!canManage || !onUploadFiles) return {};
		const carriesFiles = (event: DragEvent<HTMLElement>) =>
			event.dataTransfer.types.includes("Files");
		return {
			onDragOver: (event: DragEvent<HTMLElement>) => {
				if (!carriesFiles(event)) return;
				event.preventDefault();
				event.stopPropagation();
				event.dataTransfer.dropEffect = "copy";
				showOver({ parent });
			},
			onDragLeave: (event: DragEvent<HTMLElement>) => {
				if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
					return;
				}
				setOver((current) =>
					parent === "" || (current && current.parent === parent) ? null : current,
				);
			},
			onDrop: (event: DragEvent<HTMLElement>) => {
				if (!carriesFiles(event)) return;
				event.preventDefault();
				event.stopPropagation();
				setOver(null);
				const files = Array.from(event.dataTransfer.files);
				if (files.length > 0) onUploadFiles(files, parent);
			},
		};
	};

	/** A drop into `parent`. Rows nested in a folder bubble up to it when they
	 *  take no drop themselves. */
	const dropProps = (parent: string) => {
		if (!dragging) return uploadDropProps(parent);
		if (!canDrag) return {};
		return {
			onDragOver: (event: DragEvent<HTMLElement>) => {
				event.stopPropagation();
				const drop = { parent };
				if (!canDropAt(dragging, drop)) {
					showOver(null);
					return;
				}
				event.preventDefault();
				event.dataTransfer.dropEffect = "move";
				showOver(drop);
			},
			onDragLeave: (event: DragEvent<HTMLElement>) => {
				if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
					return;
				}
				// Leaving the whole tree drops any target, a row's line included.
				setOver((current) =>
					parent === "" ||
					(current && !current.anchor && current.parent === parent)
						? null
						: current,
				);
			},
			onDrop: (event: DragEvent<HTMLElement>) => {
				land(event, { parent });
			},
		};
	};

	/** Before or after a sibling of the same kind: the halves of a file row, the
	 *  thin edges of a folder row (its middle drops inside). */
	const rowDropProps = (kind: ContextDragItem["kind"], path: string) => {
		if (!canDrag || dragging?.kind !== kind) return {};
		const dropAt = (event: DragEvent<HTMLElement>): ContextDrop | null => {
			const rect = event.currentTarget.getBoundingClientRect();
			const ratio = (event.clientY - rect.top) / rect.height;
			if (kind === "folder" && ratio > 0.25 && ratio < 0.75) return null;
			const drop = { parent: dirname(path), anchor: { path, after: ratio >= 0.5 } };
			return canDropAt(dragging, drop) ? drop : null;
		};
		return {
			onDragOver: (event: DragEvent<HTMLElement>) => {
				const drop = dropAt(event);
				if (!drop) return;
				event.preventDefault();
				event.stopPropagation();
				event.dataTransfer.dropEffect = "move";
				showOver(drop);
			},
			onDrop: (event: DragEvent<HTMLElement>) => {
				const drop = dropAt(event);
				if (drop) land(event, drop);
			},
		};
	};

	const dropLine = (path: string, inset: number) =>
		over?.anchor?.path === path ? (
			<span
				aria-hidden
				style={{ left: inset }}
				className={cn(
					"pointer-events-none absolute right-1 z-10 h-0.5 rounded-full bg-brand dark:bg-panel-terminal",
					over.anchor.after ? "-bottom-px" : "-top-px",
				)}
			/>
		) : null;

	const isDragged = (path: string) =>
		dragging !== null && dragItemPath(dragging) === path;

	const renderFolder = (folder: ContextTreeFolder, depth: number) => {
		const isOpen = !collapsed.has(folder.path);
		return (
			<li
				key={`folder:${folder.path}`}
				role="treeitem"
				aria-expanded={isOpen}
				aria-selected={false}
				{...dropProps(folder.path)}
				className={cn(
					"relative",
					intoFolder === folder.path && dropTargetClass,
					dragging?.kind === "folder" &&
						isDragged(folder.path) &&
						"opacity-40",
				)}
			>
				<FolderColorPopover
					open={coloring === folder.path}
					onOpenChange={(open) => {
						setColoring(open ? folder.path : null);
					}}
					color={folder.color}
					onChange={(color) => {
						onColorFolder(folder, color);
					}}
				>
					<div
						{...dragProps({ kind: "folder", folder })}
						{...rowDropProps("folder", folder.path)}
						className="group flex h-8 items-center rounded-[8px] pr-1 transition-colors hover:bg-hover dark:hover:bg-white/[0.06]"
						style={indent(depth)}
					>
						<button
							type="button"
							onClick={(event) => {
								onToggle(folder, event.metaKey || event.ctrlKey);
							}}
							title={folder.path}
							className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 self-stretch text-left"
						>
							{isOpen ? (
								<ChevronDown className="size-3.5 shrink-0 text-meta" />
							) : (
								<ChevronRight className="size-3.5 shrink-0 text-meta" />
							)}
							<FolderIcon
								color={folder.color}
								className="size-3.5 text-brand dark:text-panel-terminal"
							/>
							<span className="truncate text-[12.5px] font-medium text-foreground">
								<Highlighted text={folder.name} query={query} />
							</span>
						</button>
						{canManage && (
							<DropdownMenu
								onCloseAutoFocus={onMenuCloseAutoFocus}
								trigger={
									<button
										type="button"
										aria-label={t("moreOptions", { name: folder.name })}
										className={menuButtonClass}
									>
										<MoreHorizontal className="size-3.5" />
									</button>
								}
								items={[
									{
										label: t("newFile"),
										icon: <FilePlus2 />,
										onClick: () => {
											onNewFile("markdown", folder.path);
										},
									},
									{
										label: t("newTodoList"),
										icon: <ListPlus />,
										onClick: () => {
											onNewFile("todo", folder.path);
										},
									},
									{
										label: t("newTable"),
										icon: <Sheet />,
										onClick: () => {
											onNewFile("table", folder.path);
										},
									},
									...(onUpload
										? [
												{
													label: t("uploadFiles"),
													icon: <Upload />,
													onClick: () => {
														onUpload(folder.path);
													},
												},
											]
										: []),
									{
										label: t("newSubfolder"),
										icon: <FolderPlus />,
										onClick: () => {
											onNewFolder(folder.path);
										},
									},
									{ separator: true },
									{
										label: t("renameOrMove"),
										icon: <FolderInput />,
										onClick: () => {
											onMoveFolder(folder);
										},
									},
									{
										label: t("changeColor"),
										icon: <Palette />,
										onClick: () => {
											request(folder.path);
										},
									},
									{
										label: t("deleteFolder"),
										icon: <Trash2 />,
										destructive: true,
										onClick: () => {
											onDeleteFolder(folder);
										},
									},
								]}
							/>
						)}
					</div>
				</FolderColorPopover>
				{dropLine(folder.path, depth * 12 + 4)}
				{isOpen && folder.folders.length + folder.files.length > 0 && (
					<ul role="group" className="space-y-px pt-px">
						{renderChildren(folder, depth + 1)}
					</ul>
				)}
			</li>
		);
	};

	const renderChildren = (folder: ContextTreeFolder, depth: number) => [
		...folder.folders.map((child) => renderFolder(child, depth)),
		...folder.files.map((file) => {
			const isTodo = file.kind === "todo";
			const isTable = file.kind === "table";
			const { icon: Icon, tone } = contextFileIcon(file);
			return (
				<li
					key={file.id}
					role="treeitem"
					aria-selected={selectedId === file.id}
					{...dragProps({ kind: "file", file })}
					{...rowDropProps("file", file.path)}
					className={cn("relative", isDragged(file.path) && "opacity-40")}
				>
					<div
						className={cn(
							"group relative flex h-8 items-center rounded-[8px] transition-colors hover:bg-hover dark:hover:bg-white/[0.06]",
							selectedId === file.id &&
								"bg-hover shadow-[inset_0_0_0_1px_var(--color-border)] dark:bg-white/[0.08] dark:shadow-none",
						)}
					>
						<button
							type="button"
							title={file.path}
							onClick={() => {
								onSelect(file.id);
							}}
							className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch pr-2 text-left"
							style={{ paddingLeft: `${depth * 12 + 24}px` }}
						>
							<Icon className={cn("size-3.5 shrink-0", tone)} />
							<span
								className={cn(
									"min-w-0 flex-1 truncate text-[12.5px]",
									selectedId === file.id
										? "font-medium text-foreground"
										: "text-subtle dark:text-panel-body",
								)}
							>
								<Highlighted text={basename(file.path)} query={query} />
							</span>
							<span
								className={cn(
									"shrink-0 font-mono text-[10px] text-meta",
									fileMenu &&
										"group-hover:invisible group-has-[[data-file-menu]:focus-visible]:invisible group-has-[[data-state=open]]:invisible pointer-coarse:invisible",
								)}
							>
								{isTodo
									? `${file.todoDoneCount}/${file.todoCount}`
									: isTable
										? file.tableRowCount
										: formatBytes(file.size)}
							</span>
						</button>
						{fileMenu && (
							<DropdownMenu
								onCloseAutoFocus={onFileMenuCloseAutoFocus}
								trigger={
									<button
										type="button"
										data-file-menu
										aria-label={t("moreOptions", { name: basename(file.path) })}
										className={cn(
											menuButtonClass,
											"absolute right-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
										)}
									>
										<MoreHorizontal className="size-3.5" />
									</button>
								}
								items={fileMenu(file)}
							/>
						)}
					</div>
					{dropLine(file.path, depth * 12 + 24)}
				</li>
			);
		}),
	];

	return (
		<div
			{...dropProps("")}
			className={cn(
				"min-h-full flex-1 pb-6",
				intoFolder === "" && dropTargetClass,
			)}
		>
			<ul role="tree" aria-label={t("label")} className="space-y-px">
				{renderChildren(root, 0)}
			</ul>
		</div>
	);
}

export function ContextPanel({
	detail,
	active,
	requestedFileId = null,
	onSelectedFileChange,
	onDirtyChange,
	homeFileId,
	homeActions,
	onOpenInContext,
}: {
	detail: ProjectDetail;
	active: boolean;
	requestedFileId?: string | null;
	/** The open file changed here: the page keeps it, so a reload reopens it. */
	onSelectedFileChange?: (fileId: string | null) => void;
	onDirtyChange: (dirty: boolean) => void;
	/** Shows this one file as the project's home page, without the file tree;
	 *  remount with a `key` to show another. */
	homeFileId?: string;
	/** Beside the home page's title. */
	homeActions?: ReactNode;
	/** A related file opened from the home page, in the Context tab. */
	onOpenInContext?: (fileId: string) => void;
}) {
	const t = useTranslations("projects.context");
	const tk = useTranslations("projects.kinds");
	const td = useTranslations("projects.document");
	const tc = useTranslations("common");
	const confirm = useConfirmDialog();
	const getFile = useProjectsStore((state) => state.getContextFile);
	const createFile = useProjectsStore((state) => state.createContextFile);
	const uploadFile = useProjectsStore((state) => state.uploadContextFile);
	const updateFile = useProjectsStore((state) => state.updateContextFile);
	const deleteFile = useProjectsStore((state) => state.deleteContextFile);
	const addTodoItem = useProjectsStore((state) => state.addTodoItem);
	const updateTodoItem = useProjectsStore((state) => state.updateTodoItem);
	const moveTodoItem = useProjectsStore((state) => state.moveTodoItem);
	const deleteTodoItem = useProjectsStore((state) => state.deleteTodoItem);
	const applyTableOps = useProjectsStore((state) => state.applyTableOperations);
	const deleteFolder = useProjectsStore((state) => state.deleteContextFolder);
	const moveFolder = useProjectsStore((state) => state.moveContextFolder);
	const arrangeContext = useProjectsStore((state) => state.arrangeContext);
	const setFolderColor = useProjectsStore((state) => state.setContextFolderColor);
	const refreshDetail = useProjectsStore(
		(state) => state.refreshProjectDetail,
	);
	const [selectedId, setSelectedId] = useState<string | null>(
		homeFileId ??
			detail.contextFiles.find((file) => file.id === requestedFileId)?.id ??
			detail.contextFiles[0]?.id ??
			null,
	);
	const [loaded, setLoaded] = useState<ProjectContextFile | null>(null);
	// A file opened from a relation cell, beside the one being edited.
	const [peek, setPeek] = useState<{ fileId: string; reference: string | null } | null>(
		null,
	);
	const [draftOpen, setDraftOpen] = useState(false);
	const [draftKind, setDraftKind] = useState<ProjectContextFileKind>("markdown");
	const [draftItems, setDraftItems] = useState<TodoListItem[]>([]);
	const [draftTable, setDraftTable] = useState<ProjectTable>(EMPTY_TABLE);
	// Table edits reach the server one batch at a time, in the order they were made.
	const tableQueue = useRef<Promise<void>>(Promise.resolve());
	const queuedTableOps = useRef(0);
	const [path, setPath] = useState("");
	const [content, setContent] = useState("");
	const [mode, setMode] = useState<ViewMode>("preview");
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	const [uploading, setUploading] = useState(0);
	const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
	const uploadQueue = useRef<Promise<void>>(Promise.resolve());
	// Paths taken by this queue's uploads before the tree shows them.
	const uploadedPaths = useRef(new Set<string>());
	const uploadInput = useRef<HTMLInputElement>(null);
	const uploadFolder = useRef("");
	// "pane" while the pointer is over the editor side, where a drop lands at the root.
	const [fileDrag, setFileDrag] = useState<"panel" | "pane" | null>(null);
	const fileDragDepth = useRef(0);
	const paneRef = useRef<HTMLDivElement>(null);
	const [pendingItemOps, setPendingItemOps] = useState(0);
	const [remoteState, setRemoteState] = useState<
		| { kind: "changed"; file: ProjectContextFile }
		| { kind: "deleted" }
		| null
	>(null);
	const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
	const [filesOpen, setFilesOpen] = useState(false);
	const [folderDialog, setFolderDialog] =
		useState<ContextFolderDialogState>(null);
	const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
	const [sidebarMaxWidth, setSidebarMaxWidth] = useState(
		SIDEBAR_DEFAULT_WIDTH * 2,
	);
	const [resizing, setResizing] = useState(false);
	const containerRef = useRef<HTMLDivElement>(null);
	const resizeStart = useRef<{ x: number; width: number } | null>(null);
	const collapsedRestored = useRef(false);
	const [filters, setFilters] = useState<ContextFilters>(NO_FILTERS);
	const filtersRestored = useRef(false);
	const needle = filters.query.trim().toLocaleLowerCase();
	const filtering = needle.length > 0 || filters.kind !== "all";

	const fullTree = useMemo(
		() => buildContextTree(detail.contextFiles, detail.contextFolders),
		[detail.contextFiles, detail.contextFolders],
	);
	const tree = useMemo(
		() =>
			filtering
				? (filterContextTree(fullTree, (file) =>
						matchesFilters(file, filters.kind, needle),
					) ?? fullTree)
				: fullTree,
		[filtering, filters.kind, fullTree, needle],
	);
	const folderPaths = useMemo(() => contextFolderPaths(tree), [tree]);
	// Filtering opens every folder over a match; folders closed meanwhile only
	// stay closed until the filters change.
	const [filterCollapsed, setFilterCollapsed] = useState<Set<string>>(
		new Set(),
	);
	const shownCollapsed = filtering ? filterCollapsed : collapsed;
	const setShownCollapsed = filtering ? setFilterCollapsed : setCollapsed;
	const updateFilters = (patch: Partial<ContextFilters>) => {
		setFilters((current) => ({ ...current, ...patch }));
		setFilterCollapsed(new Set());
	};
	const anyFolderOpen = folderPaths.some((item) => !shownCollapsed.has(item));
	const creating = selectedId === null && loaded === null;
	const kind: ProjectContextFileKind = loaded?.kind ?? draftKind;
	const editorOpen = loaded !== null || (creating && draftOpen);
	const dirty = creating
		? draftOpen &&
			(path.length > 0 || content.length > 0 || draftItems.length > 0)
		: loaded !== null &&
			(path !== loaded.path ||
				(loaded.kind === "markdown" && content !== loaded.content));

	useEffect(() => {
		onDirtyChange(dirty);
	}, [dirty, onDirtyChange]);

	useEffect(
		() => () => {
			onDirtyChange(false);
		},
		[onDirtyChange],
	);

	useEffect(() => {
		const stored = Number.parseFloat(
			window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY) ?? "",
		);
		if (Number.isFinite(stored)) {
			queueMicrotask(() => {
				setSidebarWidth(Math.max(stored, SIDEBAR_MIN_WIDTH));
			});
		}
	}, []);

	useEffect(() => {
		collapsedRestored.current = false;
		let stored: unknown = [];
		try {
			stored = JSON.parse(
				window.localStorage.getItem(collapsedStorageKey(detail.id)) ?? "[]",
			);
		} catch {
			// A corrupt entry just means every folder starts expanded.
		}
		const paths = Array.isArray(stored)
			? stored.filter((item): item is string => typeof item === "string")
			: [];
		queueMicrotask(() => {
			setCollapsed(new Set(paths));
			collapsedRestored.current = true;
		});
	}, [detail.id]);

	useEffect(() => {
		filtersRestored.current = false;
		const stored = parseFilters(
			window.localStorage.getItem(filtersStorageKey(detail.id)),
		);
		queueMicrotask(() => {
			setFilters(stored);
			filtersRestored.current = true;
		});
	}, [detail.id]);

	useEffect(() => {
		if (!filtersRestored.current) return;
		window.localStorage.setItem(
			filtersStorageKey(detail.id),
			JSON.stringify(filters),
		);
	}, [detail.id, filters]);

	// Declared after the restores above, so its expansion lands after the
	// restored collapsed folders and filters.
	const revealedFileId = useRef<string | null>(null);
	useEffect(() => {
		if (!requestedFileId || revealedFileId.current === requestedFileId) return;
		const file = detail.contextFiles.find(
			(item) => item.id === requestedFileId,
		);
		if (!file) return;
		revealedFileId.current = requestedFileId;
		queueMicrotask(() => {
			const opened = ancestorPaths(file.path);
			setCollapsed((current) =>
				opened.some((item) => current.has(item))
					? new Set([...current].filter((item) => !opened.includes(item)))
					: current,
			);
			setFilters((current) =>
				matchesFilters(
					file,
					current.kind,
					current.query.trim().toLocaleLowerCase(),
				)
					? current
					: NO_FILTERS,
			);
			// A draft in progress is never dropped for a navigation.
			if (file.id === selectedId || dirty) return;
			setSelectedId(file.id);
			setLoaded(null);
			setDraftOpen(false);
			setRemoteState(null);
			setMode("preview");
		});
	}, [detail.contextFiles, dirty, requestedFileId, selectedId]);

	// Only a change made here is reported: a requested file not yet opened
	// must not be overwritten by the one it replaces.
	const reportedFileId = useRef(selectedId);
	useEffect(() => {
		if (reportedFileId.current === selectedId) return;
		reportedFileId.current = selectedId;
		if (selectedId !== requestedFileId) onSelectedFileChange?.(selectedId);
	}, [onSelectedFileChange, requestedFileId, selectedId]);

	useEffect(() => {
		if (!collapsedRestored.current) return;
		window.localStorage.setItem(
			collapsedStorageKey(detail.id),
			JSON.stringify([...collapsed]),
		);
	}, [collapsed, detail.id]);

	useEffect(() => {
		if (saving || pendingItemOps > 0 || !selectedId || !loaded) return;
		const summary = detail.contextFiles.find((file) => file.id === selectedId);
		if (!summary) {
			// The home page never falls back to another file; its owner hides it.
			if (homeFileId || remoteState?.kind === "deleted") return;
			queueMicrotask(() => {
				if (dirty) {
					setRemoteState({ kind: "deleted" });
					return;
				}
				setSelectedId(detail.contextFiles[0]?.id ?? null);
				setLoaded(null);
				setRemoteState(null);
			});
			return;
		}
		if (
			summary.revision === loaded.revision ||
			(remoteState?.kind === "changed" &&
				remoteState.file.revision === summary.revision)
		) {
			return;
		}
		let cancelled = false;
		void getFile(selectedId)
			.then((fresh) => {
				if (cancelled) return;
				// A todo list or a table has no content draft: only a pending
				// rename survives.
				if (fresh.kind !== "markdown") {
					setLoaded(fresh);
					if (!dirty) setPath(fresh.path);
					setRemoteState(null);
				} else if (dirty) {
					setRemoteState({ kind: "changed", file: fresh });
				} else {
					setLoaded(fresh);
					setPath(fresh.path);
					setContent(fresh.content);
					setRemoteState(null);
				}
			})
			.catch((error: unknown) => {
				if (!cancelled && toApiError(error).status === 404) {
					setRemoteState({ kind: "deleted" });
				}
			});
		return () => {
			cancelled = true;
		};
	}, [
		detail.contextFiles,
		dirty,
		getFile,
		homeFileId,
		loaded,
		pendingItemOps,
		remoteState,
		saving,
		selectedId,
	]);

	useEffect(() => {
		if (!selectedId) return;
		let cancelled = false;
		setLoading(true);
		void getFile(selectedId)
			.then((file) => {
				if (cancelled) return;
				setLoaded(file);
				setPath(file.path);
				setContent(file.content);
				setRemoteState(null);
			})
			.catch((error: unknown) => {
				if (!cancelled) {
					toast.error(
						getApiErrorMessage(error, t("loadFailed")),
					);
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [getFile, selectedId, t]);

	const reveal = (folder: string) => {
		if (!folder) return;
		const opened = [...ancestorPaths(folder), folder];
		setCollapsed((current) => {
			if (!opened.some((item) => current.has(item))) return current;
			const next = new Set(current);
			for (const item of opened) next.delete(item);
			return next;
		});
	};

	const confirmDiscard = async () =>
		!dirty ||
		confirm({
			title: t("discardConfirm.title"),
			description: t("discardConfirm.description"),
			confirmLabel: t("discardConfirm.confirm"),
			cancelLabel: t("discardConfirm.cancel"),
			destructive: true,
		});

	const resetToFirst = () => {
		setSelectedId(detail.contextFiles[0]?.id ?? null);
		setLoaded(null);
		setDraftOpen(false);
		setDraftItems([]);
		setPath("");
		setContent("");
		setRemoteState(null);
	};

	const choose = async (id: string) => {
		if (id === selectedId) return;
		if (!(await confirmDiscard())) return;
		setSelectedId(id);
		setLoaded(null);
		setDraftOpen(false);
		setRemoteState(null);
		setMode("preview");
	};

	const pickUpload = (folder: string) => {
		uploadFolder.current = folder;
		uploadInput.current?.click();
	};

	/** Queued behind any upload in progress, so one progress bar covers them
	 *  all and each file takes the next free name. */
	const upload = (files: File[], folder: string) => {
		if (!detail.canManage || files.length === 0) return;
		const size = files.reduce((sum, file) => sum + file.size, 0);
		setUploading((current) => current + files.length);
		setUploadProgress((current) =>
			current
				? { ...current, total: current.total + size, files: current.files + files.length }
				: { total: size, done: 0, files: files.length, finished: 0, current: null },
		);
		uploadQueue.current = uploadQueue.current.then(() => uploadBatch(files, folder));
	};

	/** One at a time, in order. The last one uploaded opens, unless a draft is
	 *  in progress. */
	const uploadBatch = async (files: File[], folder: string) => {
		const taken = new Set([
			...detail.contextFiles.map((file) => file.path),
			...uploadedPaths.current,
		]);
		let last: ProjectContextFile | null = null;
		let count = 0;
		for (const file of files) {
			const target = availableUploadPath(folder, file.name, taken);
			taken.add(target);
			setUploadProgress(
				(current) =>
					current && { ...current, current: { name: file.name, loaded: 0, size: file.size } },
			);
			try {
				last = await uploadFile(detail.id, file, target, (loaded) => {
					setUploadProgress((current) =>
						current?.current
							? {
									...current,
									current: {
										...current.current,
										loaded: Math.min(loaded, current.current.size),
									},
								}
							: current,
					);
				});
				taken.add(last.path);
				uploadedPaths.current.add(last.path);
				count += 1;
			} catch (error) {
				toast.error(getApiErrorMessage(error, t("uploadFailed", { name: file.name })));
			} finally {
				setUploading((current) => current - 1);
				setUploadProgress((current) => {
					if (!current) return current;
					const finished = current.finished + 1;
					if (finished >= current.files) {
						uploadedPaths.current.clear();
						return null;
					}
					return { ...current, done: current.done + file.size, finished, current: null };
				});
			}
		}
		if (!last) return;
		reveal(folder);
		toast.success(t("uploaded", { count }));
		if (!dirty) {
			setSelectedId(last.id);
			setLoaded(null);
			setDraftOpen(false);
			setRemoteState(null);
			setMode("preview");
		}
	};

	const startNew = async (nextKind: DraftKind, folder: string) => {
		if (!(await confirmDiscard())) return;
		const taken = new Set(detail.contextFiles.map((file) => file.path));
		setSelectedId(null);
		setLoaded(null);
		setRemoteState(null);
		setDraftOpen(true);
		setDraftKind(nextKind);
		setDraftItems([]);
		setDraftTable(nextKind === "table" ? emptyDraftTable() : EMPTY_TABLE);
		setPath(availableFilePath(folder, FILE_STEMS[nextKind], taken));
		setContent("");
		setMode("edit");
		reveal(folder);
	};

	const saveFromShortcut = useRef<() => void>(() => undefined);
	useEffect(() => {
		saveFromShortcut.current = () => {
			// Todo items and table cells save as they change.
			if (dirty || !loaded) void save();
		};
	});
	const onSaveShortcut = (event: React.KeyboardEvent) => {
		if (
			event.key.toLowerCase() !== "s" ||
			!(event.metaKey || event.ctrlKey) ||
			event.altKey ||
			event.shiftKey
		) {
			return;
		}
		event.preventDefault();
		// A table cell being edited commits on this keystroke: save once it applied.
		setTimeout(() => {
			saveFromShortcut.current();
		});
	};

	const save = async () => {
		const nextPath = path.trim();
		if (!detail.canManage || saving || !nextPath) return;
		setSaving(true);
		try {
			const file = loaded
				? await updateFile(
						loaded.id,
						loaded.kind !== "markdown"
							? { path: nextPath, revision: loaded.revision }
							: { path: nextPath, content, revision: loaded.revision },
					)
				: await createFile(
						detail.id,
						kind === "todo"
							? {
									path: nextPath,
									kind: "todo",
									todoItems: draftItems.map(({ text, status, comment }) => ({
										text,
										status,
										comment,
									})),
								}
							: kind === "table"
								? { path: nextPath, kind: "table", table: draftTable }
								: { path: nextPath, kind: "markdown", content },
					);
			setSelectedId(file.id);
			setLoaded(file);
			setPath(file.path);
			setContent(file.content);
			setRemoteState(null);
			setDraftOpen(false);
			setDraftItems([]);
			setDraftTable(EMPTY_TABLE);
			if (!loaded) setMode("preview");
			reveal(dirname(file.path));
			toast.success(loaded ? t("saved") : t("created"));
		} catch (error) {
			const apiError = toApiError(error);
			if (loaded && apiError.code === "stale_revision") {
				toast.error(t("saveConflict"));
				try {
					const fresh = await getFile(loaded.id);
					setRemoteState({ kind: "changed", file: fresh });
					await refreshDetail(detail.id);
				} catch (loadError) {
					if (toApiError(loadError).status === 404) {
						setRemoteState({ kind: "deleted" });
					} else {
						toast.error(t("reloadFailed"));
					}
				}
			} else {
				toast.error(
					getApiErrorMessage(error, t("saveFailed")),
				);
			}
		} finally {
			setSaving(false);
		}
	};

	/** The open file, or any file of the tree from its menu. */
	const remove = async (
		target: Pick<ProjectContextFileSummary, "id" | "path" | "revision"> | null = loaded,
	) => {
		if (!target || !detail.canManage || saving) return;
		const isOpen = target.id === loaded?.id;
		const accepted = await confirm({
			title: t("deleteFileConfirm.title", { path: target.path }),
			description: t("deleteFileConfirm.description"),
			confirmLabel: t("deleteFile"),
			destructive: true,
		});
		if (!accepted) return;
		setSaving(true);
		try {
			await deleteFile(detail.id, target.id, target.revision);
			if (target.id === selectedId) {
				const next = detail.contextFiles.find((file) => file.id !== target.id);
				setSelectedId(next?.id ?? null);
				setLoaded(null);
				setDraftOpen(false);
				setRemoteState(null);
				if (!next) {
					setPath("");
					setContent("");
				}
			}
			toast.success(t("deleted"));
		} catch (error) {
			if (toApiError(error).status === 409) {
				toast.error(t("deleteConflict"));
				try {
					if (isOpen) {
						const fresh = await getFile(target.id);
						setRemoteState({ kind: "changed", file: fresh });
					}
					await refreshDetail(detail.id);
				} catch (loadError) {
					if (isOpen && toApiError(loadError).status === 404) {
						setRemoteState({ kind: "deleted" });
					}
				}
			} else {
				toast.error(
					getApiErrorMessage(error, t("deleteFailed")),
				);
			}
		} finally {
			setSaving(false);
		}
	};

	/** A copy beside the file, under the next free name, opened unless a draft
	 *  is in progress. An uploaded document is uploaded again. */
	const duplicate = async (summary: ProjectContextFileSummary) => {
		if (!detail.canManage) return;
		const taken = new Set(detail.contextFiles.map((file) => file.path));
		const target = availableUploadPath(
			dirname(summary.path),
			basename(summary.path),
			taken,
		);
		try {
			let copy: ProjectContextFile;
			if (summary.kind === "document") {
				const bytes = await readProjectContextOriginal(
					summary.id,
					summary.revision,
					new AbortController().signal,
				);
				const upload = new File([bytes], basename(target), {
					type: summary.mediaType ?? "",
				});
				copy = await uploadFile(detail.id, upload, target);
			} else {
				const file = await getFile(summary.id);
				copy = await createFile(
					detail.id,
					file.kind === "todo"
						? {
								path: target,
								kind: "todo",
								todoItems: file.todoItems.map(({ text, status, comment }) => ({
									text,
									status,
									comment,
								})),
							}
						: file.kind === "table"
							? { path: target, kind: "table", table: file.table ?? EMPTY_TABLE }
							: { path: target, kind: "markdown", content: file.content },
				);
			}
			reveal(dirname(copy.path));
			toast.success(t("duplicated"));
			if (!dirty) {
				setSelectedId(copy.id);
				setLoaded(null);
				setDraftOpen(false);
				setRemoteState(null);
				setMode("preview");
			}
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("duplicateFailed")));
		}
	};

	/** The uploaded file itself, or the Markdown of a file written here. */
	const download = async (summary: ProjectContextFileSummary) => {
		const link = document.createElement("a");
		link.download = basename(summary.path);
		if (summary.kind === "document") {
			link.href = projectContextOriginalUrl(summary.id, summary.revision);
			link.click();
			return;
		}
		try {
			const file = await getFile(summary.id);
			const url = URL.createObjectURL(
				new Blob([file.content], { type: "text/markdown;charset=utf-8" }),
			);
			link.href = url;
			link.click();
			URL.revokeObjectURL(url);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("downloadFailed")));
		}
	};

	const copyPath = async (summary: ProjectContextFileSummary) => {
		try {
			await navigator.clipboard.writeText(summary.path);
			toast.success(t("pathCopied"));
		} catch {
			toast.error(t("copyPathFailed"));
		}
	};

	// The rename dialog opens once the menu has closed: the menu would hand
	// focus back to its trigger, out of the dialog.
	const renaming = useRef<ProjectContextFileSummary | null>(null);
	const onFileMenuCloseAutoFocus = (event: Event) => {
		const file = renaming.current;
		if (!file) return;
		renaming.current = null;
		event.preventDefault();
		closeFiles();
		setFolderDialog({ mode: "file", file });
	};

	const fileMenu = (summary: ProjectContextFileSummary): DropdownItem[] => [
		...(detail.canManage
			? [
					{
						label: t("tree.renameOrMove"),
						icon: <FolderInput />,
						onClick: () => {
							if (dirty && loaded?.id === summary.id) {
								toast.error(t("saveBeforeMove"));
								return;
							}
							renaming.current = summary;
						},
					},
					{
						label: t("tree.duplicate"),
						icon: <CopyPlus />,
						onClick: () => {
							void duplicate(summary);
						},
					},
				]
			: []),
		{
			label: t("tree.download"),
			icon: <Download />,
			onClick: () => {
				void download(summary);
			},
		},
		{
			label: t("tree.copyPath"),
			icon: <ClipboardCopy />,
			onClick: () => {
				void copyPath(summary);
			},
		},
		...(detail.canManage
			? [
					{ separator: true as const },
					{
						label: t("deleteFile"),
						icon: <Trash2 />,
						destructive: true,
						onClick: () => {
							closeFiles();
							void remove(summary);
						},
					},
				]
			: []),
	];

	/** Shows the edit at once, then settles on the server's list. */
	const changeTodos = async (
		optimistic: (items: ProjectContextFile["todoItems"]) => ProjectContextFile["todoItems"],
		request: (fileId: string) => Promise<ProjectContextFile>,
		failure: string,
	) => {
		if (!loaded) return;
		const fileId = loaded.id;
		setLoaded((current) =>
			current?.id === fileId
				? { ...current, todoItems: optimistic(current.todoItems) }
				: current,
		);
		setPendingItemOps((count) => count + 1);
		try {
			const file = await request(fileId);
			setLoaded((current) =>
				current?.id === file.id && file.revision >= current.revision
					? file
					: current,
			);
		} catch (error) {
			toast.error(getApiErrorMessage(error, failure));
			try {
				const fresh = await getFile(fileId);
				setLoaded((current) => (current?.id === fresh.id ? fresh : current));
			} catch {
				// The list stays as shown; the next workspace refresh reconciles it.
			}
		} finally {
			setPendingItemOps((count) => count - 1);
		}
	};

	const addTodo = (text: string) => {
		if (!loaded) {
			setDraftItems((items) => [...items, { id: nanoid(), text, status: "open" }]);
			return;
		}
		void changeTodos(
			(items) => [
				...items,
				{
					id: `${PENDING_PREFIX}${nanoid()}`,
					text,
					status: "open",
					createdAt: new Date().toISOString(),
					completedAt: null,
					comment: null,
				},
			],
			(fileId) => addTodoItem(fileId, { text }),
			t("todoErrors.add"),
		);
	};

	const setTodoStatus = (item: TodoListItem, status: ProjectTodoStatus) => {
		// Reopening undoes the close, and with it the comment on it.
		const patch =
			status === "open"
				? { status, comment: null, completedAt: null }
				: { status, completedAt: new Date().toISOString() };
		if (!loaded) {
			setDraftItems((items) =>
				items.map((entry) =>
					entry.id === item.id ? { ...entry, ...patch } : entry,
				),
			);
			return;
		}
		void changeTodos(
			(items) =>
				items.map((entry) =>
					entry.id === item.id ? { ...entry, ...patch } : entry,
				),
			(fileId) => updateTodoItem(fileId, item.id, { status }),
			t("todoErrors.update"),
		);
	};

	const commentTodo = (item: TodoListItem, comment: string | null) => {
		if (!loaded) {
			setDraftItems((items) =>
				items.map((entry) =>
					entry.id === item.id ? { ...entry, comment } : entry,
				),
			);
			return;
		}
		void changeTodos(
			(items) =>
				items.map((entry) =>
					entry.id === item.id ? { ...entry, comment } : entry,
				),
			(fileId) => updateTodoItem(fileId, item.id, { comment }),
			t("todoErrors.comment"),
		);
	};

	const moveTodo = (item: TodoListItem, beforeId: string | null) => {
		if (!loaded) {
			setDraftItems((items) => moveBefore(items, item.id, beforeId));
			return;
		}
		void changeTodos(
			(items) => moveBefore(items, item.id, beforeId),
			(fileId) => moveTodoItem(fileId, item.id, { beforeId }),
			t("todoErrors.move"),
		);
	};

	const editTodo = (item: TodoListItem, text: string) => {
		if (!loaded) {
			setDraftItems((items) =>
				items.map((entry) => (entry.id === item.id ? { ...entry, text } : entry)),
			);
			return;
		}
		void changeTodos(
			(items) =>
				items.map((entry) => (entry.id === item.id ? { ...entry, text } : entry)),
			(fileId) => updateTodoItem(fileId, item.id, { text }),
			t("todoErrors.update"),
		);
	};

	const deleteTodo = (item: TodoListItem) => {
		if (!loaded) {
			setDraftItems((items) => items.filter((entry) => entry.id !== item.id));
			return;
		}
		void changeTodos(
			(items) => items.filter((entry) => entry.id !== item.id),
			(fileId) => deleteTodoItem(fileId, item.id),
			t("todoErrors.delete"),
		);
	};

	/** Shows the edit at once, then settles on the server's table once every
	 * queued batch has answered. */
	const changeTable = (operations: ProjectTableOperation[]) => {
		const base = loaded ? (loaded.table ?? EMPTY_TABLE) : draftTable;
		let next: ProjectTable;
		try {
			next = applyTableOperations(base, operations);
		} catch (error) {
			toast.error(
				error instanceof TableError && error.message
					? error.message
					: t("tableUpdateFailed"),
			);
			return;
		}
		if (!loaded) {
			setDraftTable(next);
			return;
		}
		const fileId = loaded.id;
		setLoaded((current) =>
			current?.id === fileId ? { ...current, table: next } : current,
		);
		setPendingItemOps((count) => count + 1);
		queuedTableOps.current += 1;
		tableQueue.current = tableQueue.current.then(async () => {
			let settled: ProjectContextFile | null = null;
			try {
				settled = await applyTableOps(fileId, operations);
			} catch (error) {
				toast.error(getApiErrorMessage(error, t("tableUpdateFailed")));
				try {
					settled = await getFile(fileId);
				} catch {
					// The table stays as shown; the next workspace refresh reconciles it.
				}
			} finally {
				queuedTableOps.current -= 1;
				const fresh = queuedTableOps.current === 0 ? settled : null;
				if (fresh) {
					setLoaded((current) =>
						current?.id === fresh.id && fresh.revision >= current.revision
							? fresh
							: current,
					);
				}
				setPendingItemOps((count) => count - 1);
			}
		});
	};

	const removeFolder = async (folder: ContextTreeFolder) => {
		const count = countContextFolder(folder);
		const accepted = await confirm({
			title: t("deleteFolderConfirm.title", { name: folder.name }),
			description:
				count.files > 0 && count.folders > 0
					? t("deleteFolderConfirm.filesAndFolders", {
							files: count.files,
							folders: count.folders,
						})
					: count.files > 0
						? t("deleteFolderConfirm.files", { files: count.files })
						: count.folders > 0
							? t("deleteFolderConfirm.folders", { folders: count.folders })
							: t("deleteFolderConfirm.empty"),
			confirmLabel: t("tree.deleteFolder"),
			destructive: true,
		});
		if (!accepted) return;
		const holdsSelection =
			(loaded !== null && isWithin(loaded.path, folder.path)) ||
			(creating && draftOpen && isWithin(path, folder.path));
		try {
			await deleteFolder(detail.id, folder.path);
			if (holdsSelection) resetToFirst();
			toast.success(t("folderDeleted", { name: folder.name }));
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("folderDeleteFailed")),
			);
		}
	};

	const moveEntry = async (item: ContextDragItem, drop: ContextDrop) => {
		const { parent, anchor } = drop;
		const from = dragItemPath(item);
		const moves = dirname(from) !== parent;
		const to = moves ? movedPath(item, parent) : from;
		if (moves && dirty && loaded !== null && isWithin(loaded.path, from)) {
			toast.error(t("saveBeforeMove"));
			return;
		}
		// Read before the move, which refreshes the tree.
		const level = anchor ? findContextFolder(fullTree, parent) : null;
		try {
			if (moves && item.kind === "file") {
				const file = await updateFile(item.file.id, {
					path: to,
					revision: item.file.revision,
				});
				if (loaded?.id === file.id) {
					setLoaded(file);
					setPath(file.path);
				}
			} else if (moves) {
				await moveFolder(detail.id, from, to);
				const remap = (paths: Set<string>) =>
					new Set(
						[...paths].map((entry) =>
							isWithin(entry, from) ? to + entry.slice(from.length) : entry,
						),
					);
				setCollapsed(remap);
				setFilterCollapsed(remap);
			}
			if (anchor && level) {
				const siblings =
					item.kind === "file"
						? level.files.map((file) => ({ key: file.id, path: file.path }))
						: level.folders.map((folder) => ({
								key: folder.path,
								path: folder.path,
							}));
				const key = item.kind === "file" ? item.file.id : to;
				const order = siblings
					.filter((sibling) => sibling.path !== from)
					.map((sibling) => sibling.key);
				const index = siblings
					.filter((sibling) => sibling.path !== from)
					.findIndex((sibling) => sibling.path === anchor.path);
				order.splice(
					index < 0 ? order.length : index + (anchor.after ? 1 : 0),
					0,
					key,
				);
				await arrangeContext(
					detail.id,
					item.kind === "file"
						? { folder: parent, fileIds: order }
						: { folder: parent, folderPaths: order },
				);
			}
			reveal(parent);
		} catch (error) {
			toast.error(
				getApiErrorMessage(
					error,
					item.kind === "file"
						? t("fileMoveFailed")
						: t("folderMoveFailed"),
				),
			);
		}
	};

	const refresh = async () => {
		if (refreshing) return;
		setRefreshing(true);
		try {
			await refreshDetail(detail.id);
			// A draft is kept; the remote-change banner reports what moved under it.
			if (loaded && !dirty && !saving && pendingItemOps === 0) {
				try {
					const fresh = await getFile(loaded.id);
					setLoaded((current) => (current?.id === fresh.id ? fresh : current));
					setPath(fresh.path);
					setContent(fresh.content);
					setRemoteState(null);
				} catch (error) {
					if (toApiError(error).status !== 404) throw error;
				}
			}
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("refreshFailed")),
			);
		} finally {
			setRefreshing(false);
		}
	};

	const updateSidebarWidth = (width: number) => {
		const containerWidth = containerRef.current?.clientWidth;
		const next = clampSidebarWidth(
			width,
			containerWidth ?? Number.POSITIVE_INFINITY,
		);
		if (containerWidth) {
			setSidebarMaxWidth(clampSidebarWidth(containerWidth, containerWidth));
		}
		setSidebarWidth(next);
		window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(next));
	};

	const todoItems: TodoListItem[] = loaded
		? loaded.todoItems.map((item) => ({
				id: item.id,
				text: item.text,
				status: item.status,
				comment: item.comment,
				completedAt: item.completedAt,
				pending: item.id.startsWith(PENDING_PREFIX),
			}))
		: draftItems;
	const isEmpty =
		detail.contextFiles.length === 0 && detail.contextFolders.length === 0;

	const closeFiles = () => {
		setFilesOpen(false);
	};

	/** Files dragged from the computer anywhere over the panel. The tree takes
	 *  drops on its folders itself; anywhere else they go to the root. */
	const carriesFiles = (event: DragEvent<HTMLElement>) =>
		event.dataTransfer.types.includes("Files");
	const endFileDrag = () => {
		fileDragDepth.current = 0;
		setFileDrag(null);
	};
	const fileDropProps =
		detail.canManage && !homeFileId
			? {
					onDragEnter: (event: DragEvent<HTMLElement>) => {
						if (!carriesFiles(event)) return;
						event.preventDefault();
						fileDragDepth.current += 1;
					},
					// Captured: the tree stops the dragover events it handles.
					onDragOverCapture: (event: DragEvent<HTMLElement>) => {
						if (!carriesFiles(event)) return;
						setFileDrag(
							paneRef.current?.contains(event.target as Node) ? "pane" : "panel",
						);
					},
					onDragOver: (event: DragEvent<HTMLElement>) => {
						if (!carriesFiles(event)) return;
						event.preventDefault();
						event.dataTransfer.dropEffect = "copy";
					},
					onDragLeave: (event: DragEvent<HTMLElement>) => {
						if (!carriesFiles(event)) return;
						fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
						if (fileDragDepth.current === 0) setFileDrag(null);
					},
					onDropCapture: endFileDrag,
					onDrop: (event: DragEvent<HTMLElement>) => {
						if (!carriesFiles(event)) return;
						event.preventDefault();
						const files = Array.from(event.dataTransfer.files);
						if (files.length > 0) upload(files, "");
					},
				}
			: {};

	const filesActions = (
		<div className="flex items-center gap-0.5">
			{uploading > 0 && (
				<span
					role="status"
					title={t("uploading", { count: uploading })}
					className="flex size-6 items-center justify-center text-meta"
				>
					<Loader2 className="size-3.5 animate-spin" />
					<span className="sr-only">{t("uploading", { count: uploading })}</span>
				</span>
			)}
			{folderPaths.length > 0 && (
				<button
					type="button"
					aria-label={anyFolderOpen ? t("collapseAllFolders") : t("expandAllFolders")}
					title={anyFolderOpen ? t("collapseAll") : t("expandAll")}
					onClick={() => {
						setShownCollapsed(anyFolderOpen ? new Set(folderPaths) : new Set());
					}}
					className={menuButtonClass}
				>
					{anyFolderOpen ? (
						<ChevronsDownUp className="size-3.5" />
					) : (
						<ChevronsUpDown className="size-3.5" />
					)}
				</button>
			)}
			<button
				type="button"
				aria-label={t("refresh")}
				title={t("refresh")}
				disabled={refreshing}
				onClick={() => {
					void refresh();
				}}
				className={cn(menuButtonClass, "disabled:cursor-default")}
			>
				<RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
			</button>
			{detail.canManage && (
				<DropdownMenu
					align="start"
					trigger={
						<button
							type="button"
							aria-label={t("newItem")}
							className={menuButtonClass}
						>
							<Plus className="size-3.5" />
						</button>
					}
					items={[
						{
							label: t("tree.newFile"),
							icon: <FilePlus2 />,
							onClick: () => {
								closeFiles();
								void startNew("markdown", "");
							},
						},
						{
							label: t("tree.newTodoList"),
							icon: <ListPlus />,
							onClick: () => {
								closeFiles();
								void startNew("todo", "");
							},
						},
						{
							label: t("tree.newTable"),
							icon: <Sheet />,
							onClick: () => {
								closeFiles();
								void startNew("table", "");
							},
						},
						{
							label: t("tree.uploadFiles"),
							icon: <Upload />,
							onClick: () => {
								closeFiles();
								pickUpload("");
							},
						},
						{
							label: t("newFolder"),
							icon: <FolderPlus />,
							onClick: () => {
								closeFiles();
								setFolderDialog({ mode: "create", parent: "" });
							},
						},
					]}
				/>
			)}
		</div>
	);

	const filesButton = (
		<button
			type="button"
			onClick={() => {
				setFilesOpen(true);
			}}
			className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground shadow-raised transition-colors hover:border-border-hover lg:hidden dark:border-white/10 dark:bg-white/[0.05]"
		>
			<ListTree className="size-3.5 text-meta" />
			{t("files")}
		</button>
	);

	const activeKind = KIND_FILTERS.find((item) => item.value === filters.kind);
	const filterBar = isEmpty ? null : (
		<div className="flex shrink-0 items-center gap-1 pb-2">
			<div className="relative min-w-0 flex-1">
				<Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-meta" />
				<input
					value={filters.query}
					onChange={(event) => {
						updateFilters({ query: event.target.value });
					}}
					onKeyDown={(event) => {
						if (event.key === "Escape" && filters.query) {
							event.stopPropagation();
							updateFilters({ query: "" });
						}
					}}
					placeholder={t("searchPlaceholder")}
					aria-label={t("searchLabel")}
					className="h-7 w-full rounded-[7px] border border-input bg-card pr-6 pl-7 text-[12px] text-foreground outline-none transition-colors placeholder:text-meta hover:border-border-hover focus:border-brand dark:border-white/10 dark:bg-white/[0.05]"
				/>
				{filters.query && (
					<button
						type="button"
						aria-label={t("clearSearch")}
						onClick={() => {
							updateFilters({ query: "" });
						}}
						className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[4px] text-meta transition-colors hover:bg-hover hover:text-foreground"
					>
						<X className="size-3" />
					</button>
				)}
			</div>
			<DropdownMenu
				trigger={
					<button
						type="button"
						aria-label={t("filterByType", {
							kind: t(`kindFilters.${activeKind?.labelKey ?? "all"}`),
						})}
						title={t("showing", { kind: filters.kind })}
						className={cn(
							menuButtonClass,
							"size-7",
							filters.kind !== "all" &&
								"bg-brand-tint text-brand hover:bg-brand-chip hover:text-brand dark:bg-brand-tint dark:text-brand",
						)}
					>
						<ListFilter className="size-3.5" />
					</button>
				}
				items={[
					{ sectionLabel: t("show") },
					...KIND_FILTERS.map((item) => ({
						label: t(`kindFilters.${item.labelKey}`),
						icon: item.icon,
						active: filters.kind === item.value,
						onClick: () => {
							updateFilters({ kind: item.value });
						},
					})),
				]}
			/>
		</div>
	);

	const filesTree = isEmpty ? (
		<p className="px-2 py-5 text-center text-[11px] text-meta">
			{t("noFiles")}
		</p>
	) : filtering && tree.files.length === 0 && tree.folders.length === 0 ? (
		<div className="flex flex-col items-center gap-2 px-2 py-5 text-center">
			<p className="text-[11px] text-meta">{t("noMatch")}</p>
			<button
				type="button"
				onClick={() => {
					updateFilters(NO_FILTERS);
				}}
				className="cursor-pointer whitespace-nowrap rounded-[6px] border border-input bg-card px-2.5 py-1 text-[11.5px] font-medium text-foreground transition-colors hover:border-border-hover dark:border-white/10 dark:bg-white/[0.05]"
			>
				{t("clearFilters")}
			</button>
		</div>
	) : (
		<ContextTreeView
			root={tree}
			selectedId={selectedId}
			collapsed={shownCollapsed}
			query={needle}
			canManage={detail.canManage}
			onToggle={(folder, deep) => {
				setShownCollapsed((current) => {
					const next = new Set(current);
					const collapse = !current.has(folder.path);
					const paths = deep ? contextFolderPaths(folder) : [folder.path];
					for (const item of paths) {
						if (collapse) next.add(item);
						else next.delete(item);
					}
					return next;
				});
			}}
			onSelect={(id) => {
				closeFiles();
				void choose(id);
			}}
			onNewFile={(nextKind, folder) => {
				closeFiles();
				void startNew(nextKind, folder);
			}}
			onNewFolder={(parent) => {
				closeFiles();
				setFolderDialog({ mode: "create", parent });
			}}
			onMoveFolder={(folder) => {
				closeFiles();
				setFolderDialog({ mode: "move", path: folder.path });
			}}
			onDeleteFolder={(folder) => {
				closeFiles();
				void removeFolder(folder);
			}}
			onColorFolder={(folder, color) => {
				setFolderColor(detail.id, folder.path, color).catch((error: unknown) => {
					toast.error(getApiErrorMessage(error, t("folderColorFailed")));
				});
			}}
			onDrop={(item, drop) => {
				void moveEntry(item, drop);
			}}
			onExpand={(folderPath) => {
				setShownCollapsed((current) => {
					if (!current.has(folderPath)) return current;
					const next = new Set(current);
					next.delete(folderPath);
					return next;
				});
			}}
			onUpload={(folder) => {
				closeFiles();
				pickUpload(folder);
			}}
			onUploadFiles={(files, folder) => {
				upload(files, folder);
			}}
			fileMenu={fileMenu}
			onFileMenuCloseAutoFocus={onFileMenuCloseAutoFocus}
		/>
	);

	const shownTable = loaded ? (loaded.table ?? EMPTY_TABLE) : draftTable;
	const fileMeta = [
		...(loaded?.kind === "document" ? documentMeta(loaded, td) : [tk(kind)]),
		...(kind === "markdown"
			? [formatBytes(new TextEncoder().encode(content).length)]
			: []),
		...(kind === "table"
			? [
					t("rowCount", { count: shownTable.rows.length }),
					t("columnCount", { count: shownTable.columns.length }),
				]
			: []),
		...(loaded ? [t("revision", { revision: loaded.revision })] : []),
	].join(" / ");
	// Markdown and documents sit in a card; the bar closes it.
	const inCard = kind === "markdown" || kind === "document";
	const actions =
		detail.canManage &&
		// Todo items, table cells and documents have nothing to save; only a
		// rename needs the bar.
		(kind === "markdown" || !loaded || dirty) ? (
			<PanelActions
				dirty={dirty}
				saving={saving}
				disabled={!isValidPath(path.trim(), loaded)}
				saveLabel={loaded ? tc("save") : tc("create")}
				hint={fileMeta}
				className={cn(
					!inCard &&
						"mt-3 rounded-[10px] border border-border bg-card dark:border-white/[0.07] dark:bg-white/[0.025]",
				)}
				onDiscard={() => {
					if (remoteState?.kind === "changed") {
						setLoaded(remoteState.file);
						setPath(remoteState.file.path);
						setContent(remoteState.file.content);
						setRemoteState(null);
					} else if (remoteState?.kind === "deleted" || !loaded) {
						resetToFirst();
					} else {
						setPath(loaded.path);
						setContent(loaded.content);
					}
				}}
				onSave={() => {
					void save();
				}}
			/>
		) : (
			<p
				className={cn(
					"shrink-0 px-3 py-2.5 text-[11.5px] text-meta dark:text-panel-dim",
					inCard
						? "border-t border-hairline dark:border-white/[0.06]"
						: "mt-2 px-0.5",
				)}
			>
				{fileMeta}
			</p>
		);

	return (
		<div {...fileDropProps} className="flex min-h-0 flex-1 flex-col">
			<div
				ref={containerRef}
				className={cn(
					"flex min-h-0 flex-1 flex-col lg:flex-row",
					resizing && "select-none",
				)}
			>
				<div
					style={
						{ "--context-sidebar-width": `${sidebarWidth}px` } as CSSProperties
					}
					className={cn(
						"relative hidden shrink-0 flex-col border-r border-border bg-sidebar/40 dark:border-white/[0.06] dark:bg-white/[0.012] lg:w-[var(--context-sidebar-width)] lg:min-w-[150px] lg:max-w-[calc(100%_-_220px)]",
						!homeFileId && "lg:flex",
					)}
				>
					<div className="flex h-11 shrink-0 items-center justify-between gap-2 pr-2.5 pl-4">
						<span className="text-[12px] font-medium text-meta dark:text-panel-dim">
							{t("files")}
						</span>
						{filesActions}
					</div>
					{filterBar && <div className="px-2.5">{filterBar}</div>}
					<div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5">
						{filesTree}
					</div>
					<div
						role="separator"
						aria-label={t("resize")}
						aria-orientation="vertical"
						aria-valuemin={SIDEBAR_MIN_WIDTH}
						aria-valuemax={Math.max(sidebarMaxWidth, sidebarWidth)}
						aria-valuenow={sidebarWidth}
						tabIndex={0}
						onPointerDown={(event) => {
							if (event.button !== 0) return;
							event.currentTarget.setPointerCapture(event.pointerId);
							resizeStart.current = {
								x: event.clientX,
								width:
									event.currentTarget.parentElement?.getBoundingClientRect()
										.width ?? sidebarWidth,
							};
							setResizing(true);
						}}
						onPointerMove={(event) => {
							if (!resizeStart.current) return;
							updateSidebarWidth(
								resizeStart.current.width +
									event.clientX -
									resizeStart.current.x,
							);
						}}
						onPointerUp={(event) => {
							if (event.currentTarget.hasPointerCapture(event.pointerId)) {
								event.currentTarget.releasePointerCapture(event.pointerId);
							}
							resizeStart.current = null;
							setResizing(false);
						}}
						onPointerCancel={() => {
							resizeStart.current = null;
							setResizing(false);
						}}
						onLostPointerCapture={() => {
							resizeStart.current = null;
							setResizing(false);
						}}
						onKeyDown={(event) => {
							if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
								return;
							}
							event.preventDefault();
							updateSidebarWidth(
								sidebarWidth + (event.key === "ArrowRight" ? 8 : -8),
							);
						}}
						className={cn(
							"group absolute inset-y-0 right-[-4px] z-10 hidden w-2 cursor-col-resize touch-none outline-none lg:block",
							"after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors hover:after:bg-hover focus-visible:after:bg-primary",
							resizing && "after:bg-primary",
						)}
					/>
				</div>
				<div
					ref={paneRef}
					className="relative flex min-h-[340px] min-w-0 flex-1 flex-col"
				>
					<div
						className={cn(
							"flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 py-6 sm:px-8",
							homeFileId &&
								kind !== "table" &&
								"sm:px-[max(2rem,calc((100%-960px)/2))]",
						)}
					>
						{remoteState && (
							<div className="mb-3 rounded-[10px] border border-warning/25 bg-warning-bg px-3 py-2.5">
								<div className="flex items-start gap-2">
									<CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
									<p className="text-[11px] leading-4 text-warning">
										{remoteState.kind === "changed"
											? t("remoteChanged")
											: t("remoteDeleted")}
									</p>
								</div>
								<div className="mt-2 flex flex-wrap items-center gap-3">
									{remoteState.kind === "changed" ? (
										<button
											type="button"
											onClick={() => {
												setLoaded(remoteState.file);
												setPath(remoteState.file.path);
												setContent(remoteState.file.content);
												setRemoteState(null);
											}}
											className="cursor-pointer whitespace-nowrap text-[11px] font-semibold text-warning underline-offset-2 hover:underline"
										>
											{t("discardAndReload")}
										</button>
									) : (
										<>
											<button
												type="button"
												onClick={resetToFirst}
												className="cursor-pointer whitespace-nowrap text-[11px] font-semibold text-warning underline-offset-2 hover:underline"
											>
												{t("discardDraft")}
											</button>
											{loaded?.kind !== "document" && (
												<button
													type="button"
													onClick={() => {
														setDraftKind(loaded?.kind ?? "markdown");
														setDraftTable(
															loaded?.table
																? {
																		columns: loaded.table.columns,
																		rows: loaded.table.rows,
																	}
																: EMPTY_TABLE,
														);
														setDraftItems(
															(loaded?.todoItems ?? []).map(
																({ id, text, status, comment }) => ({
																	id,
																	text,
																	status,
																	comment,
																}),
															),
														);
														setSelectedId(null);
														setLoaded(null);
														setDraftOpen(true);
														setRemoteState(null);
													}}
													className="cursor-pointer whitespace-nowrap text-[11px] font-semibold text-warning underline-offset-2 hover:underline"
												>
													{t("keepAsNew")}
												</button>
											)}
										</>
									)}
								</div>
							</div>
						)}
						{loading ? (
							<div className="flex flex-1 items-center justify-center text-meta">
								<Loader2 className="size-5 animate-spin" />
							</div>
						) : editorOpen ? (
							<div className="contents" onKeyDown={onSaveShortcut}>
								<div className="flex items-center gap-2">
									{homeFileId ? (
										<HomeTitle path={path} kind={kind} mediaType={loaded?.mediaType} />
									) : (
										<input
											value={path}
											readOnly={!detail.canManage}
											onChange={(event) => {
												setPath(event.target.value);
											}}
											aria-label={t("pathLabel")}
											placeholder={t("pathPlaceholder")}
											className={cn(
												fieldClass,
												"h-8 min-w-0 flex-1 rounded-[8px] font-mono text-[12.5px] shadow-raised dark:border-white/10 dark:bg-white/[0.05]",
											)}
										/>
									)}
									{kind === "markdown" && (
										<ModeToggle
											value={mode}
											canManage={detail.canManage}
											onChange={setMode}
										/>
									)}
									{homeFileId ? (
										homeActions
									) : (
										<>
											{loaded && detail.canManage && (
												<button
													type="button"
													aria-label={t("deleteFileConfirm.title", { path: loaded.path })}
													onClick={() => {
														void remove();
													}}
													className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-destructive/20 text-destructive transition-colors hover:bg-destructive/8"
												>
													<Trash2 className="size-3.5" />
												</button>
											)}
											{filesButton}
										</>
									)}
								</div>
								<div
									className={cn(
										"mt-3 flex min-h-0 flex-1 flex-col",
										inCard && editorCardClass,
									)}
								>
									{loaded?.kind === "document" ? (
										<DocumentView file={loaded} />
									) : kind === "todo" ? (
										<TodoList
											items={todoItems}
											canManage={detail.canManage}
											onAdd={addTodo}
											onStatusChange={setTodoStatus}
											onCommentChange={commentTodo}
											onMove={moveTodo}
											onEdit={editTodo}
											onDelete={deleteTodo}
											projectId={detail.id}
											contextFiles={detail.contextFiles}
											onOpenFile={(fileId) => {
												setPeek({ fileId, reference: null });
											}}
										/>
									) : kind === "table" ? (
										<TableGrid
											table={shownTable}
											canManage={detail.canManage}
											onOperations={changeTable}
											projectId={detail.id}
											fileId={loaded?.id ?? null}
											relationTargets={loaded?.relationTargets ?? {}}
											onOpenFile={(fileId, reference) => {
												setPeek({ fileId, reference });
											}}
										/>
									) : mode === "preview" ? (
										<MarkdownPreview
											content={content}
											emptyLabel={t("emptyFile")}
											className="min-h-[250px] rounded-none border-0 bg-transparent px-5 py-4"
										/>
									) : (
										<textarea
											value={content}
											readOnly={!detail.canManage}
											onChange={(event) => {
												setContent(event.target.value);
											}}
											aria-label={t("contentLabel")}
											placeholder={t("contentPlaceholder")}
											className={cn(
												editorFieldClass,
												"min-h-[250px] flex-1 px-5 py-4",
											)}
										/>
									)}
									{actions}
								</div>
							</div>
						) : (
							<div className="flex flex-1 flex-col items-center justify-center text-center">
								<FileText className="size-7 text-faint" />
								<p className="mt-3 text-[12.5px] font-semibold text-foreground">
									{isEmpty ? t("emptyTitle") : t("selectTitle")}
								</p>
								<p className="mt-1 max-w-60 text-[11px] leading-5 text-meta">
									{t("emptyDescription")}
								</p>
								{!isEmpty && !homeFileId && (
									<div className="mt-4">{filesButton}</div>
								)}
								{detail.canManage && isEmpty && (
									<div className="mt-4 flex gap-2">
										<button
											type="button"
											onClick={() => {
												void startNew("markdown", "");
											}}
											className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
										>
											<FilePlus2 className="size-3.5" />
											{t("tree.newFile")}
										</button>
										<button
											type="button"
											onClick={() => {
												void startNew("todo", "");
											}}
											className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
										>
											<ListPlus className="size-3.5" />
											{t("tree.newTodoList")}
										</button>
										<button
											type="button"
											onClick={() => {
												void startNew("table", "");
											}}
											className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
										>
											<Sheet className="size-3.5" />
											{t("tree.newTable")}
										</button>
										<button
											type="button"
											onClick={() => {
												pickUpload("");
											}}
											className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover"
										>
											<Upload className="size-3.5" />
											{t("tree.uploadFiles")}
										</button>
									</div>
								)}
							</div>
						)}
					</div>
					{uploadProgress && (
						<UploadProgressCard progress={uploadProgress} />
					)}
					{fileDrag && (
						<div
							aria-hidden
							className={cn(
								"pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center overflow-hidden rounded-[10px] border border-dashed bg-background/90 px-6 text-center backdrop-blur-[2px] transition-colors",
								fileDrag === "pane"
									? "border-brand before:absolute before:inset-0 before:bg-brand/[0.07] dark:border-panel-terminal dark:before:bg-panel-terminal/[0.08]"
									: "border-border-hover dark:border-white/20",
							)}
						>
							<Upload
								className={cn(
									"relative size-6",
									fileDrag === "pane"
										? "text-brand dark:text-panel-terminal"
										: "text-meta",
								)}
							/>
							<p className="relative mt-3 text-[13px] font-semibold text-foreground">
								{t("dropTitle")}
							</p>
							<p className="relative mt-1 max-w-72 text-[11.5px] leading-5 text-meta">
								{t("dropDescription")}
							</p>
						</div>
					)}
				</div>
			</div>
			<TreeDrawer
				open={filesOpen}
				onOpenChange={setFilesOpen}
				below="lg"
				active={active && !homeFileId}
				title={t("tree.label")}
				description={t("drawerDescription")}
				actions={filesActions}
			>
				{filterBar}
				{filesTree}
			</TreeDrawer>
			{detail.canManage && (
				<input
					ref={uploadInput}
					type="file"
					multiple
					hidden
					onChange={(event) => {
						const files = Array.from(event.target.files ?? []);
						event.target.value = "";
						upload(files, uploadFolder.current);
					}}
				/>
			)}
			<ContextFolderDialog
				projectId={detail.id}
				state={folderDialog}
				onClose={() => {
					setFolderDialog(null);
				}}
				onSaved={reveal}
			/>
			<SidePanel
				open={peek !== null}
				onOpenChange={(open) => {
					if (!open) setPeek(null);
				}}
			>
				<SidePanelContent
					side="right"
					aria-describedby={undefined}
					overlayClassName="bg-black/20"
					className="w-full gap-0 p-0 sm:max-w-[min(640px,90vw)] [&>button:last-child]:hidden"
				>
					<SidePanelTitle className="sr-only">{t("contextFile")}</SidePanelTitle>
					{peek && (
						<ContextFileViewer
							projectId={detail.id}
							fileId={peek.fileId}
							reference={peek.reference}
							onClose={() => {
								setPeek(null);
							}}
							onOpenInProject={(fileId) => {
								setPeek(null);
								if (homeFileId) onOpenInContext?.(fileId);
								else void choose(fileId);
							}}
						/>
					)}
				</SidePanelContent>
			</SidePanel>
		</div>
	);
}
