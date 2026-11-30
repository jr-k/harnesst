"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";

import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes-warning";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectDetail } from "@/types/projects";
import { ContextPanel } from "./context-panel";
import { MarkdownPreview, ModeToggle, type ViewMode } from "./markdown-view";
import { fieldClass, PanelActions } from "./panel-actions";

export type ProjectTab = "explorer" | "prompt" | "context";
type DirtyHandler = (dirty: boolean) => void;

function SystemPromptPanel({
	detail,
	onDirtyChange,
}: {
	detail: ProjectDetail;
	onDirtyChange: DirtyHandler;
}) {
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
			toast.success("System prompt saved.");
		} catch (error) {
			if (toApiError(error).status === 409) {
				toast.error(
					"The project changed elsewhere. Review the latest version before discarding your draft.",
				);
				try {
					const fresh = await refreshDetail(detail.id);
					setRemote({
						systemPrompt: fresh.systemPrompt,
						revision: fresh.revision,
					});
				} catch {
					toast.error("The latest project could not be loaded.");
				}
			} else {
				toast.error(
					getApiErrorMessage(error, "The system prompt could not be saved."),
				);
			}
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-6">
				{remote && (
					<div className="mb-3 rounded-[9px] border border-warning/25 bg-warning-bg px-3 py-2.5">
						<div className="flex items-start gap-2">
							<CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
							<p className="text-[11px] leading-4 text-warning">
								The system prompt changed elsewhere. Your draft is preserved.
							</p>
						</div>
						<button
							type="button"
							onClick={() => {
								setDraft(remote.systemPrompt);
								setBasePrompt(remote.systemPrompt);
								setRevision(remote.revision);
								setRemote(null);
							}}
							className="mt-2 cursor-pointer whitespace-nowrap text-[11px] font-semibold text-warning underline-offset-2 hover:underline"
						>
							Discard draft and reload
						</button>
					</div>
				)}
				<div className="mb-3 flex items-start gap-3">
					<div className="min-w-0 flex-1">
						<h3 className="text-[13px] font-semibold text-foreground">
							Project instructions
						</h3>
						<p className="mt-1 text-[11.5px] leading-5 text-meta dark:text-panel-dim">
							Applied to every conversation and trigger in this project.
						</p>
					</div>
					<ModeToggle
						value={mode}
						canManage={detail.canManage}
						onChange={setMode}
					/>
				</div>
				{mode === "preview" ? (
					<MarkdownPreview
						content={draft}
						canManage={detail.canManage}
						emptyLabel="No instructions yet."
						onEdit={() => {
							setMode("edit");
						}}
						className="min-h-[280px]"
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
						aria-label="Project instructions"
						placeholder="Describe the project, its goals, constraints, and working conventions."
						className={cn(
							fieldClass,
							"min-h-[280px] flex-1 resize-none py-3 font-mono text-[12px] leading-5",
						)}
					/>
				)}
				{!detail.canManage && (
					<p className="mt-2 text-[11px] text-meta dark:text-panel-dim">
						You have read-only access to this project.
					</p>
				)}
			</div>
			{detail.canManage && (
				<PanelActions
					dirty={dirty}
					saving={saving}
					disabled={false}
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
			)}
		</div>
	);
}

export function ProjectTabs({
	detail,
	tab,
	onTabChange,
	explorer,
}: {
	detail: ProjectDetail;
	tab: ProjectTab;
	onTabChange: (tab: ProjectTab) => void;
	explorer: ReactNode;
}) {
	const [dirtyPanels, setDirtyPanels] = useState({
		prompt: false,
		context: false,
	});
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
			<div className="shrink-0 border-b border-border px-2 sm:px-4">
				<UnderlineTabs
					value={tab}
					onChange={onTabChange}
					idPrefix={idPrefix}
					tabs={[
						{ key: "explorer", label: "Explorer" },
						{
							key: "prompt",
							label: "Instructions",
							alert: dirtyPanels.prompt ? "Unsaved changes" : undefined,
						},
						{
							key: "context",
							label: "Context",
							count: detail.contextFiles.length,
							alert: dirtyPanels.context ? "Unsaved changes" : undefined,
						},
					]}
				/>
			</div>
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
					onDirtyChange={setContextDirty}
				/>,
			)}
		</div>
	);
}
