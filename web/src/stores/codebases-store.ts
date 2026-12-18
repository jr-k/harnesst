import { create } from "zustand";
import type { Codebase, CodebaseCreate, CodebasePatch } from "@/types/codebases";
import { createOnce } from "@/lib/api/once";
import * as codebasesApi from "@/lib/api/resources/codebases";
import { getWorkspaceGeneration, isCurrentWorkspaceGeneration } from "@/lib/workspace-generation";

interface CodebasesState {
	codebases: Codebase[];
	isInitialized: boolean;
	fetchCodebases: () => Promise<void>;
	refreshCodebases: () => Promise<void>;
	createCodebase: (payload: CodebaseCreate) => Promise<Codebase>;
	updateCodebase: (id: string, payload: CodebasePatch) => Promise<Codebase>;
	deleteCodebase: (id: string) => Promise<void>;
	setCodebaseFavorite: (id: string, favorite: boolean) => Promise<void>;
	/** Uploads the image, or removes it when `file` is null. */
	setCodebaseImage: (id: string, file: File | null) => Promise<void>;
}

const byName = (a: Codebase, b: Codebase) =>
	a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export const useCodebasesStore = create<CodebasesState>((set, get) => {
	const load = createOnce(async () => {
		const generation = getWorkspaceGeneration();
		try {
			const codebases = await codebasesApi.listCodebases();
			if (isCurrentWorkspaceGeneration(generation)) {
				set({ codebases, isInitialized: true });
			}
		} catch (error) {
			if (!isCurrentWorkspaceGeneration(generation)) return;
			console.error("Error fetching codebases:", error);
			throw error;
		}
	});

	return {
		codebases: [],
		isInitialized: false,
		fetchCodebases: async () => {
			if (get().isInitialized) return;
			await load.run();
		},
		refreshCodebases: () => load.refresh(),
		createCodebase: async (payload) => {
			const created = await codebasesApi.createCodebase(payload);
			set((state) => ({
				codebases: [...state.codebases, created].sort(byName),
			}));
			return created;
		},
		updateCodebase: async (id, payload) => {
			const updated = await codebasesApi.updateCodebase(id, payload);
			set((state) => ({
				codebases: state.codebases
					.map((codebase) => (codebase.id === id ? updated : codebase))
					.sort(byName),
			}));
			return updated;
		},
		deleteCodebase: async (id) => {
			await codebasesApi.deleteCodebase(id);
			set((state) => ({
				codebases: state.codebases.filter((codebase) => codebase.id !== id),
			}));
		},
		setCodebaseFavorite: async (id, favorite) => {
			const generation = getWorkspaceGeneration();
			const apply = (isFavorite: boolean) => {
				set((state) => ({
					codebases: state.codebases.map((codebase) =>
						codebase.id === id ? { ...codebase, isFavorite } : codebase,
					),
				}));
			};
			apply(favorite);
			try {
				await codebasesApi.setCodebaseFavorite(id, favorite);
			} catch (error) {
				if (isCurrentWorkspaceGeneration(generation)) apply(!favorite);
				throw error;
			}
		},
		setCodebaseImage: async (id, file) => {
			const generation = getWorkspaceGeneration();
			let imageRevision: string | null = null;
			if (file) {
				imageRevision = await codebasesApi.uploadCodebaseImage(id, file);
			} else {
				await codebasesApi.deleteCodebaseImage(id);
			}
			if (!isCurrentWorkspaceGeneration(generation)) return;
			set((state) => ({
				codebases: state.codebases.map((codebase) =>
					codebase.id === id ? { ...codebase, imageRevision } : codebase,
				),
			}));
		},
	};
});
