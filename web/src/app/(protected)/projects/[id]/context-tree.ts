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
	/** Rank among its siblings once arranged by hand; explicit rows only. */
	position: number | null;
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

/** Where a dragged item lands: a folder, and next to which sibling of its
 *  kind. Without an anchor the folder's order is left as it is. */
export interface ContextDrop {
	/** "" is the root. */
	parent: string;
	anchor?: { path: string; after: boolean };
}

export const sameDrop = (left: ContextDrop | null, right: ContextDrop | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.parent === right.parent &&
		left.anchor?.path === right.anchor?.path &&
		left.anchor?.after === right.anchor?.after);

/** Next to itself, or a folder anywhere inside itself, is refused; so is a
 *  plain drop into the folder it is already in. */
export const canDropAt = (item: ContextDragItem, drop: ContextDrop) => {
	if (!drop.anchor) return canDropInto(item, drop.parent);
	const path = dragItemPath(item);
	return (
		drop.anchor.path !== path &&
		!(item.kind === "folder" && isWithin(drop.parent, path))
	);
};

/** Ranked first, by rank; unranked ones follow. */
const compareRanks = (
	left: number | null | undefined,
	right: number | null | undefined,
) => {
	if (left == null) return right == null ? 0 : 1;
	return right == null ? -1 : left - right;
};

export function findContextFolder(
	root: ContextTreeFolder,
	path: string,
): ContextTreeFolder | null {
	if (root.path === path) return root;
	for (const child of root.folders) {
		if (isWithin(path, child.path)) return findContextFolder(child, path);
	}
	return null;
}

/** Folders come from explicit rows and from the directories of file paths. */
export function buildContextTree(
	files: ProjectContextFileSummary[],
	folders: ProjectContextFolder[],
): ContextTreeFolder {
	const root: ContextTreeFolder = {
		path: "",
		name: "",
		color: null,
		position: null,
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
			position: null,
			folders: [],
			files: [],
		};
		byPath.set(path, node);
		ensure(dirname(path)).folders.push(node);
		return node;
	};
	for (const folder of folders) {
		const node = ensure(folder.path);
		node.color = folder.color;
		node.position = folder.position ?? null;
	}
	for (const file of files) ensure(dirname(file.path)).files.push(file);
	const sort = (node: ContextTreeFolder) => {
		node.folders.sort(
			(left, right) =>
				compareRanks(left.position, right.position) ||
				compareLabels(left.name, right.name),
		);
		node.files.sort(
			(left, right) =>
				compareRanks(left.position, right.position) ||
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

/** Where an uploaded file lands in `folder`: its own name, made a valid path
 *  segment, else `name-2.pdf`, …. A converted document's text copy
 *  (`report.pdf.md`) takes a path too. */
export function availableUploadPath(
	folder: string,
	fileName: string,
	taken: Set<string>,
): string {
	const name =
		fileName
			.replace(/[\\/\u0000-\u001f\u007f]/g, "_")
			.trim()
			.replace(/^\.+$/, "_") || "file";
	const dot = name.lastIndexOf(".");
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const suffix = dot > 0 ? name.slice(dot) : "";
	// The server stores an uploaded `.markdown` file as `.md`.
	const extension = suffix.toLowerCase() === ".markdown" ? ".md" : suffix;
	const prefix = folder ? `${folder}/` : "";
	for (let index = 1; ; index += 1) {
		const candidate = `${prefix}${stem}${index === 1 ? "" : `-${index}`}${extension}`;
		if (!taken.has(candidate) && !taken.has(`${candidate}.md`)) return candidate;
	}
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
