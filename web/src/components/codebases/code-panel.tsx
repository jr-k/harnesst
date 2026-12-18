"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	BookMarked,
	FileDiff,
	FolderTree,
	GitBranch,
	History,
	Loader2,
	MonitorPlay,
	RotateCcw,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	getCodebaseChanges,
	listCodebaseFiles,
	getCodebasePullRequests,
	deleteCodebaseEntry,
	moveCodebaseEntry,
	restoreCodebaseCheckpoint,
	writeCodebaseFile,
} from "@/lib/api/resources/codebases";
import { isDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useCodebasesStore } from "@/stores/codebases-store";
import type { CodebaseChanges, CodebaseFileList, CodebasePullRequests } from "@/types/codebases";
import { agentFileCount, matchAgentFiles } from "./agent-files";
import { AgentFilesPanel } from "./agent-files-panel";
import { BuildPanel } from "./build-panel";
import { ChangesView } from "./changes-view";
import { FileTree, type NewEntryKind } from "./file-tree";
import { FileView } from "./file-view";
import { PullRequestList } from "./pull-requests";
import { usePolled } from "./use-polled";

export type CodePanelTab = "files" | "changes" | "agent" | "preview";
type Tab = CodePanelTab;

const TABS: readonly Tab[] = ["files", "changes", "agent", "preview"];

export function parseCodePanelTab(value: unknown): CodePanelTab {
	return TABS.includes(value as Tab) ? (value as Tab) : "files";
}

/** What the panel shows: kept by its parent across reloads. */
export type CodePanelView = {
	tab: CodePanelTab;
	file: string | null;
	agentFile: string | null;
};

// Pull requests are read from GitHub / GitLab, which rate-limit: slower.
const PR_POLL_MS = 60_000;

const SPLIT_MIN_WIDTH = 560;

const NO_CHANGES: CodebaseChanges = {
	available: false,
	baseline: null,
	files: [],
	diff: "",
	truncated: false,
	checkpoints: [],
	batches: [],
};

