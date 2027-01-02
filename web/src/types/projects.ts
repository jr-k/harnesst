import type { RunTerminalStatus } from "@/types/runs";
import type { ThreadSource } from "@/types/threads";
import type { TriggerType } from "@/types/triggers";
import type { ResourceVisibility } from "@/types/visibility";

export interface Project {
	id: string;
	workspaceId: string;
	ownerId: string;
	name: string;
	emoji: string | null;
	/** `#RRGGBB`, shown as a dot when there is neither image nor emoji. */
	color: string | null;
	/** Set while an image is uploaded; it wins over emoji and color. */
	imageRevision: string | null;
	group: string | null;
	description: string;
	visibility: ResourceVisibility;
	teamIds: string[];
	canManage: boolean;
	/** Pinned by the current user; each user has their own favorites. */
	isFavorite: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectFolder {
	id: string;
	projectId: string;
	parentId: string | null;
	name: string;
	/** `#RRGGBB`; null shows the default folder color. */
	color: string | null;
	/** Rank among its siblings once arranged; unranked folders follow, by name. */
	position?: number | null;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectFolderSearchResult {
	id: string;
	name: string;
	path: string;
}

export type ProjectSearchKind =
	| "conversation"
	| "context_file"
	| "folder"
	| "trigger"
	| "instructions";

export interface ProjectSearchSegment {
	text: string;
	match: boolean;
}

export interface ProjectSearchSnippet {
	source: "title" | "message" | "content" | "instructions";
	role: "user" | "assistant" | null;
	segments: ProjectSearchSegment[];
	truncatedStart: boolean;
	truncatedEnd: boolean;
}

export interface ProjectSearchHit {
	kind: ProjectSearchKind;
	/** The project id for its instructions. */
	id: string;
	/** Empty when the resource has no title of its own. */
	title: ProjectSearchSegment[];
	snippets: ProjectSearchSnippet[];
	matchCount: number;
}

export interface ProjectSearchResult {
	query: string;
	hits: ProjectSearchHit[];
	total: number;
}

export interface ProjectThread {
	id: string;
	agentId: string;
	title: string | null;
	source: ThreadSource;
	completedAt: string | null;
	folderId: string | null;
	/** The trigger that fired this conversation; its firings are bundled. */
	triggerId?: string | null;
	triggerName?: string | null;
	/** Owner only: placement and other edits. */
	canManage: boolean;
	/** The owner, or a workspace admin. */
	canComplete: boolean;
	/** The owner, or a workspace admin. */
	canDelete: boolean;
	/** Always false once completed. */
	isUnread: boolean;
	/** The viewer's own tag; null on someone else's conversation. */
	tagId?: string | null;
	lastRunStatus?: RunTerminalStatus | null;
	/** Rank in its folder once arranged; unranked conversations come first, newest first. */
	position?: number | null;
	createdAt: string;
}

/** Left out of the project trees; listed apart when the sidebar shows them. */
export interface ArchivedProjectThread extends ProjectThread {
	projectId: string;
	archivedAt: string;
}

/** The whole ordered content of one level, by kind. */
export interface ProjectArrange {
	/** The level; null is the project root. */
	folderId: string | null;
	folderIds?: string[];
	threadIds?: string[];
}

export interface ProjectTrigger {
	id: string;
	name: string;
	triggerType: TriggerType;
	folderId: string | null;
	isActive: boolean;
	archivedAt: string | null;
	canManage: boolean;
}

export interface ProjectTree extends Project {
	folders: ProjectFolder[];
	threads: ProjectThread[];
	triggers: ProjectTrigger[];
}

/** `document`: an uploaded file, read-only, its text extracted once. */
export type ProjectContextFileKind = "markdown" | "todo" | "table" | "document";

/** `abandoned`: seen and deliberately not done. */
export type ProjectTodoStatus = "open" | "done" | "abandoned";

export interface ProjectTodoItem {
	id: string;
	text: string;
	status: ProjectTodoStatus;
	createdAt: string;
	completedAt: string | null;
	/** Why it was done or abandoned; cleared when the item reopens. */
	comment: string | null;
}

export interface ProjectContextFileSummary {
	id: string;
	projectId: string;
	path: string;
	kind: ProjectContextFileKind;
	description: string | null;
	/** A document's uploaded file size. */
	size: number;
	/** Documents only. */
	mediaType?: string | null;
	/** Pages of a PDF, slides of a presentation, sheets of a workbook. */
	pageCount?: number | null;
	/** The uploaded file is kept beside its text (anything but a text file). */
	hasOriginal?: boolean;
	todoCount: number;
	todoDoneCount: number;
	todoAbandonedCount: number;
	tableColumnCount: number;
	tableRowCount: number;
	revision: number;
	/** Rank among the files of its folder once arranged by hand. */
	position?: number | null;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectContextFile extends ProjectContextFileSummary {
	content: string;
	todoItems: ProjectTodoItem[];
	table: ProjectTable | null;
	/** What the relation cells point to, keyed by reference. */
	relationTargets: Record<string, ProjectContextLink>;
}

export type ProjectTableColumnType =
	| "text"
	| "number"
	/** A number of percent, `42.5` for 42.5 %. */
	| "percent"
	| "date"
	| "checkbox"
	| "url"
	| "relation"
	| "markdown_ref"
	| "todo_list_ref"
	| "todo_item_ref";

/** A reference cell holds a list of references: `row:<file id>:<row id>`
 * (relation), `file:<file id>` (Markdown file or todo list) or
 * `todo:<file id>:<item id>` (todo item). */
export type ProjectTableCellValue = string | number | boolean | string[] | null;

export type ProjectContextLinkKind =
	| "markdown"
	| "todo"
	| "table"
	| "document"
	| "todo_item"
	| "table_row";

export interface ProjectContextLink {
	ref: string;
	kind: ProjectContextLinkKind;
	label: string;
	/** The file a todo item or table row belongs to. */
	detail: string | null;
	file: string | null;
	missing: boolean;
}

export interface ProjectTableColumn {
	id: string;
	name: string;
	type: ProjectTableColumnType;
	/** The table a relation column links to; unset on an older one. */
	target?: string | null;
}

export interface ProjectTableRow {
	id: string;
	/** Keyed by column id; a missing key is an empty cell. */
	cells: Record<string, ProjectTableCellValue>;
}

export interface ProjectTable {
	columns: ProjectTableColumn[];
	rows: ProjectTableRow[];
}

/** Applied in order, all or nothing. `column` is a column id or name; an
 * omitted `before*` puts the item last. */
export type ProjectTableOperation =
	| {
			op: "add_column";
			id?: string;
			name: string;
			type?: ProjectTableColumnType;
			/** A relation column's table, by file id. */
			target?: string;
			beforeColumn?: string | null;
	  }
	| {
			op: "update_column";
			column: string;
			name?: string;
			type?: ProjectTableColumnType;
			target?: string;
	  }
	| { op: "move_column"; column: string; beforeColumn?: string | null }
	| { op: "delete_column"; column: string }
	| {
			op: "add_rows";
			rows: { id?: string; cells: Record<string, ProjectTableCellValue> }[];
			beforeRowId?: string | null;
	  }
	| {
			op: "update_cells";
			updates: {
				rowId: string;
				column: string;
				value: ProjectTableCellValue;
			}[];
	  }
	| { op: "move_row"; rowId: string; beforeRowId?: string | null }
	| { op: "delete_rows"; rowIds: string[] };

export interface ProjectContextFolder {
	id: string;
	projectId: string;
	path: string;
	/** `#RRGGBB`; null shows the default folder color. */
	color: string | null;
	/** Rank among its sibling folders once arranged by hand. */
	position?: number | null;
	createdAt: string;
}

/** The whole ordered content of one context folder, by kind. */
export interface ProjectContextArrange {
	/** "" is the root. */
	folder: string;
	folderPaths?: string[];
	fileIds?: string[];
}

export interface ProjectDetail extends ProjectTree {
	systemPrompt: string;
	revision: number;
	contextFiles: ProjectContextFileSummary[];
	contextFolders: ProjectContextFolder[];
	/** The caller's own home page, a context file of this project. */
	homeContextFileId: string | null;
}

export interface ProjectConfigUpdate {
	systemPrompt: string;
	revision: number;
}

export interface ProjectConfigResponse {
	systemPrompt: string;
	revision: number;
	updatedAt: string;
}

export interface ProjectTodoItemWrite {
	id?: string;
	text: string;
	status?: ProjectTodoStatus;
	comment?: string | null;
}

export interface ProjectContextFileCreate {
	path: string;
	kind?: ProjectContextFileKind;
	content?: string;
	todoItems?: ProjectTodoItemWrite[];
	table?: ProjectTable;
}

export interface ProjectContextFileUpdate {
	path: string;
	revision: number;
	/** Markdown only; omitted keeps the current content. */
	content?: string;
}

/** Puts the item right before `beforeId`, or last when it is null. */
export interface ProjectTodoItemMove {
	beforeId: string | null;
}

export interface ProjectTodoItemPatch {
	text?: string;
	status?: ProjectTodoStatus;
	/** null removes it; omitted keeps it. */
	comment?: string | null;
}

export interface ProjectWrite {
	name: string;
	emoji: string | null;
	color: string | null;
	group: string | null;
	description: string;
	visibility: ResourceVisibility;
	teamIds: string[];
}

export type ProjectPatch = Partial<ProjectWrite>;

export interface ProjectFolderCreate {
	name: string;
	parentId?: string | null;
	color?: string | null;
}

export interface ProjectFolderPatch {
	name?: string;
	parentId?: string | null;
	color?: string | null;
}
