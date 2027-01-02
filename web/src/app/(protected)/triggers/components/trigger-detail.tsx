"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
	Archive,
	ArchiveRestore,
	Check,
	Copy,
	Play,
	Trash2,
	TriangleAlert,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Trigger } from "@/types/triggers";
import {
	describeScheduleAt,
	formatRunAt,
	parseCronExpression,
} from "@/lib/triggers/schedule";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useTriggersStore } from "@/stores/triggers-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useArchiveTriggers } from "@/hooks/use-archive-triggers";
import { useRunTrigger } from "@/hooks/use-run-trigger";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import {
	HeaderButton,
	HeaderPrimaryButton,
	SubpageHeader,
} from "@/components/layout/subpage-header";
import { EditorHeader } from "@/components/editor/editor-header";
import { EditorSection } from "@/components/editor/editor-section";
import { AgentPicker } from "@/components/editor/agent-picker";
import { ModelPickerChip } from "@/components/editor/model-picker-chip";
import { EffortPickerChip } from "@/components/editor/effort-picker-chip";
import { useTriggerDefaultModel } from "@/app/(protected)/triggers/components/use-trigger-default-model";
import { onPlainClick } from "@/components/ui/action-button";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import TriggerEditor from "@/app/(protected)/triggers/components/trigger-editor";
import TriggerSummaryBanner from "@/app/(protected)/triggers/components/trigger-summary-banner";
import TriggerResources, {
	triggerResourceTabs,
	useTriggerAgent,
	type TriggerRightTab,
} from "@/app/(protected)/triggers/components/trigger-resources";
import TriggerSettingsSummary from "@/app/(protected)/triggers/components/trigger-settings-summary";
import NextRunsCard from "@/app/(protected)/triggers/components/next-runs-card";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { UsageBadge } from "@/components/usage/usage-badge";
import RunHistoryCard from "@/app/(protected)/triggers/components/run-history-card";

const slugify = (name: string) =>
	name.trim().toLowerCase().replace(/\s+/g, "-") || "…";

interface TriggerDetailProps {
	trigger: Trigger;
	/** `?edit=1` from a list's row menu; ignored when the viewer can't manage. */
	startInEdit?: boolean;
}