export function CodePanel({
	codebaseId,
	codebaseName,
	showTitle = true,
	threadId,
	running,
	editable,
	canWriteFiles = editable,
	layout: layoutProp = "auto",
	initialView,
	onViewChange,
	onAskAgent,
	onClose,
}: {
	codebaseId: string;
	codebaseName?: string;
	/** Off where the page already names the codebase. */
	showTitle?: boolean;
	/** Without a conversation, only the codebase's own files are shown. */
	threadId?: string | null;
	running: boolean;
	/** The viewer owns the conversation: checkpoints can be restored. */
	editable: boolean;
	/** The viewer may save files in the working copy (agent files). */
	canWriteFiles?: boolean;
	/** "split" puts the tree beside the file, for a wide pane; "auto" does
	 * from `SPLIT_MIN_WIDTH` on. */
	layout?: "split" | "stacked" | "auto";
	/** Read on mount only. */
	initialView?: CodePanelView;
	onViewChange?: (view: CodePanelView) => void;
	/** Puts a request in the conversation's composer. */
	onAskAgent?: (text: string) => void;
	onClose?: () => void;
}) {
	const t = useTranslations("code.panel");
	const confirm = useConfirmDialog();
	const [root, setRoot] = useState<HTMLDivElement | null>(null);
	const [wide, setWide] = useState(false);
	useLayoutEffect(() => {
		if (!root || layoutProp !== "auto") return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setWide(entry.contentRect.width >= SPLIT_MIN_WIDTH);
		});
		observer.observe(root);
		return () => {
			observer.disconnect();
		};
	}, [root, layoutProp]);
	const layout = layoutProp === "auto" ? (wide ? "split" : "stacked") : layoutProp;
	const [tab, setTab] = useState<Tab>(initialView?.tab ?? "files");
	const [selectedFile, setSelectedFile] = useState<string | null>(
		initialView?.file ?? null,
	);
	const [agentFile, setAgentFile] = useState<string | null>(
		initialView?.agentFile ?? null,
	);
	const [restoring, setRestoring] = useState(false);
	// Kept mounted once opened, so an unsaved draft survives a tab switch.
	const [agentOpened, setAgentOpened] = useState(initialView?.tab === "agent");
	// Kept mounted too: a running preview is not reloaded by a tab switch.
	const [previewOpened, setPreviewOpened] = useState(
		initialView?.tab === "preview",
	);
	const view = useMemo(
		() => ({ tab, file: selectedFile, agentFile }),
		[agentFile, selectedFile, tab],
	);
	const reportedView = useRef(view);
	useEffect(() => {
		if (reportedView.current === view) return;
		reportedView.current = view;
		onViewChange?.(view);
	}, [onViewChange, view]);
	const fetchCodebases = useCodebasesStore((state) => state.fetchCodebases);
	const canConfigure = useCodebasesStore(
		(state) => state.codebases.find((codebase) => codebase.id === codebaseId)?.canEdit ?? false,
	);
	useEffect(() => {
		void fetchCodebases();
	}, [fetchCodebases]);

	const files = usePolled<CodebaseFileList>(
		() => listCodebaseFiles(codebaseId, threadId),
		running,
		[codebaseId, threadId],
	);
	const changes = usePolled<CodebaseChanges>(
		() => (threadId ? getCodebaseChanges(codebaseId, threadId) : Promise.resolve(NO_CHANGES)),
		running,
		[codebaseId, threadId],
	);
	const pullRequests = usePolled<CodebasePullRequests>(
		() =>
			threadId ? getCodebasePullRequests(codebaseId, threadId) : Promise.resolve({ items: [] }),
		running,
		[codebaseId, threadId],
		{ busy: PR_POLL_MS, idle: PR_POLL_MS },
	);
	const changeStatus = useMemo(
		() => new Map((changes.data?.files ?? []).map((file) => [file.path, file.status])),
		[changes.data],
	);
	const changedCount = changes.data?.files.length ?? 0;
	const refreshKey = `${changes.data?.diff.length ?? 0}:${changedCount}:${running}`;
	const revision = useMemo(
		() =>
			changes.data
				? `${changes.data.checkpoints.map((checkpoint) => checkpoint.id).join(",")}\n${changes.data.diff}`
				: undefined,
		[changes.data],
	);
	const agentCount = useMemo(
		() => agentFileCount(matchAgentFiles(files.data?.files ?? [])),
		[files.data],
	);
	const activeTab: Tab = tab === "changes" && !threadId ? "files" : tab;
	const filesAvailable = files.data?.available === true;

	const fileDirty = useRef(false);
	const selectFile = async (path: string | null) => {
		if (path === selectedFile) return;
		if (
			fileDirty.current &&
			!(await confirm({
				title: t("discardConfirm.title"),
				description: t("discardConfirm.description"),
				confirmLabel: t("discardConfirm.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		fileDirty.current = false;
		setSelectedFile(path);
	};

	const createEntry = async (path: string, kind: NewEntryKind) => {
		try {
			await writeCodebaseFile(codebaseId, {
				path: kind === "folder" ? `${path}/.gitkeep` : path,
				content: "",
				threadId,
			});
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("createFailed")));
			return false;
		}
		files.reload();
		changes.reload();
		if (kind === "file") void selectFile(path);
		return true;
	};

	const isUnder = (path: string | null, entry: string) =>
		path !== null && (path === entry || path.startsWith(`${entry}/`));

	const deleteEntry = async (path: string) => {
		try {
			await deleteCodebaseEntry(codebaseId, path, threadId);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteFailed")));
			return false;
		}
		if (isUnder(selectedFile, path)) {
			fileDirty.current = false;
			setSelectedFile(null);
		}
		files.reload();
		changes.reload();
		return true;
	};

	const renameEntry = async (path: string, destination: string) => {
		const movesOpenFile = isUnder(selectedFile, path);
		if (
			movesOpenFile &&
			fileDirty.current &&
			!(await confirm({
				title: t("discardConfirm.title"),
				description: t("discardConfirm.description"),
				confirmLabel: t("discardConfirm.confirm"),
				destructive: true,
			}))
		) {
			return false;
		}
		try {
			await moveCodebaseEntry(codebaseId, { path, destination, threadId });
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("renameFailed")));
			return false;
		}
		if (movesOpenFile && selectedFile) {
			fileDirty.current = false;
			setSelectedFile(destination + selectedFile.slice(path.length));
		}
		files.reload();
		changes.reload();
		return true;
	};

	const restore = async (checkpointId: string, label: string) => {
		const accepted = await confirm({
			title: t("restoreConfirm.title"),
			description: t("restoreConfirm.description", { label }),
			confirmLabel: t("restore"),
			destructive: true,
		});
		if (accepted) await applyRestore(checkpointId);
	};

	const restoreBefore = async (checkpointId: string) => {
		const accepted = await confirm({
			title: t("batch.restoreConfirm.title"),
			description: t("batch.restoreConfirm.description"),
			confirmLabel: t("restore"),
			destructive: true,
		});
		if (accepted) await applyRestore(checkpointId);
	};

	const applyRestore = async (checkpointId: string) => {
		if (!threadId) return;
		setRestoring(true);
		try {
			await restoreCodebaseCheckpoint(codebaseId, threadId, checkpointId);
			toast.success(t("restored"));
			files.reload();
			changes.reload();
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("restoreFailed")));
		} finally {
			setRestoring(false);
		}
	};

	const checkpoints = changes.data?.checkpoints ?? [];
	const pullRequestList = (
		<PullRequestList items={pullRequests.data?.items} loading={pullRequests.loading} />
	);

	// On a server each conversation clones the repository into its own
	// sandbox: the first load waits for it.
	const isolated = Boolean(threadId) && !isDesktop;
	const filesLoading = isolated ? (
		<PanelLoading label={t("preparingCopy")} hint={t("preparingCopyHint")} />
	) : (
		<PanelLoading />
	);

	return (
		<div ref={setRoot} className="flex h-full min-h-0 flex-col">
			<header
				className={cn(
					"flex shrink-0 items-center gap-2 border-b border-hairline pl-3 pr-2.5",
					showTitle ? "h-14" : "h-10",
					!showTitle && !files.data?.branch && !onClose && "hidden",
				)}
			>
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					{showTitle && (
						<h2 className="truncate text-[14px] font-bold">{codebaseName ?? t("title")}</h2>
					)}
					{files.data?.branch && (
						<p
							title={isolated ? t("branchHint") : undefined}
							className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-label"
						>
							<GitBranch className="size-3 shrink-0" />
							<span className="truncate">{files.data.branch}</span>
						</p>
					)}
				</div>
				{editable && checkpoints.length > 0 && (
					<DropdownMenu
						align="end"
						trigger={
							<button
								type="button"
								disabled={restoring || running}
								title={running ? t("restoreWhileRunning") : t("checkpoints")}
								aria-label={t("checkpoints")}
								className="flex size-[30px] cursor-pointer items-center justify-center rounded-lg text-meta transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
							>
								{restoring ? (
									<Loader2 className="size-3.5 animate-spin" />
								) : (
									<History className="size-3.5" />
								)}
							</button>
						}
						items={checkpoints.map((checkpoint) => ({
							label: `${checkpoint.label} (${new Date(checkpoint.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`,
							icon: <RotateCcw />,
							onClick: () => {
								void restore(checkpoint.id, checkpoint.label);
							},
						}))}
					/>
				)}
				{onClose && (
					<button
						type="button"
						aria-label={t("close")}
						onClick={onClose}
						className="flex size-[30px] cursor-pointer items-center justify-center rounded-lg text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/10"
					>
						<X className="size-3.5" />
					</button>
				)}
			</header>
			{(threadId || filesAvailable) && (
				<div className="@container flex justify-center border-b border-hairline px-2 py-2.5">
					<SegmentedTabs
						compactInactive
						tabs={[
							{ key: "files" as const, label: t("files"), icon: FolderTree },
							{
								key: "agent" as const,
								label: t("agentFiles"),
								icon: BookMarked,
								count: agentCount > 0 ? agentCount : undefined,
							},
							...(threadId
								? [
										{
											key: "changes" as const,
											label: t("changes"),
											icon: FileDiff,
											count: changedCount > 0 ? changedCount : undefined,
										},
									]
								: []),
							{ key: "preview" as const, label: t("preview"), icon: MonitorPlay },
						]}
						value={activeTab}
						onChange={(next) => {
							if (next === "agent") setAgentOpened(true);
							if (next === "preview") setPreviewOpened(true);
							setTab(next);
						}}
						tabClassName="px-3"
					/>
				</div>
			)}
			{filesAvailable && (agentOpened || activeTab === "agent") && (
				<AgentFilesPanel
					codebaseId={codebaseId}
					threadId={threadId}
					files={files.data?.files ?? []}
					running={running}
					canWrite={canWriteFiles}
					layout={layout}
					refreshKey={refreshKey}
					initialPath={agentFile}
					onSelectedChange={setAgentFile}
					onChanged={files.reload}
					className={activeTab === "agent" ? undefined : "hidden"}
				/>
			)}
			{(previewOpened || activeTab === "preview") && (
				<BuildPanel
					codebaseId={codebaseId}
					threadId={threadId}
					running={running}
					revision={revision}
					canAct={canWriteFiles}
					canConfigure={canConfigure}
					onAskAgent={onAskAgent}
					className={activeTab === "preview" ? undefined : "hidden"}
				/>
			)}
			{activeTab === "preview" ? null : activeTab === "agent" ? (
				!filesAvailable &&
				(files.loading && !files.data ? (
					filesLoading
				) : (
					<PanelMessage text={files.error ?? files.data?.reason ?? t("unavailable")} />
				))
			) : activeTab === "files" ? (
				files.loading && !files.data ? (
					filesLoading
				) : files.error && !files.data ? (
					<PanelMessage text={files.error} />
				) : files.data && !files.data.available ? (
					<PanelMessage text={files.data.reason ?? t("unavailable")} />
				) : (
					<div
						className={cn(
							"@container/files flex min-h-0 flex-1",
							layout === "stacked" && "flex-col",
						)}
					>
						<FileTree
							files={files.data?.files ?? []}
							selectedPath={selectedFile}
							onSelect={(path) => {
								void selectFile(path);
							}}
							changes={changeStatus}
							onCreate={canWriteFiles ? createEntry : undefined}
							onDelete={canWriteFiles ? deleteEntry : undefined}
							onRename={canWriteFiles ? renameEntry : undefined}
							writeDisabledReason={running ? t("createWhileRunning") : null}
							className={cn(
								"shrink-0 pt-2",
								layout === "split"
									? "w-52 border-r border-hairline @3xl/files:w-64"
									: selectedFile
										? "max-h-[38%] border-b border-hairline"
										: "flex-1",
							)}
						/>
						{selectedFile ? (
							<FileView
								key={selectedFile}
								codebaseId={codebaseId}
								threadId={threadId}
								path={selectedFile}
								refreshKey={refreshKey}
								canWrite={canWriteFiles}
								running={running}
								onDirtyChange={(dirty) => {
									fileDirty.current = dirty;
								}}
								onSaved={() => {
									files.reload();
									changes.reload();
								}}
								className="flex-1"
							/>
						) : (
							layout === "split" && <PanelMessage text={t("pickFile")} />
						)}
					</div>
				)
			) : (
				<div className="flex min-h-0 flex-1 flex-col">
					{(changedCount === 0 || !changes.data?.available) && pullRequestList}
					{changes.loading && !changes.data ? (
						<PanelLoading />
					) : changes.error && !changes.data ? (
						<PanelMessage text={changes.error} />
					) : !changes.data?.available ? (
						<PanelMessage text={t("unavailable")} />
					) : changedCount === 0 ? (
						<PanelMessage text={changes.data.baseline ? t("noChanges") : t("noChangesYet")} />
					) : (
						<ChangesView
							changes={changes.data}
							pullRequests={pullRequestList}
							canRestore={editable && !running && !restoring}
							onRestore={(checkpointId) => {
								void restoreBefore(checkpointId);
							}}
						/>
					)}
				</div>
			)}
		</div>
	);
}

function PanelLoading({ label, hint }: { label?: string; hint?: string }) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
			<Loader2 className="size-4 animate-spin text-meta" />
			{label && <p className="mt-3 text-[13px] font-medium text-foreground">{label}</p>}
			{hint && <p className="mt-1 max-w-80 text-[12.5px] leading-5 text-meta">{hint}</p>}
		</div>
	);
}

function PanelMessage({ text, className }: { text: string; className?: string }) {
	return (
		<div className={cn("flex flex-1 items-center justify-center px-6 py-10", className)}>
			<p className="max-w-80 text-center text-[12.5px] leading-5 text-meta">{text}</p>
		</div>
	);
}
