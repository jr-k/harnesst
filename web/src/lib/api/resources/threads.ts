/**
 * Thread resource — `/threads` and the per-agent thread list.
 *
 * Plain functions over the axios client: routes, params and response types
 * live here and nowhere else. No React, no stores, no toasts; failures reject
 * with `ApiError`. Cache updates belong to the store that calls these.
 */
import { getTranslator } from "@/i18n/translator";
import { api } from "@/lib/api/client";
import type { PromptInputMessage } from "@/components/ai-elements/prompt-input";
import type { Paginated } from "@/types/api";
import type { ModelCredentialSource } from "@/types/models";
import type { HumanInput } from "@/lib/thread-session/build-content";
import type { QueuedPrompt, Run } from "@/types/runs";
import type {
	AgentThread,
	Thread,
	ThreadCreate,
	ThreadRead,
	ThreadResourceSettings,
	ThreadSource,
} from "@/types/threads";

export type PageParams = { limit: number; offset: number };

export const THREAD_SORTS = [
	"conversation",
	"source",
	"created",
	"completed",
	"read",
] as const;
export type ThreadSort = (typeof THREAD_SORTS)[number];

export const AGENT_THREAD_SORTS = [
	"conversation",
	"user",
	"source",
	"created",
] as const;
export type AgentThreadSort = (typeof AGENT_THREAD_SORTS)[number];

export type ThreadPageParams = PageParams & {
	q?: string;
	projectId?: string;
	folderId?: string;
	codebaseId?: string;
	placement?: "all" | "assigned" | "unassigned";
	readStatus?: "all" | "read" | "unread";
	completion?: "all" | "completed" | "uncompleted";
	/** Defaults to "unarchived" on the server. */
	archived?: "all" | "archived" | "unarchived";
	source?: ThreadSource;
	excludeSource?: ThreadSource;
	hasCodebase?: boolean;
	tagId?: string;
	/** With any tag, or without one. */
	tagged?: boolean;
	createdFrom?: string;
	createdBefore?: string;
	order?: "created" | "activity";
	/** Takes precedence over `order`. */
	sort?: ThreadSort;
	direction?: "asc" | "desc";
	includeApi?: boolean;
};

export interface ConversationShare {
	id: string;
	threadId: string;
	token: string;
	createdAt: string | null;
}

export interface PublicConversationArtifact {
	id: string;
	tool_call_id: string | null;
	title: string;
	filename: string;
	mime_type: string;
	size: number;
}

export interface PublicConversationRun {
	id: string;
	status: string;
	created_at: string;
	updated_at: string;
	started_at: string | null;
	kind: "prompt" | "resume" | "regenerate" | "other";
	input_message_id: string | null;
}

export interface PublicConversation {
	id: string;
	title: string | null;
	published_at: string | null;
	agent: {
		name: string;
		emoji: string | null;
		color: string | null;
	};
	model_id: string | null;
	model_name: string | null;
	memories_enabled: boolean | null;
	cost: {
		known_cost: string;
		complete: boolean;
		call_count: number;
		unpriced_call_count: number;
		total_tokens: number;
		usage_details?: {
			input: number;
			input_cache_read: number;
			input_cache_creation: number;
			output: number;
			total: number;
		} | null;
		cost_details?: {
			input: string;
			input_cache_read: string;
			input_cache_creation: string;
			output: string;
			total: string;
		} | null;
	} | null;
	runs: PublicConversationRun[];
	tool_servers?: Array<{
		name: string;
		icon_url: string | null;
		tool_names?: string[];
	}>;
	messages: Record<string, unknown>[];
	artifacts: PublicConversationArtifact[];
}

type QueuedPromptWire = Omit<QueuedPrompt, "attachments"> & {
	attachments?: QueuedPrompt["attachments"];
};

const normalizeQueuedPrompt = (prompt: QueuedPromptWire): QueuedPrompt => ({
	...prompt,
	attachments: prompt.attachments ?? [],
});

/** The caller's threads, newest first. `cookie` forwards the session from a
 * server component. */
export async function listThreads(
	page: ThreadPageParams,
	options: { cookie?: string } = {},
): Promise<Paginated<Thread>> {
	const response = options.cookie
		? await api.get<Paginated<Thread>>("/threads/", {
				params: page,
				headers: { Cookie: options.cookie },
			})
		: await api.get<Paginated<Thread>>("/threads", { params: page });
	return response.data;
}

/** The current user's threads among `threadIds`, in any order. */
export async function listThreadsByIds(threadIds: string[]): Promise<Thread[]> {
	if (threadIds.length === 0) return [];
	const query = new URLSearchParams([
		...threadIds.map((id) => ["ids", id]),
		["limit", String(Math.min(threadIds.length, 200))],
		["include_api", "true"],
		["archived", "all"],
	]);
	const response = await api.get<Paginated<Thread>>(`/threads?${query.toString()}`);
	return response.data.items;
}

