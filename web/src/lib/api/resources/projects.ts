import { api } from "@/lib/api/client";
import { protocolFetch } from "@/lib/api/protocol";
import type {
	ArchivedProjectThread,
	Project,
	ProjectArrange,
	ProjectConfigResponse,
	ProjectConfigUpdate,
	ProjectContextFile,
	ProjectContextFileCreate,
	ProjectContextFileSummary,
	ProjectContextFileUpdate,
	ProjectContextArrange,
	ProjectContextFolder,
	ProjectContextLink,
	ProjectContextLinkKind,
	ProjectDetail,
	ProjectFolder,
	ProjectFolderCreate,
	ProjectFolderPatch,
	ProjectFolderSearchResult,
	ProjectPatch,
	ProjectSearchResult,
	ProjectTableOperation,
	ProjectTodoItemMove,
	ProjectTodoItemPatch,
	ProjectTodoItemWrite,
	ProjectTree,
	ProjectWrite,
} from "@/types/projects";

export async function listProjects(): Promise<Project[]> {
	const response = await api.get<Project[]>("/projects/");
	return response.data;
}

export async function searchProjects(
	query: string,
	signal?: AbortSignal,
): Promise<Project[]> {
	const response = await api.get<Project[]>("/projects/", {
		params: { query, limit: 20 },
		signal,
	});
	return response.data;
}

export async function getProjectTree(): Promise<ProjectTree[]> {
	const response = await api.get<ProjectTree[]>("/projects/tree");
	return response.data;
}

/** The archived conversations of every visible project. */
export async function listArchivedProjectThreads(): Promise<
	ArchivedProjectThread[]
> {
	const response = await api.get<ArchivedProjectThread[]>(
		"/projects/archived-threads",
	);
	return response.data;
}

export async function getProjectDetail(
	projectId: string,
	options: { cookie?: string } = {},
): Promise<ProjectDetail> {
	const response = await api.get<ProjectDetail>(`/projects/${projectId}/detail`, {
		headers: options.cookie ? { Cookie: options.cookie } : undefined,
	});
	return response.data;
}

export async function getSingleProjectTree(
	projectId: string,
): Promise<ProjectTree> {
	const response = await api.get<ProjectTree>(`/projects/${projectId}/tree`);
	return response.data;
}

export async function arrangeProject(
	projectId: string,
	payload: ProjectArrange,
): Promise<ProjectTree> {
	const response = await api.put<ProjectTree>(
		`/projects/${projectId}/arrange`,
		payload,
	);
	return response.data;
}

/** The caller's own order; other users keep theirs. */
export async function orderProjects(projectIds: string[]): Promise<Project[]> {
	const response = await api.put<Project[]>("/projects/order", { projectIds });
	return response.data;
}

export function projectImageUrl(projectId: string, revision: string): string {
	return `/api/backend/projects/${projectId}/image?v=${encodeURIComponent(revision)}`;
}

export async function uploadProjectImage(
	projectId: string,
	file: File,
): Promise<string> {
	const form = new FormData();
	form.append("file", file);
	const response = await api.put<{ imageRevision: string }>(
		`/projects/${projectId}/image`,
		form,
	);
	return response.data.imageRevision;
}

export async function deleteProjectImage(projectId: string): Promise<void> {
	await api.delete(`/projects/${projectId}/image`);
}

/** Pins or unpins the project for the caller only. */
export async function setProjectFavorite(
	projectId: string,
	favorite: boolean,
): Promise<Project> {
	const url = `/projects/${projectId}/favorite`;
	const response = favorite
		? await api.put<Project>(url)
		: await api.delete<Project>(url);
	return response.data;
}

/** Sets the caller's own home page of the project; null removes it. */
export async function setProjectHome(
	projectId: string,
	contextFileId: string | null,
): Promise<string | null> {
	const response = await api.put<{ contextFileId: string | null }>(
		`/projects/${projectId}/home`,
		{ contextFileId },
	);
	return response.data.contextFileId;
}

