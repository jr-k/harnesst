import { useTranslations } from "next-intl";
import { Asterisk, Loader2, MessageCircleQuestionMark } from "lucide-react";
import { cn } from "@/lib/utils";
import { useActiveRunsStore } from "@/stores/active-runs-store";
import type { RunTerminalStatus } from "@/types/runs";

export function ThreadUnreadBadge({ className }: { className?: string }) {
	const t = useTranslations("ui.threadBadge");
	return (
		<Asterisk
			role="img"
			aria-label={t("new")}
			className={cn("size-3.5 shrink-0 text-primary", className)}
			strokeWidth={3.25}
		>
			<title>{t("new")}</title>
		</Asterisk>
	);
}

/** Spins while one of these conversations has a run in progress. */
export function ThreadRunningBadge({
	threads,
	className,
}: {
	threads: readonly { id: string }[];
	className?: string;
}) {
	const t = useTranslations("layout.thread");
	const running = useActiveRunsStore((state) =>
		threads.some(
			({ id }) =>
				state.confirmedThreadIds.includes(id) || id in state.optimisticMarkedAt,
		),
	);
	if (!running) return null;
	return (
		<span
			role="img"
			aria-label={t("running")}
			title={t("running")}
			className={cn("flex shrink-0 text-primary", className)}
		>
			<Loader2 aria-hidden="true" className="size-3 animate-spin" />
		</span>
	);
}

/** Shown while the last run stopped on a tool approval and nothing has
 * resumed it yet. */
export function ThreadAwaitingBadge({
	threadId,
	lastRunStatus,
	className,
}: {
	threadId: string;
	lastRunStatus?: RunTerminalStatus | null;
	className?: string;
}) {
	const t = useTranslations("ui.threadBadge");
	const running = useActiveRunsStore(
		(state) =>
			state.confirmedThreadIds.includes(threadId) ||
			threadId in state.optimisticMarkedAt,
	);
	if (lastRunStatus !== "interrupted" || running) return null;
	return (
		<MessageCircleQuestionMark
			role="img"
			aria-label={t("awaitingApproval")}
			className={cn("size-3.5 shrink-0 text-orange-500", className)}
			strokeWidth={2.25}
		>
			<title>{t("awaitingApproval")}</title>
		</MessageCircleQuestionMark>
	);
}

/** Pinned to the corner of an avatar, where the trigger clock also goes. */
export function AwaitingAvatarBadge({ label }: { label: string }) {
	return (
		<span
			title={label}
			className="absolute -right-1 -bottom-1 flex size-[17px] items-center justify-center rounded-full bg-orange-500 text-white ring-2 ring-sidebar"
		>
			<MessageCircleQuestionMark className="size-[11px]" strokeWidth={2.5} />
		</span>
	);
}
