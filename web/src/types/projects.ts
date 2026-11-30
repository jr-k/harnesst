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
	description: string;
	visibility: ResourceVisibility;
	teamIds: string[];
	canManage: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectFolder {
	id: string;
	projectId: string;
	parentId: string | null;
	name: string;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectFolderSearchResult {
	id: string;
	name: string;
	path: string;
}

export interface ProjectThread {
	id: string;
	agentId: string;
	title: string | null;
	source: ThreadSource;
	completedAt: string | null;
	folderId: string | null;
	/** Owner only: placement and other edits. */
	canManage: boolean;
	/** The owner, or a workspace admin. */
	canComplete: boolean;
	/** The owner, or a workspace admin. */
	canDelete: boolean;
	/** Always false once completed. */
	isUnread: boolean;
	lastRunStatus?: RunTerminalStatus | null;
	createdAt: string;
}

export interface ProjectTrigger {
	id: string;
	name: string;
	triggerType: TriggerType;
	folderId: string | null;
	isActive: boolean;
	canManage: boolean;
}

export interface ProjectTree extends Project {
	folders: ProjectFolder[];
	threads: ProjectThread[];
	triggers: ProjectTrigger[];
}

export type ProjectContextFileKind = "markdown" | "todo";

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
	size: number;
	todoCount: number;
	todoDoneCount: number;
	todoAbandonedCount: number;
	revision: number;
	createdAt: string;
	updatedAt: string;
}

export interface ProjectContextFile extends ProjectContextFileSummary {
	content: string;
	todoItems: ProjectTodoItem[];
}

export interface ProjectContextFolder {
	id: string;
	projectId: string;
	path: string;
	createdAt: string;
}

export interface ProjectDetail extends ProjectTree {
	systemPrompt: string;
	revision: number;
	contextFiles: ProjectContextFileSummary[];
	contextFolders: ProjectContextFolder[];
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
	description: string;
	visibility: ResourceVisibility;
	teamIds: string[];
}

export type ProjectPatch = Partial<ProjectWrite>;

export interface ProjectFolderCreate {
	name: string;
	parentId?: string | null;
}

export interface ProjectFolderPatch {
	name?: string;
	parentId?: string | null;
}
