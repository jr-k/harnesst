import { create } from "zustand";

import { toApiError } from "@/lib/api/errors";
import * as projectsApi from "@/lib/api/resources/projects";
import {
	getWorkspaceGeneration,
	isCurrentWorkspaceGeneration,
} from "@/lib/workspace-generation";
import { useArchivedThreadsStore } from "@/stores/archived-threads-store";
import type {
	ArchivedProjectThread,
	Project,
	ProjectArrange,
	ProjectConfigUpdate,
	ProjectContextFile,
	ProjectContextFileCreate,
	ProjectContextFileUpdate,
	ProjectContextArrange,
	ProjectContextFolder,
	ProjectDetail,
	ProjectFolder,
	ProjectFolderCreate,
	ProjectFolderPatch,
	ProjectPatch,
	ProjectTableOperation,
	ProjectThread,
	ProjectTodoItemMove,
	ProjectTodoItemPatch,
	ProjectTodoItemWrite,
	ProjectTree,
	ProjectWrite,
} from "@/types/projects";

interface ProjectsState {
	projects: Project[];
	tree: ProjectTree[];
	/** Refreshed with the tree, and only while the sidebar shows them. */
	archivedThreads: ArchivedProjectThread[];
	detailsById: Record<string, ProjectDetail>;
	detailLoadingById: Record<string, boolean>;
	detailAccessLostById: Record<string, boolean>;
	mountedDetailIds: Record<string, number>;
	isInitialized: boolean;
	isLoading: boolean;
	fetchProjects: () => Promise<void>;
	refreshTree: () => Promise<void>;
	setProjectDetail: (detail: ProjectDetail) => void;
	setThreadReadState: (threadId: string, isUnread: boolean) => void;
	setThreadTag: (threadId: string, tagId: string | null) => void;
	mountProjectDetail: (id: string) => void;
	unmountProjectDetail: (id: string) => void;
	evictProjectDetail: (id: string, accessLost?: boolean) => void;
	fetchProjectDetail: (id: string, force?: boolean) => Promise<ProjectDetail>;
	refreshProjectDetail: (id: string) => Promise<ProjectDetail>;
	updateProjectConfig: (
		id: string,
		payload: ProjectConfigUpdate,
	) => Promise<ProjectDetail>;
	getContextFile: (id: string) => Promise<ProjectContextFile>;
	createContextFile: (
		projectId: string,
		payload: ProjectContextFileCreate,
	) => Promise<ProjectContextFile>;
	/** `path` places it in the context tree, its file name included. */
	uploadContextFile: (
		projectId: string,
		file: File,
		path: string,
		onProgress?: (loaded: number) => void,
	) => Promise<ProjectContextFile>;
	updateContextFile: (
		id: string,
		payload: ProjectContextFileUpdate,
	) => Promise<ProjectContextFile>;
	deleteContextFile: (
		projectId: string,
		id: string,
		revision: number,
	) => Promise<void>;
	addTodoItem: (
		fileId: string,
		payload: ProjectTodoItemWrite,
	) => Promise<ProjectContextFile>;
	updateTodoItem: (
		fileId: string,
		itemId: string,
		payload: ProjectTodoItemPatch,
	) => Promise<ProjectContextFile>;
	moveTodoItem: (
		fileId: string,
		itemId: string,
		payload: ProjectTodoItemMove,
	) => Promise<ProjectContextFile>;
	deleteTodoItem: (
		fileId: string,
		itemId: string,
	) => Promise<ProjectContextFile>;
	applyTableOperations: (
		fileId: string,
		operations: ProjectTableOperation[],
	) => Promise<ProjectContextFile>;
	createContextFolder: (
		projectId: string,
		path: string,
	) => Promise<ProjectContextFolder>;
	setContextFolderColor: (
		projectId: string,
		path: string,
		color: string | null,
	) => Promise<ProjectContextFolder>;
	moveContextFolder: (
		projectId: string,
		path: string,
		newPath: string,
	) => Promise<void>;
	/** Shown at once, then replaced by the server's detail. */
	arrangeContext: (
		projectId: string,
		payload: ProjectContextArrange,
	) => Promise<void>;
	deleteContextFolder: (projectId: string, path: string) => Promise<void>;
	createProject: (payload: ProjectWrite) => Promise<Project>;
	updateProject: (id: string, payload: ProjectPatch) => Promise<Project>;
	deleteProject: (id: string) => Promise<void>;
	createFolder: (
		projectId: string,
		payload: ProjectFolderCreate,
	) => Promise<ProjectFolder>;
	updateFolder: (
		id: string,
		payload: ProjectFolderPatch,
	) => Promise<ProjectFolder>;
	deleteFolder: (id: string) => Promise<void>;
	emptyFolder: (id: string) => Promise<void>;
	/** Shown at once, then replaced by the server's tree or rolled back. */
	arrangeProject: (projectId: string, payload: ProjectArrange) => Promise<void>;
	/** The user's own order of their projects, shown at once, rolled back on
	 * failure. */
	orderProjects: (projectIds: string[]) => Promise<void>;
	/** Shown at once, rolled back on failure. */
	setProjectFavorite: (projectId: string, favorite: boolean) => Promise<void>;
	/** The caller's own home page, shown at once, rolled back on failure. */
	setProjectHome: (projectId: string, fileId: string | null) => Promise<void>;
	/** Uploads `file`, or removes the image when null. */
	setProjectImage: (projectId: string, file: File | null) => Promise<void>;
}

