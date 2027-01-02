"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
	Archive,
	ArchiveRestore,
	CircleCheck,
	Clock,
	Copy,
	MoreVertical,
	Pause,
	Pencil,
	Play,
	Repeat1,
	Trash2,
	TriangleAlert,
	Webhook,
} from "lucide-react";
import { TriggerModel } from "@/app/(protected)/triggers/components/trigger-model";
import { Trigger } from "@/types/triggers";
import { describeSchedule, parseCronExpression } from "@/lib/triggers/schedule";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useAgentsStore } from "@/stores/agents-store";
import { useTriggersStore } from "@/stores/triggers-store";
import { useArchiveTriggers } from "@/hooks/use-archive-triggers";
import { useRunTrigger } from "@/hooks/use-run-trigger";
import { LONG_PRESS_TARGET_CLASS, useLongPress } from "@/hooks/use-long-press";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import { UsageBadge } from "@/components/usage/usage-badge";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";

function BadgeHint({
	hint,
	children,
}: {
	hint: string;
	children: React.ReactElement;
}) {
	return (
		<Tooltip delayDuration={250}>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent
				side="top"
				sideOffset={6}
				className="max-w-64 px-2 py-1 text-[10.5px] font-medium shadow-[0_6px_20px_rgba(0,0,0,0.18)]"
			>
				{hint}
			</TooltipContent>
		</Tooltip>
	);
}

interface TriggerCardProps {
	trigger: Trigger;
	onDelete: (id: string) => void;
	onDuplicate: (trigger: Trigger) => void;
	canCreate: boolean;
	selected: boolean;
	selectionMode: boolean;
	onToggleSelection: (shiftKey: boolean) => void;
}

