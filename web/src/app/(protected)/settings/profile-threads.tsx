"use client";

import { useDeferredValue, useEffect, useState } from "react";
import {
	AlarmClock,
	Archive,
	ArchiveRestore,
	Braces,
	Circle,
	CircleCheck,
	Filter,
	FolderInput,
	FolderOpen,
	FolderX,
	Globe2,
	Layers3,
	ListChecks,
	Mail,
	MailOpen,
	MessageSquare,
	MessagesSquare,
	MoreHorizontal,
	Pencil,
	Phone,
	RotateCcw,
	Search,
	Send,
	Trash2,
	Undo2,
	X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { TagMenuIcon, ThreadTagBadge } from "@/components/threads/thread-tag";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { ConversationCompletionButton } from "@/components/layout/app-sidebar/conversation-completion-button";
import {
	RenameThreadDialog,
	type RenameThreadTarget,
} from "@/components/layout/app-sidebar/rename-thread-dialog";
import {
	ThreadBulkMenu,
	toBulkThread,
} from "@/components/layout/app-sidebar/thread-bulk-menu";
import {
	ThreadPlacementDialog,
	type ThreadPlacementTarget,
} from "@/components/layout/app-sidebar/thread-placement-dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import {
	BulkConfirmDialog,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Checkbox } from "@/components/ui/checkbox";
import {
	DataTable,
	formatSortParam,
	parseSortParam,
	type DataTableColumn,
	type DataTableSort,
} from "@/components/ui/data-table";
import { RowActionLink } from "@/components/ui/row-action-link";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import {
	SearchSelect,
	type SearchSelectOption,
} from "@/components/ui/search-select";
import { ThreadBillingIcon } from "@/components/ui/thread-billing-icon";
import { ThreadSourceBadge } from "@/components/ui/thread-source-badge";
import {
	ThreadAwaitingBadge,
	ThreadUnreadBadge,
} from "@/components/ui/thread-unread-badge";
import { useTagFilterOptions, useThreadTagMenuItem } from "@/hooks/use-thread-tag-menu";
import { useArchiveThreads } from "@/hooks/use-archive-threads";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { useRowSelection } from "@/hooks/use-row-selection";
import { useSavedQueryParams } from "@/hooks/use-saved-query-params";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import * as threadsApi from "@/lib/api/resources/threads";
import { useModelsStore } from "@/stores/models-store";
import { useProjectsStore } from "@/stores/projects-store";
import { resolveTagFilter, tagFilterParams, TAG_FILTER_ALL } from "@/lib/thread-tags";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useWorkspaceEventsStore } from "@/stores/workspace-events-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { Project } from "@/types/projects";
import type { Thread, ThreadSource } from "@/types/threads";

const PAGE_SIZE = 20;
/** Every filter and the sort, but not the page reached. */
const SAVED_PARAMS = [
	"threadQuery",
	"threadRead",
	"threadCompletion",
	"threadArchive",
	"threadSource",
	"threadProject",
	"threadTag",
	"threadFrom",
	"threadTo",
	"threadSort",
] as const;
const READ_FILTERS = ["all", "read", "unread"] as const;
const COMPLETION_FILTERS = ["all", "completed", "uncompleted"] as const;
const ARCHIVE_FILTERS = ["unarchived", "archived", "all"] as const;
const SOURCE_VALUES: readonly ThreadSource[] = [
	"web",
	"slack",
	"telegram",
	"whatsapp",
	"api",
	"trigger",
];

type FiltersT = ReturnType<typeof useTranslations<"settings.threads.filters">>;

function readOptions(t: FiltersT): SearchSelectOption[] {
	return [
		{
			value: "all",
			label: t("read.all.label"),
			description: t("read.all.description"),
			keywords: t("read.all.keywords"),
			icon: <Layers3 />,
		},
		{
			value: "unread",
			label: t("read.unread.label"),
			description: t("read.unread.description"),
			keywords: t("read.unread.keywords"),
			icon: <Mail />,
		},
		{
			value: "read",
			label: t("read.read.label"),
			description: t("read.read.description"),
			keywords: t("read.read.keywords"),
			icon: <MailOpen />,
		},
	];
}