/** Every user's threads on one agent — admin/owner only (403 otherwise). */
export async function listAgentThreads(
	agentId: string,
	page: PageParams & {
		sort?: AgentThreadSort;
		direction?: "asc" | "desc";
		tagId?: string;
		tagged?: boolean;
	},
): Promise<Paginated<AgentThread>> {
	const response = await api.get<Paginated<AgentThread>>(
		`/agents/${agentId}/threads`,
		{ params: page },
	);
	return response.data;
}

/** Metadata + viewer role. The conversation comes from the protocol snapshot. */
export async function readThread(threadId: string): Promise<ThreadRead> {
	const response = await api.get<ThreadRead>(`/threads/${threadId}`);
	return response.data;
}

export async function createThread(payload: ThreadCreate): Promise<Thread> {
	const response = await api.post<Thread>("/threads", payload);
	return response.data;
}

/** Create a thread, persist its files and enqueue its first run atomically. */
export async function startThread(
	payload: ThreadCreate,
	message: PromptInputMessage,
	includeImages: boolean,
	storeFiles: boolean,
): Promise<Thread> {
	const form = new FormData();
	form.set(
		"payload",
		JSON.stringify({
			thread: {
				id: payload.id,
				agent_id: payload.agentId,
				model_id: payload.modelId,
				reasoning_effort: payload.reasoningEffort,
				credential_source: payload.credentialSource,
				project_id: payload.projectId,
				folder_id: payload.folderId,
				codebase_id: payload.codebaseId,
				tool_mode: payload.toolMode,
				memories_enabled: payload.memoriesEnabled,
				code_mode_enabled: payload.codeModeEnabled,
				disabled_mcp_server_ids: payload.disabledMcpServerIds,
				disabled_mcp_account_ids: payload.disabledMcpAccountIds,
				disabled_skill_ids: payload.disabledSkillIds,
				disabled_sandbox_ids: payload.disabledSandboxIds,
				disabled_subagent_ids: payload.disabledSubagentIds,
			},
			message_text: message.text ?? "",
			skills: message.skills ?? [],
			include_images: includeImages,
			store_files: storeFiles,
		}),
	);
	for (const file of message.files ?? []) {
		const blob = await (await fetch(file.url)).blob();
		form.append("files", blob, file.filename || "file");
	}
	const response = await api.post<Thread>("/threads/start", form);
	return response.data;
}

export async function renameThread(
	threadId: string,
	firstMessageContent: string,
): Promise<void> {
	await api.patch(`/threads/${threadId}`, { firstMessageContent });
}

export async function updateThreadPlacement(
	threadId: string,
	projectId: string | null,
	folderId: string | null,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/placement`, {
		projectId,
		folderId,
	});
	return response.data;
}

export async function updateThreadCompletion(
	threadId: string,
	completed: boolean,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/completion`, {
		completed,
	});
	return response.data;
}

export async function updateThreadArchive(
	threadId: string,
	archived: boolean,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/archive`, {
		archived,
	});
	return response.data;
}

export async function updateThreadReadState(
	threadId: string,
	isUnread: boolean,
): Promise<{ isUnread: boolean }> {
	const response = await api.put<{ isUnread: boolean }>(
		`/threads/${threadId}/read-state`,
		{ isUnread },
	);
	return response.data;
}

/**
 * Set the thread's model and reasoning effort for its next runs. `null`
 * effort = the model's default; a model change without an explicit effort
 * drops the previous model's choice. An omitted `credentialSource` keeps the
 * thread's current one.
 */
export async function updateThreadModel(
	threadId: string,
	modelId: string,
	reasoningEffort: string | null = null,
	credentialSource?: ModelCredentialSource | null,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/model`, {
		modelId,
		reasoningEffort,
		...(credentialSource === undefined ? {} : { credentialSource }),
	});
	return response.data;
}

export async function updateThreadResources(
	threadId: string,
	settings: ThreadResourceSettings,
): Promise<Thread> {
	const response = await api.put<Thread>(
		`/threads/${threadId}/resources`,
		settings,
	);
	return response.data;
}

export async function updateThreadMemories(
	threadId: string,
	memoriesEnabled: boolean,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/memories`, {
		memoriesEnabled,
	});
	return response.data;
}

export async function updateThreadCodeMode(
	threadId: string,
	codeModeEnabled: boolean,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/code-mode`, {
		codeModeEnabled,
	});
	return response.data;
}

/** Take a user message and everything after it out of the conversation,
 * without running the agent. */
export async function rewindThread(
	threadId: string,
	messageId: string,
): Promise<Thread> {
	const response = await api.post<Thread>(`/threads/${threadId}/rewind`, {
		messageId,
	});
	return response.data;
}

export async function undoThreadRewind(threadId: string): Promise<Thread> {
	const response = await api.post<Thread>(`/threads/${threadId}/rewind/undo`);
	return response.data;
}

/** A new conversation holding this one up to the answer of `messageId`. */
export async function forkThread(
	threadId: string,
	messageId: string,
): Promise<Thread> {
	const response = await api.post<Thread>(`/threads/${threadId}/fork`, {
		messageId,
	});
	return response.data;
}

export async function updateThreadNotifications(
	threadId: string,
	enabled: boolean,
): Promise<Thread> {
	const response = await api.put<Thread>(
		`/threads/${threadId}/notifications`,
		{ enabled },
	);
	return response.data;
}

