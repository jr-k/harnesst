import type {
	ProjectContextFileSummary,
	ProjectContextFolder,
} from "@/types/projects";
import { compareLabels } from "@/lib/sort-labels";

export interface ContextTreeFolder {
	/** "" for the root. */
	path: string;
	name: string;
	/** Set on an explicit folder row only. */
	color: string | null;
	folders: ContextTreeFolder[];
	files: ProjectContextFileSummary[];
}

export const basename = (path: string) => path.split("/").at(-1) ?? path;

export const dirname = (path: string) =>
	path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

export const ancestorPaths = (path: string): string[] => {
	const parts = path.split("/");
	return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"));
};

export const isWithin = (path: string, folder: string) =>
	path === folder || path.startsWith(`${folder}/`);

export type ContextDragItem =
	| { kind: "file"; file: ProjectContextFileSummary }
	| { kind: "folder"; folder: ContextTreeFolder };

export const dragItemPath = (item: ContextDragItem) =>
	item.kind === "file" ? item.file.path : item.folder.path;

/** Where `item` lands once dropped in `parent` ("" for the root). */
export const movedPath = (item: ContextDragItem, parent: string) => {
	const name = basename(dragItemPath(item));
	return parent ? `${parent}/${name}` : name;
};

/** A drop that changes nothing, or puts a folder inside itself, is refused. */
export const canDropInto = (item: ContextDragItem, parent: string) => {
	const path = dragItemPath(item);
	return (
		dirname(path) !== parent &&
		!(item.kind === "folder" && isWithin(parent, path))
	);
};

/** Folders come from explicit rows and from the directories of file paths. */
export function buildContextTree(
	files: ProjectContextFileSummary[],
	folders: ProjectContextFolder[],
): ContextTreeFolder {
	const root: ContextTreeFolder = {
		path: "",
		name: "",
		color: null,
		folders: [],
		files: [],
	};
	const byPath = new Map<string, ContextTreeFolder>([["", root]]);
	const ensure = (path: string): ContextTreeFolder => {
		const existing = byPath.get(path);
		if (existing) return existing;
		const node: ContextTreeFolder = {
			path,
			name: basename(path),
			color: null,
			folders: [],
			files: [],
		};
		byPath.set(path, node);
		ensure(dirname(path)).folders.push(node);
		return node;
	};
	for (const folder of folders) ensure(folder.path).color = folder.color;
	for (const file of files) ensure(dirname(file.path)).files.push(file);
	const sort = (node: ContextTreeFolder) => {
		node.folders.sort((left, right) => compareLabels(left.name, right.name));
		node.files.sort((left, right) =>
			basename(left.path).localeCompare(basename(right.path)),
		);
		node.folders.forEach(sort);
	};
	sort(root);
	return root;
}

/** The tree with only the files `keep` accepts, and the folders leading to
 *  them. The root always remains. */
export function filterContextTree(
	node: ContextTreeFolder,
	keep: (file: ProjectContextFileSummary) => boolean,
): ContextTreeFolder | null {
	const folders = node.folders.flatMap((child) => {
		const kept = filterContextTree(child, keep);
		return kept ? [kept] : [];
	});
	const files = node.files.filter(keep);
	if (node.path && folders.length === 0 && files.length === 0) return null;
	return { ...node, folders, files };
}

/** Paths of `node`'s descendant folders, `node` itself included unless root. */
export function contextFolderPaths(node: ContextTreeFolder): string[] {
	const paths = node.path ? [node.path] : [];
	for (const child of node.folders) paths.push(...contextFolderPaths(child));
	return paths;
}

export function countContextFolder(node: ContextTreeFolder): {
	files: number;
	folders: number;
} {
	return node.folders.reduce(
		(total, child) => {
			const nested = countContextFolder(child);
			return {
				files: total.files + nested.files,
				folders: total.folders + 1 + nested.folders,
			};
		},
		{ files: node.files.length, folders: 0 },
	);
}

/** `context.md`, else `context-2.md`, … — the first path no file uses. */
export function availableFilePath(
	folder: string,
	stem: string,
	taken: Set<string>,
): string {
	const prefix = folder ? `${folder}/` : "";
	for (let index = 1; ; index += 1) {
		const candidate = `${prefix}${stem}${index === 1 ? "" : `-${index}`}.md`;
		if (!taken.has(candidate)) return candidate;
	}
}
