import type { WorkspaceRole } from "@/types/users";

export interface Workspace {
	id: string;
	name: string;
	emoji: string | null;
	color: string | null;
	imageRevision: string | null;
	/** Workspace API keys and Ollama may pay for models. */
	apiKeysEnabled: boolean;
	/** Members' own Claude or ChatGPT plans may pay for models. */
	subscriptionsEnabled: boolean;
	/** Members' computers connected from the desktop app join their runs. */
	computersEnabled: boolean;
	role: WorkspaceRole;
	createdAt: string;
	updatedAt: string;
}

export interface WorkspaceCreate {
	name: string;
	emoji?: string | null;
	color?: string | null;
}

export interface WorkspacePatch {
	name?: string;
	emoji?: string | null;
	color?: string | null;
	/** Instance owner only. */
	apiKeysEnabled?: boolean;
	subscriptionsEnabled?: boolean;
	computersEnabled?: boolean;
}
