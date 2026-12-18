"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileText, Layers, Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
	MarkdownPreview,
	ModeToggle,
	type ViewMode,
} from "@/app/(protected)/projects/[id]/markdown-view";
import {
	editorFieldClass,
	PanelActions,
} from "@/app/(protected)/projects/[id]/panel-actions";
import { Kbd } from "@/app/(protected)/settings/settings-ui";
import { ClaudeLogo } from "@/components/claude-logo";
import { OpenAILogo } from "@/components/openai-logo";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getApiErrorMessage } from "@/lib/api/errors";
import { readCodebaseFile, writeCodebaseFile } from "@/lib/api/resources/codebases";
import { cn } from "@/lib/utils";
import type { CodebaseFileContent } from "@/types/codebases";
import {
	agentFileCount,
	type AgentFileEntry,
	type AgentFileSection,
	isPresent,
	matchAgentFiles,
} from "./agent-files";
import { type AgentFilePick, AgentFilesStore } from "./agent-files-store";

const SECTIONS: { key: AgentFileSection; title: string; logo: React.ReactNode }[] = [
	{ key: "claude", title: "Claude Code", logo: <ClaudeLogo className="size-4" /> },
	{ key: "openai", title: "Codex / ChatGPT", logo: <OpenAILogo className="size-4" /> },
	{ key: "common", title: "", logo: <Layers className="size-4 text-meta" /> },
];

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function AgentFilesPanel({
	codebaseId,
	threadId,
	files,
	running,
	canWrite,
	layout,
	refreshKey,
	initialPath = null,
	onSelectedChange,
	onChanged,
	className,
}: {
	codebaseId: string;
	threadId?: string | null;
	files: readonly string[];
	running: boolean;
	/** The viewer may save files in this working copy. */
	canWrite: boolean;
	layout: "split" | "stacked";
	refreshKey?: string | number;
	/** The file open on mount, e.g. restored after a reload. */
	initialPath?: string | null;
	onSelectedChange?: (path: string | null) => void;
	/** A file was created or saved: the file list is out of date. */
	onChanged: () => void;
	className?: string;
}) {
	const t = useTranslations("code.agentFiles");
	const confirm = useConfirmDialog();
	const entries = useMemo(() => matchAgentFiles(files), [files]);
	const presentEntries = entries.filter(isPresent);
	const [selected, setSelected] = useState<{ path: string; mode: ViewMode } | null>(
		initialPath ? { path: initialPath, mode: "preview" } : null,
	);
	const [storeOpen, setStoreOpen] = useState(false);
	const dirtyRef = useRef(false);

	const select = async (path: string | null, mode: ViewMode = "preview") => {
		if (path === selected?.path) return;
		if (
			dirtyRef.current &&
			!(await confirm({
				title: t("discardConfirm.title"),
				description: t("discardConfirm.description"),
				confirmLabel: t("discardConfirm.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		dirtyRef.current = false;
		setSelected(path ? { path, mode } : null);
		onSelectedChange?.(path);
	};

	const deploy = async (picks: AgentFilePick[]): Promise<boolean> => {
		const targets = picks.map((pick) => ({
			...pick,
			path: pick.path.trim().replace(/^\.?\/+/, ""),
		}));
		if (targets.some((target) => !target.path.toLowerCase().endsWith(".md"))) {
			toast.error(t("markdownOnly"));
			return false;
		}
		const created: string[] = [];
		try {
			for (const target of targets) {
				if (files.includes(target.path)) continue;
				const file = await writeCodebaseFile(codebaseId, {
					path: target.path,
					content: target.spec.template(target.path),
					threadId,
				});
				created.push(file.path);
			}
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deployFailed")));
			return false;
		} finally {
			if (created.length > 0) onChanged();
		}
		if (created.length > 0) toast.success(t("deployed", { count: created.length }));
		if (created.length === 1) {
			dirtyRef.current = false;
			setSelected({ path: created[0], mode: "edit" });
			onSelectedChange?.(created[0]);
		}
		return true;
	};

	const openStore = () => {
		setStoreOpen(true);
	};

	const list =
		presentEntries.length === 0 ? (
			<div
				className={cn(
					"flex min-h-0 flex-col items-center justify-center px-6 py-10 text-center",
					layout === "split" ? "w-80 shrink-0 border-r border-hairline" : "flex-1",
				)}
			>
				<FileText className="size-5 text-meta" />
				<h3 className="mt-3 text-[14px] font-semibold text-foreground">{t("emptyTitle")}</h3>
				<p className="mt-1.5 max-w-72 text-[12.5px] leading-5 text-meta">{t("emptyHint")}</p>
				{canWrite && (
					<button
						type="button"
						onClick={openStore}
						className="mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-foreground px-3 text-[12.5px] font-medium text-background transition-colors hover:bg-foreground/90"
					>
						<Plus className="size-3.5" />
						{t("addFiles")}
					</button>
				)}
			</div>
		) : (
			<div
				className={cn(
					"min-h-0 overflow-y-auto px-1.5 pb-4",
					layout === "split" ? "w-80 shrink-0 border-r border-hairline" : "flex-1",
				)}
			>
				<div className="flex h-10 items-center gap-2 pr-1 pl-2">
					<span className="min-w-0 flex-1 truncate text-[12px] text-meta">
						{t("present", { count: agentFileCount(entries) })}
					</span>
					{canWrite && (
						<button
							type="button"
							aria-label={t("addFiles")}
							title={t("addFiles")}
							onClick={openStore}
							className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground"
						>
							<Plus className="size-4" />
						</button>
					)}
				</div>
				{SECTIONS.map((section) => {
					const sectionEntries = presentEntries.filter(
						(entry) => entry.spec.section === section.key,
					);
					if (sectionEntries.length === 0) return null;
					return (
						<section key={section.key} className="pt-2">
							<header className="flex h-8 items-center gap-2 px-2">
								{section.logo}
								<h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">
									{section.title || t("common")}
								</h3>
								<span className="shrink-0 text-[11.5px] text-meta">
									{t("present", { count: agentFileCount(sectionEntries) })}
								</span>
							</header>
							<ul>
								{sectionEntries.map((entry) => (
									<EntryRows
										key={entry.spec.id}
										entry={entry}
										files={files}
										selectedPath={selected?.path ?? null}
										onSelect={(path) => {
											void select(path);
										}}
									/>
								))}
							</ul>
						</section>
					);
				})}
			</div>
		);

	const store = (
		<AgentFilesStore
			open={storeOpen}
			onOpenChange={setStoreOpen}
			files={files}
			entries={entries}
			disabledReason={running ? t("waitForAgent") : undefined}
			onDeploy={deploy}
		/>
	);

	const editor = selected && (
		<AgentFileEditor
			key={selected.path}
			codebaseId={codebaseId}
			threadId={threadId}
			path={selected.path}
			initialMode={selected.mode}
			canWrite={canWrite}
			running={running}
			refreshKey={refreshKey}
			onDirtyChange={(dirty) => {
				dirtyRef.current = dirty;
			}}
			onSaved={onChanged}
			onBack={
				layout === "stacked"
					? () => {
							void select(null);
						}
					: undefined
			}
		/>
	);

	if (layout === "stacked") {
		return (
			<div className={cn("flex min-h-0 flex-1 flex-col", className)}>
				{editor ?? list}
				{store}
			</div>
		);
	}
	return (
		<div className={cn("flex min-h-0 flex-1", className)}>
			{list}
			{editor ?? (
				<div className="flex flex-1 items-center justify-center px-6">
					<p className="max-w-80 text-center text-[12.5px] leading-5 text-meta">{t("pick")}</p>
				</div>
			)}
			{store}
		</div>
	);
}

function EntryRows({
	entry,
	files,
	selectedPath,
	onSelect,
}: {
	entry: AgentFileEntry;
	files: readonly string[];
	selectedPath: string | null;
	onSelect: (path: string) => void;
}) {
	const t = useTranslations("code.agentFiles");
	const { spec } = entry;
	const ownPath = spec.fixed && entry.exists ? spec.newPath(files) : null;

	return (
		<li>
			<Tooltip delayDuration={300}>
				<TooltipTrigger asChild>
					{/* aria-disabled, not disabled: a disabled button gets no hover,
					    and the tooltip must show for a family of files too. */}
					<button
						type="button"
						aria-disabled={ownPath === null}
						onClick={() => {
							if (ownPath) onSelect(ownPath);
						}}
						className={cn(
							"flex h-8 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-left transition-colors hover:bg-hover",
							ownPath && selectedPath === ownPath && "bg-hover",
						)}
					>
						<FileText className="size-3.5 shrink-0 text-subtle" />
						<span
							className={cn(
								"truncate font-mono text-[12.5px]",
								ownPath ? "text-foreground" : "text-meta",
							)}
						>
							{spec.label}
						</span>
					</button>
				</TooltipTrigger>
				<TooltipContent
					side="top"
					align="start"
					alignOffset={6}
					sideOffset={4}
					className="max-w-64 px-2.5 py-1.5"
				>
					<span className="block font-mono text-[11.5px] opacity-70">{spec.label}</span>
					<span className="block">{t(`items.${spec.id}`)}</span>
				</TooltipContent>
			</Tooltip>
			{entry.files.length > 0 && (
				<ul className="pb-0.5">
					{entry.files.map((path) => (
						<li key={path}>
							<button
								type="button"
								onClick={() => {
									onSelect(path);
								}}
								title={path}
								className={cn(
									"flex h-7 w-full cursor-pointer items-center rounded-[6px] pr-2 pl-[30px] text-left font-mono text-[12px] text-subtle transition-colors hover:bg-hover hover:text-foreground",
									selectedPath === path && "bg-hover text-foreground",
								)}
							>
								<span className="truncate">{path}</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</li>
	);
}

function AgentFileEditor({
	codebaseId,
	threadId,
	path,
	initialMode,
	canWrite,
	running,
	refreshKey,
	onDirtyChange,
	onSaved,
	onBack,
}: {
	codebaseId: string;
	threadId?: string | null;
	path: string;
	initialMode: ViewMode;
	canWrite: boolean;
	running: boolean;
	refreshKey?: string | number;
	onDirtyChange: (dirty: boolean) => void;
	onSaved: () => void;
	onBack?: () => void;
}) {
	const t = useTranslations("code.agentFiles");
	const [file, setFile] = useState<CodebaseFileContent>();
	const [error, setError] = useState<string>();
	const [draft, setDraft] = useState("");
	const [mode, setMode] = useState<ViewMode>(initialMode);
	const [saving, setSaving] = useState(false);
	const dirty = file !== undefined && draft !== (file.content ?? "");
	const dirtyRef = useRef(dirty);
	dirtyRef.current = dirty;
	const editable = canWrite && file !== undefined && !file.binary && !file.truncated;

	useEffect(() => {
		onDirtyChange(dirty);
	}, [dirty, onDirtyChange]);

	useEffect(() => {
		let cancelled = false;
		readCodebaseFile(codebaseId, path, threadId)
			.then((next) => {
				// An agent may rewrite the file during a run: follow it, unless
				// the user is in the middle of an edit.
				if (cancelled || dirtyRef.current) return;
				setFile(next);
				setDraft(next.content ?? "");
				setError(undefined);
			})
			.catch((cause: unknown) => {
				if (!cancelled) setError(getApiErrorMessage(cause, t("readFailed")));
			});
		return () => {
			cancelled = true;
		};
	}, [codebaseId, threadId, path, refreshKey, t]);

	const save = async () => {
		if (!file || !dirty || saving || running || !editable) return;
		setSaving(true);
		try {
			const saved = await writeCodebaseFile(codebaseId, {
				path,
				content: draft,
				threadId,
				expectedRevision: file.revision,
			});
			setFile(saved);
			setDraft(saved.content ?? "");
			toast.success(t("saved"));
			onSaved();
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	const frontmatter = FRONTMATTER.exec(draft);
	const body = frontmatter ? draft.slice(frontmatter[0].length) : draft;

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col">
			<div className="flex h-11 shrink-0 items-center gap-2 border-b border-hairline px-2.5">
				{onBack && (
					<button
						type="button"
						aria-label={t("back")}
						onClick={onBack}
						className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-foreground"
					>
						<ArrowLeft className="size-3.5" />
					</button>
				)}
				<span
					className={cn(
						"min-w-0 flex-1 truncate font-mono text-[12px] text-subtle",
						!onBack && "pl-1",
					)}
					title={path}
				>
					{path}
				</span>
				<ModeToggle value={mode} canManage={editable} onChange={setMode} />
			</div>
			{error && !file ? (
				<p className="px-6 py-10 text-center text-[12.5px] text-meta">{error}</p>
			) : !file ? (
				<div className="flex h-24 items-center justify-center">
					<Loader2 className="size-4 animate-spin text-meta" />
				</div>
			) : file.binary ? (
				<p className="px-6 py-10 text-center text-[12.5px] text-meta">{t("binary")}</p>
			) : (
				<>
					{file.truncated && (
						<p className="border-b border-hairline bg-muted/40 px-3 py-1.5 text-[11.5px] text-meta">
							{t("truncated")}
						</p>
					)}
					{mode === "preview" ? (
						<div className="min-h-0 flex-1 overflow-y-auto">
							{frontmatter && (
								<pre className="mx-5 mt-4 overflow-x-auto rounded-[8px] border border-hairline bg-muted/40 px-3 py-2 font-mono text-[11.5px] leading-5 text-subtle">
									{frontmatter[1]}
								</pre>
							)}
							<MarkdownPreview
								content={body}
								emptyLabel={t("empty")}
								className="overflow-visible rounded-none border-0 bg-transparent px-5 py-4"
							/>
						</div>
					) : (
						<textarea
							value={draft}
							readOnly={!editable}
							autoFocus={initialMode === "edit"}
							spellCheck={false}
							onChange={(event) => {
								setDraft(event.target.value);
							}}
							onKeyDown={(event) => {
								if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
									event.preventDefault();
									void save();
								}
							}}
							aria-label={path}
							className={cn(editorFieldClass, "min-h-0 flex-1 px-5 py-4")}
						/>
					)}
					{canWrite && (
						<PanelActions
							dirty={dirty}
							saving={saving}
							disabled={running || !editable}
							hint={
								running ? (
									t("waitForAgent")
								) : (
									<span className="max-sm:hidden">
										{t.rich("saveHint", { key: (chunks) => <Kbd>{chunks}</Kbd> })}
									</span>
								)
							}
							onDiscard={() => {
								setDraft(file.content ?? "");
							}}
							onSave={() => {
								void save();
							}}
						/>
					)}
				</>
			)}
		</div>
	);
}