function completionOptions(t: FiltersT): SearchSelectOption[] {
	return [
		{
			value: "all",
			label: t("completion.all.label"),
			description: t("completion.all.description"),
			keywords: t("completion.all.keywords"),
			icon: <ListChecks />,
		},
		{
			value: "uncompleted",
			label: t("completion.uncompleted.label"),
			description: t("completion.uncompleted.description"),
			keywords: t("completion.uncompleted.keywords"),
			icon: <Circle />,
		},
		{
			value: "completed",
			label: t("completion.completed.label"),
			description: t("completion.completed.description"),
			keywords: t("completion.completed.keywords"),
			icon: <CircleCheck />,
		},
	];
}

function archiveOptions(t: FiltersT): SearchSelectOption[] {
	return [
		{
			value: "unarchived",
			label: t("archive.unarchived.label"),
			description: t("archive.unarchived.description"),
			keywords: t("archive.unarchived.keywords"),
			icon: <MessagesSquare />,
		},
		{
			value: "archived",
			label: t("archive.archived.label"),
			description: t("archive.archived.description"),
			keywords: t("archive.archived.keywords"),
			icon: <Archive />,
		},
		{
			value: "all",
			label: t("archive.all.label"),
			description: t("archive.all.description"),
			keywords: t("archive.all.keywords"),
			icon: <Layers3 />,
		},
	];
}

function sourceOptions(t: FiltersT): SearchSelectOption[] {
	return [
		{
			value: "",
			label: t("source.all.label"),
			description: t("source.all.description"),
			keywords: t("source.all.keywords"),
			icon: <Layers3 />,
		},
		{
			value: "web",
			label: t("source.web.label"),
			description: t("source.web.description"),
			icon: <Globe2 />,
		},
		{
			value: "slack",
			label: "Slack",
			description: t("source.channel", { channel: "Slack" }),
			icon: <MessageSquare />,
		},
		{
			value: "telegram",
			label: "Telegram",
			description: t("source.channel", { channel: "Telegram" }),
			icon: <Send />,
		},
		{
			value: "whatsapp",
			label: "WhatsApp",
			description: t("source.channel", { channel: "WhatsApp" }),
			icon: <Phone />,
		},
		{
			value: "api",
			label: "API",
			description: t("source.api.description"),
			icon: <Braces />,
		},
		{
			value: "trigger",
			label: t("source.trigger.label"),
			description: t("source.trigger.description"),
			icon: <AlarmClock />,
		},
	];
}

const PROJECT_ANY = "any";
const PROJECT_NONE = "none";

function projectOptions(t: FiltersT, projects: Project[]): SearchSelectOption[] {
	return [
		{
			value: "",
			label: t("project.all.label"),
			description: t("project.all.description"),
			keywords: t("project.all.keywords"),
			icon: <Layers3 />,
		},
		{
			value: PROJECT_ANY,
			label: t("project.any.label"),
			description: t("project.any.description"),
			icon: <FolderOpen />,
		},
		{
			value: PROJECT_NONE,
			label: t("project.none.label"),
			description: t("project.none.description"),
			keywords: t("project.none.keywords"),
			icon: <FolderX />,
		},
		...[...projects]
			.sort((left, right) => left.name.localeCompare(right.name))
			.map((project) => ({
				value: project.id,
				label: project.name,
				keywords: project.group ?? undefined,
				icon: <ProjectGlyph project={project} className="size-3.5 text-[13px]" />,
			})),
	];
}

function projectParams(
	project: string,
): Pick<threadsApi.ThreadPageParams, "placement" | "projectId"> {
	if (!project) return { placement: "all" };
	if (project === PROJECT_ANY) return { placement: "assigned" };
	if (project === PROJECT_NONE) return { placement: "unassigned" };
	return { projectId: project };
}

function localDateBoundary(value: string, nextDay = false): string | undefined {
	if (!value) return undefined;
	const date = new Date(`${value}T00:00:00`);
	if (Number.isNaN(date.getTime())) return undefined;
	if (nextDay) date.setDate(date.getDate() + 1);
	return date.toISOString();
}

function formatDate(value: string, locale: string): string {
	return new Date(value)
		.toLocaleDateString(locale, {
			year: "numeric",
			month: "short",
			day: "numeric",
		})
		.toLowerCase();
}

function threadTitle(thread: Thread, untitled: string): string {
	return thread.firstMessageContent?.trim() || untitled;
}

