"use client";

import Link from "next/link";
import { FileText, ListChecks, Paperclip, Sheet } from "lucide-react";
import { useTranslations } from "next-intl";
import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	type ComponentProps,
	type ReactNode,
} from "react";
import { defaultRemarkPlugins, type ExtraProps, type Streamdown } from "streamdown";

import { useContextFilePanel } from "@/components/artifacts/workspace";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectContextFileKind } from "@/types/projects";

/** Where the runtime copies the project context in the sandbox
 *  (`PROJECT_CONTEXT_ROOT` in `app/projects/runtime.py`). */
const SANDBOX_ROOT = "/tmp/harnesst-project-context/";

export type ContextFileRef = {
	id: string;
	path: string;
	kind: ProjectContextFileKind;
};

/** A mention of a context file, as it should read (no sandbox prefix). */
type ContextFileMention = { file: ContextFileRef; label: string };

type ContextFileLinks = {
	projectId: string;
	files: ContextFileRef[];
	/** Changes with the linkable files. */
	filesKey: string;
	remarkPlugins: ComponentProps<typeof Streamdown>["remarkPlugins"];
	/** Opens a linked file in place of the conversation's artifact panel. */
	open?: (fileId: string) => void;
};

type MdNode = {
	type: string;
	value?: string;
	url?: string;
	title?: string | null;
	children?: MdNode[];
};

const UNLINKED = new Set(["code", "html", "definition", "linkReference"]);

const escapeRegExp = (value: string) =>
	value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const contextFileHref = (projectId: string, file: ContextFileRef) =>
	`/projects/${projectId}?tab=context&file=${file.id}`;

const withoutSandboxRoot = (mention: string) =>
	mention.startsWith(SANDBOX_ROOT) ? mention.slice(SANDBOX_ROOT.length) : mention;

/** Finds mentions of context files in plain text: a full path, a sandbox
 *  path, or a file name no other file shares. */
function contextFileMatcher(files: ContextFileRef[]) {
	const byName = new Map<string, ContextFileRef | null>();
	for (const file of files) {
		const name = file.path.split("/").at(-1) ?? file.path;
		byName.set(name, byName.has(name) ? null : file);
	}
	const byPath = new Map(files.map((file) => [file.path, file]));
	const resolve = (mention: string) => {
		const path = withoutSandboxRoot(mention);
		return byPath.get(path) ?? byName.get(path) ?? undefined;
	};
	const alternatives = [
		...byPath.keys(),
		...[...byName].flatMap(([name, file]) => (file ? [name] : [])),
	]
		.sort((left, right) => right.length - left.length)
		.map(escapeRegExp)
		.join("|");
	// With no alternative the pattern would match the empty string everywhere.
	const mentions = alternatives
		? new RegExp(
				`(?<![\\w./-])(?:${escapeRegExp(SANDBOX_ROOT)})?(?:${alternatives})(?![\\w/-]|\\.\\w)`,
				"g",
			)
		: null;
	const split = (value: string): (string | ContextFileMention)[] => {
		if (!mentions) return [value];
		const parts: (string | ContextFileMention)[] = [];
		let last = 0;
		for (const match of value.matchAll(mentions)) {
			const file = resolve(match[0]);
			if (!file) continue;
			if (match.index > last) parts.push(value.slice(last, match.index));
			parts.push({ file, label: withoutSandboxRoot(match[0]) });
			last = match.index + match[0].length;
		}
		if (last === 0) return [value];
		if (last < value.length) parts.push(value.slice(last));
		return parts;
	};
	return { resolve, split };
}

/** Turns mentions of the project's context files into links to the file in
 *  the project. */
