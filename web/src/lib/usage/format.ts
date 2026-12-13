import { getActiveLocale, getTranslator } from "@/i18n/translator";
import type {
	UsageChannel,
	UsageGranularity,
	UsageTotals,
} from "@/types/usage";

export function browserTimeZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** Money in the display currency: "< €0.01" for dust, compact above 10k. */
export function formatMoney(
	amount: number,
	currency: string,
	options: { precise?: boolean } = {},
): string {
	if (amount > 0 && amount < 0.01 && !options.precise) {
		return `< ${formatMoney(0.01, currency)}`;
	}
	const compact = !options.precise && Math.abs(amount) >= 10_000;
	return new Intl.NumberFormat(getActiveLocale(), {
		style: "currency",
		currency,
		notation: compact ? "compact" : "standard",
		minimumFractionDigits: compact ? 0 : 2,
		maximumFractionDigits: options.precise ? 6 : compact ? 1 : 2,
	}).format(amount);
}

/** Token counts: "840", "12.4K", "3.1M". */
export function formatTokens(count: number): string {
	return new Intl.NumberFormat(getActiveLocale(), {
		notation: count >= 10_000 ? "compact" : "standard",
		maximumFractionDigits: 1,
	}).format(count);
}

export function formatCount(count: number): string {
	return new Intl.NumberFormat(getActiveLocale()).format(count);
}

/** Relative change, or null when there is nothing to compare with. */
export function relativeChange(current: number, previous: number): number | null {
	if (previous <= 0) return null;
	return (current - previous) / previous;
}

export function formatChange(change: number): string {
	return new Intl.NumberFormat(getActiveLocale(), {
		style: "percent",
		signDisplay: "exceptZero",
		maximumFractionDigits: 0,
	}).format(change);
}

/** A share in [0, 1] as a percentage. */
export function formatPercent(share: number, fractionDigits = 0): string {
	return new Intl.NumberFormat(getActiveLocale(), {
		style: "percent",
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
	}).format(share);
}

/** A total that leaves unpriced calls out reads as a lower bound. */
export function isPartial(totals: UsageTotals): boolean {
	return totals.unpricedCalls > 0 && totals.unpricedCalls < totals.calls;
}

/** Hues alternate so adjacent stacked series stay distinguishable on light and dark. */
export const CHART_PALETTE = ["#EBC635", "#3B9AE8", "#4CBF6B", "#F0605D", "#A35BD9", "#5B5FD9", "#F59E3B"];

export const CHART_MUTED = "#A3A3A3";

/** `labelKey` is a key of the `usage` namespace. */
export const CHANNEL_META = {
	web: { labelKey: "channels.web", color: CHART_PALETTE[0] },
	schedule: { labelKey: "channels.schedule", color: CHART_PALETTE[1] },
	webhook: { labelKey: "channels.webhook", color: CHART_PALETTE[2] },
	slack: { labelKey: "channels.slack", color: CHART_PALETTE[3] },
	api: { labelKey: "channels.api", color: CHART_PALETTE[4] },
	telegram: { labelKey: "channels.telegram", color: CHART_PALETTE[5] },
	whatsapp: { labelKey: "channels.whatsapp", color: CHART_PALETTE[6] },
	trigger: { labelKey: "channels.trigger", color: CHART_MUTED },
} as const satisfies Record<UsageChannel, { labelKey: string; color: string }>;

export const CHANNEL_ORDER: UsageChannel[] = [
	"web",
	"schedule",
	"webhook",
	"slack",
	"api",
	"telegram",
	"whatsapp",
	"trigger",
];

/** `YYYY-MM-DD` of a local date. */
export function isoDate(date: Date): string {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

/** Parse a `YYYY-MM-DD` as a local calendar date. */
export function parseIsoDate(value: string): Date {
	const [year, month, day] = value.split("-").map(Number);
	return new Date(year, month - 1, day);
}

export function formatBucket(
	start: string,
	granularity: UsageGranularity,
	style: "short" | "long" = "short",
): string {
	const date = parseIsoDate(start);
	const locale = getActiveLocale();
	if (granularity === "month") {
		return date.toLocaleDateString(locale, {
			month: style === "long" ? "long" : "short",
			year: style === "long" ? "numeric" : "2-digit",
		});
	}
	const label = date.toLocaleDateString(locale, {
		month: "short",
		day: "numeric",
		...(style === "long" ? { year: "numeric" } : {}),
	});
	return granularity === "week" && style === "long"
		? getTranslator("usage.format")("weekOf", { date: label })
		: label;
}

export function formatRange(start: string, end: string): string {
	const from = parseIsoDate(start);
	const to = parseIsoDate(end);
	const sameYear = from.getFullYear() === to.getFullYear();
	const locale = getActiveLocale();
	const left = from.toLocaleDateString(locale, {
		month: "short",
		day: "numeric",
		...(sameYear ? {} : { year: "numeric" }),
	});
	const right = to.toLocaleDateString(locale, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
	return start === end
		? right
		: getTranslator("usage.format")("range", { start: left, end: right });
}
