/** When a prompt was sent and how long the agent took to answer it. */
export type PromptTiming = {
	promptedAt: string;
	durationMs?: number;
};

export function formatDuration(durationMs: number): string {
	const seconds = durationMs / 1000;
	if (seconds < 1) return `${Math.max(0.1, seconds).toFixed(1)} s`;
	if (seconds < 10) return `${seconds.toFixed(1)} s`;
	if (seconds < 60) return `${Math.round(seconds)} s`;
	const minutes = Math.floor(seconds / 60);
	const remainingSeconds = Math.round(seconds % 60);
	if (minutes < 60) return `${minutes} min ${remainingSeconds} s`;
	const hours = Math.floor(minutes / 60);
	return `${hours} h ${minutes % 60} min`;
}

export function formatPromptSentAt(value: string): string | null {
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return null;
	return new Intl.DateTimeFormat(undefined, {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).format(date);
}