export async function deleteThread(threadId: string): Promise<void> {
	await api.delete(`/threads/${threadId}`);
}

export async function getConversationShare(
	threadId: string,
): Promise<ConversationShare | null> {
	const response = await api.get<ConversationShare | null>(
		`/threads/${threadId}/share`,
	);
	return response.data;
}

export async function createConversationShare(
	threadId: string,
): Promise<ConversationShare> {
	const response = await api.post<ConversationShare>(
		`/threads/${threadId}/share`,
	);
	return response.data;
}

export async function deleteConversationShare(threadId: string): Promise<void> {
	await api.delete(`/threads/${threadId}/share`);
}

export async function getPublicConversation(
	shareId: string,
	token: string,
): Promise<PublicConversation> {
	const response = await fetch(`/api/backend/public/conversations/${shareId}`, {
		headers: { "X-Harnesst-Share-Token": token },
		credentials: "omit",
		cache: "no-store",
	});
	if (!response.ok) {
		throw new Error(getTranslator("lib.sharedConversation")("unavailable"));
	}
	return (await response.json()) as PublicConversation;
}

export async function getPublicArtifact(
	shareId: string,
	artifactId: string,
	token: string,
): Promise<Blob> {
	const response = await fetch(
		`/api/backend/public/conversations/${shareId}/artifacts/${artifactId}/content`,
		{
			headers: { "X-Harnesst-Share-Token": token },
			credentials: "omit",
			cache: "no-store",
		},
	);
	if (!response.ok) {
		throw new Error(getTranslator("lib.sharedConversation")("fileUnavailable"));
	}
	return response.blob();
}

/** The thread's runs, operational state only (status, error, timestamps). */
export async function listThreadRuns(threadId: string): Promise<Run[]> {
	const response = await api.get<Run[]>(`/threads/${threadId}/runs`);
	return response.data;
}

export async function cancelThreadRun(
	threadId: string,
	runId: string,
): Promise<Run> {
	const response = await api.post<Run>(
		`/threads/${threadId}/runs/${runId}/cancel`,
	);
	return response.data;
}

export async function getActiveRun(threadId: string): Promise<Run | null> {
	const response = await api.get<Run | null>(
		`/threads/${threadId}/runs/active`,
	);
	return response.data;
}

export async function retryFailedRun(threadId: string): Promise<Run> {
	const response = await api.post<Run>(`/threads/${threadId}/runs/retry`);
	return response.data;
}

export async function listQueuedPrompts(
	threadId: string,
): Promise<QueuedPrompt[]> {
	// The queue hook deduplicates in-flight list requests per thread: a
	// request that never settles would pin the composer in its loading state.
	const response = await api.get<QueuedPromptWire[]>(
		`/threads/${threadId}/runs/queue`,
		{ signal: AbortSignal.timeout(10_000) },
	);
	return response.data.map(normalizeQueuedPrompt);
}

export async function enqueuePrompt(
	threadId: string,
	input: HumanInput,
): Promise<QueuedPrompt> {
	const { content, attachments, displayText } = input;
	const response = await api.post<QueuedPromptWire>(
		`/threads/${threadId}/runs/queue`,
		{
			content,
			attachmentIds: attachments.map((attachment) => attachment.id),
			displayText,
			inlineTextFiles: input.inlineTextFiles,
			skills: input.skills,
			...(displayText.trim() ? { text: displayText } : {}),
		},
		// Enqueues are serialized by the queue hook: one request that never
		// settles would block every later prompt until a reload.
		{ signal: AbortSignal.timeout(15_000) },
	);
	return normalizeQueuedPrompt(response.data);
}

export async function updateQueuedPrompt(
	threadId: string,
	runId: string,
	text: string,
): Promise<QueuedPrompt> {
	const response = await api.patch<QueuedPromptWire>(
		`/threads/${threadId}/runs/queue/${runId}`,
		{ text },
	);
	return normalizeQueuedPrompt(response.data);
}

export async function beginQueuedPromptEdit(
	threadId: string,
	runId: string,
): Promise<void> {
	await api.post(`/threads/${threadId}/runs/queue/${runId}/edit`);
}

export async function endQueuedPromptEdit(
	threadId: string,
	runId: string,
): Promise<void> {
	await api.delete(`/threads/${threadId}/runs/queue/${runId}/edit`);
}

export async function sendQueuedPromptNow(
	threadId: string,
	runId: string,
): Promise<void> {
	await api.post(`/threads/${threadId}/runs/queue/${runId}/send-now`);
}

export async function removeQueuedPrompt(
	threadId: string,
	runId: string,
): Promise<void> {
	await api.delete(`/threads/${threadId}/runs/queue/${runId}`);
}

export async function reorderQueuedPrompts(
	threadId: string,
	orderedIds: string[],
): Promise<QueuedPrompt[]> {
	const response = await api.put<QueuedPromptWire[]>(
		`/threads/${threadId}/runs/queue/order`,
		{ orderedIds },
	);
	return response.data.map(normalizeQueuedPrompt);
}
