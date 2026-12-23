"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
	ArrowUpRight,
	ChevronLeft,
	FileText,
	ListChecks,
	Loader2,
	type LucideIcon,
	Sheet,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { getApiErrorMessage } from "@/lib/api/errors";
import { getProjectContextFile } from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectContextFile, ProjectContextFileKind } from "@/types/projects";
import { DocumentView } from "./context-document";
import { DOCUMENT_TONE, documentIcon, documentMeta } from "./context-document-format";
import { TableGrid } from "./context-table";
import { TodoList } from "./context-todo-list";
import { MarkdownPreview } from "./markdown-view";

const KIND_ICONS: Record<ProjectContextFileKind, { icon: LucideIcon; tone: string }> = {
	markdown: { icon: FileText, tone: "text-sky-600 dark:text-sky-400" },
	todo: { icon: ListChecks, tone: "text-emerald-600 dark:text-emerald-400" },
	table: { icon: Sheet, tone: "text-violet-600 dark:text-violet-400" },
	document: { icon: FileText, tone: DOCUMENT_TONE },
};

const noop = () => undefined;

export const contextFileHref = (projectId: string, fileId: string) =>
	`/projects/${projectId}?tab=context&file=${fileId}`;

/** The todo item or table row a `todo:<file>:<item>` or `row:<file>:<row>`
 *  reference points to. */
function referencedId(reference: string | null, kind: "todo" | "row") {
	if (!reference?.startsWith(`${kind}:`)) return null;
	return reference.split(":").slice(2).join(":") || null;
}

type T = ReturnType<typeof useTranslations<"projects">>;
type TDocument = ReturnType<typeof useTranslations<"projects.document">>;

function fileMeta(file: ProjectContextFile, t: T, td: TDocument): string {
	const folder = file.path.includes("/")
		? file.path.slice(0, file.path.lastIndexOf("/"))
		: null;
	const parts = [
		...(folder ? [folder] : []),
		...(file.kind === "document" ? documentMeta(file, td) : [t(`kinds.${file.kind}`)]),
	];
	if (file.kind === "todo") {
		parts.push(
			t("fileViewer.todoProgress", { done: file.todoDoneCount, total: file.todoCount }),
		);
	}
	if (file.kind === "table" && file.table) {
		parts.push(t("fileViewer.rowCount", { count: file.table.rows.length }));
	}
	return parts.join(" / ");
}

/** A project context file, read only, in a side panel: the conversation's
 *  artifact panel or a sheet over the project. Relations open in place, with
 *  a way back. */
