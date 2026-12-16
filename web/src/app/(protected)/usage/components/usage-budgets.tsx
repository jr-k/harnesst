"use client";

import { Lock, Pencil, Plus, RotateCw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { getApiErrorMessage } from "@/lib/api/errors";
import { deleteUsageBudget, getUsageBudgets } from "@/lib/api/resources/usage";
import { formatMoney, formatPercent, formatRange } from "@/lib/usage/format";
import { cn } from "@/lib/utils";
import type { UsageBudgets, UsageBudgetStatus } from "@/types/usage";
import { BudgetTargetAvatar } from "./budget-target-avatar";
import { UsageBudgetDialog, scopeNeedsTarget } from "./usage-budget-dialog";

const PANEL = "rounded-2xl border border-hairline bg-white dark:border-white/10 dark:bg-card";

const ADD_BUTTON =
	"flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input px-3 py-1.5 text-[13px] font-semibold text-foreground transition-colors hover:border-border-hover dark:border-white/10 dark:hover:border-white/20";

type Tone = "over" | "risk" | "ok";

function toneOf(budget: UsageBudgetStatus): Tone {
	if (budget.spent >= budget.amount) return "over";
	return budget.projected > budget.amount ? "risk" : "ok";
}

const BAR_CLASS: Record<Tone, string> = {
	over: "bg-[#B04A3A]",
	risk: "bg-[#C27A3A]",
	ok: "bg-primary",
};

const STATUS_CLASS: Record<Tone, string> = {
	over: "text-[#B04A3A] dark:text-red-300",
	risk: "text-warning dark:text-amber-300",
	ok: "text-success dark:text-emerald-300",
};

export function UsageBudgetsPanel({ reloadKey }: { reloadKey: number }) {
	const t = useTranslations("usage.budgets");
	const tc = useTranslations("common");
	const confirm = useConfirmDialog();
	const [data, setData] = useState<UsageBudgets | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [retryKey, setRetryKey] = useState(0);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<UsageBudgetStatus | null>(null);

	useEffect(() => {
		let cancelled = false;
		getUsageBudgets()
			.then((next) => {
				if (cancelled) return;
				setData(next);
				setError(null);
			})
			.catch((caught: unknown) => {
				if (!cancelled) setError(getApiErrorMessage(caught, t("loadFailed")));
			});
		return () => {
			cancelled = true;
		};
	}, [reloadKey, retryKey, t]);

	const currency = data?.currency.code ?? "EUR";

	const label = (budget: UsageBudgetStatus) => {
		const subject = !scopeNeedsTarget(budget.scope)
			? t("scope", { scope: budget.scope })
			: t("scopedTarget", {
					scope: budget.scope,
					target: budget.targetLabel ?? t("deletedTarget"),
				});
		return { title: budget.name ?? subject, subject };
	};

	const openEditor = (budget: UsageBudgetStatus | null) => {
		setEditing(budget);
		setDialogOpen(true);
	};

	const remove = async (budget: UsageBudgetStatus) => {
		const confirmed = await confirm({
			title: t("deleteTitle"),
			description: t("deleteDescription", { name: label(budget).title }),
			confirmLabel: tc("delete"),
			destructive: true,
		});
		if (!confirmed) return;
		try {
			await deleteUsageBudget(budget.id);
			setData((current) =>
				current
					? { ...current, budgets: current.budgets.filter((item) => item.id !== budget.id) }
					: current,
			);
			toast.success(t("deleted"));
		} catch (caught) {
			toast.error(getApiErrorMessage(caught, t("deleteFailed")));
		}
	};

	return (
		<section className={PANEL}>
			<div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4">
				<div>
					<h2 className="text-[15px] font-bold text-foreground">{t("title")}</h2>
					<p className="mt-0.5 max-w-[620px] text-[12.5px] text-meta dark:text-panel-dim">
						{t("description")}
					</p>
				</div>
				{data && data.budgets.length > 0 && (
					<button
						type="button"
						className={ADD_BUTTON}
						onClick={() => {
							openEditor(null);
						}}
					>
						<Plus className="size-3.5" />
						{t("add")}
					</button>
				)}
			</div>

			{error && !data ? (
				<div className="flex flex-col items-center gap-3 border-t border-hairline px-6 py-8 text-center dark:border-white/5">
					<p className="text-[13px] text-body dark:text-panel-body">{error}</p>
					<button
						type="button"
						className={ADD_BUTTON}
						onClick={() => {
							setRetryKey((key) => key + 1);
						}}
					>
						<RotateCw className="size-3.5" />
						{tc("retry")}
					</button>
				</div>
			) : !data ? (
				<div className="mx-5 mb-5 h-14 animate-pulse rounded-[8px] bg-hover dark:bg-white/5" />
			) : data.budgets.length === 0 ? (
				<div className="flex flex-col items-center gap-3 border-t border-hairline px-6 py-8 text-center dark:border-white/5">
					<p className="max-w-[460px] text-[13px] text-body dark:text-panel-body">{t("empty")}</p>
					<button
						type="button"
						className={ADD_BUTTON}
						onClick={() => {
							openEditor(null);
						}}
					>
						<Plus className="size-3.5" />
						{t("add")}
					</button>
				</div>
			) : (
				<ul>
					{data.budgets.map((budget) => {
						const { title, subject } = label(budget);
						const tone = toneOf(budget);
						const used = budget.spent / budget.amount;
						const projected = budget.projected / budget.amount;
						const perUser = budget.scope === "per_user";
						const top = budget.members[0];
						return (
							<li
								key={budget.id}
								className="group grid grid-cols-1 items-center gap-x-6 gap-y-3 border-t border-hairline px-5 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_220px_60px] dark:border-white/5"
							>
								<div className="min-w-0">
									<div className="flex min-w-0 items-center gap-2">
										<BudgetTargetAvatar
											scope={budget.scope}
											targetKey={budget.target}
											label={budget.targetLabel ?? title}
											vendor={budget.vendor}
											appearance={budget.targetAppearance}
										/>
										<span
											className={cn(
												"truncate text-[13.5px] font-semibold text-foreground",
												budget.targetMissing && "text-meta line-through",
											)}
										>
											{title}
										</span>
										{budget.blocking && (
											<Lock
												className="size-3.5 shrink-0 text-meta dark:text-panel-dim"
												aria-label={t("blockingTag")}
											/>
										)}
									</div>
									<div className="mt-0.5 truncate text-[12px] text-meta dark:text-panel-dim">
										{[
											budget.name ? subject : null,
											t("period", { period: budget.period }),
											formatRange(budget.periodStart, budget.periodEnd),
											budget.blocking ? t("blockingTag") : null,
										]
											.filter(Boolean)
											.join(" / ")}
									</div>
								</div>

								<div className="min-w-0">
									<div className="relative h-2 overflow-hidden rounded-full bg-hairline dark:bg-white/10">
										<div
											className={cn("absolute inset-y-0 left-0 rounded-full opacity-25", BAR_CLASS[tone])}
											style={{ width: `${Math.min(projected, 1) * 100}%` }}
										/>
										<div
											className={cn("absolute inset-y-0 left-0 rounded-full", BAR_CLASS[tone])}
											style={{ width: `${Math.min(used, 1) * 100}%` }}
										/>
									</div>
									<div className="mt-1.5 flex justify-between gap-3 text-[11.5px] tabular-nums text-meta dark:text-panel-dim">
										<span className="truncate">
											{perUser && top
												? t("highest", { name: top.label, percent: formatPercent(used) })
												: t("used", { percent: formatPercent(used) })}
										</span>
										<span className="shrink-0">
											{t("projected", { amount: formatMoney(budget.projected, currency) })}
										</span>
									</div>
								</div>

								<div className="text-left md:text-right">
									<div className="font-mono text-[13.5px] font-semibold tabular-nums text-foreground">
										{formatMoney(budget.spent, currency)}
										<span className="font-sans text-[12px] font-normal text-meta">
											{" "}
											{t("of", { amount: formatMoney(budget.amount, currency) })}
										</span>
									</div>
									<div className={cn("text-[12px] font-medium", STATUS_CLASS[tone])}>
										{perUser && budget.membersOver > 0
											? budget.blocking
												? t("membersBlocked", { count: budget.membersOver })
												: t("membersOver", { count: budget.membersOver })
											: budget.blocking && tone === "over"
												? t("blocked")
												: t("status", { tone })}
									</div>
								</div>

								<div className="flex items-center gap-0.5 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100">
									<button
										type="button"
										aria-label={t("edit")}
										className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/5"
										onClick={() => {
											openEditor(budget);
										}}
									>
										<Pencil className="size-3.5" />
									</button>
									<button
										type="button"
										aria-label={tc("delete")}
										className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-[#B04A3A] dark:hover:bg-white/5"
										onClick={() => {
											void remove(budget);
										}}
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							</li>
						);
					})}
				</ul>
			)}

			<UsageBudgetDialog
				open={dialogOpen}
				onOpenChange={setDialogOpen}
				budget={editing}
				currency={currency}
				onSaved={setData}
			/>
		</section>
	);
}