function remarkContextFileLinks({
	projectId,
	files,
}: {
	projectId: string;
	files: ContextFileRef[];
}) {
	const { resolve, split } = contextFileMatcher(files);
	const link = (file: ContextFileRef, label: string): MdNode => ({
		type: "link",
		url: contextFileHref(projectId, file),
		title: file.path,
		children: [{ type: "text", value: label }],
	});
	const visit = (node: MdNode) => {
		if (!node.children) return;
		node.children = node.children.flatMap((child): MdNode | MdNode[] => {
			if (child.type === "text" && child.value)
				return split(child.value).map((part) =>
					typeof part === "string"
						? { type: "text", value: part }
						: link(part.file, part.label),
				);
			if (child.type === "inlineCode" && child.value) {
				const mention = child.value.trim();
				const file = resolve(mention);
				return file ? link(file, withoutSandboxRoot(mention)) : child;
			}
			if (child.type === "link" && child.url) {
				let target = child.url;
				try {
					target = decodeURI(target);
				} catch {
					// A malformed escape is kept as written.
				}
				const file = resolve(target.replace(/^\.\//, ""));
				if (file) child.url = contextFileHref(projectId, file);
				return child;
			}
			if (!UNLINKED.has(child.type)) visit(child);
			return child;
		});
	};
	return (tree: MdNode) => {
		visit(tree);
	};
}

const ContextFileLinksContext = createContext<ContextFileLinks | null>(null);

/** Links the conversation's mentions of its project's context files. A project
 *  the viewer cannot see links nothing. */
export function ContextFileLinksProvider({
	projectId,
	children,
}: {
	projectId: string | null;
	children: ReactNode;
}) {
	const refreshProjectDetail = useProjectsStore(
		(state) => state.refreshProjectDetail,
	);
	const mountProjectDetail = useProjectsStore(
		(state) => state.mountProjectDetail,
	);
	const unmountProjectDetail = useProjectsStore(
		(state) => state.unmountProjectDetail,
	);
	// A string, so unrelated project updates never re-render the transcript.
	const filesKey = useProjectsStore((state) => {
		const detail = projectId ? state.detailsById[projectId] : undefined;
		return detail
			? JSON.stringify(
					detail.contextFiles.map(({ id, path, kind }) => [id, path, kind]),
				)
			: null;
	});

	useEffect(() => {
		if (!projectId) return;
		// Mounted, the detail follows project events: files the agent creates
		// during the run become links as soon as they exist.
		mountProjectDetail(projectId);
		void refreshProjectDetail(projectId).catch(() => {});
		return () => {
			unmountProjectDetail(projectId);
		};
	}, [mountProjectDetail, projectId, refreshProjectDetail, unmountProjectDetail]);

	const value = useContextFileLinks(projectId, filesKey);

	return (
		<ContextFileLinksContext.Provider value={value}>
			{children}
		</ContextFileLinksContext.Provider>
	);
}

/** Links mentions of the given files in the Markdown below it, opening them
 *  with `onOpenFile`. For a page that already holds the project's files. */
export function ContextFileLinksScope({
	projectId,
	files,
	onOpenFile,
	children,
}: {
	projectId: string;
	files: ContextFileRef[];
	onOpenFile?: (fileId: string) => void;
	children: ReactNode;
}) {
	const filesKey = JSON.stringify(files.map(({ id, path, kind }) => [id, path, kind]));
	const value = useContextFileLinks(projectId, filesKey, onOpenFile);
	return (
		<ContextFileLinksContext.Provider value={value}>
			{children}
		</ContextFileLinksContext.Provider>
	);
}

function useContextFileLinks(
	projectId: string | null,
	filesKey: string | null,
	open?: (fileId: string) => void,
) {
	return useMemo<ContextFileLinks | null>(() => {
		if (!projectId || !filesKey) return null;
		const files = (
			JSON.parse(filesKey) as [string, string, ProjectContextFileKind][]
		).map(([id, path, kind]) => ({ id, path, kind }));
		return {
			projectId,
			files,
			filesKey,
			remarkPlugins: files.length
				? [
						...Object.values(defaultRemarkPlugins),
						[remarkContextFileLinks, { projectId, files }],
					]
				: undefined,
			open,
		};
	}, [filesKey, open, projectId]);
}

/** The plugins, and a key that changes with them: Streamdown's memo ignores
 *  `remarkPlugins`, so a rendered message only picks new ones up remounted. */
export function useContextFileRemarkPlugins() {
	const links = useContext(ContextFileLinksContext);
	return { remarkPlugins: links?.remarkPlugins, key: links?.filesKey };
}

export const isInternalHref = (href: string | undefined): href is string =>
	href !== undefined && href.startsWith("/") && !href.startsWith("//");

function linkedFile(href: string, links: ContextFileLinks | null) {
	if (!links) return undefined;
	const url = new URL(href, "http://internal");
	if (url.pathname !== `/projects/${links.projectId}`) return undefined;
	const id = url.searchParams.get("file");
	return links.files.find((file) => file.id === id);
}

function ContextFileIcon({
	kind,
	className,
}: {
	kind: ProjectContextFileKind;
	className?: string;
}) {
	const Icon =
		kind === "todo"
			? ListChecks
			: kind === "table"
				? Sheet
				: kind === "document"
					? Paperclip
					: FileText;
	return (
		<Icon
			aria-hidden
			className={cn(
				kind === "todo"
					? "text-emerald-600"
					: kind === "table"
						? "text-sky-600"
						: "text-brand dark:text-panel-terminal",
				className,
			)}
		/>
	);
}

/** A link inside the app: same tab, no external-link confirmation. A context
 *  file reads as a file chip, its folder dimmed. */
export function InternalMessageLink({
	children,
	className,
	href,
}: ComponentProps<"a"> & ExtraProps & { href: string }) {
	const t = useTranslations("aiElements.contextFileLinks");
	const links = useContext(ContextFileLinksContext);
	const openContextFile = useContextFilePanel();
	const file = linkedFile(href, links);
	const open =
		links?.open ??
		(links && openContextFile
			? (fileId: string) => {
					openContextFile(links.projectId, fileId);
				}
			: undefined);
	if (!file)
		return (
			<Link
				href={href}
				data-streamdown="link"
				className={cn("wrap-anywhere font-medium text-brand underline", className)}
			>
				{children}
			</Link>
		);
	const label = typeof children === "string" ? children : null;
	const folderEnd = label ? label.lastIndexOf("/") + 1 : 0;
	return (
		<Link
			href={href}
			title={t("open", { path: file.path })}
			onClick={(event) => {
				// Cmd, Ctrl, Shift or a middle click still open the project.
				if (
					!open ||
					event.button !== 0 ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				)
					return;
				event.preventDefault();
				open(file.id);
			}}
			aria-label={label ?? undefined}
			data-streamdown="link"
			className="inline-block max-w-full rounded-md border border-brand/25 bg-brand-tint px-1.5 py-px align-baseline text-[13.5px] leading-[1.45] font-medium wrap-anywhere text-foreground no-underline transition-colors hover:border-brand/50 hover:bg-brand-chip"
		>
			<ContextFileIcon
				kind={file.kind}
				className="mr-1 inline size-3.5 -translate-y-px align-middle"
			/>
			{label && folderEnd > 0 ? (
				<>
					<span className="font-normal text-label">
						{label.slice(0, folderEnd)}
					</span>
					{label.slice(folderEnd)}
				</>
			) : (
				children
			)}
		</Link>
	);
}