function inOrder<T extends { id: string }>(items: T[], ids: string[]): T[] {
	const ranks = new Map(ids.map((id, index) => [id, index]));
	return [...items].sort(
		(left, right) =>
			(ranks.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
			(ranks.get(right.id) ?? Number.MAX_SAFE_INTEGER),
	);
}

// `started` is false while a load waits behind an earlier one: it has not read
// anything yet, so later refresh requests can share it.
interface PendingLoad<T> {
	generation: number;
	promise: Promise<T>;
	readonly started: boolean;
}

let loading: PendingLoad<void> | null = null;
const detailLoads = new Map<string, PendingLoad<ProjectDetail>>();

const projectFromTree = (project: ProjectTree): Project => ({
	id: project.id,
	workspaceId: project.workspaceId,
	ownerId: project.ownerId,
	name: project.name,
	emoji: project.emoji,
	color: project.color,
	imageRevision: project.imageRevision,
	group: project.group,
	description: project.description,
	visibility: project.visibility,
	teamIds: project.teamIds,
	canManage: project.canManage,
	isFavorite: project.isFavorite,
	createdAt: project.createdAt,
	updatedAt: project.updatedAt,
});

const withContextFolder = (
	state: ProjectsState,
	projectId: string,
	folder: ProjectContextFolder,
): Partial<ProjectsState> => {
	const detail = state.detailsById[projectId];
	if (!detail) return state;
	return {
		detailsById: {
			...state.detailsById,
			[projectId]: {
				...detail,
				contextFolders: [
					...detail.contextFolders.filter((item) => item.id !== folder.id),
					folder,
				].sort((left, right) => left.path.localeCompare(right.path)),
			},
		},
	};
};

const contextParent = (path: string) =>
	path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

/** Items of the level left out of a listed kind lose their rank, like on the
 *  server. */
const withContextOrder = (
	detail: ProjectDetail,
	payload: ProjectContextArrange,
): ProjectDetail => {
	let { contextFiles, contextFolders } = detail;
	if (payload.fileIds) {
		const ranks = new Map(payload.fileIds.map((id, index) => [id, index]));
		contextFiles = contextFiles.map((file) =>
			contextParent(file.path) === payload.folder
				? { ...file, position: ranks.get(file.id) ?? null }
				: file,
		);
	}
	if (payload.folderPaths) {
		const ranks = new Map(
			payload.folderPaths.map((path, index) => [path, index]),
		);
		const known = new Set(contextFolders.map((folder) => folder.path));
		contextFolders = [
			...contextFolders.map((folder) =>
				contextParent(folder.path) === payload.folder
					? { ...folder, position: ranks.get(folder.path) ?? null }
					: folder,
			),
			// A folder only implied by file paths gets its row on the server.
			...payload.folderPaths
				.filter((path) => !known.has(path))
				.map((path) => ({
					id: `pending-${path}`,
					projectId: detail.id,
					path,
					color: null,
					position: ranks.get(path) ?? null,
					createdAt: new Date().toISOString(),
				})),
		];
	}
	return { ...detail, contextFiles, contextFolders };
};

const contextSummary = ({
	// The detail only retains summaries. File content belongs to the editor draft.
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	content,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	todoItems,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	table,
	...summary
}: ProjectContextFile) => summary;

const storeContextFile = (file: ProjectContextFile) => {
	useProjectsStore.setState((state) => {
		const detail = state.detailsById[file.projectId];
		if (!detail) return state;
		return {
			detailsById: {
				...state.detailsById,
				[file.projectId]: {
					...detail,
					contextFiles: [
						...detail.contextFiles.filter((item) => item.id !== file.id),
						contextSummary(file),
					].sort((left, right) => left.path.localeCompare(right.path)),
				},
			},
		};
	});
};

/** The project's content once `payload` is applied: listed folders and
 * conversations move to the level and take their rank. */
function arrangeContent<T extends ProjectTree>(
	project: T,
	targetId: string,
	payload: ProjectArrange,
	threads: Map<string, ProjectThread>,
): T {
	const folderRanks = new Map(payload.folderIds?.map((id, index) => [id, index]));
	const threadRanks = new Map(payload.threadIds?.map((id, index) => [id, index]));
	if (project.id !== targetId) {
		return threadRanks.size === 0 ||
			!project.threads.some((thread) => threadRanks.has(thread.id))
			? project
			: {
					...project,
					threads: project.threads.filter((thread) => !threadRanks.has(thread.id)),
				};
	}
	const present = new Set(project.threads.map((thread) => thread.id));
	const incoming = [...threads.values()].filter(
		(thread) => threadRanks.has(thread.id) && !present.has(thread.id),
	);
	return {
		...project,
		folders: project.folders.map((folder) => {
			const position = folderRanks.get(folder.id);
			return position === undefined
				? folder
				: { ...folder, parentId: payload.folderId, position };
		}),
		threads: [...project.threads, ...incoming].map((thread) => {
			const position = threadRanks.get(thread.id);
			return position === undefined
				? thread
				: { ...thread, folderId: payload.folderId, position };
		}),
	};
}

/** Apply `patch` to a conversation wherever the store holds it. */
function patchThread(
	state: Pick<ProjectsState, "tree" | "archivedThreads" | "detailsById">,
	threadId: string,
	patch: Partial<Pick<ProjectThread, "isUnread" | "tagId">>,
): Pick<ProjectsState, "tree" | "archivedThreads" | "detailsById"> {
	const apply = <T extends ProjectThread>(thread: T): T =>
		thread.id === threadId ? { ...thread, ...patch } : thread;
	return {
		tree: state.tree.map((project) => ({
			...project,
			threads: project.threads.map(apply),
		})),
		archivedThreads: state.archivedThreads.map(apply),
		detailsById: Object.fromEntries(
			Object.entries(state.detailsById).map(([id, project]) => [
				id,
				{ ...project, threads: project.threads.map(apply) },
			]),
		),
	};
}

export const useProjectsStore = create<ProjectsState>((set, get) => ({
	projects: [],
	tree: [],
	archivedThreads: [],
	detailsById: {},
	detailLoadingById: {},
	detailAccessLostById: {},
	mountedDetailIds: {},
	isInitialized: false,
	isLoading: false,
	fetchProjects: async () => {
		if (get().isInitialized) return;
		await get().refreshTree();
	},
	refreshTree: async () => {
		const generation = getWorkspaceGeneration();
		const pending = loading?.generation === generation ? loading : null;
		if (pending && !pending.started) return pending.promise;
		// A load already in flight may have read before the change this refresh
		// is for. Read again once it settles instead of sharing its result.
		let started = false;
		const load = () => {
			started = true;
			set({ isLoading: true });
			return Promise.all([
				projectsApi.getProjectTree(),
				useArchivedThreadsStore.getState().showArchived
					? projectsApi.listArchivedProjectThreads()
					: [],
			]);
		};
		const promise: Promise<void> = (
			pending ? pending.promise.then(load, load) : load()
		)
			.then(([tree, archivedThreads]) => {
				if (!isCurrentWorkspaceGeneration(generation)) return;
				set((state) => {
					const visibleById = new Map(
						tree.map((project) => [project.id, project]),
					);
					const detailsById = Object.fromEntries(
						Object.entries(state.detailsById)
							.filter(([id]) => visibleById.has(id))
							.map(([id, detail]) => [
								id,
								{ ...detail, ...visibleById.get(id) },
							]),
					);
					const detailAccessLostById = { ...state.detailAccessLostById };
					for (const id of Object.keys(state.detailsById)) {
						if (!visibleById.has(id) && (state.mountedDetailIds[id] ?? 0) > 0) {
							detailAccessLostById[id] = true;
						}
					}
					return {
						tree,
						archivedThreads,
						projects: tree.map(projectFromTree),
						isInitialized: true,
						detailsById,
						detailAccessLostById,
					};
				});
			})
			.catch((error: unknown) => {
				if (isCurrentWorkspaceGeneration(generation)) {
					console.error("Error fetching projects:", error);
				}
				throw error;
			})
			.finally(() => {
				if (loading?.promise === promise) loading = null;
				if (isCurrentWorkspaceGeneration(generation)) {
					set({ isLoading: false });
				}
			});
		loading = {
			generation,
			promise,
			get started() {
				return started;
			},
		};
		return promise;
	},
	setProjectDetail: (detail) => {
		set((state) => ({
			detailsById: { ...state.detailsById, [detail.id]: detail },
			detailAccessLostById: {
				...state.detailAccessLostById,
				[detail.id]: false,
			},
			tree: state.tree.some((project) => project.id === detail.id)
				? state.tree.map((project) =>
						project.id === detail.id ? detail : project,
					)
				: [...state.tree, detail],
			projects: state.projects.some((project) => project.id === detail.id)
				? state.projects.map((project) =>
						project.id === detail.id ? projectFromTree(detail) : project,
					)
				: [...state.projects, projectFromTree(detail)],
		}));
	},
	setThreadReadState: (threadId, isUnread) => {
		set((state) => patchThread(state, threadId, { isUnread }));
	},
	setThreadTag: (threadId, tagId) => {
		set((state) => patchThread(state, threadId, { tagId }));
	},
	mountProjectDetail: (id) => {
		set((state) => ({
			mountedDetailIds: {
				...state.mountedDetailIds,
				[id]: (state.mountedDetailIds[id] ?? 0) + 1,
			},
		}));
	},
	unmountProjectDetail: (id) => {
		set((state) => {
			const count = Math.max(0, (state.mountedDetailIds[id] ?? 0) - 1);
			const mountedDetailIds = { ...state.mountedDetailIds };
			if (count === 0) delete mountedDetailIds[id];
			else mountedDetailIds[id] = count;
			return { mountedDetailIds };
		});
	},
	evictProjectDetail: (id, accessLost = false) => {
		set((state) => {
			const detailsById = { ...state.detailsById };
			delete detailsById[id];
			return {
				detailsById,
				detailAccessLostById: {
					...state.detailAccessLostById,
					[id]: accessLost,
				},
			};
		});
	},
	fetchProjectDetail: async (id, force = false) => {
		const cached = get().detailsById[id];
		if (cached && !force) return cached;
		const generation = getWorkspaceGeneration();
		const existing = detailLoads.get(id);
		const pending = existing?.generation === generation ? existing : null;
		if (pending && (!force || !pending.started)) return pending.promise;
		let started = false;
		const load = () => {
			started = true;
			set((state) => ({
				detailLoadingById: { ...state.detailLoadingById, [id]: true },
			}));
			return projectsApi.getProjectDetail(id);
		};
		const promise = (pending ? pending.promise.then(load, load) : load())
			.then((detail) => {
				if (isCurrentWorkspaceGeneration(generation)) {
					get().setProjectDetail(detail);
				}
				return detail;
			})
			.catch((error: unknown) => {
				const status = toApiError(error).status;
				if (
					isCurrentWorkspaceGeneration(generation) &&
					(status === 403 || status === 404)
				) {
					get().evictProjectDetail(id, true);
				}
				throw error;
			})
			.finally(() => {
				if (detailLoads.get(id)?.promise === promise) detailLoads.delete(id);
				if (isCurrentWorkspaceGeneration(generation)) {
					set((state) => ({
						detailLoadingById: {
							...state.detailLoadingById,
							[id]: false,
						},
					}));
				}
			});
		detailLoads.set(id, {
			generation,
			promise,
			get started() {
				return started;
			},
		});
		return promise;
	},
	refreshProjectDetail: async (id) => get().fetchProjectDetail(id, true),
	updateProjectConfig: async (id, payload) => {
		const generation = getWorkspaceGeneration();
		if (!get().detailsById[id]) throw new Error("Project detail is not loaded");
		const config = await projectsApi.updateProjectConfig(id, payload);
		if (!isCurrentWorkspaceGeneration(generation)) {
			throw new Error("Workspace changed while saving the project");
		}
		let updated: ProjectDetail | null = null;
		set((state) => {
			const latest = state.detailsById[id];
			if (!latest) return state;
			updated = {
				...latest,
				systemPrompt: config.systemPrompt,
				revision: config.revision,
				updatedAt: config.updatedAt,
			};
			return {
				detailsById: {
					...state.detailsById,
					[id]: updated,
				},
				tree: state.tree.map((project) =>
					project.id === id
						? { ...project, updatedAt: config.updatedAt }
						: project,
				),
				projects: state.projects.map((project) =>
					project.id === id
						? { ...project, updatedAt: config.updatedAt }
						: project,
				),
			};
		});
		if (!updated) throw new Error("Project detail is no longer available");
		return updated;
	},
	getContextFile: projectsApi.getProjectContextFile,
	createContextFile: async (projectId, payload) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.createProjectContextFile(projectId, payload);
		if (isCurrentWorkspaceGeneration(generation)) {
			set((state) => {
				const detail = state.detailsById[projectId];
				if (!detail) return state;
				return {
					detailsById: {
						...state.detailsById,
						[projectId]: {
							...detail,
							contextFiles: [
								...detail.contextFiles.filter((item) => item.id !== file.id),
								contextSummary(file),
							].sort((left, right) => left.path.localeCompare(right.path)),
						},
					},
				};
			});
		}
		return file;
	},
	uploadContextFile: async (projectId, upload, path, onProgress) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.uploadProjectContextFile(
			projectId,
			upload,
			path,
			onProgress,
		);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	updateContextFile: async (id, payload) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.updateProjectContextFile(id, payload);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	addTodoItem: async (fileId, payload) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.addProjectTodoItem(fileId, payload);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	updateTodoItem: async (fileId, itemId, payload) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.updateProjectTodoItem(
			fileId,
			itemId,
			payload,
		);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	moveTodoItem: async (fileId, itemId, payload) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.moveProjectTodoItem(fileId, itemId, payload);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	deleteTodoItem: async (fileId, itemId) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.deleteProjectTodoItem(fileId, itemId);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	applyTableOperations: async (fileId, operations) => {
		const generation = getWorkspaceGeneration();
		const file = await projectsApi.applyProjectTableOperations(
			fileId,
			operations,
		);
		if (isCurrentWorkspaceGeneration(generation)) storeContextFile(file);
		return file;
	},
	createContextFolder: async (projectId, path) => {
		const generation = getWorkspaceGeneration();
		const folder = await projectsApi.createProjectContextFolder(
			projectId,
			path,
		);
		if (isCurrentWorkspaceGeneration(generation)) {
			set((state) => withContextFolder(state, projectId, folder));
		}
		return folder;
	},
	setContextFolderColor: async (projectId, path, color) => {
		const generation = getWorkspaceGeneration();
		const folder = await projectsApi.setProjectContextFolderColor(
			projectId,
			path,
			color,
		);
		if (isCurrentWorkspaceGeneration(generation)) {
			set((state) => withContextFolder(state, projectId, folder));
		}
		return folder;
	},
	moveContextFolder: async (projectId, path, newPath) => {
		const generation = getWorkspaceGeneration();
		await projectsApi.moveProjectContextFolder(projectId, path, newPath);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		await get().refreshProjectDetail(projectId);
	},
	arrangeContext: async (projectId, payload) => {
		const generation = getWorkspaceGeneration();
		set((state) => {
			const detail = state.detailsById[projectId];
			if (!detail) return state;
			return {
				detailsById: {
					...state.detailsById,
					[projectId]: withContextOrder(detail, payload),
				},
			};
		});
		try {
			await projectsApi.arrangeProjectContext(projectId, payload);
		} catch (error) {
			if (isCurrentWorkspaceGeneration(generation)) {
				await get().refreshProjectDetail(projectId);
			}
			throw error;
		}
		if (!isCurrentWorkspaceGeneration(generation)) return;
		await get().refreshProjectDetail(projectId);
	},
	deleteContextFolder: async (projectId, path) => {
		const generation = getWorkspaceGeneration();
		await projectsApi.deleteProjectContextFolder(projectId, path);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		await get().refreshProjectDetail(projectId);
	},
	deleteContextFile: async (projectId, id, revision) => {
		const generation = getWorkspaceGeneration();
		await projectsApi.deleteProjectContextFile(id, revision);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		set((state) => {
			const detail = state.detailsById[projectId];
			if (!detail) return state;
			return {
				detailsById: {
					...state.detailsById,
					[projectId]: {
						...detail,
						contextFiles: detail.contextFiles.filter((file) => file.id !== id),
					},
				},
			};
		});
	},
	createProject: async (payload) => {
		const generation = getWorkspaceGeneration();
		const project = await projectsApi.createProject(payload);
		if (isCurrentWorkspaceGeneration(generation)) {
			set((state) => ({
				projects: [...state.projects, project],
				tree: [
					...state.tree,
					{ ...project, folders: [], threads: [], triggers: [] },
				],
			}));
		}
		return project;
	},
	updateProject: async (id, payload) => {
		const generation = getWorkspaceGeneration();
		const project = await projectsApi.updateProject(id, payload);
		if (!isCurrentWorkspaceGeneration(generation)) return project;
		set((state) => ({
			projects: state.projects.map((item) => (item.id === id ? project : item)),
			tree: state.tree.map((item) =>
				item.id === id ? { ...item, ...project } : item,
			),
			detailsById: state.detailsById[id]
				? {
						...state.detailsById,
						[id]: { ...state.detailsById[id], ...project },
					}
				: state.detailsById,
		}));
		return project;
	},
	deleteProject: async (id) => {
		const generation = getWorkspaceGeneration();
		await projectsApi.deleteProject(id);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		set((state) => ({
			projects: state.projects.filter((item) => item.id !== id),
			tree: state.tree.filter((item) => item.id !== id),
			detailsById: Object.fromEntries(
				Object.entries(state.detailsById).filter(([key]) => key !== id),
			),
		}));
	},
	createFolder: async (projectId, payload) => {
		const generation = getWorkspaceGeneration();
		const folder = await projectsApi.createFolder(projectId, payload);
		if (!isCurrentWorkspaceGeneration(generation)) return folder;
		set((state) => ({
			tree: state.tree.map((project) =>
				project.id === projectId
					? { ...project, folders: [...project.folders, folder] }
					: project,
			),
			detailsById: state.detailsById[projectId]
				? {
						...state.detailsById,
						[projectId]: {
							...state.detailsById[projectId],
							folders: [...state.detailsById[projectId].folders, folder],
						},
					}
				: state.detailsById,
		}));
		return folder;
	},
	updateFolder: async (id, payload) => {
		const generation = getWorkspaceGeneration();
		const folder = await projectsApi.updateFolder(id, payload);
		if (!isCurrentWorkspaceGeneration(generation)) return folder;
		set((state) => ({
			tree: state.tree.map((project) =>
				project.id === folder.projectId
					? {
							...project,
							folders: project.folders.map((item) =>
								item.id === id ? folder : item,
							),
						}
					: project,
			),
			detailsById: state.detailsById[folder.projectId]
				? {
						...state.detailsById,
						[folder.projectId]: {
							...state.detailsById[folder.projectId],
							folders: state.detailsById[folder.projectId].folders.map(
								(item) => (item.id === id ? folder : item),
							),
						},
					}
				: state.detailsById,
		}));
		return folder;
	},
	arrangeProject: async (projectId, payload) => {
		const generation = getWorkspaceGeneration();
		const { tree, detailsById } = get();
		const threads = new Map<string, ProjectThread>();
		for (const project of [...tree, ...Object.values(detailsById)]) {
			for (const thread of project.threads) threads.set(thread.id, thread);
		}
		const movedFromElsewhere = tree.some(
			(project) =>
				project.id !== projectId &&
				project.threads.some((thread) => payload.threadIds?.includes(thread.id)),
		);
		set((state) => ({
			tree: state.tree.map((project) =>
				arrangeContent(project, projectId, payload, threads),
			),
			detailsById: Object.fromEntries(
				Object.entries(state.detailsById).map(([id, detail]) => [
					id,
					arrangeContent(detail, projectId, payload, threads),
				]),
			),
		}));
		let next: ProjectTree;
		try {
			next = await projectsApi.arrangeProject(projectId, payload);
		} catch (error) {
			if (isCurrentWorkspaceGeneration(generation)) set({ tree, detailsById });
			throw error;
		}
		if (!isCurrentWorkspaceGeneration(generation)) return;
		set((state) => ({
			tree: state.tree.map((project) => (project.id === next.id ? next : project)),
			detailsById: state.detailsById[next.id]
				? {
						...state.detailsById,
						[next.id]: { ...state.detailsById[next.id], ...next },
					}
				: state.detailsById,
		}));
		if (movedFromElsewhere) await get().refreshTree();
	},
	orderProjects: async (projectIds) => {
		const generation = getWorkspaceGeneration();
		const { tree, projects } = get();
		set({
			tree: inOrder(tree, projectIds),
			projects: inOrder(projects, projectIds),
		});
		let next: Project[];
		try {
			next = await projectsApi.orderProjects(projectIds);
		} catch (error) {
			if (isCurrentWorkspaceGeneration(generation)) set({ tree, projects });
			throw error;
		}
		if (!isCurrentWorkspaceGeneration(generation)) return;
		const ids = next.map((project) => project.id);
		set((state) => ({
			tree: inOrder(state.tree, ids),
			projects: inOrder(state.projects, ids),
		}));
	},
	setProjectFavorite: async (projectId, favorite) => {
		const generation = getWorkspaceGeneration();
		const apply = (isFavorite: boolean) => {
			set((state) => ({
				projects: state.projects.map((item) =>
					item.id === projectId ? { ...item, isFavorite } : item,
				),
				tree: state.tree.map((item) =>
					item.id === projectId ? { ...item, isFavorite } : item,
				),
				detailsById: state.detailsById[projectId]
					? {
							...state.detailsById,
							[projectId]: { ...state.detailsById[projectId], isFavorite },
						}
					: state.detailsById,
			}));
		};
		apply(favorite);
		try {
			await projectsApi.setProjectFavorite(projectId, favorite);
		} catch (error) {
			if (isCurrentWorkspaceGeneration(generation)) apply(!favorite);
			throw error;
		}
	},
	setProjectHome: async (projectId, fileId) => {
		const generation = getWorkspaceGeneration();
		const previous = get().detailsById[projectId]?.homeContextFileId ?? null;
		const apply = (homeContextFileId: string | null) => {
			set((state) => {
				const detail = state.detailsById[projectId];
				if (!detail) return state;
				return {
					detailsById: {
						...state.detailsById,
						[projectId]: { ...detail, homeContextFileId },
					},
				};
			});
		};
		apply(fileId);
		try {
			await projectsApi.setProjectHome(projectId, fileId);
		} catch (error) {
			if (isCurrentWorkspaceGeneration(generation)) apply(previous);
			throw error;
		}
	},
	setProjectImage: async (projectId, file) => {
		const generation = getWorkspaceGeneration();
		let imageRevision: string | null = null;
		if (file) {
			imageRevision = await projectsApi.uploadProjectImage(projectId, file);
		} else {
			await projectsApi.deleteProjectImage(projectId);
		}
		if (!isCurrentWorkspaceGeneration(generation)) return;
		set((state) => ({
			projects: state.projects.map((item) =>
				item.id === projectId ? { ...item, imageRevision } : item,
			),
			tree: state.tree.map((item) =>
				item.id === projectId ? { ...item, imageRevision } : item,
			),
			detailsById: state.detailsById[projectId]
				? {
						...state.detailsById,
						[projectId]: { ...state.detailsById[projectId], imageRevision },
					}
				: state.detailsById,
		}));
	},
	deleteFolder: async (id) => {
		const generation = getWorkspaceGeneration();
		const projectId = Object.values(get().detailsById).find((project) =>
			project.folders.some((folder) => folder.id === id),
		)?.id;
		await projectsApi.deleteFolder(id);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		await get().refreshTree();
		if (projectId) await get().refreshProjectDetail(projectId);
	},
	emptyFolder: async (id) => {
		const generation = getWorkspaceGeneration();
		const projectId = Object.values(get().detailsById).find((project) =>
			project.folders.some((folder) => folder.id === id),
		)?.id;
		await projectsApi.emptyFolder(id);
		if (!isCurrentWorkspaceGeneration(generation)) return;
		await get().refreshTree();
		if (projectId) await get().refreshProjectDetail(projectId);
	},
}));
