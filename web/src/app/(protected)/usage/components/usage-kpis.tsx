"use client";

import { useTranslations } from "next-intl";
import { Money, TokenBar, TrendChip } from "@/components/usage/usage-badge";
import { formatCount, formatMoney, formatTokens } from "@/lib/usage/format";
import type { UsageTotals } from "@/types/usage";

const CARD =
	"flex min-w-0 flex-col rounded-2xl border border-hairline bg-white p-5 dark:border-white/10 dark:bg-card";

function Kpi({
	label,
	value,
	current,
	previous,
	children,
}: {
	label: string;
	value: React.ReactNode;
	current?: number;
	previous?: number;
	children?: React.ReactNode;
}) {
	return (
		<div className={CARD}>
			<div className="text-[12.5px] font-medium text-meta dark:text-panel-dim">{label}</div>
			<div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
				<span className="font-display text-[28px] leading-none font-semibold tabular-nums text-foreground">
					{value}
				</span>
				{current !== undefined && previous !== undefined && (
					<TrendChip current={current} previous={previous} />
				)}
			</div>
			<div className="mt-auto pt-3 text-[12px] leading-[1.5] text-meta dark:text-panel-dim">
				{children}
			</div>
		</div>
	);
}

export function UsageKpis({
	totals,
	previousTotals,
	currency,
	days,
	compare,
}: {
	totals: UsageTotals;
	previousTotals: UsageTotals;
	currency: string;
	days: number;
	/** False for all time: there is no previous period. */
	compare: boolean;
}) {
	const t = useTranslations("usage.kpis");
	const perCall = totals.calls ? totals.cost / totals.calls : 0;
	return (
		<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
			<Kpi
				label={t("spend")}
				value={<Money totals={totals} currency={currency} />}
				current={compare ? totals.cost : undefined}
				previous={compare ? previousTotals.cost : undefined}
			>
				{compare ? (
					t.rich("previousSpend", {
						days,
						money: () => <Money totals={previousTotals} currency={currency} />,
					})
				) : (
					t("perDay", { amount: formatMoney(totals.cost / Math.max(days, 1), currency) })
				)}
			</Kpi>
			<Kpi
				label={t("tokens")}
				value={formatTokens(totals.tokens.total)}
				current={compare ? totals.tokens.total : undefined}
				previous={compare ? previousTotals.tokens.total : undefined}
			>
				<TokenBar totals={totals} />
			</Kpi>
			<Kpi
				label={t("modelCalls")}
				value={formatCount(totals.calls)}
				current={compare ? totals.calls : undefined}
				previous={compare ? previousTotals.calls : undefined}
			>
				{totals.calls > 0 ? (
					<>
						{t("perCall", {
							amount: formatMoney(perCall, currency),
							tokens: formatTokens(Math.round(totals.tokens.total / totals.calls)),
						})}
						{totals.unpricedCalls > 0 && (
							<span className="block">
								{t("unpricedCalls", { count: totals.unpricedCalls })}
							</span>
						)}
					</>
				) : (
					t("noCalls")
				)}
			</Kpi>
			<Kpi
				label={t("dailyAverage")}
				value={formatMoney(totals.cost / Math.max(days, 1), currency)}
			>
				{t("overDays", { count: days })}
			</Kpi>
		</div>
	);
}
