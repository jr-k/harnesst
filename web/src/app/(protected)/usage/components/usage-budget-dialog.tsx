"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AsyncSearchSelect, type AsyncSearchOption } from "@/components/ui/async-search-select";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	createUsageBudget,
	searchUsageBudgetTargets,
	updateUsageBudget,
} from "@/lib/api/resources/usage";
import { formatMoney } from "@/lib/usage/format";
import type {
	UsageBudgetPeriod,
	UsageBudgetScope,
	UsageBudgets,
	UsageBudgetStatus,
} from "@/types/usage";

export const BUDGET_SCOPES: UsageBudgetScope[] = [
	"workspace",
	"per_user",
	"team",
	"user",
	"agent",
	"project",
	"trigger",
	"model",
	"vendor",
	"mcp",
	"skill",
];

export const BUDGET_PERIODS: UsageBudgetPeriod[] = ["day", "week", "month", "quarter", "year"];

export function scopeNeedsTarget(scope: UsageBudgetScope): boolean {
	return scope !== "workspace" && scope !== "per_user";
}

export function UsageBudgetDialog({
	open,
	onOpenChange,
	budget,
	currency,
	onSaved,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The budget to edit; null to create one. */
	budget: UsageBudgetStatus | null;
	currency: string;
	onSaved: (budgets: UsageBudgets) => void;
}) {
	const t = useTranslations("usage.budgets");
	const tc = useTranslations("common");
	const [name, setName] = useState("");
	const [scope, setScope] = useState<UsageBudgetScope>("workspace");
	const [target, setTarget] = useState<AsyncSearchOption | null>(null);
	const [period, setPeriod] = useState<UsageBudgetPeriod>("month");
	const [amount, setAmount] = useState("");
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!open) return;
		setName(budget?.name ?? "");
		setScope(budget?.scope ?? "workspace");
		setTarget(
			budget?.target
				? { value: budget.target, label: budget.targetLabel ?? t("deletedTarget") }
				: null,
		);
		setPeriod(budget?.period ?? "month");
		setAmount(budget ? String(budget.amount) : "");
	}, [open, budget, t]);

	const loadTargets = useCallback(
		async (query: string, signal: AbortSignal) =>
			(await searchUsageBudgetTargets(scope, query, signal)).map((option) => ({
				value: option.key,
				label: option.label,
			})),
		[scope],
	);

	const needsTarget = scopeNeedsTarget(scope);
	const parsedAmount = Number(amount.replace(",", "."));
	const amountValid = amount.trim() !== "" && Number.isFinite(parsedAmount) && parsedAmount > 0;
	const valid = amountValid && (!needsTarget || target !== null);

	const handleSave = async () => {
		setSaving(true);
		const payload = {
			name: name.trim() || null,
			scope,
			target: needsTarget ? (target?.value ?? null) : null,
			period,
			amount: parsedAmount,
		};
		try {
			const saved = budget
				? await updateUsageBudget(budget.id, payload)
				: await createUsageBudget(payload);
			toast.success(budget ? t("updated") : t("created"));
			onSaved(saved);
			onOpenChange(false);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{budget ? t("editTitle") : t("createTitle")}</DialogTitle>
					<DialogDescription>{t("dialogDescription")}</DialogDescription>
				</DialogHeader>

				<form
					className="grid gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						void handleSave();
					}}
				>
					<div className="grid gap-1.5">
						<Label htmlFor="budget-scope">{t("appliesTo")}</Label>
						<Select
							id="budget-scope"
							value={scope}
							options={BUDGET_SCOPES.map((key) => ({
								value: key,
								label: t("scope", { scope: key }),
								description: t("scopeHint", { scope: key }),
							}))}
							onChange={(next) => {
								setScope(next);
								setTarget(null);
							}}
							className="h-9"
						/>
					</div>

					{needsTarget && (
						<div className="grid gap-1.5">
							<Label>{t("scope", { scope })}</Label>
							<AsyncSearchSelect
								key={scope}
								hideLabel
								label={t("scope", { scope })}
								value={target?.value ?? null}
								selectedOption={target}
								placeholder={t("targetPlaceholder", { scope })}
								emptyValueLabel={t("targetPlaceholder", { scope })}
								loadOptions={loadTargets}
								onChange={(_, option) => {
									setTarget(option);
								}}
							/>
						</div>
					)}

					<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
						<div className="grid gap-1.5">
							<Label htmlFor="budget-period">{t("periodLabel")}</Label>
							<Select
								id="budget-period"
								value={period}
								options={BUDGET_PERIODS.map((key) => ({
									value: key,
									label: t("period", { period: key }),
								}))}
								onChange={setPeriod}
								className="h-9"
							/>
						</div>
						<div className="grid gap-1.5">
							<Label htmlFor="budget-amount">{t("amount", { currency })}</Label>
							<Input
								id="budget-amount"
								inputMode="decimal"
								placeholder="300"
								value={amount}
								aria-invalid={amount.trim() !== "" && !amountValid}
								onChange={(event) => {
									setAmount(event.target.value);
								}}
							/>
						</div>
					</div>

					<div className="grid gap-1.5">
						<Label htmlFor="budget-name">{t("nameLabel")}</Label>
						<Input
							id="budget-name"
							placeholder={t("namePlaceholder")}
							value={name}
							maxLength={255}
							onChange={(event) => {
								setName(event.target.value);
							}}
						/>
					</div>

					{valid && (
						<p className="rounded-[8px] border border-hairline bg-hover px-3 py-2.5 text-[12.5px] leading-[1.55] text-body dark:border-white/10 dark:bg-white/[0.04] dark:text-panel-body">
							{t("meaning", {
								amount: formatMoney(parsedAmount, currency),
								period,
								scope,
								target: target?.label ?? "",
							})}
						</p>
					)}

					<DialogFooter>
						<DialogButton
							variant="outline"
							onClick={() => {
								onOpenChange(false);
							}}
						>
							{tc("cancel")}
						</DialogButton>
						<DialogButton type="submit" disabled={!valid || saving}>
							{saving ? tc("saving") : tc("save")}
						</DialogButton>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
