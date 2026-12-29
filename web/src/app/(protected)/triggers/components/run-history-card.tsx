"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ThreadTagBadge } from "@/components/threads/thread-tag";
import { ThreadTagFilterButton } from "@/components/threads/thread-tag-filter";
import {
	matchesTagFilter,
	resolveTagFilter,
	TAG_FILTER_ALL,
	type ThreadTagFilter,
} from "@/lib/thread-tags";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { formatRunAt } from "@/lib/triggers/schedule";
import { TriggerThread } from "@/types/triggers";
import { useTriggerRunsStore } from "@/stores/trigger-runs-store";
import { useActiveRunThreadIdSet } from "@/hooks/use-active-runs";
import { useWorkspaceEventsStore } from "@/stores/workspace-events-store";

interface RunHistoryCardProps {
	triggerId: string;
	timezone: string;
}

/** Trigger runs execute as the trigger's *owner*, so the viewer's
 * `/runs/active` poll can't see firings of someone else's trigger (e.g. an
 * admin watching it). While the card is open, refresh the history itself —
 * new firings and outcomes then surface regardless of who owns the run. */
const HISTORY_POLL_MS = 15_000;

/** A firing whose run outcome is missing is in flight — every firing
 * enqueues a run, and terminal transitions always stamp the thread. Bound
 * it in time so the rare orphan (enqueue crashed after the thread was
 * committed) doesn't spin forever; the reaper finalizes real runs long
 * before this. */
const MISSING_OUTCOME_RUNNING_WINDOW_MS = 24 * 60 * 60 * 1000;

function isInFlight(run: TriggerThread): boolean {
	return (
		!run.lastRunStatus &&
		Date.now() - new Date(run.createdAt).getTime() <
			MISSING_OUTCOME_RUNNING_WINDOW_MS
	);
}

/** Past firings (last 30 days); each row opens the thread it created. */
export default function RunHistoryCard({
	triggerId,
	timezone,
}: RunHistoryCardProps) {
	const t = useTranslations("triggers.runHistory");
	const tc = useTranslations("common");
	const runs = useTriggerRunsStore((state) => state.runsByTrigger[triggerId]);
	const fetchRuns = useTriggerRunsStore((state) => state.fetchRuns);
	const activeRunThreadIds = useActiveRunThreadIdSet();
	const connection = useWorkspaceEventsStore((state) => state.connection);
	const triggerHistoryVersion = useWorkspaceEventsStore(
		(state) => state.triggerHistoryVersion,
	);

	useEffect(() => {
		fetchRuns(triggerId).catch(() => {
			// logged by the store; the card keeps whatever it has
		});
	}, [triggerId, fetchRuns]);

	useEffect(() => {
		if (triggerHistoryVersion === 0) return;
		fetchRuns(triggerId).catch(() => {
			// logged by the store; the card keeps whatever it has
		});
	}, [fetchRuns, triggerHistoryVersion, triggerId]);

	useEffect(() => {
		if (connection !== "disconnected") return;
		const timer = setInterval(() => {
			if (document.visibilityState === "hidden") return;
			fetchRuns(triggerId).catch(() => {
				// logged by the store; the card keeps whatever it has
			});
		}, HISTORY_POLL_MS);
		return () => {
			clearInterval(timer);
		};
	}, [connection, triggerId, fetchRuns]);

	// A scheduled firing while the card is open surfaces as an active thread
	// id the fetched history doesn't have yet — refetch so its row appears.
	// Active ids that belong to other threads (e.g. a chat run) can never
	// show up in this trigger's history, so remember the ids already looked
	// up and refetch at most once per unknown id.
	const checkedThreadIdsRef = useRef(new Set<string>());
	useEffect(() => {
		if (connection !== "disconnected" || runs === undefined) return;
		const known = new Set(runs.map((run) => run.id));
		let hasUnknown = false;
		for (const threadId of activeRunThreadIds) {
			if (known.has(threadId) || checkedThreadIdsRef.current.has(threadId)) {
				continue;
			}
			checkedThreadIdsRef.current.add(threadId);
			hasUnknown = true;
		}
		if (!hasUnknown) return;
		fetchRuns(triggerId).catch(() => {
			// logged by the store; the card keeps whatever it has
		});
	}, [connection, runs, activeRunThreadIds, triggerId, fetchRuns]);

	const tTags = useTranslations("layout.threadTags");
	const tags = useThreadTagsStore((state) => state.tags);
	const [savedTagFilter, setTagFilter] = useState<ThreadTagFilter>(TAG_FILTER_ALL);
	const tagFilter = resolveTagFilter(savedTagFilter, tags);
	const shownRuns = runs?.filter((run) => matchesTagFilter(run.tagId, tagFilter, tags));
	// Someone else's trigger has none of the viewer's tags to filter by.
	const filterable =
		tagFilter !== TAG_FILTER_ALL ||
		runs?.some((run) => tags.some((tag) => tag.id === run.tagId)) === true;

	return (
		<div className="flex flex-col gap-2">
			{filterable && (
				<ThreadTagFilterButton
					value={tagFilter}
					onChange={setTagFilter}
					className="self-start"
				/>
			)}
			<div className="flex flex-col rounded-[10px] border border-border bg-card px-4.5 py-1.5">
				{runs === undefined && (
					<p className="py-3.5 text-[13px] text-faint dark:text-muted-foreground">
						{tc("loading")}
					</p>
				)}
				{runs !== undefined && runs.length === 0 && (
					<p className="py-3.5 text-[13px] text-faint dark:text-muted-foreground">
						{t("empty")}
					</p>
				)}
				{runs !== undefined && runs.length > 0 && shownRuns?.length === 0 && (
					<p className="py-3.5 text-[13px] text-faint dark:text-muted-foreground">
						{tTags("filter.empty")}
					</p>
				)}
				{shownRuns?.map((run) => (
					<Link
						key={run.id}
						href={`/agents/${run.agentId}/chat/${run.id}`}
						className="group flex items-center gap-3 py-3.5 border-b border-hairline dark:border-white/5 last:border-b-0"
					>
						<span className="flex-1 min-w-0 truncate text-[14px] font-medium text-foreground group-hover:text-brand dark:group-hover:text-panel-terminal transition-colors">
							{formatRunAt(run.createdAt, timezone)}
						</span>
						<ThreadTagBadge tagId={run.tagId} />
						{activeRunThreadIds.has(run.id) || isInFlight(run) ? (
							<span className="flex shrink-0 items-center gap-1">
								<Loader2
									aria-hidden="true"
									className="size-[13px] shrink-0 animate-spin text-success"
								/>
								<span className="text-[10.5px] font-semibold text-success">
									{t("running")}
								</span>
							</span>
						) : (
							(run.lastRunStatus === "error" ||
								run.lastRunStatus === "timeout") && (
								<span className="flex shrink-0 items-center gap-1">
									<svg
										width="13"
										height="13"
										viewBox="0 0 24 24"
										xmlns="http://www.w3.org/2000/svg"
										className="shrink-0"
										aria-hidden="true"
									>
										<path
											d="M18 6L6 18M6 6l12 12"
											fill="none"
											stroke="#B04A3A"
											strokeWidth="3"
											strokeLinecap="round"
											strokeLinejoin="round"
										/>
									</svg>
									<span className="text-[10.5px] font-semibold text-[#B04A3A]">
										{t("failed")}
									</span>
								</span>
							)
						)}
					</Link>
				))}
			</div>
		</div>
	);
}
