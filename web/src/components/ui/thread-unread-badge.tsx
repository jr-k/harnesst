import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useActiveRunsStore } from "@/stores/active-runs-store";
import type { RunTerminalStatus } from "@/types/runs";

function ThreadPill({
	className,
	children,
	...props
}: {
	className?: string;
	children: ReactNode;
	title?: string;
	"aria-label"?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none",
				className,
			)}
			{...props}
		>
			{children}
		</span>
	);
}

export function ThreadUnreadBadge({ className }: { className?: string }) {
	return (
		<ThreadPill className={cn("bg-primary text-primary-foreground", className)}>
			New
		</ThreadPill>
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
	const running = useActiveRunsStore(
		(state) =>
			state.confirmedThreadIds.includes(threadId) ||
			threadId in state.optimisticMarkedAt,
	);
	if (lastRunStatus !== "interrupted" || running) return null;
	return (
		<ThreadPill
			className={cn("bg-warning-bg px-1 text-[10px]", className)}
			title="Waiting for your approval"
			aria-label="Waiting for your approval"
		>
			⚠️
		</ThreadPill>
	);
}