export async function getProject(projectId: string): Promise<Project> {
	const response = await api.get<Project>(`/projects/${projectId}`);
	return response.data;
}

export async function createProject(payload: ProjectWrite): Promise<Project> {
	const response = await api.post<Project>("/projects/", payload);
	return response.data;
}

export async function updateProject(
	projectId: string,
	payload: ProjectPatch,
): Promise<Project> {
	const response = await api.patch<Project>(`/projects/${projectId}`, payload);
	return response.data;
}

export async function deleteProject(projectId: string): Promise<void> {
	await api.delete(`/projects/${projectId}`);
}

export async function updateProjectConfig(
	projectId: string,
	payload: ProjectConfigUpdate,
): Promise<ProjectConfigResponse> {
	const response = await api.put<ProjectConfigResponse>(
		`/projects/${projectId}/config`,
		payload,
	);
	return response.data;
}

export async function listProjectContextFiles(
	projectId: string,
): Promise<ProjectContextFileSummary[]> {
	const response = await api.get<ProjectContextFileSummary[]>(
		`/projects/${projectId}/context-files`,
	);
	return response.data;
}

export async function createProjectContextFile(
	projectId: string,
	payload: ProjectContextFileCreate,
): Promise<ProjectContextFile> {
	const response = await api.post<ProjectContextFile>(
		`/projects/${projectId}/context-files`,
		payload,
	);
	return response.data;
}

/** `path` places it in the context tree, its file name included. `onProgress`
 *  receives the bytes sent so far, form overhead included. */
export async function uploadProjectContextFile(
	projectId: string,
	file: File,
	path: string,
	onProgress?: (loaded: number) => void,
): Promise<ProjectContextFile> {
	const form = new FormData();
	form.append("file", file);
	form.append("path", path);
	const response = await api.post<ProjectContextFile>(
		`/projects/${projectId}/context-files/upload`,
		form,
		onProgress
			? {
					onUploadProgress: (event) => {
						onProgress(event.loaded);
					},
				}
			: undefined,
	);
	return response.data;
}

export function projectContextOriginalUrl(fileId: string, revision: number): string {
	return `/api/backend/projects/context-files/${fileId}/original?v=${revision}`;
}

export async function readProjectContextOriginal(
	fileId: string,
	revision: number,
	signal: AbortSignal,
): Promise<ArrayBuffer> {
	const response = await protocolFetch(projectContextOriginalUrl(fileId, revision), {
		signal,
	});
	if (!response.ok) throw new Error(`Original unavailable (${response.status})`);
	return response.arrayBuffer();
}

export async function searchProjectContextLinks(
	projectId: string,
	query: string,
	filter: { kind?: ProjectContextLinkKind; file?: string },
	signal?: AbortSignal,
): Promise<ProjectContextLink[]> {
	const response = await api.get<ProjectContextLink[]>(
		`/projects/${projectId}/context-links`,
		{ params: { query, limit: 30, ...filter }, signal },
	);
	return response.data;
}

/** Titles and content of every resource of the project. */
export async function searchProject(
	projectId: string,
	query: string,
	signal?: AbortSignal,
): Promise<ProjectSearchResult> {
	const response = await api.get<ProjectSearchResult>(
		`/projects/${projectId}/search`,
		{ params: { query }, signal },
	);
	return response.data;
}

export async function getProjectContextFile(
	fileId: string,
): Promise<ProjectContextFile> {
	const response = await api.get<ProjectContextFile>(
		`/projects/context-files/${fileId}`,
	);
	return response.data;
}

export async function updateProjectContextFile(
	fileId: string,
	payload: ProjectContextFileUpdate,
): Promise<ProjectContextFile> {
	const response = await api.put<ProjectContextFile>(
		`/projects/context-files/${fileId}`,
		payload,
	);
	return response.data;
}

export async function deleteProjectContextFile(
	fileId: string,
	revision: number,
): Promise<void> {
	await api.delete(`/projects/context-files/${fileId}`, {
		params: { revision },
	});
}

