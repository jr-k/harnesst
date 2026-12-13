"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { getUsageReport } from "@/lib/api/resources/usage";
import {
	formatCount,
	formatMoney,
	formatPercent,
	formatTokens,
	isoDate,
	parseIsoDate,
} from "@/lib/usage/format";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import type { UsageReport, UsageSeriesPoint } from "@/types/usage";
import { SettingsGroup, SettingsSection } from "./settings-ui";

const WEEKS = 53;
const DAY_MS = 86_400_000;

/** Monday of the week, 52 weeks before the current one, through today. */
function activityRange(today: Date): { start: Date; end: Date } {
	const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
	const weekday = (end.getDay() + 6) % 7;
	const start = new Date(end);
	start.setDate(end.getDate() - weekday - (WEEKS - 1) * 7);
	return { start, end };
}

function daysBetween(from: Date, to: Date): number {
	return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

function formatDay(value: string, locale: string, withYear = true): string {
	return parseIsoDate(value).toLocaleDateString(locale, {
		month: "short",
		day: "numeric",
		...(withYear ? { year: "numeric" } : {}),
	});
}

interface Streak {
	length: number;
	start: string | null;
	end: string | null;
}

/** Longest run of active days, and the run that reaches today or yesterday. */
function streaks(series: UsageSeriesPoint[]): { current: Streak; longest: Streak } {
	let longest: Streak = { length: 0, start: null, end: null };
	let run: Streak = { length: 0, start: null, end: null };
	for (const point of series) {
		if (point.calls > 0) {
			run = {
				length: run.length + 1,
				start: run.start ?? point.start,
				end: point.start,
			};
			if (run.length > longest.length) longest = run;
		} else {
			run = { length: 0, start: null, end: null };
		}
	}
	const last = series.at(-1);
	const previous = series.at(-2);
	const current =
		last && (last.calls > 0 || (previous?.calls ?? 0) > 0)
			? run.length > 0
				? run
				: streakEndingAt(series, series.length - 2)
			: { length: 0, start: null, end: null };
	return { current, longest };
}

function streakEndingAt(series: UsageSeriesPoint[], index: number): Streak {
	let start = index;
	while (start > 0 && series[start - 1].calls > 0) start -= 1;
	return {
		length: index - start + 1,
		start: series[start].start,
		end: series[index].start,
	};
}

/** Quartile thresholds of the active days, so the colors follow the user's own range. */
function levelThresholds(series: UsageSeriesPoint[]): number[] {
	const values = series
		.map((point) => point.tokens)
		.filter((tokens) => tokens > 0)
		.sort((a, b) => a - b);
	if (values.length === 0) return [];
	return [0.25, 0.5, 0.75].map(
		(quantile) => values[Math.min(values.length - 1, Math.floor(values.length * quantile))],
	);
}

function levelOf(point: UsageSeriesPoint | undefined, thresholds: number[]): number {
	if (!point || (point.tokens <= 0 && point.calls <= 0)) return 0;
	return 1 + thresholds.filter((threshold) => point.tokens > threshold).length;
}

const LEVEL_CLASSES = [
	"bg-black/[0.06] dark:bg-white/[0.06]",
	"bg-brand/25",
	"bg-brand/45",
	"bg-brand/70",
	"bg-brand",
];

function StatCard({
	label,
	value,
	detail,
}: {
	label: string;
	value: string;
	detail: string;
}) {
	return (
		<div className="min-w-0 rounded-[12px] border border-border bg-card px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.025]">
			<p className="truncate text-[12px] text-subtle dark:text-panel-body">{label}</p>
			<p className="mt-1 truncate font-display text-[21px] font-semibold tracking-[-0.02em] text-foreground tabular-nums">
				{value}
			</p>
			<p className="mt-0.5 truncate text-[11.5px] text-meta dark:text-panel-dim">
				{detail}
			</p>
		</div>
	);
}

function ActivityHeatmap({
	series,
	start,
}: {
	series: UsageSeriesPoint[];
	start: Date;
}) {
	const t = useTranslations("settings.overview.heatmap");
	const locale = useLocale();
	const byDate = useMemo(
		() => new Map(series.map((point) => [point.start, point])),
		[series],
	);
	const thresholds = useMemo(() => levelThresholds(series), [series]);
	const todayIndex = series.length - 1;

	const weeks = Array.from({ length: WEEKS }, (_, week) =>
		Array.from({ length: 7 }, (_, weekday) => {
			const date = new Date(start);
			date.setDate(start.getDate() + week * 7 + weekday);
			return date;
		}),
	);
	const monthLabels = weeks.map((days, week) => {
		const first = days[0];
		const previous = weeks[week - 1]?.[0];
		if (week === 0 ? first.getDate() > 21 : previous?.getMonth() === first.getMonth()) {
			return null;
		}
		return first.toLocaleDateString(locale, { month: "short" });
	});
	// 2024-01-01 is a Monday.
	const weekdayLabel = (day: number) =>
		new Date(2024, 0, day).toLocaleDateString(locale, { weekday: "short" });

	return (
		<div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
			<div className="min-w-[620px]">
				<div
					className="mb-1.5 grid gap-[3px] pl-8 text-[10.5px] text-meta dark:text-panel-dim"
					style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
				>
					{monthLabels.map((label, week) => (
						<span key={week} className="overflow-visible whitespace-nowrap">
							{label}
						</span>
					))}
				</div>
				<div className="flex gap-[3px]">
					<div className="grid w-8 shrink-0 grid-rows-7 gap-[3px] text-[10px] text-meta dark:text-panel-dim">
						{[weekdayLabel(1), "", weekdayLabel(3), "", weekdayLabel(5), "", ""].map((label, index) => (
							<span key={index} className="flex items-center leading-none">
								{label}
							</span>
						))}
					</div>
					<div
						className="grid flex-1 gap-[3px]"
						style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
					>
						{weeks.map((days, week) => (
							<div key={week} className="grid grid-rows-7 gap-[3px]">
								{days.map((date) => {
									const key = isoDate(date);
									const index = daysBetween(start, date);
									if (index > todayIndex) {
										return <span key={key} className="aspect-square" />;
									}
									const point = byDate.get(key);
									const level = levelOf(point, thresholds);
									const label = point
										? t("day", {
												tokens: formatTokens(point.tokens),
												calls: formatCount(point.calls),
												count: point.calls,
												date: formatDay(key, locale),
											})
										: t("noActivity", { date: formatDay(key, locale) });
									return (
										<span
											key={key}
											title={label}
											aria-label={label}
											className={cn(
												"aspect-square rounded-[3px] transition-transform hover:scale-125",
												LEVEL_CLASSES[level],
											)}
										/>
									);
								})}
							</div>
						))}
					</div>
				</div>
				<div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-meta dark:text-panel-dim">
					{t("less")}
					{LEVEL_CLASSES.map((levelClass) => (
						<span key={levelClass} className={cn("size-[11px] rounded-[3px]", levelClass)} />
					))}
					{t("more")}
				</div>
			</div>
		</div>
	);
}

function OverviewRow({
	label,
	value,
	icon,
}: {
	label: string;
	value: React.ReactNode;
	icon?: React.ReactNode;
}) {
	return (
		<div className="flex items-center gap-3 px-4 py-3">
			<span className="min-w-0 flex-1 truncate text-[13px] text-subtle dark:text-panel-body">
				{label}
			</span>
			<span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-foreground">
				{icon}
				<span className="truncate">{value}</span>
			</span>
		</div>
	);
}

/** Personal activity over the last year: totals, streaks, heatmap and favorites. */
export function ProfileOverview() {
	const t = useTranslations("settings.overview");
	const locale = useLocale();
	const agents = useAgentsStore((state) => state.agents);
	const [report, setReport] = useState<UsageReport | null>(null);
	const [failed, setFailed] = useState(false);
	const range = useMemo(() => activityRange(new Date()), []);

	useEffect(() => {
		let cancelled = false;
		getUsageReport({
			scope: "personal",
			granularity: "day",
			start: isoDate(range.start),
			end: isoDate(range.end),
		})
			.then((value) => {
				if (!cancelled) setReport(value);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [range]);

	const stats = useMemo(() => {
		if (!report) return null;
		const series = report.series;
		const record = series.reduce<UsageSeriesPoint | null>(
			(best, point) => (point.tokens > (best?.tokens ?? 0) ? point : best),
			null,
		);
		const weekdayTotals = Array.from({ length: 7 }, () => 0);
		for (const point of series) {
			weekdayTotals[parseIsoDate(point.start).getDay()] += point.tokens;
		}
		const busiestWeekday = weekdayTotals.indexOf(Math.max(...weekdayTotals));
		const busiestWeekdayDate = new Date(2024, 0, 7 + busiestWeekday);
		return {
			record,
			activeDays: series.filter((point) => point.calls > 0).length,
			...streaks(series),
			busiestWeekday:
				weekdayTotals[busiestWeekday] > 0
					? busiestWeekdayDate.toLocaleDateString(locale, { weekday: "long" })
					: null,
		};
	}, [report, locale]);

	if (failed) {
		return (
			<SettingsSection title={t("activity.title")}>
				<div className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
					{t("activity.loadError")}
				</div>
			</SettingsSection>
		);
	}

	if (!report || !stats) {
		return (
			<div className="mb-8 space-y-3">
				<div className="grid grid-cols-2 gap-3 md:grid-cols-5">
					{Array.from({ length: 5 }, (_, index) => (
						<div
							key={index}
							className="h-[92px] animate-pulse rounded-[12px] border border-border bg-card dark:border-white/[0.07] dark:bg-white/[0.025]"
						/>
					))}
				</div>
				<div className="h-[210px] animate-pulse rounded-[12px] border border-border bg-card dark:border-white/[0.07] dark:bg-white/[0.025]" />
			</div>
		);
	}

	const topVendor = report.breakdowns.vendor?.[0];
	const topModel = report.breakdowns.model?.[0];
	const topAgents = (report.breakdowns.agent ?? [])
		.filter((row) => row.key !== null && row.tokens > 0)
		.slice(0, 5);
	const { current, longest, record } = stats;

	return (
		<>
			<div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-5">
				<StatCard
					label={t("stats.tokens")}
					value={formatTokens(report.totals.tokens.total)}
					detail={t("stats.overAYear")}
				/>
				<StatCard
					label={t("stats.recordDay")}
					value={record ? formatTokens(record.tokens) : t("noneYet")}
					detail={record ? formatDay(record.start, locale) : t("stats.noActivity")}
				/>
				<StatCard
					label={t("stats.modelCalls")}
					value={formatTokens(report.totals.calls)}
					detail={t("stats.overAYear")}
				/>
				<StatCard
					label={t("stats.currentStreak")}
					value={t("stats.days", { count: current.length })}
					detail={
						current.start
							? t("stats.since", { date: formatDay(current.start, locale, false) })
							: t("stats.startOne")
					}
				/>
				<StatCard
					label={t("stats.longestStreak")}
					value={t("stats.days", { count: longest.length })}
					detail={
						longest.start && longest.end
							? t("stats.range", {
									start: formatDay(longest.start, locale, false),
									end: formatDay(longest.end, locale, false),
								})
							: t("stats.noActivity")
					}
				/>
			</div>

			<SettingsSection
				title={t("activity.title")}
				description={t("activity.description", { count: stats.activeDays })}
			>
				<div className="px-4 pt-4 pb-3.5">
					<ActivityHeatmap series={report.series} start={range.start} />
				</div>
			</SettingsSection>

			<div className="mb-8 grid gap-6 md:grid-cols-2">
				<SettingsSection title={t("summary.title")} className="mb-0">
					<OverviewRow
						label={t("summary.topProvider")}
						icon={
							topVendor?.vendor ? (
								<ModelSelectorLogo provider={topVendor.vendor} className="size-3.5" />
							) : undefined
						}
						value={
							topVendor
								? `${topVendor.label} / ${formatPercent(topVendor.share)}`
								: t("noneYet")
						}
					/>
					<OverviewRow
						label={t("summary.topModel")}
						value={topModel?.label ?? t("noneYet")}
					/>
					<OverviewRow
						label={t("summary.mostActiveDay")}
						value={stats.busiestWeekday ?? t("noneYet")}
					/>
					<OverviewRow
						label={t("summary.spend")}
						value={formatMoney(report.totals.cost, report.currency.code)}
					/>
				</SettingsSection>
				<SettingsSection title={t("agents.title")} className="mb-0" bare>
					<SettingsGroup>
						{topAgents.length === 0 ? (
							<div className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
								{t("agents.empty")}
							</div>
						) : (
							topAgents.map((row) => {
								const agent = agents.find((item) => item.id === row.key);
								return (
									<div key={row.key} className="flex items-center gap-3 px-4 py-2.5">
										<AgentAvatar
											agentId={agent?.id}
											name={agent?.name ?? row.label}
											emoji={agent?.emoji}
											color={agent?.color}
											imageRevision={agent?.imageRevision}
											size="2xs"
										/>
										<span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
											{row.label}
										</span>
										<span className="font-mono text-[12px] text-subtle tabular-nums dark:text-panel-body">
											{formatTokens(row.tokens)}
										</span>
									</div>
								);
							})
						)}
					</SettingsGroup>
				</SettingsSection>
			</div>
		</>
	);
}
