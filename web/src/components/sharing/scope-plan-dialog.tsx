"use client";

import { useCallback, useRef, useState } from "react";
import {
	AlarmClock,
	AlertTriangle,
	ArrowRight,
	Bot,
	Folder,
	Info,
	ScrollText,
	Server,
	type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as sharingApi from "@/lib/api/resources/sharing";
import { cn } from "@/lib/utils";
import type {
	ScopeChange,
	ScopeChangeRole,
	ScopePlan,
	ScopePlanItem,
	ScopeResourceKind,
} from "@/types/sharing";

/**
 * `proceed`: only the requested resource changes, the caller saves it as
 * usual. `applied`: the plan, requested change included, is already saved.
 */
export type ScopeChangeOutcome = "proceed" | "applied" | "cancelled";

type KindKey = "agent" | "project" | "trigger" | "mcpServer" | "skill";

const KIND_META: Record<ScopeResourceKind, { key: KindKey; Icon: LucideIcon }> = {
	agent: { key: "agent", Icon: Bot },
	project: { key: "project", Icon: Folder },
	trigger: { key: "trigger", Icon: AlarmClock },
	mcp_server: { key: "mcpServer", Icon: Server },
	skill: { key: "skill", Icon: ScrollText },
};

const ROLE_CLASS: Record<ScopeChangeRole, string> = {
	target: "bg-hover text-foreground dark:bg-white/10 dark:text-foreground",
	required: "bg-warning-bg text-warning",
	suggested: "bg-hover text-subtle dark:bg-white/10 dark:text-panel-body",
};

function PlanRow({ item }: { item: ScopePlanItem }) {
	const t = useTranslations("sharing.scopePlan");
	const { key, Icon } = KIND_META[item.kind];
	return (
		<div
			className="flex items-start gap-2.5 border-b border-hairline py-2.5 pr-3 last:border-b-0 dark:border-white/5"
			style={{ paddingLeft: 12 + item.depth * 20 }}
		>
			<Icon className="mt-0.5 size-3.5 shrink-0 text-meta" />
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex min-w-0 items-center gap-2">
					<span className="truncate text-[12.5px] font-semibold text-foreground">
						{item.name}
					</span>
					<span className="shrink-0 text-[11px] text-meta">{t(`kinds.${key}`)}</span>
					<span
						className={cn(
							"ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
							ROLE_CLASS[item.role],
						)}
					>
						{t(`roles.${item.role}`)}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					<VisibilityBadge
						visibility={item.currentVisibility}
						teamIds={item.currentTeamIds}
						showTeams
					/>
					<ArrowRight className="size-3 shrink-0 text-meta" />
					<VisibilityBadge
						visibility={item.visibility}
						teamIds={item.teamIds}
						showTeams
					/>
				</div>
				{item.reason && (
					<p className="text-[11px] leading-[1.4] text-meta dark:text-panel-dim">
						{item.reason}
					</p>
				)}
				{!item.canManage && (
					<p className="flex items-center gap-1 text-[11px] leading-[1.4] text-warning">
						<AlertTriangle className="size-3 shrink-0" />
						{t("cannotManage")}
					</p>
				)}
			</div>
		</div>
	);
}

interface ScopePlanDialogProps {
	plan: ScopePlan;
	onResolve: (outcome: ScopeChangeOutcome) => void;
}

function ScopePlanDialog({ plan, onResolve }: ScopePlanDialogProps) {
	const t = useTranslations("sharing.scopePlan");
	const tc = useTranslations("common");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const target = plan.items.find((item) => item.role === "target");
	const blocked = plan.blockers.length > 0;
	const allChanges = plan.complete ?? plan.minimal;
	const requiredCount = plan.items.filter((item) => item.role === "required").length;
	const suggestedCount = plan.items.filter((item) => item.role === "suggested").length;
	const targetOnlyAllowed = !blocked && plan.complete !== null && plan.minimal.length === 1;
	const requiredOnlyAllowed = !blocked && plan.complete !== null && plan.minimal.length > 1;

	const apply = async (changes: ScopeChange[]) => {
		setBusy(true);
		setError(null);
		try {
			await sharingApi.applyScopeChanges(changes);
			onResolve("applied");
		} catch (err) {
			setError(getApiErrorMessage(err, t("applyFailed")));
			setBusy(false);
		}
	};

	const counts = { required: requiredCount, suggested: suggestedCount };
	const summary =
		requiredCount > 0 && suggestedCount > 0
			? t("summaryBoth", counts)
			: requiredCount > 0
				? t("summaryRequired", counts)
				: suggestedCount > 0
					? t("summarySuggested", counts)
					: null;
	const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !busy) onResolve("cancelled");
			}}
		>
			<DialogContent className="overflow-hidden p-0 sm:max-w-[600px]">
				<div className="border-b border-border bg-gradient-to-b from-hover to-card px-6 pb-5 pt-6 dark:border-white/10 dark:from-white/[0.04] dark:to-card">
					<DialogHeader>
						<DialogTitle>{t("title")}</DialogTitle>
						<DialogDescription>
							{target
								? summary
									? t.rich("descriptionWithSummary", {
											name: target.name,
											summary,
											strong,
										})
									: t.rich("description", { name: target.name, strong })
								: t("descriptionFallback")}
						</DialogDescription>
					</DialogHeader>
				</div>

				<div className="space-y-3 px-6 py-4">
					{plan.note && (
						<div className="flex items-start gap-2 rounded-[9px] bg-hover px-3.5 py-2.5 text-[12px] leading-[1.45] text-foreground dark:bg-white/5 dark:text-panel-dim">
							<Info className="mt-0.5 size-3.5 shrink-0" />
							{plan.note}
						</div>
					)}
					<div className="max-h-[46vh] overflow-y-auto rounded-[9px] border border-border dark:border-white/10">
						{plan.items.map((item) => (
							<PlanRow key={`${item.kind}:${item.id}`} item={item} />
						))}
					</div>
					{blocked && (
						<div className="rounded-[9px] bg-[#FBEFED] px-3.5 py-2.5 text-[12px] leading-[1.45] text-[#B04A3A] dark:bg-[#B04A3A]/10">
							<p className="font-semibold">{t("blocked")}</p>
							<ul className="mt-1 list-disc space-y-1 pl-4">
								{plan.blockers.map((blocker) => (
									<li key={blocker}>{blocker}</li>
								))}
							</ul>
						</div>
					)}
					{targetOnlyAllowed && (
						<p className="text-[11.5px] leading-[1.45] text-meta dark:text-panel-dim">
							{target
								? t("optionalHint", { name: target.name })
								: t("optionalHintFallback")}
						</p>
					)}
					{error && (
						<div className="rounded-[9px] bg-[#FBEFED] px-3.5 py-2.5 text-[12px] leading-[1.45] text-[#B04A3A] dark:bg-[#B04A3A]/10">
							{error}
						</div>
					)}
				</div>

				<DialogFooter className="flex-wrap border-t border-border px-6 py-4 dark:border-white/10">
					<DialogButton
						variant="outline"
						disabled={busy}
						onClick={() => {
							onResolve("cancelled");
						}}
					>
						{tc("cancel")}
					</DialogButton>
					{targetOnlyAllowed && target && (
						<DialogButton
							variant="outline"
							disabled={busy}
							onClick={() => {
								onResolve("proceed");
							}}
						>
							{t("onlyThis", { kind: KIND_META[target.kind].key })}
						</DialogButton>
					)}
					{requiredOnlyAllowed && (
						<DialogButton
							variant="outline"
							disabled={busy}
							onClick={() => {
								void apply(plan.minimal);
							}}
						>
							{t("skipSuggestions")}
						</DialogButton>
					)}
					{!blocked && (
						<DialogButton
							disabled={busy}
							onClick={() => {
								void apply(allChanges);
							}}
						>
							{busy ? t("applying") : t("apply", { count: allChanges.length })}
						</DialogButton>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Asks the backend what a visibility change implies and, when it touches
 * anything beyond the requested resource, lets the user review the whole
 * plan in a dialog before anything is saved. Render `dialog` once.
 */
export function useScopeChangePlanner() {
	const [plan, setPlan] = useState<ScopePlan | null>(null);
	const resolveRef = useRef<((outcome: ScopeChangeOutcome) => void) | null>(null);

	const requestScopeChange = useCallback(
		async (change: ScopeChange): Promise<ScopeChangeOutcome> => {
			const next = await sharingApi.planScopeChange(change);
			const onlyTarget =
				next.blockers.length === 0 &&
				next.complete === null &&
				next.note === null &&
				next.minimal.length <= 1;
			if (onlyTarget) return "proceed";
			resolveRef.current?.("cancelled");
			return new Promise<ScopeChangeOutcome>((resolve) => {
				resolveRef.current = resolve;
				setPlan(next);
			});
		},
		[],
	);

	const resolve = useCallback((outcome: ScopeChangeOutcome) => {
		resolveRef.current?.(outcome);
		resolveRef.current = null;
		setPlan(null);
	}, []);

	const dialog = plan ? <ScopePlanDialog plan={plan} onResolve={resolve} /> : null;
	return { requestScopeChange, dialog };
}
