"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
	ArrowUpRight,
	Files,
	Loader2,
	type LucideIcon,
	ScrollText,
	Search,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes-warning";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectDetail } from "@/types/projects";
import { ContextTreeView } from "./context-panel";
import { buildContextTree, filterContextTree } from "./context-tree";
import { SystemPromptPanel } from "./project-tabs";

export type ProjectPanelView = "context" | "instructions";

const VIEWS: Record<
	ProjectPanelView,
	{ icon: LucideIcon; tab: string }
> = {
	context: { icon: Files, tab: "context" },
	instructions: { icon: ScrollText, tab: "prompt" },
};

const noop = () => undefined;

function useProjectDetail(projectId: string) {
	const detail = useProjectsStore((state) => state.detailsById[projectId]);
	const fetchDetail = useProjectsStore((state) => state.fetchProjectDetail);
	const t = useTranslations("projects.sidePanel");
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let cancelled = false;
		fetchDetail(projectId)
			.then(() => {
				if (!cancelled) setError(null);
			})
			.catch((cause: unknown) => {
				if (!cancelled) {
					setError(getApiErrorMessage(cause, t("loadFailed")));
				}
			});
		return () => {
			cancelled = true;
		};
	}, [fetchDetail, projectId, t]);
	return { detail, error };
}

function ContextBrowser({
	detail,
	onOpenFile,
}: {
	detail: ProjectDetail;
	onOpenFile: (fileId: string) => void;
}) {
	const t = useTranslations("projects.sidePanel");
	const [query, setQuery] = useState("");
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
	const needle = query.trim().toLocaleLowerCase();
	const root = useMemo(() => {
		const tree = buildContextTree(detail.contextFiles, detail.contextFolders);
		return needle
			? filterContextTree(tree, (file) =>
					file.path.toLocaleLowerCase().includes(needle),
				)
			: tree;
	}, [detail.contextFiles, detail.contextFolders, needle]);
	const empty = !root || root.folders.length + root.files.length === 0;

	if (detail.contextFiles.length === 0 && detail.contextFolders.length === 0) {
		return (
			<p className="p-6 text-center text-[12.5px] text-meta">
				{t("noFiles")}
			</p>
		);
	}
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="border-b border-hairline p-2">
				<label className="flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-2.5 focus-within:ring-2 focus-within:ring-brand/30 dark:border-white/10 dark:bg-white/[0.04]">
					<Search className="size-3.5 shrink-0 text-meta" />
					<input
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						placeholder={t("searchPlaceholder")}
						aria-label={t("searchLabel")}
						className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-meta"
					/>
				</label>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{empty ? (
					<p className="p-4 text-center text-[12.5px] text-meta">
						{t("noMatch")}
					</p>
				) : (
					<ContextTreeView
						root={root}
						selectedId={null}
						collapsed={needle ? new Set() : collapsed}
						query={needle}
						canManage={false}
						onToggle={(folder) => {
							setCollapsed((current) => {
								const next = new Set(current);
								if (!next.delete(folder.path)) next.add(folder.path);
								return next;
							});
						}}
						onSelect={onOpenFile}
						onNewFile={noop}
						onNewFolder={noop}
						onMoveFolder={noop}
						onDeleteFolder={noop}
						onColorFolder={noop}
					/>
				)}
			</div>
		</div>
	);
}

/** A project's context or instructions in the conversation's side panel. */
export function ProjectSidePanel({
	projectId,
	view,
	onOpenFile,
	onClose,
}: {
	projectId: string;
	view: ProjectPanelView;
	onOpenFile: (fileId: string) => void;
	onClose: () => void;
}) {
	const { detail, error } = useProjectDetail(projectId);
	const t = useTranslations("projects.sidePanel");
	const tc = useTranslations("common");
	const confirm = useConfirmDialog();
	const [dirty, setDirty] = useState(false);
	useUnsavedChangesWarning(view === "instructions" && dirty);
	const { icon: Icon, tab } = VIEWS[view];
	const title = view === "context" ? t("contextTitle") : t("instructionsTitle");
	const files = detail?.contextFiles.length ?? 0;
	const meta = !detail
		? error
			? t("unavailable")
			: t("loading")
		: view === "context"
			? t("contextMeta", { name: detail.name, count: files })
			: detail.name;

	const close = async () => {
		if (view === "instructions" && dirty) {
			const discard = await confirm({
				title: t("discardConfirm.title"),
				description: t("discardConfirm.description"),
				confirmLabel: t("discardConfirm.confirm"),
				destructive: true,
			});
			if (!discard) return;
		}
		onClose();
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="flex items-center gap-2.5 border-b border-hairline py-3 pr-3 pl-3">
				<span className="w-1" />
				<Icon className="size-4 flex-none text-brand dark:text-panel-terminal" />
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<h2 className="truncate text-[14.5px] font-bold">{title}</h2>
					<p className="truncate font-mono text-[11px] text-label">{meta}</p>
				</div>
				<Link
					href={`/projects/${projectId}?tab=${tab}`}
					className="flex h-8 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 text-[12px] font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors hover:border-border-hover dark:border-white/10 dark:bg-white/[0.04]"
				>
					<ArrowUpRight className="size-3.5" />
					{t("openInProject")}
				</Link>
				<button
					type="button"
					aria-label={tc("close")}
					onClick={() => {
						void close();
					}}
					className="flex size-8 flex-none cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover"
				>
					<X className="size-3.5" />
				</button>
			</header>
			{!detail ? (
				<div className="flex flex-1 items-center justify-center p-6 text-center text-[12.5px] text-meta">
					{error ?? <Loader2 className="size-4 animate-spin" />}
				</div>
			) : view === "context" ? (
				<ContextBrowser detail={detail} onOpenFile={onOpenFile} />
			) : (
				<SystemPromptPanel detail={detail} onDirtyChange={setDirty} compact />
			)}
		</div>
	);
}
