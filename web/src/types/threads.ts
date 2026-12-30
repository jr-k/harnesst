import { ModelCredentialSource } from "@/types/models";
import { RunTerminalStatus } from "@/types/runs";

export type ThreadSource =
	| "web"
	| "slack"
	| "telegram"
	| "whatsapp"
	| "api"
	| "trigger";
export type ThreadToolMode =
	| "no_tools"
	| "eager"
	| "lazy"
	| "precision"
	| "force_all";

/** A user's own label for their conversations, one per conversation. */
export interface ThreadTag {
	id: string;
	name: string;
	/** `#RRGGBB`, uppercase. */
	color: string;
}

export interface Thread {
	id: string;
	agentId: string;
	userId: string;
	/** The thread's title; null for threads created without one (Slack, API). */
	firstMessageContent: string | null;
	agentName: string | null;
	agentEmoji: string | null;
	agentColor: string | null;
	agentImageRevision?: string | null;
	agentArchived: boolean;
	source: ThreadSource;
	triggerId?: string | null;
	projectId?: string | null;
	folderId?: string | null;
	/** Set on a codebase conversation, whose runs work on that codebase. */
	codebaseId?: string | null;
	completedAt?: string | null;
	/** Archived conversations are left out of every list that does not ask for them. */
	archivedAt?: string | null;
	isUnread?: boolean;
	/** The owner's personal tag; null on someone else's conversation. */
	tagId?: string | null;
	/** Outcome of the most recent run; null = no finished run. In-flight state
	 * comes from the active-runs poll, never from this field. */
	lastRunStatus?: RunTerminalStatus | null;
	createdAt: string;
	/** Present on a full thread read; optional because sidebar rows built
	 * client-side (a trigger firing) omit model settings. */
	modelId?: string | null;
	reasoningEffort?: string | null;
	/** Which credential pays when both the workspace key and the owner's
	 * subscription serve the model. Null = the subscription. */
	credentialSource?: ModelCredentialSource | null;
	/** The credentials that paid for the recorded model calls. Only filled by
	 * the user's thread list; empty when nothing was recorded. */
	usedCredentialSources?: ModelCredentialSource[];
	/** Null inherits the agent's configured discovery mode. */
	toolMode?: ThreadToolMode | null;
	/** Whether personal memories may be read or updated in this conversation. */
	memoriesEnabled?: boolean;
	/** False turns the agent's code mode off for this conversation. */
	codeModeEnabled?: boolean;
	/** Web Push when this conversation's runs end, seeded from the account
	 * default at creation. Null follows the account default. */
	notificationsEnabled?: boolean | null;
	/** False once the thread's current model is no longer available. */
	modelAvailable?: boolean;
	disabledMcpServerIds?: string[];
	/** Accounts left out of a multi-account server: an additional account's
	 * id, or the server id for its first account. */
	disabledMcpAccountIds?: string[];
	disabledSkillIds?: string[];
	disabledSandboxIds?: string[];
	disabledSubagentIds?: string[];
	/** A rewind can still be undone (until the next run). */
	canUndoRewind?: boolean;
	updatedAt?: string;
}

/** Read-only roles a non-owner may hold on a thread. */
export type ViewerRole = "admin" | "viewer";

/** `GET /threads/{id}`: metadata plus the caller's role. The conversation is
 * not here — the client hydrates it from the protocol snapshot. */
export interface ThreadRead {
	thread: Thread;
	viewerRole: ViewerRole | null;
	/** The first message as it was sent; the thread's title may differ. */
	initialPrompt?: string | null;
}

/** `POST /threads` payload. The id is client-generated so the composer can
 * park the first message under it before navigating. */
export interface ThreadCreate {
	id?: string;
	agentId: string;
	/** The starter page resolves the agent/workspace default before calling so
	 * the selected value is explicit in the newly created conversation.
	 * Omitted, the server applies the agent's defaults. */
	modelId?: string;
	reasoningEffort?: string | null;
	credentialSource?: ModelCredentialSource | null;
	/** Omitted/null inherits the agent's configured discovery mode. */
	toolMode?: ThreadToolMode | null;
	memoriesEnabled?: boolean;
	codeModeEnabled?: boolean;
	firstMessageContent?: string;
	projectId?: string | null;
	folderId?: string | null;
	codebaseId?: string | null;
	disabledMcpServerIds?: string[];
	disabledMcpAccountIds?: string[];
	disabledSkillIds?: string[];
	disabledSandboxIds?: string[];
	disabledSubagentIds?: string[];
}

export interface ThreadResourceSettings {
	toolMode: ThreadToolMode | null;
	disabledMcpServerIds: string[];
	disabledMcpAccountIds: string[];
	disabledSkillIds: string[];
	disabledSandboxIds: string[];
	disabledSubagentIds: string[];
}

export interface AgentThread extends Thread {
	userEmail: string | null;
	userName: string | null;
}