export default function TriggerDetail({
	trigger,
	startInEdit = false,
}: TriggerDetailProps) {
	const t = useTranslations("triggers.detail");
	const tt = useTranslations("triggers");
	const tc = useTranslations("common");
	const router = useRouter();
	const confirmDialog = useConfirmDialog();
	const upsertTrigger = useTriggersStore((state) => state.upsertTrigger);
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const deleteTrigger = useTriggersStore((state) => state.deleteTrigger);
	const runTrigger = useRunTrigger();
	const archiveTriggers = useArchiveTriggers();
	const liveTrigger = useTriggersStore(
		(state) => state.triggers.find((t) => t.id === trigger.id) ?? trigger,
	);
	const agent = useAgentsStore((state) =>
		state.agents.find((a) => a.id === liveTrigger.agentId),
	);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const defaultModel = useTriggerDefaultModel(liveTrigger.agentId);

	const [mode, setMode] = useState<"read" | "edit">(
		startInEdit && trigger.canManage ? "edit" : "read",
	);
	const leaveEdit = () => {
		setMode("read");
		if (startInEdit) router.replace(`/triggers/${trigger.id}`);
	};
	const [isRunning, setIsRunning] = useState(false);
	const [copied, setCopied] = useState(false);
	const [waitForAnswer, setWaitForAnswer] = useState(false);
	const [appendInstructions, setAppendInstructions] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [rightTab, setRightTab] = useState<TriggerRightTab>("frequency");
	const agentState = useTriggerAgent(
		mode === "read" ? liveTrigger.agentId : null,
	);

	useEffect(() => {
		upsertTrigger(trigger);
	}, [trigger, upsertTrigger]);

	useEffect(() => {
		fetchAgents().catch(() => {});
	}, [fetchAgents]);

	const handleToggleActive = (isActive: boolean) => {
		setError(null);
		updateTrigger(liveTrigger.id, { isActive }).catch((err: unknown) => {
			setError(getApiErrorMessage(err, tt("errors.update")));
		});
	};

	const handleRunNow = async () => {
		setIsRunning(true);
		setError(null);
		try {
			// No navigation — the run shows up in the sidebar with a loading dot.
			await runTrigger(liveTrigger);
		} catch (err) {
			setError(getApiErrorMessage(err, tt("errors.run")));
		} finally {
			setIsRunning(false);
		}
	};

	const handleDelete = async () => {
		if (
			!(await confirmDialog({
				title: tt("deleteDialog.title"),
				description: tt("deleteDialog.description"),
				confirmLabel: tt("deleteDialog.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		setError(null);
		try {
			await deleteTrigger(liveTrigger.id);
			router.push("/triggers");
		} catch (err) {
			setError(getApiErrorMessage(err, tt("errors.delete")));
		}
	};

	const schedule =
		liveTrigger.triggerType === "schedule"
			? parseCronExpression(liveTrigger.cronExpression)
			: null;

	const webhookQuery = [
		waitForAnswer ? "wait=true" : null,
		appendInstructions ? "append=true" : null,
	]
		.filter(Boolean)
		.join("&");
	const webhookQuerySuffix = webhookQuery ? `?${webhookQuery}` : "";
	const webhookUrl =
		liveTrigger.triggerType === "webhook" && liveTrigger.webhookUrl
			? `${liveTrigger.webhookUrl}${webhookQuerySuffix}`
			: null;

	const handleCopyWebhook = async () => {
		if (!webhookUrl) return;
		try {
			await navigator.clipboard.writeText(webhookUrl);
			setCopied(true);
			window.setTimeout(() => {
				setCopied(false);
			}, 1800);
		} catch {
			setError(t("copyError"));
		}
	};

	if (mode === "edit") {
		return (
			<TriggerEditor
				trigger={liveTrigger}
				initialRightTab={rightTab}
				onRightTabChange={setRightTab}
				onSaved={leaveEdit}
				onCancel={() => {
					leaveEdit();
				}}
			/>
		);
	}

	return (
		<div className="flex h-svh min-w-0 flex-1 flex-col bg-background animate-in fade-in duration-300">
			<SubpageHeader
				trail={[
					{ label: tt("trail.workspace") },
					{ label: tt("trail.triggers"), href: "/triggers" },
					{ label: slugify(liveTrigger.name) },
				]}
			>
				<UsageBadge
					dimension="trigger"
					id={liveTrigger.id}
					title={liveTrigger.name}
					variant="header"
					className="hidden lg:flex"
				/>
				{liveTrigger.canManage && !liveTrigger.archivedAt && <HeaderButton
					accent
					disabled={isRunning}
					onClick={() => {
						void handleRunNow();
					}}
				>
					<Play className="size-3" fill="currentColor" />
					{isRunning ? t("starting") : tt("actions.runNow")}
				</HeaderButton>}
				{liveTrigger.canManage && <HeaderPrimaryButton
					href={`/triggers/${liveTrigger.id}?edit=1`}
					onClick={onPlainClick(() => {
						setMode("edit");
					})}
				>
					{tc("edit")}
				</HeaderPrimaryButton>}
				{liveTrigger.canManage && (
					<DropdownMenu
						items={[
							{
								label: liveTrigger.archivedAt
									? tt("actions.unarchive")
									: tt("actions.archive"),
								icon: liveTrigger.archivedAt ? (
									<ArchiveRestore />
								) : (
									<Archive />
								),
								onClick: () => {
									void archiveTriggers(
										[liveTrigger.id],
										!liveTrigger.archivedAt,
									);
								},
							},
							{ separator: true as const },
							{
								label: tt("deleteDialog.confirm"),
								icon: <Trash2 />,
								destructive: true,
								onClick: () => {
									void handleDelete();
								},
							},
						]}
					/>
				)}
			</SubpageHeader>

			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				<div className="flex min-w-0 shrink-0 flex-col gap-7 border-b border-border bg-background px-4 py-7 sm:px-7 md:flex-[1.05] md:shrink md:overflow-y-auto md:border-r md:border-b-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					<EditorHeader
						title={liveTrigger.name}
						subtitle={
							<>
								<Switch
									checked={liveTrigger.isActive}
									onCheckedChange={handleToggleActive}
									disabled={!liveTrigger.canManage}
								/>
								<span
									className={`text-[13px] font-semibold ${
										liveTrigger.isActive
											? "text-success dark:text-emerald-400"
											: "text-meta dark:text-panel-dim"
									}`}
								>
									{liveTrigger.archivedAt
										? tt("status.archived")
										: liveTrigger.isActive
											? tt("status.active")
											: tt("status.paused")}
								</span>
								<span className="size-[3px] rounded-full bg-faint dark:bg-white/20" />
								<VisibilityBadge
									visibility={liveTrigger.visibility}
									teamIds={liveTrigger.teamIds}
								/>
								<span className="size-[3px] rounded-full bg-faint dark:bg-white/20" />
								<span className="text-[11px] text-meta dark:text-panel-dim">
									{!liveTrigger.isActive &&
									liveTrigger.runOnce &&
									liveTrigger.lastRunAt ? (
										t("ranOnce")
									) : liveTrigger.triggerType === "webhook" ? (
										liveTrigger.isActive ? (
											liveTrigger.runOnce ? (
												t("listeningOnce")
											) : (
												t("listening")
											)
										) : (
											t("webhookDisabled")
										)
									) : liveTrigger.isActive && liveTrigger.nextRunAt ? (
										t.rich(liveTrigger.runOnce ? "runsOnceAt" : "nextRunAt", {
											when: formatRunAt(
												liveTrigger.nextRunAt,
												liveTrigger.timezone,
											),
											mono: (chunks) => (
												<span className="font-mono">{chunks}</span>
											),
										})
									) : liveTrigger.isActive ? (
										t("nextRunPending")
									) : (
										t("noScheduledRuns")
									)}
								</span>
							</>
						}
					/>

					{!liveTrigger.modelAvailable && (
						<div className="mt-5 flex items-start gap-2.5 rounded-[10px] bg-warning-bg px-4 py-3 text-[13.5px] font-medium text-warning dark:bg-amber-950/30 dark:text-amber-400">
							<TriangleAlert className="mt-0.5 size-4 shrink-0" />
							{liveTrigger.modelId ? (
								<span>
									{t("modelUnavailable", {
										model: liveTrigger.modelDisplayName ?? liveTrigger.modelId,
									})}
								</span>
							) : (
								<span>{t("noModel")}</span>
							)}
						</div>
					)}

					{error && (
						<div className="rounded-[10px] bg-destructive/10 px-4 py-3 text-[13.5px] font-medium text-destructive">
							{error}
						</div>
					)}

					<TriggerSummaryBanner
						trigger={liveTrigger}
						agentName={agent?.name}
					/>

					<EditorSection label={t("agent")}>
						<AgentPicker
							value={liveTrigger.agentId}
							onChange={() => {}}
							disabled
						/>
					</EditorSection>

					<EditorSection label={t("settings")}>
						<TriggerSettingsSummary trigger={liveTrigger} />
					</EditorSection>

					<EditorSection label={t("instructions")}>
						<div className="flex flex-col rounded-[10px] border border-border bg-sidebar p-4 dark:bg-white/5">
							<div className="mb-4 flex shrink-0 flex-wrap items-center gap-2 border-b border-hairline pb-3.5 dark:border-white/5">
								<ModelPickerChip
									value={liveTrigger.modelId}
									onChange={() => {}}
									disabled
									unavailable={!liveTrigger.modelAvailable}
									unavailableLabel={liveTrigger.modelDisplayName}
									defaultOption={{
										label: defaultModel.label,
										modelId: defaultModel.modelId,
									}}
								/>
								<EffortPickerChip
									modelId={liveTrigger.modelId ?? defaultModel.modelId}
									value={
										liveTrigger.modelId
											? liveTrigger.reasoningEffort
											: defaultModel.reasoningEffort
									}
									disabled
								/>
							</div>
							<p className="whitespace-pre-wrap text-[12.5px] leading-[1.7] text-foreground">
								{liveTrigger.instructions}
							</p>
						</div>
					</EditorSection>
				</div>

				<div className="min-w-0 shrink-0 bg-sidebar px-4 py-7 sm:px-7 md:flex-1 md:shrink md:overflow-y-auto dark:bg-white/[0.02] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					<UnderlineTabs
						tabs={[
							{
								key: "frequency",
								label:
									liveTrigger.triggerType === "schedule"
										? tt("tabs.frequency")
										: tt("tabs.webhook"),
							},
							...triggerResourceTabs(agentState.agent, tt),
						]}
						value={rightTab}
						onChange={setRightTab}
						className="border-b border-border"
					/>

					<div className="pt-5">
						{rightTab !== "frequency" ? (
							<TriggerResources
								kind={rightTab}
								agentState={agentState}
								disabledMcpServerIds={liveTrigger.disabledMcpServerIds}
								disabledSkillIds={liveTrigger.disabledSkillIds}
								disabledSandboxIds={liveTrigger.disabledSandboxIds}
								disabledSubagentIds={liveTrigger.disabledSubagentIds}
								disabledMcpTools={liveTrigger.disabledMcpTools}
								readOnly
							/>
						) : (
							<div className="flex flex-col gap-7">
								{liveTrigger.triggerType === "schedule" && schedule ? (
									<div className="overflow-hidden rounded-[10px] border border-border bg-card">
										<div className="p-5">
											<p className="text-[15px] font-semibold text-foreground">
												{describeScheduleAt(schedule)}
											</p>
											<p className="mt-1 text-[11.5px] text-meta dark:text-panel-dim">
												{liveTrigger.timezone}
											</p>
										</div>
										<div className="border-t border-hairline px-4.5 pt-2.5 pb-1.5 dark:border-white/5">
											<div className="px-0.5 pb-1 text-[10.5px] font-semibold text-meta dark:text-panel-dim">
												{tt("nextRuns.title")}
											</div>
											<NextRunsCard
												bare
												cronExpression={liveTrigger.cronExpression}
												timezone={liveTrigger.timezone}
											/>
										</div>
									</div>
								) : liveTrigger.triggerType === "webhook" &&
								  liveTrigger.canManage ? (
									<div className="overflow-hidden rounded-[10px] border border-border bg-card">
										<div className="flex items-center gap-3 p-3">
											<code className="min-w-0 flex-1 rounded-md bg-sidebar px-3 py-2.5 text-[11.5px] leading-5 break-all text-foreground dark:bg-white/5">
												{liveTrigger.webhookUrl}
												{webhookQuerySuffix && (
													<span className="font-semibold text-foreground dark:text-foreground">
														{webhookQuerySuffix}
													</span>
												)}
											</code>
											<button
												type="button"
												onClick={() => {
													void handleCopyWebhook();
												}}
												className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3 text-[11.5px] font-semibold text-background transition-opacity hover:opacity-90"
											>
												{copied ? (
													<Check className="size-3.5" />
												) : (
													<Copy className="size-3.5" />
												)}
												{copied ? tc("copied") : tc("copy")}
											</button>
										</div>
										<label className="flex cursor-pointer items-center gap-3 border-t border-hairline px-4 py-3 dark:border-white/5">
											<Switch
												checked={waitForAnswer}
												onCheckedChange={setWaitForAnswer}
											/>
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-foreground">
													{t.rich("webhook.addParam", {
														param: "?wait=true",
														code: (chunks) => <code>{chunks}</code>,
													})}
												</span>
												<span className="block text-[11.5px] leading-5 text-meta dark:text-panel-dim">
													{waitForAnswer
														? t("webhook.waitOn")
														: t("webhook.waitOff")}
												</span>
											</span>
										</label>
										<label className="flex cursor-pointer items-center gap-3 border-t border-hairline px-4 py-3 dark:border-white/5">
											<Switch
												checked={appendInstructions}
												onCheckedChange={setAppendInstructions}
											/>
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-foreground">
													{t.rich("webhook.addParam", {
														param: "?append=true",
														code: (chunks) => <code>{chunks}</code>,
													})}
												</span>
												<span className="block text-[11.5px] leading-5 text-meta dark:text-panel-dim">
													{appendInstructions
														? t("webhook.appendOn")
														: t("webhook.appendOff")}
												</span>
											</span>
										</label>
										<div className="border-t border-hairline px-4 py-3 dark:border-white/5">
											<p className="text-[11.5px] leading-5 text-meta dark:text-panel-dim">
												{t.rich("webhook.payload", {
													code: (chunks) => <code>{chunks}</code>,
												})}
											</p>
										</div>
									</div>
								) : null}

								<EditorSection
									label={t("runHistory")}
									hint={t("runHistoryHint")}
								>
									<RunHistoryCard
										triggerId={liveTrigger.id}
										timezone={
											liveTrigger.triggerType === "schedule"
												? liveTrigger.timezone
												: Intl.DateTimeFormat().resolvedOptions().timeZone ||
													"UTC"
										}
									/>
								</EditorSection>
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
