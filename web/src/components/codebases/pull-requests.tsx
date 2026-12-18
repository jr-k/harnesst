"use client";

import { useState } from "react";
import {
	ArrowUpRight,
	ChevronRight,
	GitMerge,
	GitPullRequest,
	GitPullRequestClosed,
	GitPullRequestDraft,
	Loader2,
	type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { relativeTime } from "@/app/(protected)/skills/lib/relative-time";
import { GitHubLogo } from "@/components/github-logo";
import { cn } from "@/lib/utils";
import type { CodebasePullRequest, PullRequestState } from "@/types/codebases";

const STATE_ICON: Record<PullRequestState, LucideIcon> = {
	open: GitPullRequest,
	draft: GitPullRequestDraft,
	merged: GitMerge,
	closed: GitPullRequestClosed,
	unknown: GitPullRequest,
};

// The forges' own colors for each state, so a PR reads the same as on GitHub.
const STATE_CLASS: Record<PullRequestState, string> = {
	open: "text-emerald-600 dark:text-emerald-400",
	draft: "text-meta",
	merged: "text-violet-600 dark:text-violet-400",
	closed: "text-red-600 dark:text-red-400",
	unknown: "text-meta",
};

/** A title as the forge shows it: `code` spans in monospace. */
function PullRequestTitle({ title }: { title: string }) {
	return title.split(/`([^`]+)`/).map((part, index) =>
		index % 2 === 1 ? (
			<code key={index} className="font-mono text-[12px]">
				{part}
			</code>
		) : (
			part
		),
	);
}

const OPEN_KEY = "harnesst.code.pullRequestsOpen";

/** Whether the section is open, remembered across conversations. */
function useStoredOpen(): [boolean, (open: boolean) => void] {
	const [open, setOpen] = useState(
		() => typeof window === "undefined" || window.localStorage.getItem(OPEN_KEY) !== "false",
	);
	return [
		open,
		(next) => {
			setOpen(next);
			window.localStorage.setItem(OPEN_KEY, String(next));
		},
	];
}

export function PullRequestList({
	items,
	loading,
	className,
}: {
	items: CodebasePullRequest[] | undefined;
	loading: boolean;
	className?: string;
}) {
	const t = useTranslations("code.pullRequests");
	const count = items?.length ?? 0;
	const [open, setOpen] = useStoredOpen();
	return (
		<section className={cn("shrink-0 border-b border-hairline", className)}>
			<button
				type="button"
				aria-expanded={open}
				onClick={() => {
					setOpen(!open);
				}}
				className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left transition-colors hover:bg-hover/60"
			>
				<ChevronRight
					className={cn("size-3.5 shrink-0 text-meta transition-transform", open && "rotate-90")}
				/>
				<GitPullRequest className="size-3.5 shrink-0 text-meta" />
				<span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground">
					{t("title")}
				</span>
				{loading && !items ? (
					<Loader2 className="size-3.5 animate-spin text-meta" />
				) : (
					count > 0 && <span className="text-[11.5px] text-meta">{count}</span>
				)}
			</button>
			{open && items && count === 0 && (
				<div className="px-3 pt-1 pb-3">
					<p className="rounded-[8px] border border-dashed border-hairline px-3 py-2.5 text-[12px] leading-5 text-meta dark:border-white/15">
						{t("empty")}
					</p>
				</div>
			)}
			{open && count > 0 && (
				<ul className="max-h-56 overflow-y-auto px-1.5 pb-1.5">
					{items?.map((item) => (
						<li key={item.url}>
							<PullRequestRow item={item} />
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function PullRequestRow({ item }: { item: CodebasePullRequest }) {
	const t = useTranslations("code.pullRequests");
	const Icon = STATE_ICON[item.state];
	const meta: React.ReactNode[] = [];
	if (item.state !== "unknown") meta.push(t(`state.${item.state}`));
	if (item.sourceBranch && item.targetBranch) {
		meta.push(
			<span key="branches" className="font-mono">
				{item.sourceBranch} {"→"} {item.targetBranch}
			</span>,
		);
	}
	if (item.author) meta.push(item.author);
	if (item.createdAt) meta.push(relativeTime(item.createdAt));
	if (item.additions !== null && item.deletions !== null) {
		meta.push(
			<span key="size" className="font-mono">
				<span className="text-emerald-600 dark:text-emerald-400">+{item.additions}</span>{" "}
				<span className="text-red-600 dark:text-red-400">-{item.deletions}</span>
			</span>,
		);
	} else if (item.changedFiles !== null) {
		meta.push(t("files", { count: item.changedFiles }));
	}

	return (
		<a
			href={item.url}
			target="_blank"
			rel="noopener noreferrer"
			title={item.url}
			className="group flex items-start gap-2.5 rounded-[6px] px-2 py-2 transition-colors hover:bg-hover"
		>
			<Icon className={cn("mt-0.5 size-4 shrink-0", STATE_CLASS[item.state])} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-baseline gap-1.5">
					<span className="truncate text-[13px] font-medium leading-[1.4] text-foreground">
						{item.title ? <PullRequestTitle title={item.title} /> : t("untitled")}
					</span>
					<span className="shrink-0 font-mono text-[11.5px] text-meta">#{item.number}</span>
				</span>
				<span className="flex min-w-0 items-center gap-1 text-[11.5px] leading-[1.4] text-meta">
					{item.forge === "github" && <GitHubLogo className="size-3 shrink-0" />}
					<span className="truncate">
						{item.repository}
						{meta.map((part, index) => (
							<span key={index}>
								{" / "}
								{part}
							</span>
						))}
					</span>
				</span>
				{item.state === "unknown" && (
					<span className="text-[11.5px] leading-[1.4] text-meta">{t("unreadable")}</span>
				)}
			</span>
			<ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-faint transition-colors group-hover:text-foreground" />
		</a>
	);
}
