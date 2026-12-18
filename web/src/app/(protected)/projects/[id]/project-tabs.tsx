"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
	ArrowUpRight,
	CircleAlert,
	FolderTree,
	Files,
	House,
	MoreHorizontal,
	Replace,
	ScrollText,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { type SegmentedTab, SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes-warning";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectDetail } from "@/types/projects";
import { ContextFilePickerDialog } from "./context-file-picker-dialog";
import { ContextPanel } from "./context-panel";
import { MarkdownPreview, ModeToggle, type ViewMode } from "./markdown-view";
import { Kbd } from "../../settings/settings-ui";
import {
	editorCardClass,
	editorFieldClass,
	PanelActions,
} from "./panel-actions";

export type ProjectTab = "home" | "explorer" | "prompt" | "context";
type DirtyHandler = (dirty: boolean) => void;

export function SystemPromptPanel({
	detail,
	onDirtyChange,
	compact = false,
}: {
	detail: ProjectDetail;
	onDirtyChange: DirtyHandler;
	/** In a side panel, whose header already names it. */
	compact?: boolean;
}) {
	const t = useTranslations("projects.instructions");
	const updateConfig = useProjectsStore((state) => state.updateProjectConfig);
	const refreshDetail = useProjectsStore(
		(state) => state.refreshProjectDetail,
	);
	const [draft, setDraft] = useState(detail.systemPrompt);
	const [basePrompt, setBasePrompt] = useState(detail.systemPrompt);
	const [revision, setRevision] = useState(detail.revision);
	const [saving, setSaving] = useState(false);
	const [remote, setRemote] = useState<{
		systemPrompt: string;
		revision: number;
	} | null>(null);
	const dirty = draft !== basePrompt;
	const [mode, setMode] = useState<ViewMode>(
		detail.canManage && !detail.systemPrompt.trim() ? "edit" : "preview",
	);

	useEffect(() => {
		onDirtyChange(dirty);
	}, [dirty, onDirtyChange]);

	useEffect(() => {
		if (saving) return;
		if (
			detail.systemPrompt === basePrompt &&
			detail.revision === revision
		) {
			return;
		}
		queueMicrotask(() => {
			if (detail.systemPrompt === basePrompt) {
				setRevision(detail.revision);
				return;
			}
			if (dirty) {
				setRemote({
					systemPrompt: detail.systemPrompt,
					revision: detail.revision,
				});
				return;
			}
			setDraft(detail.systemPrompt);
			setBasePrompt(detail.systemPrompt);
			setRevision(detail.revision);
			setRemote(null);
		});
	}, [
		basePrompt,
		detail.revision,
		detail.systemPrompt,
		dirty,
		revision,
		saving,
	]);

	const save = async () => {
		if (!detail.canManage || !dirty || saving) return;
		setSaving(true);
		try {
			const updated = await updateConfig(detail.id, {
				systemPrompt: draft,
				revision,
			});
			setBasePrompt(updated.systemPrompt);
			setDraft(updated.systemPrompt);
			setRevision(updated.revision);
			setRemote(null);
			toast.success(t("saved"));
		} catch (error) {
			if (toApiError(error).status === 409) {
				toast.error(t("conflict"));
				try {
					const fresh = await refreshDetail(detail.id);
					setRemote({
						systemPrompt: fresh.systemPrompt,
						revision: fresh.revision,
					});
				} catch {
					toast.error(t("reloadFailed"));
				}
			} else {
				toast.error(
					getApiErrorMessage(error, t("saveFailed")),
				);
			}
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
			<div
				className={cn(
					"mx-auto flex w-full max-w-[920px] flex-1 flex-col",
					compact ? "p-4" : "px-4 py-7 sm:px-8",
				)}
			>
				<div className="mb-3 flex items-end gap-3 px-0.5">
					<div className="min-w-0 flex-1">
						{!compact && (
							<h2 className="text-[14px] font-semibold text-foreground">
								{t("title")}
							</h2>
						)}
						<p
							className={cn(
								"text-[12.5px] leading-5 text-subtle text-pretty dark:text-panel-body",
								!compact && "mt-0.5",
							)}
						>
							{t("description")}
						</p>
					</div>
					<ModeToggle
						value={mode}
						canManage={detail.canManage}
						onChange={setMode}
					/>
				</div>
				{remote && (
					<div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[10px] border border-warning/25 bg-warning-bg px-3 py-2.5">
						<CircleAlert className="size-3.5 shrink-0 text-warning" />
						<p className="min-w-0 flex-1 text-[12px] leading-4 text-warning">
							{t("changedElsewhere")}
						</p>
						<button
							type="button"
							onClick={() => {
								setDraft(remote.systemPrompt);
								setBasePrompt(remote.systemPrompt);
								setRevision(remote.revision);
								setRemote(null);
							}}
							className="cursor-pointer whitespace-nowrap text-[12px] font-semibold text-warning underline-offset-2 hover:underline"
						>
							{t("discardAndReload")}
						</button>
					</div>
				)}
				<div className={cn(editorCardClass, "min-h-[360px]")}>
					{mode === "preview" ? (
						<MarkdownPreview
							content={draft}
							emptyLabel={t("empty")}
							className="rounded-none border-0 bg-transparent px-5 py-4"
						/>
					) : (
						<textarea
							value={draft}
							readOnly={!detail.canManage}
							onChange={(event) => {
								setDraft(event.target.value);
							}}
							onKeyDown={(event) => {
								if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
									event.preventDefault();
									void save();
								}
							}}
							aria-label={t("title")}
							placeholder={t("placeholder")}
							className={cn(editorFieldClass, "min-h-0 flex-1 px-5 py-4")}
						/>
					)}
					{detail.canManage ? (
						<PanelActions
							dirty={dirty}
							saving={saving}
							disabled={false}
							hint={
								<>
									{t("stats", { count: draft.length })}{" "}
									<span className="max-sm:hidden">
										{t.rich("saveHint", {
											key: (chunks) => <Kbd>{chunks}</Kbd>,
										})}
									</span>
								</>
							}
							onDiscard={() => {
								if (remote) {
									setDraft(remote.systemPrompt);
									setBasePrompt(remote.systemPrompt);
									setRevision(remote.revision);
									setRemote(null);
								} else {
									setDraft(basePrompt);
								}
							}}
							onSave={() => {
								void save();
							}}
						/>
					) : (
						<p className="border-t border-hairline px-4 py-2.5 text-[11.5px] text-meta dark:border-white/[0.06] dark:text-panel-dim">
							{t("readOnly")}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

export function ProjectTabs({
	detail,
	tab,
	onTabChange,
	homeFileId,
	contextFileId,
	onContextFileChange,
	onOpenContextFile,
	leading,
	trailing,
	explorer,
}: {
	detail: ProjectDetail;
	tab: ProjectTab;
	onTabChange: (tab: ProjectTab) => void;
	/** The caller's home page, when it is still one of the context files. */
	homeFileId: string | null;
	/** Context file to open, from the `file` query parameter. */
	contextFileId: string | null;
	onContextFileChange: (fileId: string | null) => void;
	/** Opens a file in the Context tab. */
	onOpenContextFile: (fileId: string) => void;
	/** Project identity, left of the tabs in the window toolbar. */
	leading?: ReactNode;
	/** Window actions, right of the tabs. */
	trailing?: ReactNode;
	explorer: ReactNode;
}) {
	const t = useTranslations("projects.tabs");
	const th = useTranslations("projects.home");
	const tc = useTranslations("projects.context.discardConfirm");
	const confirm = useConfirmDialog();
	const setProjectHome = useProjectsStore((state) => state.setProjectHome);
	const [pickerOpen, setPickerOpen] = useState(false);
	const [dirtyPanels, setDirtyPanels] = useState({
		home: false,
		prompt: false,
		context: false,
	});
	const setHomeDirty = useCallback((dirty: boolean) => {
		setDirtyPanels((current) =>
			current.home === dirty ? current : { ...current, home: dirty },
		);
	}, []);
	const setPromptDirty = useCallback((dirty: boolean) => {
		setDirtyPanels((current) =>
			current.prompt === dirty ? current : { ...current, prompt: dirty },
		);
	}, []);
	const setContextDirty = useCallback((dirty: boolean) => {
		setDirtyPanels((current) =>
			current.context === dirty ? current : { ...current, context: dirty },
		);
	}, []);
	const isDirty = Object.values(dirtyPanels).some(Boolean);
	useUnsavedChangesWarning(isDirty);
	const idPrefix = `project-${detail.id}`;

	const confirmLeaveHome = async () =>
		!dirtyPanels.home ||
		confirm({
			title: tc("title"),
			description: tc("description"),
			confirmLabel: tc("confirm"),
			cancelLabel: tc("cancel"),
			destructive: true,
		});

	const changeHome = async (fileId: string | null) => {
		if (fileId === homeFileId) {
			if (fileId) onTabChange("home");
			return;
		}
		if (!(await confirmLeaveHome())) return;
		try {
			await setProjectHome(detail.id, fileId);
			onTabChange(fileId ? "home" : "explorer");
		} catch (error) {
			toast.error(getApiErrorMessage(error, th("saveFailed")));
		}
	};

	const homeTab: SegmentedTab<ProjectTab>[] =
		detail.contextFiles.length > 0
			? [
					{
						key: "home",
						label: homeFileId ? t("home") : t("setHome"),
						icon: House,
						iconOnly: true,
						divider: true,
						placeholder: homeFileId === null,
						alert: dirtyPanels.home ? t("unsavedChanges") : undefined,
					},
				]
			: [];

	const homeActions = homeFileId && (
		<DropdownMenu
			trigger={
				<button
					type="button"
					aria-label={th("options")}
					title={th("options")}
					className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-input bg-card text-subtle shadow-raised transition-colors hover:border-border-hover hover:text-foreground data-[state=open]:border-border-hover dark:border-white/10 dark:bg-white/[0.05] dark:text-panel-body"
				>
					<MoreHorizontal className="size-4" />
				</button>
			}
			items={[
				{
					label: th("change"),
					icon: <Replace />,
					onClick: () => {
						setPickerOpen(true);
					},
				},
				{
					label: th("openInContext"),
					icon: <ArrowUpRight />,
					onClick: () => {
						onOpenContextFile(homeFileId);
					},
				},
				{ separator: true },
				{
					label: th("remove"),
					icon: <X />,
					onClick: () => {
						void changeHome(null);
					},
				},
			]}
		/>
	);

	// Every tab stays mounted, so switching never drops a draft.
	const panel = (key: ProjectTab, content: ReactNode) => (
		<div
			id={`${idPrefix}-panel-${key}`}
			role="tabpanel"
			aria-labelledby={`${idPrefix}-tab-${key}`}
			hidden={tab !== key}
			className={cn("flex min-h-0 flex-1 flex-col", tab !== key && "hidden")}
		>
			{content}
		</div>
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-border px-4 py-2.5 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] dark:border-white/[0.06]">
				<div className="flex min-w-0 flex-1 items-center gap-2">{leading}</div>
				<SegmentedTabs
					className="max-lg:order-last max-lg:flex max-lg:w-full"
					tabClassName="max-lg:flex-auto max-sm:gap-1.5 max-sm:px-2"
					value={tab}
					onChange={(next) => {
						if (next === "home" && !homeFileId) setPickerOpen(true);
						else onTabChange(next);
					}}
					idPrefix={idPrefix}
					tabs={[
						...homeTab,
						{
							key: "explorer",
							label: t("explorer"),
							icon: FolderTree,
							count: detail.threads.length,
						},
						{
							key: "prompt",
							label: t("instructions"),
							icon: ScrollText,
							alert: dirtyPanels.prompt ? t("unsavedChanges") : undefined,
						},
						{
							key: "context",
							label: t("context"),
							icon: Files,
							count: detail.contextFiles.length,
							alert: dirtyPanels.context ? t("unsavedChanges") : undefined,
						},
					]}
				/>
				<div className="flex shrink-0 items-center justify-end gap-2">
					{trailing}
				</div>
			</div>
			{homeFileId &&
				panel(
					"home",
					<ContextPanel
						key={homeFileId}
						detail={detail}
						active={tab === "home"}
						onDirtyChange={setHomeDirty}
						homeFileId={homeFileId}
						homeActions={homeActions}
						onOpenInContext={onOpenContextFile}
					/>,
				)}
			{panel("explorer", explorer)}
			{panel(
				"prompt",
				<SystemPromptPanel detail={detail} onDirtyChange={setPromptDirty} />,
			)}
			{panel(
				"context",
				<ContextPanel
					detail={detail}
					active={tab === "context"}
					requestedFileId={contextFileId}
					onSelectedFileChange={onContextFileChange}
					onDirtyChange={setContextDirty}
				/>,
			)}
			<ContextFilePickerDialog
				open={pickerOpen}
				onOpenChange={setPickerOpen}
				files={detail.contextFiles}
				selectedId={homeFileId}
				onSelect={(file) => {
					setPickerOpen(false);
					void changeHome(file.id);
				}}
			/>
		</div>
	);
}