export function ContextFileViewer({
	projectId,
	fileId,
	reference = null,
	onClose,
	onBack,
	onOpenInProject,
}: {
	projectId: string;
	fileId: string;
	/** What opened the file, when it was a todo item or a table row: that
	 *  entry is marked. */
	reference?: string | null;
	onClose: () => void;
	/** Back from the first file, to the list it was opened from. */
	onBack?: () => void;
	/** Set on the project page, which selects the file itself; elsewhere the
	 *  button is a link to the project. */
	onOpenInProject?: (fileId: string) => void;
}) {
	const t = useTranslations("projects");
	const td = useTranslations("projects.document");
	const tc = useTranslations("common");
	type Step = { id: string; reference: string | null };
	const [trail, setTrail] = useState<Step[]>([{ id: fileId, reference }]);
	const [shownFor, setShownFor] = useState({ fileId, reference });
	if (shownFor.fileId !== fileId || shownFor.reference !== reference) {
		setShownFor({ fileId, reference });
		setTrail([{ id: fileId, reference }]);
	}
	const step = trail[trail.length - 1];
	const currentId = step.id;
	const [file, setFile] = useState<ProjectContextFile | null>(null);
	const [error, setError] = useState<string | null>(null);
	// The project's live summary: an edit elsewhere reloads the open file.
	const revision = useProjectsStore(
		(state) =>
			state.detailsById[projectId]?.contextFiles.find((entry) => entry.id === currentId)
				?.revision,
	);
	const contextFiles = useProjectsStore(
		(state) => state.detailsById[projectId]?.contextFiles,
	);

	useEffect(() => {
		let cancelled = false;
		void getProjectContextFile(currentId)
			.then((loaded) => {
				if (cancelled) return;
				setFile(loaded);
				setError(null);
			})
			.catch((cause: unknown) => {
				if (cancelled) return;
				setFile(null);
				setError(getApiErrorMessage(cause, t("fileViewer.loadFailed")));
			});
		return () => {
			cancelled = true;
		};
	}, [currentId, revision, t]);

	const shown = file?.id === currentId ? file : null;
	const { icon: Icon, tone } =
		shown?.kind === "document"
			? { icon: documentIcon(shown.mediaType), tone: DOCUMENT_TONE }
			: KIND_ICONS[shown?.kind ?? "markdown"];
	const name = shown ? (shown.path.split("/").at(-1) ?? shown.path) : "";

	const open = (id: string, next: string | null) => {
		setTrail((current) =>
			id === current[current.length - 1].id
				? [...current.slice(0, -1), { id, reference: next }]
				: [...current, { id, reference: next }],
		);
	};

	const actionClass =
		"flex h-8 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 text-[12px] font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors hover:border-border-hover dark:border-white/10 dark:bg-white/[0.04]";

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="flex items-center gap-2.5 border-b border-hairline py-3 pr-3 pl-3">
				{trail.length > 1 || onBack ? (
					<button
						type="button"
						aria-label={tc("back")}
						onClick={() => {
							if (trail.length > 1) setTrail((current) => current.slice(0, -1));
							else onBack?.();
						}}
						className="flex size-[30px] flex-none cursor-pointer items-center justify-center rounded-lg bg-hover text-ink"
					>
						<ChevronLeft className="size-3.5" />
					</button>
				) : (
					<span className="w-1" />
				)}
				<Icon className={cn("size-4 flex-none", tone)} />
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<h2 className="truncate text-[14.5px] font-bold" title={shown?.path}>
						{shown ? name : t("fileViewer.contextFile")}
					</h2>
					<p className="truncate font-mono text-[11px] text-label">
						{shown
							? fileMeta(shown, t, td)
							: error
								? t("fileViewer.unavailable")
								: t("fileViewer.loading")}
					</p>
				</div>
				{onOpenInProject ? (
					<button
						type="button"
						onClick={() => {
							onOpenInProject(currentId);
						}}
						className={actionClass}
					>
						<ArrowUpRight className="size-3.5" />
						{t("fileViewer.openInProject")}
					</button>
				) : (
					<Link href={contextFileHref(projectId, currentId)} className={actionClass}>
						<ArrowUpRight className="size-3.5" />
						{t("fileViewer.openInProject")}
					</Link>
				)}
				<button
					type="button"
					aria-label={tc("close")}
					onClick={onClose}
					className="flex size-8 flex-none cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover"
				>
					<X className="size-3.5" />
				</button>
			</header>
			<div className="flex min-h-0 flex-1 flex-col overflow-auto">
				{!shown ? (
					<div className="flex flex-1 items-center justify-center p-6 text-center text-[12.5px] text-meta">
						{error ?? <Loader2 className="size-4 animate-spin" />}
					</div>
				) : shown.kind === "todo" ? (
					<div className="px-4 py-3">
						<TodoList
							items={shown.todoItems.map((item) => ({
								id: item.id,
								text: item.text,
								status: item.status,
								comment: item.comment,
								completedAt: item.completedAt,
							}))}
							canManage={false}
							highlightedId={referencedId(step.reference, "todo")}
							onAdd={noop}
							onStatusChange={noop}
							onCommentChange={noop}
							onMove={noop}
							onEdit={noop}
							onDelete={noop}
							projectId={projectId}
							contextFiles={contextFiles}
							onOpenFile={(id) => {
								open(id, null);
							}}
						/>
					</div>
				) : shown.kind === "table" ? (
					<div className="flex min-h-0 flex-1 flex-col p-3">
						<TableGrid
							key={shown.id}
							table={shown.table ?? { columns: [], rows: [] }}
							canManage={false}
							onOperations={noop}
							projectId={projectId}
							fileId={shown.id}
							relationTargets={shown.relationTargets}
							onOpenFile={open}
							highlightedRowId={referencedId(step.reference, "row")}
						/>
					</div>
				) : shown.kind === "document" ? (
					<DocumentView file={shown} />
				) : (
					<MarkdownPreview
						content={shown.content}
						emptyLabel={t("fileViewer.empty")}
						className="rounded-none border-0 bg-transparent px-5 py-4"
					/>
				)}
			</div>
		</div>
	);
}