export default function TriggerCard({
	trigger,
	onDelete,
	onDuplicate,
	canCreate,
	selected,
	selectionMode,
	onToggleSelection,
}: TriggerCardProps) {
	const t = useTranslations("triggers.card");
	const tt = useTranslations("triggers");
	const tc = useTranslations("common");
	const router = useRouter();
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const runTrigger = useRunTrigger();
	const archiveTriggers = useArchiveTriggers();
	const agent = useAgentsStore((state) =>
		state.agents.find((a) => a.id === trigger.agentId),
	);

	const frequency =
		trigger.triggerType === "schedule"
			? describeSchedule(parseCronExpression(trigger.cronExpression))
			: tt("tabs.webhook");

	const handleRunNow = () => {
		runTrigger(trigger).catch((error: unknown) => {
			console.error("Error running trigger:", error);
			toast.error(getApiErrorMessage(error, tt("errors.runRetry")));
		});
	};

	const handleToggleActive = () => {
		updateTrigger(trigger.id, { isActive: !trigger.isActive }).catch(
			(error: unknown) => {
				console.error("Error updating trigger:", error);
				toast.error(tt("errors.updateRetry"));
			},
		);
	};

	const longPress = useLongPress();
	const pressProps = longPress.bind(
		trigger.canManage
			? () => {
					if (!selected) onToggleSelection(false);
				}
			: undefined,
	);

	return (
		<div
			className={`group flex h-full cursor-pointer flex-col gap-3 rounded-2xl border bg-white p-5 transition-[border-color,box-shadow] duration-[130ms] ease-out hover:shadow-[0_6px_18px_-4px_rgba(0,0,0,0.08)] dark:bg-card ${
				selected
					? "border-brand/45 shadow-[inset_0_0_0_1px_rgba(227,143,87,0.12)] dark:border-brand/60"
					: "border-hairline hover:border-hairline dark:border-white/10 dark:hover:border-white/20"
			} ${trigger.canManage ? LONG_PRESS_TARGET_CLASS : ""}`}
			{...pressProps}
			onClickCapture={longPress.onClickCapture}
			onClick={(event) => {
				if (selectionMode && trigger.canManage) {
					onToggleSelection(event.shiftKey);
					return;
				}
				router.push(`/triggers/${trigger.id}`);
			}}
		>
			{/* Head: metadata wraps beneath the identity on narrow cards. */}
			<div className="flex min-h-[30px] min-w-0 flex-wrap items-center gap-2.5">
				<SelectableLeading
					selected={selected}
					selectionMode={selectionMode}
					disabled={!trigger.canManage}
					label={tt("selectTrigger", { name: trigger.name })}
					onToggle={onToggleSelection}
					className="size-[18px]"
				>
					<span
						className={`block size-2 rounded-full ${
							trigger.isActive ? "bg-success" : "bg-ghost"
						}`}
					/>
				</SelectableLeading>
				<div className="min-w-[90px] flex-1 truncate font-[family-name:var(--font-jakarta-sans)] text-[17px] font-bold tracking-[-0.012em] text-ink dark:text-foreground">
					{trigger.name}
				</div>
				<div className="ml-auto flex max-w-full shrink-0 items-center gap-1.5">
					<VisibilityBadge
						visibility={trigger.visibility}
						teamIds={trigger.teamIds}
					/>
					{trigger.canManage && (
						<div
							onClick={(e) => {
								e.stopPropagation();
							}}
						>
							<DropdownMenu
								trigger={
									<button
										type="button"
										className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta opacity-100 transition-all hover:bg-hover hover:text-ink md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-hover data-[state=open]:opacity-100 dark:hover:bg-white/10 dark:hover:text-panel-button"
									>
										<MoreVertical className="size-[15px]" />
										<span className="sr-only">{t("options")}</span>
									</button>
								}
								items={[
							...(trigger.archivedAt
								? []
								: [
										{
											label: tt("actions.runNow"),
											icon: <Play />,
											onClick: handleRunNow,
										},
										{
											label: trigger.isActive
												? tt("actions.pause")
												: tt("actions.resume"),
											icon: trigger.isActive ? <Pause /> : <Play />,
											onClick: handleToggleActive,
										},
									]),
							{
								label: tc("edit"),
								icon: <Pencil />,
								href: `/triggers/${trigger.id}?edit=1`,
							},
							...(canCreate
								? [
										{
											label: tt("actions.duplicate"),
											icon: <Copy />,
											onClick: () => {
												onDuplicate(trigger);
											},
										},
									]
								: []),
							{
								label: trigger.archivedAt
									? tt("actions.unarchive")
									: tt("actions.archive"),
								icon: trigger.archivedAt ? <ArchiveRestore /> : <Archive />,
								onClick: () => {
									void archiveTriggers([trigger.id], !trigger.archivedAt);
								},
							},
							{ separator: true as const },
							{
								label: tc("delete"),
								icon: <Trash2 />,
								destructive: true,
								onClick: () => {
									onDelete(trigger.id);
								},
							},
								]}
							/>
						</div>
					)}
				</div>
			</div>

			{/* Instructions excerpt */}
			<p className="flex-1 font-[family-name:var(--font-dm-sans)] text-[13.5px] leading-[1.45] text-label dark:text-muted-foreground line-clamp-1">
				{trigger.instructions}
			</p>

			{/* Chips: agent, model, frequency */}
			<div className="flex flex-wrap gap-2 border-t border-hairline dark:border-white/5 pt-3.5">
				<div className="flex h-[30px] max-w-full min-w-0 items-center gap-1.75 rounded-[4px] border border-hairline bg-hover pl-1.5 pr-3 dark:border-white/10 dark:bg-white/5">
					<AgentAvatar
						agentId={agent?.id}
						name={agent?.name}
						imageRevision={agent?.imageRevision}
						color={agent?.color}
						emoji={agent?.emoji}
						size="xs"
						className="size-5! text-[11px]!"
					/>
					<span className="truncate font-[family-name:var(--font-dm-sans)] text-[12.5px] font-semibold text-subtle dark:text-white/80">
						{agent?.name ?? tt("unknownAgent")}
					</span>
				</div>
				<TriggerModel
					trigger={trigger}
					className="h-[30px] max-w-full rounded-[4px] border border-hairline bg-hover px-3 font-[family-name:var(--font-dm-sans)] text-[12.5px] font-medium text-subtle dark:border-white/10 dark:bg-white/5 dark:text-white/80"
				/>
				<div className="flex h-[30px] max-w-full min-w-0 items-center gap-1.5 rounded-[4px] border border-hairline bg-hover px-3 dark:border-white/10 dark:bg-white/5">
					{trigger.triggerType === "schedule" ? (
						<Clock className="size-[13px] shrink-0 text-label dark:text-muted-foreground" />
					) : (
						<Webhook className="size-[13px] shrink-0 text-label dark:text-muted-foreground" />
					)}
					<span className="truncate font-[family-name:var(--font-dm-sans)] text-[12.5px] font-medium text-subtle dark:text-white/80">
						{frequency}
					</span>
				</div>
				{trigger.runOnce && (
					<BadgeHint hint={t("runOnceHint")}>
						<div className="flex h-[30px] max-w-full min-w-0 items-center gap-1.5 rounded-[4px] border border-hairline bg-hover px-3 dark:border-white/10 dark:bg-white/5">
							<Repeat1 className="size-[13px] shrink-0 text-label dark:text-muted-foreground" />
							<span className="truncate font-[family-name:var(--font-dm-sans)] text-[12.5px] font-medium text-subtle dark:text-white/80">
								{tt("options.runOnce")}
							</span>
						</div>
					</BadgeHint>
				)}
				{trigger.autoComplete && (
					<BadgeHint hint={t("autoCompleteHint")}>
						<div className="flex h-[30px] max-w-full min-w-0 items-center gap-1.5 rounded-[4px] border border-hairline bg-hover px-3 dark:border-white/10 dark:bg-white/5">
							<CircleCheck className="size-[13px] shrink-0 text-label dark:text-muted-foreground" />
							<span className="truncate font-[family-name:var(--font-dm-sans)] text-[12.5px] font-medium text-subtle dark:text-white/80">
								{t("autoComplete")}
							</span>
						</div>
					</BadgeHint>
				)}
				{!trigger.modelAvailable && (
					<BadgeHint
						hint={
							trigger.modelId
								? t("modelUnavailableHint", {
										model: trigger.modelDisplayName ?? trigger.modelId,
									})
								: t("noModelHint")
						}
					>
						<div className="flex h-[30px] max-w-full min-w-0 items-center gap-1.5 rounded-[4px] border border-[#F0E4D3] bg-[#FDF6EC] px-3 dark:border-amber-400/20 dark:bg-amber-950/30">
							<TriangleAlert className="size-[13px] shrink-0 text-[#B4643C] dark:text-amber-400" />
							<span className="truncate font-[family-name:var(--font-dm-sans)] text-[12.5px] font-medium text-[#B4643C] dark:text-amber-400">
								{tt("modelUnavailable")}
							</span>
						</div>
					</BadgeHint>
				)}
				<UsageBadge
					dimension="trigger"
					id={trigger.id}
					title={trigger.name}
					hideWhenEmpty
					className="font-[family-name:var(--font-dm-sans)]"
				/>
			</div>
		</div>
	);
}