export default function ProfileThreads() {
	const t = useTranslations("settings.threads");
	const tFilters = useTranslations("settings.threads.filters");
	const tc = useTranslations("common");
	const tBilling = useTranslations("chat.composer.billing");
	const locale = useLocale();
	const tThread = useTranslations("layout.thread");
	const untitled = t("untitled");
	const router = useRouter();
	const canDeleteThreads = useUserStore(
		(state) => state.user?.canDeleteThreads === true,
	);
	const archiveThreads = useArchiveThreads();
	const removeStoredThread = useThreadsStore((state) => state.removeThread);
	const setThreadCompleted = useThreadsStore(
		(state) => state.setThreadCompleted,
	);
	const setThreadReadState = useThreadsStore(
		(state) => state.setThreadReadState,
	);
	const threadsVersion = useWorkspaceEventsStore(
		(state) => state.threadsVersion,
	);
	const [threads, setThreads] = useState<Thread[]>([]);
	const [total, setTotal] = useState(0);
	const [search, setSearch] = useQueryParamState("threadQuery");
	const [readParam, setReadParam] = useQueryParamState("threadRead", "all");
	const [completionParam, setCompletionParam] = useQueryParamState(
		"threadCompletion",
		"all",
	);
	const [archiveParam, setArchiveParam] = useQueryParamState(
		"threadArchive",
		"unarchived",
	);
	const [sourceParam, setSourceParam] = useQueryParamState("threadSource");
	const [projectParam, setProjectParam] = useQueryParamState("threadProject");
	const tTags = useTranslations("layout.threadTags");
	const [tagParam, setTagParam] = useQueryParamState("threadTag");
	const tags = useThreadTagsStore((state) => state.tags);
	const tagFilter = resolveTagFilter(tagParam, tags);
	const tagFilterOptions = useTagFilterOptions();
	const projects = useProjectsStore((state) => state.projects);
	const fetchProjects = useProjectsStore((state) => state.fetchProjects);
	const [createdFrom, setCreatedFrom] = useQueryParamState("threadFrom");
	const [createdTo, setCreatedTo] = useQueryParamState("threadTo");
	const [offsetParam, setOffsetParam] = useQueryParamState("threadOffset");
	const [sortParam, setSortParam] = useQueryParamState("threadSort");
	const workspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
	const saveParams = useSavedQueryParams(
		workspaceId && `harnesst:profile-threads-filters:${workspaceId}`,
		SAVED_PARAMS,
	);
	const sort = parseSortParam(sortParam, threadsApi.THREAD_SORTS);
	const sortKey = sort?.key as threadsApi.ThreadSort | undefined;
	const sortDirection = sort?.direction;
	const readStatus = READ_FILTERS.includes(
		readParam as (typeof READ_FILTERS)[number],
	)
		? (readParam as (typeof READ_FILTERS)[number])
		: "all";
	const completion = COMPLETION_FILTERS.includes(
		completionParam as (typeof COMPLETION_FILTERS)[number],
	)
		? (completionParam as (typeof COMPLETION_FILTERS)[number])
		: "all";
	const archived = ARCHIVE_FILTERS.includes(
		archiveParam as (typeof ARCHIVE_FILTERS)[number],
	)
		? (archiveParam as (typeof ARCHIVE_FILTERS)[number])
		: "unarchived";
	const source = SOURCE_VALUES.includes(sourceParam as ThreadSource)
		? (sourceParam as ThreadSource)
		: undefined;
	const parsedOffset = Number.parseInt(offsetParam, 10);
	const offset =
		Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
	const deferredSearch = useDeferredValue(search);
	const [reloadVersion, setReloadVersion] = useState(0);
	const requestKey = [
		offset,
		sortParam,
		deferredSearch.trim(),
		readStatus,
		completion,
		archived,
		source ?? "",
		projectParam,
		tagFilter,
		createdFrom,
		createdTo,
		threadsVersion,
		reloadVersion,
	].join(":");
	const [settledRequestKey, setSettledRequestKey] = useState<string | null>(
		null,
	);
	const isLoading = settledRequestKey !== requestKey;
	const [loadError, setLoadError] = useState<string | null>(null);
	const [deleteTargets, setDeleteTargets] = useState<Thread[] | null>(null);
	const [renamingThread, setRenamingThread] =
		useState<RenameThreadTarget | null>(null);
	const [movingThread, setMovingThread] =
		useState<ThreadPlacementTarget | null>(null);
	const [completionSavingIds, setCompletionSavingIds] = useState<Set<string>>(
		new Set(),
	);
	const [readSavingIds, setReadSavingIds] = useState<Set<string>>(new Set());
	const activeFilterCount = [
		search.trim(),
		readStatus !== "all" ? readStatus : "",
		completion !== "all" ? completion : "",
		archived !== "unarchived" ? archived : "",
		source ?? "",
		projectParam,
		tagFilter !== TAG_FILTER_ALL ? tagFilter : "",
		createdFrom,
		createdTo,
	].filter(Boolean).length;
	const projectNames = new Map(
		projects.map((project) => [project.id, project.name]),
	);

	const fetchModels = useModelsStore((state) => state.fetchModels);

	useEffect(() => {
		void fetchProjects();
	}, [fetchProjects]);

	useEffect(() => {
		fetchModels().catch(() => {
			// Logged by the store; only the estimated billing icons need it.
		});
	}, [fetchModels]);

	/** To call after any change of filter or sort. */
	const handleFiltersChanged = () => {
		setOffsetParam("");
		saveParams();
	};

	const changeSort = (next: DataTableSort | null) => {
		setSortParam(formatSortParam(next));
		handleFiltersChanged();
	};

	useEffect(() => {
		let cancelled = false;
		void threadsApi
			.listThreads({
				limit: PAGE_SIZE,
				offset,
				q: deferredSearch.trim() || undefined,
				readStatus,
				completion,
				archived,
				source,
				...projectParams(projectParam),
				...tagFilterParams(tagFilter),
				createdFrom: localDateBoundary(createdFrom),
				createdBefore: localDateBoundary(createdTo, true),
				includeApi: true,
				...(sortKey && { sort: sortKey, direction: sortDirection }),
			})
			.then((page) => {
				if (cancelled) return;
				setThreads(page.items);
				setTotal(page.total);
				setLoadError(null);
			})
			.catch((error: unknown) => {
				if (cancelled) return;
				setLoadError(
					getApiErrorMessage(error, getTranslator("settings.threads")("errors.load")),
				);
			})
			.finally(() => {
				if (!cancelled) setSettledRequestKey(requestKey);
			});
		return () => {
			cancelled = true;
		};
	}, [
		archived,
		completion,
		createdFrom,
		createdTo,
		deferredSearch,
		offset,
		projectParam,
		readStatus,
		requestKey,
		sortDirection,
		sortKey,
		source,
		tagFilter,
	]);

	const selection = useRowSelection({
		orderedIds: threads.map((thread) => thread.id),
	});
	const selectedThreads = threads.filter((thread) =>
		selection.selectedIds.has(thread.id),
	);
	const selectedToArchive = selectedThreads.filter((thread) => !thread.archivedAt);
	const selectedToUnarchive = selectedThreads.filter((thread) => thread.archivedAt);
	const archiveSelected = (targets: Thread[], archive: boolean) => {
		void archiveThreads(
			targets.map((thread) => thread.id),
			archive,
			(changed) => {
				if (archived !== "all") selection.remove(changed);
				setReloadVersion((current) => current + 1);
			},
		);
	};
	const tagItem = useThreadTagMenuItem((threadIds, tagId) => {
		setThreads((current) =>
			current.map((item) => (threadIds.includes(item.id) ? { ...item, tagId } : item)),
		);
		if (tagFilter !== TAG_FILTER_ALL) setReloadVersion((current) => current + 1);
	});
	const toggleCompletion = async (thread: Thread) => {
		if (completionSavingIds.has(thread.id)) return;
		setCompletionSavingIds((current) => new Set(current).add(thread.id));
		try {
			const updated = await setThreadCompleted(
				thread.id,
				thread.completedAt === null,
			);
			setThreads((current) =>
				current.map((item) => (item.id === thread.id ? updated : item)),
			);
			if (completion !== "all") {
				setReloadVersion((current) => current + 1);
			}
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("errors.update")),
			);
		} finally {
			setCompletionSavingIds((current) => {
				const next = new Set(current);
				next.delete(thread.id);
				return next;
			});
		}
	};

	const toggleReadState = async (thread: Thread) => {
		if (readSavingIds.has(thread.id)) return;
		setReadSavingIds((current) => new Set(current).add(thread.id));
		setThreads((current) =>
			current.map((item) =>
				item.id === thread.id ? { ...item, isUnread: !thread.isUnread } : item,
			),
		);
		try {
			await setThreadReadState(thread.id, !thread.isUnread);
			if (readStatus !== "all") {
				setReloadVersion((current) => current + 1);
			}
		} catch (error) {
			setThreads((current) =>
				current.map((item) => (item.id === thread.id ? thread : item)),
			);
			toast.error(
				getApiErrorMessage(error, t("errors.update")),
			);
		} finally {
			setReadSavingIds((current) => {
				const next = new Set(current);
				next.delete(thread.id);
				return next;
			});
		}
	};

	const columns: DataTableColumn<Thread>[] = [
		{
			key: "conversation",
			header: selection.selectionMode ? (
				""
			) : (
				<span className="flex items-center gap-3">
					<Checkbox
						checked={false}
						aria-label={t("selectAllLabel")}
						onCheckedChange={selection.toggleAll}
					/>
					<button
						type="button"
						onClick={selection.toggleAll}
						className="cursor-pointer text-[12px]! font-semibold text-foreground hover:underline"
					>
						{t("selectAll")}
					</button>
				</span>
			),
			width: "minmax(240px, 1fr)",
			sortable: true,
			sortLabel: t("columns.conversation"),
			cell: (thread) => (
				<div className="flex min-w-0 items-center gap-3">
					<SelectableLeading
						selected={selection.isSelected(thread.id)}
						selectionMode={selection.selectionMode}
						label={t("select", { name: threadTitle(thread, untitled) })}
						onToggle={(shiftKey) => {
							selection.toggle(thread.id, shiftKey);
						}}
						className="size-8"
					>
						<AgentAvatar
							agentId={thread.agentId}
							name={thread.agentName}
							imageRevision={thread.agentImageRevision}
							color={thread.agentColor}
							emoji={thread.agentEmoji}
							size="sm"
						/>
					</SelectableLeading>
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-1.5">
							<p className="min-w-0 truncate text-[12.5px] font-semibold text-foreground">
								{threadTitle(thread, untitled)}
							</p>
							{thread.archivedAt && (
								<Archive
									className="size-3 shrink-0 text-meta"
									aria-label={t("filters.archive.archived.label")}
								/>
							)}
							{thread.isUnread && <ThreadUnreadBadge />}
							<ThreadAwaitingBadge
								threadId={thread.id}
								lastRunStatus={thread.lastRunStatus}
							/>
							<ThreadTagBadge tagId={thread.tagId} />
						</div>
						<p className="mt-0.5 truncate text-[11.5px] text-meta dark:text-panel-dim">
							{thread.agentArchived
								? t("archivedAgent")
								: thread.agentName || t("unknownAgent")}
							{thread.projectId && projectNames.has(thread.projectId) && (
								<> / {projectNames.get(thread.projectId)}</>
							)}
						</p>
					</div>
				</div>
			),
		},
		{
			key: "source",
			header: t("columns.source"),
			sortable: true,
			width: "100px",
			mobileWidth: "auto",
			cell: (thread) => <ThreadSourceBadge source={thread.source} />,
		},
		{
			key: "billing",
			header: tBilling("label"),
			width: "88px",
			mobileWidth: "auto",
			cell: (thread) => <ThreadBillingIcon thread={thread} />,
		},
		{
			key: "created",
			header: t("columns.created"),
			sortable: true,
			width: "120px",
			mobileWidth: "auto",
			align: "right",
			cell: (thread) => (
				<span className="font-mono text-[11px] text-meta dark:text-panel-dim">
					{formatDate(thread.createdAt, locale)}
				</span>
			),
		},
		{
			key: "completed",
			header: t("columns.complete"),
			sortable: true,
			width: "76px",
			mobileWidth: "auto",
			align: "right",
			cell: (thread) => (
				<ConversationCompletionButton
					completed={thread.completedAt !== null}
					disabled={completionSavingIds.has(thread.id)}
					onToggle={() => {
						void toggleCompletion(thread);
					}}
					className="ml-auto"
				/>
			),
		},
		{
			key: "read",
			header: t("columns.read"),
			sortable: true,
			width: "64px",
			mobileWidth: "auto",
			align: "right",
			cell: (thread) =>
				thread.completedAt === null ? (
					<button
						type="button"
						aria-label={
							thread.isUnread ? t("markReadLabel") : t("markUnreadLabel")
						}
						title={thread.isUnread ? t("markRead") : t("markUnread")}
						disabled={readSavingIds.has(thread.id)}
						onClick={(event) => {
							event.preventDefault();
							event.stopPropagation();
							void toggleReadState(thread);
						}}
						className={`ml-auto flex size-7 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/25 disabled:cursor-wait disabled:opacity-50 ${
							thread.isUnread
								? "border-border bg-hover text-foreground hover:bg-hover dark:border-white/10 dark:bg-white/[0.06] dark:text-foreground"
								: "border-border bg-card text-meta hover:bg-hover hover:text-foreground dark:bg-white/5"
						}`}
					>
						{thread.isUnread ? (
							<MailOpen className="size-3.5" />
						) : (
							<Mail className="size-3.5" />
						)}
					</button>
				) : null,
		},
		{
			key: "open",
			header: "",
			width: "104px",
			mobileWidth: "auto",
			align: "right",
			cell: (thread) => (
				<div
					className="flex items-center justify-end gap-1"
					// The row itself is clickable — keep action clicks off it.
					onClick={(event) => {
						event.stopPropagation();
					}}
				>
					<RowActionLink href={`/agents/${thread.agentId}/chat/${thread.id}`}>
						{tc("open")}
					</RowActionLink>
					<DropdownMenu
						align="end"
						trigger={
							<button
								type="button"
								title={t("rowActions")}
								aria-label={t("rowActionsLabel", {
									name: threadTitle(thread, untitled),
								})}
								className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground data-[state=open]:bg-hover data-[state=open]:text-foreground"
							>
								<MoreHorizontal className="size-4" />
							</button>
						}
						items={[
							...(thread.completedAt === null
								? [
										{
											label: thread.isUnread
												? tThread("markRead")
												: tThread("markUnread"),
											icon: thread.isUnread ? <MailOpen /> : <Mail />,
											onClick: () => {
												void toggleReadState(thread);
											},
										},
									]
								: []),
							{
								label:
									thread.completedAt === null
										? tThread("markComplete")
										: tThread("reopen"),
								icon:
									thread.completedAt === null ? <CircleCheck /> : <Undo2 />,
								onClick: () => {
									void toggleCompletion(thread);
								},
							},
							{
								label: tThread("move"),
								icon: <FolderInput />,
								onClick: () => {
									setMovingThread({
										id: thread.id,
										title: threadTitle(thread, untitled),
										projectId: thread.projectId ?? null,
										folderId: thread.folderId ?? null,
									});
								},
							},
							{
								label: tc("rename"),
								icon: <Pencil />,
								onClick: () => {
									setRenamingThread({
										id: thread.id,
										title: thread.firstMessageContent,
									});
								},
							},
							tagItem([thread]),
							{
								label: thread.archivedAt
									? tThread("unarchive")
									: tThread("archive"),
								icon: thread.archivedAt ? <ArchiveRestore /> : <Archive />,
								onClick: () => {
									archiveSelected([thread], !thread.archivedAt);
								},
							},
							...(canDeleteThreads
								? [
										{
											label: tc("delete"),
											icon: <Trash2 />,
											destructive: true,
											onClick: () => {
												setDeleteTargets([thread]);
											},
										},
									]
								: []),
						]}
					/>
				</div>
			),
		},
	];

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-col gap-2 rounded-[11px] border border-border bg-sidebar/55 p-2 dark:border-white/10 dark:bg-white/[0.025]">
				<div className="flex flex-wrap items-center gap-2">
					<div className="flex h-8 shrink-0 items-center gap-1.5 px-1 text-[11px] font-semibold text-subtle">
						<Filter className="size-3.5" />
						<span>
							{activeFilterCount > 0
								? t("filtersCount", { count: activeFilterCount })
								: t("filtersTitle")}
						</span>
					</div>
					<div className="relative min-w-[220px] flex-1">
						<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-meta" />
						<input
							type="search"
							value={search}
							placeholder={t("searchPlaceholder")}
							onChange={(event) => {
								setSearch(event.target.value);
								handleFiltersChanged();
							}}
							className="h-8 w-full rounded-[8px] border border-border bg-card pl-9 pr-9 text-[12px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-ghost focus:border-foreground/40 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.05)] dark:border-white/10"
						/>
						{search && (
							<button
								type="button"
								aria-label={t("clearSearch")}
								onClick={() => {
									setSearch("");
									handleFiltersChanged();
								}}
								className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-foreground"
							>
								<X className="size-3.5" />
							</button>
						)}
					</div>
					<label className="flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-card px-2.5 text-[10.5px] text-meta dark:border-white/10">
						<span>{t("from")}</span>
						<input
							type="date"
							value={createdFrom}
							onChange={(event) => {
								setCreatedFrom(event.target.value);
								handleFiltersChanged();
							}}
							className="min-w-0 bg-transparent font-mono text-[10.5px] text-foreground outline-none"
						/>
					</label>
					<label className="flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-card px-2.5 text-[10.5px] text-meta dark:border-white/10">
						<span>{t("to")}</span>
						<input
							type="date"
							value={createdTo}
							onChange={(event) => {
								setCreatedTo(event.target.value);
								handleFiltersChanged();
							}}
							className="min-w-0 bg-transparent font-mono text-[10.5px] text-foreground outline-none"
						/>
					</label>
				</div>
				<div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2 dark:border-white/8">
					<SearchSelect
						value={readStatus}
						options={readOptions(tFilters)}
						ariaLabel={tFilters("read.ariaLabel")}
						searchPlaceholder={tFilters("read.search")}
						active={readStatus !== "all"}
						onChange={(value) => {
							setReadParam(value);
							handleFiltersChanged();
						}}
					/>
					<SearchSelect
						value={completion}
						options={completionOptions(tFilters)}
						ariaLabel={tFilters("completion.ariaLabel")}
						searchPlaceholder={tFilters("completion.search")}
						active={completion !== "all"}
						onChange={(value) => {
							setCompletionParam(value);
							handleFiltersChanged();
						}}
					/>
					<SearchSelect
						value={archived}
						options={archiveOptions(tFilters)}
						ariaLabel={tFilters("archive.ariaLabel")}
						searchPlaceholder={tFilters("archive.search")}
						active={archived !== "unarchived"}
						onChange={(value) => {
							setArchiveParam(value);
							handleFiltersChanged();
						}}
					/>
					<SearchSelect
						value={source ?? ""}
						options={sourceOptions(tFilters)}
						ariaLabel={tFilters("source.ariaLabel")}
						searchPlaceholder={tFilters("source.search")}
						active={source !== undefined}
						onChange={(value) => {
							setSourceParam(value);
							handleFiltersChanged();
						}}
					/>
					<SearchSelect
						value={projectParam}
						options={projectOptions(tFilters, projects)}
						ariaLabel={tFilters("project.ariaLabel")}
						searchPlaceholder={tFilters("project.search")}
						active={projectParam !== ""}
						onChange={(value) => {
							setProjectParam(value);
							handleFiltersChanged();
						}}
					/>
					<SearchSelect
						value={tagFilter}
						options={tagFilterOptions.map((option) => ({
							value: option.value,
							label: option.label,
							icon: option.color ? (
								<TagMenuIcon color={option.color} />
							) : (
								<option.icon />
							),
						}))}
						ariaLabel={tTags("filter.name")}
						searchPlaceholder={tTags("filter.search")}
						active={tagFilter !== TAG_FILTER_ALL}
						onChange={(value) => {
							setTagParam(value === TAG_FILTER_ALL ? "" : value);
							handleFiltersChanged();
						}}
					/>
					{activeFilterCount > 0 && (
						<button
							type="button"
							onClick={() => {
								setSearch("");
								setReadParam("all");
								setCompletionParam("all");
								setArchiveParam("unarchived");
								setSourceParam("");
								setProjectParam("");
								setTagParam("");
								setCreatedFrom("");
								setCreatedTo("");
								handleFiltersChanged();
							}}
							className="ml-auto flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-semibold text-meta transition-colors hover:bg-hover hover:text-foreground"
						>
							<RotateCcw className="size-3.5" />
							{tc("reset")}
						</button>
					)}
				</div>
			</div>

			{loadError && (
				<div className="rounded-[9px] bg-destructive/10 px-3.5 py-2.5 text-[12.5px] font-medium text-destructive">
					{loadError}
				</div>
			)}

			<BulkActionBar
				selectedCount={selection.selectedCount}
				totalCount={threads.length}
				allSelected={selection.allSelected}
				someSelected={selection.someSelected}
				onToggleAll={selection.toggleAll}
				onClear={selection.clear}
				menu={
					selectedThreads.length > 0 && (
						<ThreadBulkMenu
							threads={selectedThreads.map(toBulkThread)}
							trigger={
								<button
									type="button"
									title={t("bulk.options")}
									aria-label={t("bulk.optionsLabel", { count: selectedThreads.length })}
									className="inline-flex size-[30px] cursor-pointer items-center justify-center rounded-[7px] border border-border bg-card text-foreground transition-[border-color,transform] hover:border-border-hover active:translate-y-px data-[state=open]:border-border-hover dark:border-white/10 dark:hover:border-white/20"
								>
									<MoreHorizontal className="size-3.5" />
								</button>
							}
							onUpdated={() => {
								setReloadVersion((current) => current + 1);
							}}
						/>
					)
				}
				actions={[
					...(selectedToArchive.length > 0
						? [
								{
									label: tThread("archive"),
									icon: <Archive className="size-3.5" />,
									onClick: () => {
										archiveSelected(selectedToArchive, true);
									},
								},
							]
						: []),
					...(selectedToUnarchive.length > 0
						? [
								{
									label: tThread("unarchive"),
									icon: <ArchiveRestore className="size-3.5" />,
									onClick: () => {
										archiveSelected(selectedToUnarchive, false);
									},
								},
							]
						: []),
					...(canDeleteThreads
						? [
								{
									label: tc("delete"),
									icon: <Trash2 className="size-3.5" />,
									destructive: true,
									onClick: () => {
										setDeleteTargets(selectedThreads);
									},
								},
							]
						: []),
				]}
			/>

			<DataTable
				columns={columns}
				rows={threads}
				rowKey={(thread) => thread.id}
				isLoading={isLoading}
				sort={sort}
				onSortChange={changeSort}
				isRowSelected={(thread) => selection.isSelected(thread.id)}
				selectionMode={selection.selectionMode}
				onRowSelectionClick={(thread, shiftKey) => {
					selection.toggle(thread.id, shiftKey);
				}}
				minTableWidth="880px"
				onRowClick={(thread) => {
					router.push(`/agents/${thread.agentId}/chat/${thread.id}`);
				}}
				emptyMessage={
					activeFilterCount > 0
						? t("empty.filtered")
						: t("empty.none")
				}
				pagination={{
					total,
					limit: PAGE_SIZE,
					offset,
					onOffsetChange: (nextOffset) => {
						setOffsetParam(nextOffset > 0 ? String(nextOffset) : "");
					},
					itemLabel: t("itemLabel", { count: total }),
				}}
			/>

			<RenameThreadDialog
				thread={renamingThread}
				onOpenChange={(open) => {
					if (!open) setRenamingThread(null);
				}}
				onRenamed={() => {
					setReloadVersion((current) => current + 1);
				}}
			/>
			<ThreadPlacementDialog
				open={movingThread !== null}
				onOpenChange={(open) => {
					if (!open) setMovingThread(null);
				}}
				thread={movingThread}
				onMoved={() => {
					setReloadVersion((current) => current + 1);
				}}
			/>
			<BulkConfirmDialog
				open={deleteTargets !== null}
				onOpenChange={(open) => {
					if (!open) setDeleteTargets(null);
				}}
				title={
					deleteTargets?.length === 1
						? t("deleteOneTitle")
						: t("bulk.deleteTitle")
				}
				description={t("bulk.deleteDescription")}
				items={(deleteTargets ?? []).map((thread) => ({
					id: thread.id,
					name: threadTitle(thread, untitled),
					note: thread.agentName
						? t("bulk.agentNote", { name: thread.agentName })
						: undefined,
				}))}
				confirmLabel={tc("delete")}
				busyLabel={tc("deleting")}
				onConfirm={async (items) => {
					const results = await Promise.allSettled(
						items.map((item) => threadsApi.deleteThread(item.id)),
					);
					const succeeded: string[] = [];
					const failures: BulkFailure[] = [];
					results.forEach((result, index) => {
						const item = items.at(index);
						if (!item) return;
						if (result.status === "fulfilled") {
							succeeded.push(item.id);
							removeStoredThread(item.id);
						} else {
							failures.push({
								id: item.id,
								name: item.name,
								message: getApiErrorMessage(result.reason, t("errors.delete")),
							});
						}
					});
					if (succeeded.length > 0) {
						const shouldGoBack =
							succeeded.length >= threads.length && offset > 0;
						const removed = new Set(succeeded);
						setThreads((current) =>
							current.filter((thread) => !removed.has(thread.id)),
						);
						setTotal((current) => Math.max(0, current - succeeded.length));
						selection.remove(succeeded);
						if (shouldGoBack) {
							const previousOffset = Math.max(0, offset - PAGE_SIZE);
							setOffsetParam(previousOffset > 0 ? String(previousOffset) : "");
						}
					}
					return failures;
				}}
			/>
		</div>
	);
}