export async function addProjectTodoItem(
	fileId: string,
	payload: ProjectTodoItemWrite,
): Promise<ProjectContextFile> {
	const response = await api.post<ProjectContextFile>(
		`/projects/context-files/${fileId}/todo-items`,
		payload,
	);
	return response.data;
}

export async function updateProjectTodoItem(
	fileId: string,
	itemId: string,
	payload: ProjectTodoItemPatch,
): Promise<ProjectContextFile> {
	const response = await api.patch<ProjectContextFile>(
		`/projects/context-files/${fileId}/todo-items/${encodeURIComponent(itemId)}`,
		payload,
	);
	return response.data;
}

export async function moveProjectTodoItem(
	fileId: string,
	itemId: string,
	payload: ProjectTodoItemMove,
): Promise<ProjectContextFile> {
	const response = await api.post<ProjectContextFile>(
		`/projects/context-files/${fileId}/todo-items/${encodeURIComponent(itemId)}/move`,
		payload,
	);
	return response.data;
}

export async function deleteProjectTodoItem(
	fileId: string,
	itemId: string,
): Promise<ProjectContextFile> {
	const response = await api.delete<ProjectContextFile>(
		`/projects/context-files/${fileId}/todo-items/${encodeURIComponent(itemId)}`,
	);
	return response.data;
}

export async function applyProjectTableOperations(
	fileId: string,
	operations: ProjectTableOperation[],
): Promise<ProjectContextFile> {
	const response = await api.post<ProjectContextFile>(
		`/projects/context-files/${fileId}/table/operations`,
		{ operations },
	);
	return response.data;
}

export async function createProjectContextFolder(
	projectId: string,
	path: string,
): Promise<ProjectContextFolder> {
	const response = await api.post<ProjectContextFolder>(
		`/projects/${projectId}/context-folders`,
		{ path },
	);
	return response.data;
}

export async function setProjectContextFolderColor(
	projectId: string,
	path: string,
	color: string | null,
): Promise<ProjectContextFolder> {
	const response = await api.put<ProjectContextFolder>(
		`/projects/${projectId}/context-folders/color`,
		{ path, color },
	);
	return response.data;
}

export async function arrangeProjectContext(
	projectId: string,
	payload: ProjectContextArrange,
): Promise<void> {
	await api.put(`/projects/${projectId}/context-folders/arrange`, payload);
}

export async function moveProjectContextFolder(
	projectId: string,
	path: string,
	newPath: string,
): Promise<void> {
	await api.patch(`/projects/${projectId}/context-folders`, { path, newPath });
}

export async function deleteProjectContextFolder(
	projectId: string,
	path: string,
): Promise<void> {
	await api.delete(`/projects/${projectId}/context-folders`, {
		params: { path },
	});
}

export async function createFolder(
	projectId: string,
	payload: ProjectFolderCreate,
): Promise<ProjectFolder> {
	const response = await api.post<ProjectFolder>(
		`/projects/${projectId}/folders`,
		payload,
	);
	return response.data;
}

export async function searchProjectFolders(
	projectId: string,
	query: string,
	signal?: AbortSignal,
): Promise<ProjectFolderSearchResult[]> {
	const response = await api.get<ProjectFolderSearchResult[]>(
		`/projects/${projectId}/folders`,
		{
			params: { query, limit: 20 },
			signal,
		},
	);
	return response.data;
}

export async function updateFolder(
	folderId: string,
	payload: ProjectFolderPatch,
): Promise<ProjectFolder> {
	const response = await api.patch<ProjectFolder>(
		`/projects/folders/${folderId}`,
		payload,
	);
	return response.data;
}

export async function deleteFolder(folderId: string): Promise<void> {
	await api.delete(`/projects/folders/${folderId}`);
}

export async function emptyFolder(folderId: string): Promise<void> {
	await api.post(`/projects/folders/${folderId}/empty`);
}
