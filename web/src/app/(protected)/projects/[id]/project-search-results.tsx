"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
	AlarmClock,
	FileText,
	Folder,
	ListChecks,
	Loader2,
	MessageSquare,
	ScrollText,
	Search,
	Sheet,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { searchProject } from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import type {
	ProjectDetail,
	ProjectSearchHit,
	ProjectSearchKind,
	ProjectSearchResult,
	ProjectSearchSegment,
} from "@/types/projects";
import { SettingsGroup, SettingsSection } from "../../settings/settings-ui";

const SEARCH_DELAY_MS = 250;

type SearchState = {
	key: string;
	result: ProjectSearchResult | null;
	failed: boolean;
};

/**
 * Full-text search of the project, run once typing pauses. `revision` reruns
 * it when the project changes under the results.
 */
export function useProjectSearch(
	projectId: string,
	query: string,
	revision: unknown,
) {
	const [state, setState] = useState<SearchState>({
		key: "",
		result: null,
		failed: false,
	});
	const [attempt, setAttempt] = useState(0);
	const key = `${projectId}\n${query}`;

	useEffect(() => {
		if (!query) return;
		const controller = new AbortController();
		const timer = window.setTimeout(() => {
			searchProject(projectId, query, controller.signal)
				.then((result) => {
					if (!controller.signal.aborted) {
						setState({ key, result, failed: false });
					}
				})
				.catch(() => {
					if (!controller.signal.aborted) {
						setState({ key, result: null, failed: true });
					}
				});
		}, SEARCH_DELAY_MS);
		return () => {
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [attempt, key, projectId, query, revision]);

	const current = state.key === key;
	return {
		/** The last results, kept on screen while the next ones load. */
		result: state.result,
		loading: !current,
		failed: current && state.failed,
		retry: () => {
			setAttempt((value) => value + 1);
		},
	};
}

function Highlighted({ segments }: { segments: ProjectSearchSegment[] }) {
	return segments.map((segment, index) =>
		segment.match ? (
			<mark
				key={index}
				className="rounded-[3px] bg-brand-chip px-px text-foreground"
			>
				{segment.text}
			</mark>
		) : (
			<span key={index}>{segment.text}</span>
		),
	);
}

const SECTION_ORDER: ProjectSearchKind[] = [
	"conversation",
	"context_file",
	"instructions",
	"folder",
	"trigger",
];

export function ProjectSearchResults({
	detail,
	result,
	loading,
	failed,
	onRetry,
	onOpenFolder,
	onOpenContextFile,
	onOpenInstructions,
}: {
	detail: ProjectDetail;
	result: ProjectSearchResult | null;
	loading: boolean;
	failed: boolean;
	onRetry: () => void;
	onOpenFolder: (folderId: string) => void;
	onOpenContextFile: (fileId: string) => void;
	onOpenInstructions: () => void;
}) {
	const t = useTranslations("projects.detail");
	const tk = useTranslations("projects.kinds");
	const tTrigger = useTranslations("triggers.status");
	const locale = useLocale();
	const agents = useAgentsStore((state) => state.agents);
	const agentNames = useMemo(
		() => new Map(agents.map((agent) => [agent.id, agent.name])),
		[agents],
	);
	const threads = useMemo(
		() => new Map(detail.threads.map((thread) => [thread.id, thread])),
		[detail.threads],
	);
	const files = useMemo(
		() => new Map(detail.contextFiles.map((file) => [file.id, file])),
		[detail.contextFiles],
	);
	const folders = useMemo(
		() => new Map(detail.folders.map((folder) => [folder.id, folder])),
		[detail.folders],
	);
	const triggers = useMemo(
		() => new Map(detail.triggers.map((trigger) => [trigger.id, trigger])),
		[detail.triggers],
	);

	if (failed) {
		return (
			<SearchMessage
				icon={<Search className="size-[18px]" />}
				title={t("search.failed")}
			>
				<button
					type="button"
					onClick={onRetry}
					className="mt-4 inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground shadow-raised transition-colors hover:border-border-hover hover:bg-hover dark:border-white/10 dark:bg-white/[0.05]"
				>
					{t("search.retry")}
				</button>
			</SearchMessage>
		);
	}
	if (!result) {
		return (
			<SearchMessage
				icon={<Loader2 className="size-[18px] animate-spin" />}
				title={t("search.searching")}
			/>
		);
	}
	if (result.hits.length === 0) {
		return (
			<SearchMessage
				icon={<Search className="size-[18px]" />}
				title={t("empty.searchTitle")}
				description={t("empty.searchDescription")}
			/>
		);
	}

	const rowContent = (
		hit: ProjectSearchHit,
		icon: ReactNode,
		fallbackTitle: string,
		meta: string[],
	) => (
		<>
			<span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-meta dark:text-panel-dim [&>svg]:size-4">
				{icon}
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate text-[13.5px] font-medium text-foreground">
					{hit.title.length > 0 ? (
						<Highlighted segments={hit.title} />
					) : (
						fallbackTitle
					)}
				</span>
				<span className="mt-0.5 block truncate text-[12px] text-subtle dark:text-panel-body">
					{[...meta, t("search.matches", { count: hit.matchCount })].join(" / ")}
				</span>
				{hit.snippets.length > 0 && (
					<span className="mt-2 flex flex-col gap-1.5 border-l-2 border-border pl-3 dark:border-white/10">
						{hit.snippets.map((snippet, index) => (
							<span
								key={index}
								className="line-clamp-2 text-[12.5px] leading-5 text-subtle dark:text-panel-body"
							>
								{snippet.role && (
									<span className="font-medium text-label">
										{snippet.role === "user"
											? t("search.prompt")
											: t("search.reply")}
										{": "}
									</span>
								)}
								{snippet.truncatedStart && "…"}
								<Highlighted segments={snippet.segments} />
								{snippet.truncatedEnd && "…"}
							</span>
						))}
					</span>
				)}
			</span>
		</>
	);
	const rowClass =
		"flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-hover/50 dark:hover:bg-white/[0.03]";

	const renderHit = (hit: ProjectSearchHit): ReactNode => {
		switch (hit.kind) {
			case "conversation": {
				const thread = threads.get(hit.id);
				if (!thread) return null;
				return (
					<Link
						key={`${hit.kind}:${hit.id}`}
						href={`/agents/${thread.agentId}/chat/${thread.id}`}
						prefetch={false}
						className={rowClass}
					>
						{rowContent(hit, <MessageSquare />, t("untitledConversation"), [
							agentNames.get(thread.agentId) ?? t("unknownAgent"),
							new Date(thread.createdAt).toLocaleDateString(locale, {
								month: "short",
								day: "numeric",
							}),
						])}
					</Link>
				);
			}
			case "context_file": {
				const file = files.get(hit.id);
				if (!file) return null;
				const icon =
					file.kind === "todo" ? (
						<ListChecks />
					) : file.kind === "table" ? (
						<Sheet />
					) : (
						<FileText />
					);
				return (
					<button
						key={`${hit.kind}:${hit.id}`}
						type="button"
						onClick={() => {
							onOpenContextFile(file.id);
						}}
						className={rowClass}
					>
						{rowContent(hit, icon, file.path, [tk(file.kind)])}
					</button>
				);
			}
			case "instructions":
				return (
					<button
						key={`${hit.kind}:${hit.id}`}
						type="button"
						onClick={onOpenInstructions}
						className={rowClass}
					>
						{rowContent(hit, <ScrollText />, t("search.instructionsTitle"), [
							detail.name,
						])}
					</button>
				);
			case "folder": {
				const folder = folders.get(hit.id);
				if (!folder) return null;
				const parent = folder.parentId ? folders.get(folder.parentId) : null;
				return (
					<button
						key={`${hit.kind}:${hit.id}`}
						type="button"
						onClick={() => {
							onOpenFolder(folder.id);
						}}
						className={rowClass}
					>
						{rowContent(hit, <Folder />, folder.name, [
							t("inPath", { path: parent?.name ?? detail.name }),
						])}
					</button>
				);
			}
			case "trigger": {
				const trigger = triggers.get(hit.id);
				if (!trigger) return null;
				return (
					<Link
						key={`${hit.kind}:${hit.id}`}
						href={`/triggers/${trigger.id}`}
						className={rowClass}
					>
						{rowContent(hit, <AlarmClock />, trigger.name, [
							trigger.archivedAt
								? tTrigger("archived")
								: trigger.isActive
									? t("triggerActive")
									: t("triggerPaused"),
						])}
					</Link>
				);
			}
		}
	};

	const sectionTitle: Record<ProjectSearchKind, string> = {
		conversation: t("sections.conversations"),
		context_file: t("search.contextFiles"),
		instructions: t("search.instructions"),
		folder: t("sections.folders"),
		trigger: t("sections.triggers"),
	};
	const hidden = result.total - result.hits.length;

	return (
		<div className={cn("transition-opacity", loading && "opacity-60")}>
			{SECTION_ORDER.map((kind) => {
				const rows = result.hits
					.filter((hit) => hit.kind === kind)
					.map(renderHit)
					.filter(Boolean);
				if (rows.length === 0) return null;
				return (
					<SettingsSection
						key={kind}
						title={
							<span className="flex items-baseline gap-2">
								{sectionTitle[kind]}
								<span className="font-mono text-[11.5px] font-normal text-meta dark:text-panel-dim">
									{rows.length}
								</span>
							</span>
						}
						bare
					>
						<SettingsGroup>{rows}</SettingsGroup>
					</SettingsSection>
				);
			})}
			{hidden > 0 && (
				<p className="mt-4 text-center text-[12px] text-meta dark:text-panel-dim">
					{t("search.notShown", { count: hidden })}
				</p>
			)}
		</div>
	);
}

function SearchMessage({
	icon,
	title,
	description,
	children,
}: {
	icon: ReactNode;
	title: string;
	description?: string;
	children?: ReactNode;
}) {
	return (
		<div className="flex min-h-72 flex-col items-center justify-center rounded-[10px] border border-dashed border-border px-6 py-12 text-center dark:border-white/10">
			<span className="text-meta dark:text-panel-dim">{icon}</span>
			<p className="mt-3 text-[14px] font-semibold text-foreground">{title}</p>
			{description && (
				<p className="mt-1 max-w-sm text-[12.5px] leading-5 text-subtle text-pretty dark:text-panel-body">
					{description}
				</p>
			)}
			{children}
		</div>
	);
}
