/**
 * Codebase resource — `/codebases`: Git repositories and desktop folders the
 * agent works on, and the explorer reads of their working copy.
 *
 * Plain functions over the axios client: routes, params and response types
 * live here and nowhere else. No React, no stores, no toasts; failures reject
 * with `ApiError`. Cache updates belong to the store that calls these.
 */
import { api } from "@/lib/api/client";
import type {
	Codebase,
	CodebaseBuildState,
	CodebaseBuildSuggestions,
	CodebaseReleases,
	CodebaseChanges,
	CodebaseCreate,
	CodebaseFileContent,
	CodebasePullRequests,
	CodebaseFileList,
	CodebasePatch,
} from "@/types/codebases";

export async function listCodebases(): Promise<Codebase[]> {
	const response = await api.get<Codebase[]>("/codebases/");
	return response.data;
}

export async function getCodebase(codebaseId: string): Promise<Codebase> {
	const response = await api.get<Codebase>(`/codebases/${codebaseId}`);
	return response.data;
}

export async function createCodebase(payload: CodebaseCreate): Promise<Codebase> {
	const response = await api.post<Codebase>("/codebases/", payload);
	return response.data;
}

export async function updateCodebase(
	codebaseId: string,
	payload: CodebasePatch,
): Promise<Codebase> {
	const response = await api.patch<Codebase>(`/codebases/${codebaseId}`, payload);
	return response.data;
}

export function codebaseImageUrl(codebaseId: string, revision: string): string {
	return `/api/backend/codebases/${codebaseId}/image?v=${encodeURIComponent(revision)}`;
}

export async function uploadCodebaseImage(
	codebaseId: string,
	file: File,
): Promise<string> {
	const form = new FormData();
	form.append("file", file);
	const response = await api.put<{ imageRevision: string }>(
		`/codebases/${codebaseId}/image`,
		form,
	);
	return response.data.imageRevision;
}

export async function deleteCodebaseImage(codebaseId: string): Promise<void> {
	await api.delete(`/codebases/${codebaseId}/image`);
}

export async function setCodebaseFavorite(
	codebaseId: string,
	favorite: boolean,
): Promise<Codebase> {
	const url = `/codebases/${codebaseId}/favorite`;
	const response = favorite
		? await api.put<Codebase>(url)
		: await api.delete<Codebase>(url);
	return response.data;
}

export async function deleteCodebase(codebaseId: string): Promise<void> {
	await api.delete(`/codebases/${codebaseId}`);
}

/** The working copy's files. Without a conversation, a Git codebase on a
 * server has none to read yet. */
export async function listCodebaseFiles(
	codebaseId: string,
	threadId?: string | null,
): Promise<CodebaseFileList> {
	const response = await api.get<CodebaseFileList>(
		`/codebases/${codebaseId}/files`,
		{ params: threadId ? { threadId } : undefined },
	);
	return response.data;
}

export async function readCodebaseFile(
	codebaseId: string,
	path: string,
	threadId?: string | null,
): Promise<CodebaseFileContent> {
	const response = await api.get<CodebaseFileContent>(
		`/codebases/${codebaseId}/file`,
		{ params: threadId ? { path, threadId } : { path } },
	);
	return response.data;
}

/**
 * Save a file in the working copy. Without `expectedRevision` the file is
 * created and an existing one is refused; with it, the save only goes through
 * over that version.
 */
export async function writeCodebaseFile(
	codebaseId: string,
	data: {
		path: string;
		content: string;
		threadId?: string | null;
		expectedRevision?: string | null;
	},
): Promise<CodebaseFileContent> {
	const response = await api.put<CodebaseFileContent>(
		`/codebases/${codebaseId}/file`,
		{
			path: data.path,
			content: data.content,
			threadId: data.threadId ?? null,
			expectedRevision: data.expectedRevision ?? null,
		},
	);
	return response.data;
}

/** Delete a file, or a folder with everything in it. */
export async function deleteCodebaseEntry(
	codebaseId: string,
	path: string,
	threadId?: string | null,
): Promise<void> {
	await api.delete(`/codebases/${codebaseId}/file`, {
		params: threadId ? { path, threadId } : { path },
	});
}

/** Rename or move a file or folder; an existing destination is refused. */
export async function moveCodebaseEntry(
	codebaseId: string,
	data: { path: string; destination: string; threadId?: string | null },
): Promise<void> {
	await api.post(`/codebases/${codebaseId}/file/move`, {
		path: data.path,
		destination: data.destination,
		threadId: data.threadId ?? null,
	});
}

/** What the agent changed in a conversation, since its first checkpoint. */
export async function getCodebaseChanges(
	codebaseId: string,
	threadId: string,
): Promise<CodebaseChanges> {
	const response = await api.get<CodebaseChanges>(
		`/codebases/${codebaseId}/changes`,
		{ params: { threadId } },
	);
	return response.data;
}

export async function restoreCodebaseCheckpoint(
	codebaseId: string,
	threadId: string,
	checkpointId: string,
): Promise<CodebaseChanges> {
	const response = await api.post<CodebaseChanges>(
		`/codebases/${codebaseId}/restore`,
		{ threadId, checkpointId },
	);
	return response.data;
}

/** The pull requests a conversation opened (from its branch) or mentions. */
export async function getCodebasePullRequests(
	codebaseId: string,
	threadId: string,
): Promise<CodebasePullRequests> {
	const response = await api.get<CodebasePullRequests>(
		`/codebases/${codebaseId}/pull-requests`,
		{ params: { threadId } },
	);
	return response.data;
}

/** The working copy's build and preview, and how to run them. */
export async function getCodebaseBuild(
	codebaseId: string,
	threadId?: string | null,
): Promise<CodebaseBuildState> {
	const response = await api.get<CodebaseBuildState>(`/codebases/${codebaseId}/build`, {
		params: threadId ? { threadId } : undefined,
	});
	return response.data;
}

/** What the repository's files suggest, whatever the codebase is set to. */
export async function getCodebaseDetectedBuild(
	codebaseId: string,
	threadId?: string | null,
): Promise<CodebaseBuildSuggestions> {
	const response = await api.get<CodebaseBuildSuggestions>(
		`/codebases/${codebaseId}/build/detected`,
		{ params: threadId ? { threadId } : undefined },
	);
	return response.data;
}

export type CodebaseBuildAction = "build" | "build/stop" | "preview" | "preview/stop";

export async function runCodebaseBuildAction(
	codebaseId: string,
	action: CodebaseBuildAction,
	threadId?: string | null,
): Promise<CodebaseBuildState> {
	const response = await api.post<CodebaseBuildState>(`/codebases/${codebaseId}/${action}`, {
		threadId: threadId ?? null,
	});
	return response.data;
}

/** Same-origin URL of the build output's archive (a browser download). */
export function codebaseBuildOutputUrl(codebaseId: string, threadId?: string | null): string {
	const query = threadId ? `?thread_id=${encodeURIComponent(threadId)}` : "";
	return `/api/backend/codebases/${codebaseId}/build/output${query}`;
}

export async function getCodebaseReleases(codebaseId: string): Promise<CodebaseReleases> {
	const response = await api.get<CodebaseReleases>(`/codebases/${codebaseId}/releases`);
	return response.data;
}

export function codebaseReleaseAssetUrl(codebaseId: string, assetId: string): string {
	return `/api/backend/codebases/${codebaseId}/releases/assets/${assetId}`;
}
