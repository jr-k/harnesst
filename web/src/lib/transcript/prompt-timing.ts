import { getActiveLocale, getTranslator } from "@/i18n/translator";

/** When a prompt was sent and how long the agent took to answer it. */
export type PromptTiming = {
	promptedAt: string;
	durationMs?: number;
};

export function formatDuration(durationMs: number): string {
	const t = getTranslator("lib.transcript.duration");
	const seconds = durationMs / 1000;
	if (seconds < 10) {
		const tenths = new Intl.NumberFormat(getActiveLocale(), {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1,
		});
		return t("seconds", { seconds: tenths.format(Math.max(0.1, seconds)) });
	}
	if (seconds < 60) return t("seconds", { seconds: Math.round(seconds) });
	const minutes = Math.floor(seconds / 60);
	const remainingSeconds = Math.round(seconds % 60);
	if (minutes < 60) {
		return t("minutes", { minutes, seconds: remainingSeconds });
	}
	const hours = Math.floor(minutes / 60);
	return t("hours", { hours, minutes: minutes % 60 });
}

export function formatPromptSentAt(value: string): string | null {
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return null;
	return new Intl.DateTimeFormat(getActiveLocale(), {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).format(date);
}
