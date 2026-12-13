import { getActiveLocale, getTranslator } from "@/i18n/translator";

/** Compact "updated" time for library rows: just now, 5m ago, 2h ago, 3d ago, else a date. */
export function relativeTime(dateStr: string, now = Date.now()): string {
	const t = getTranslator("skills.relativeTime");
	const seconds = Math.floor((now - new Date(dateStr).getTime()) / 1000);
	if (seconds < 60) return t("justNow");
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return t("minutes", { count: minutes });
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return t("hours", { count: hours });
	const days = Math.floor(hours / 24);
	if (days < 30) return t("days", { count: days });
	return new Date(dateStr).toLocaleDateString(getActiveLocale(), {
		month: "short",
		day: "numeric",
	});
}
