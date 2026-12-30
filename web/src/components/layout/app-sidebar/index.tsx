"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { IntentPrefetchLink } from "@/components/ui/intent-prefetch-link";
import { usePathname } from "next/navigation";
import { useCodebasesStore } from "@/stores/codebases-store";
import {
	AlarmClock,
	Archive,
	ArchiveRestore,
	ArchiveX,
	GitBranch,
	AlertCircle,
	Building2,
	Check,
	Circle,
	CircleCheck,
	CircleDashed,
	ChevronDown,
	ChevronRight,
	Loader2,
	MoreHorizontal,
	MoreVertical,
	Pencil,
	Trash2,
	LogOut,
	Settings,
	Undo2,
	List,
	UserRound,
	Users,
	Info,
	MessageSquare,
	MessagesSquare,
	FolderClosed,
	FolderInput,
	Folders,
	FolderX,
	Layers,
	LockKeyhole,
	Mail,
	MailOpen,
	Plug,
	Plus,
	Search,
	X,
	type LucideIcon,
} from "lucide-react";
import {
	isNavItemActive,
	navItems,
	showsThreadPanel,
} from "@/components/layout/app-navigation";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuAction,
	SidebarTrigger,
	useSidebar,
} from "@/components/ui/sidebar";
import { type DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import { BrandLogo, BrandSymbol, usesDefaultBranding } from "@/components/brand-logo";
import { TelegramLogo } from "@/components/telegram-logo";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import {
	SHOW_ARCHIVED_THREADS_KEY,
	useArchivedThreadsStore,
} from "@/stores/archived-threads-store";
import {
	THREAD_TAG_FILTER_KEY,
	useThreadTagsStore,
} from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import * as threadsApi from "@/lib/api/resources/threads";
import { appearanceLogoUrl } from "@/lib/api/resources/appearance";
import { pickNewConversationAgent } from "@/lib/new-conversation-agent";
import { formatRunAt } from "@/lib/triggers/schedule";
import {
	matchesTagFilter,
	resolveTagFilter,
	tagFilterParams,
	TAG_FILTER_ALL,
	type ThreadTagFilter,
} from "@/lib/thread-tags";
import {
	groupByTrigger,
	TRIGGER_GROUP_PAGE_SIZE,
	type TriggerGroup,
	type TriggerGroupEntry,
} from "@/lib/trigger-groups";
import { useActiveRunThreadIds } from "@/hooks/use-active-runs";
import { useRowSelection } from "@/hooks/use-row-selection";
import { useArchiveThreads } from "@/hooks/use-archive-threads";
import { useTagFilterOptions, useThreadTagMenuItem } from "@/hooks/use-thread-tag-menu";
import { LONG_PRESS_TARGET_CLASS, useLongPress } from "@/hooks/use-long-press";
import { navigateWithUnsavedChanges } from "@/hooks/use-unsaved-changes-warning";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
	BulkConfirmDialog,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import { TagDot, TagMenuIcon, ThreadTagBadge } from "@/components/threads/thread-tag";
import {
	AwaitingAvatarBadge,
	ThreadAwaitingBadge,
	ThreadUnreadBadge,
} from "@/components/ui/thread-unread-badge";
import {
	RenameThreadDialog,
	type RenameThreadTarget,
} from "@/components/layout/app-sidebar/rename-thread-dialog";
import { AboutDialog } from "@/components/layout/app-sidebar/about-dialog";
import type { Thread, ThreadTag } from "@/types/threads";
import { useThemeMenuItem } from "@/components/layout/use-theme-menu-item";
import { WorkspaceSwitcher } from "@/components/layout/app-sidebar/workspace-switcher";
import { getApiErrorMessage } from "@/lib/api/errors";
import { userRoleLabel } from "@/lib/user-role";
import { cn } from "@/lib/utils";
import {
	ProjectsTree,
	type ProjectVisibilityFilter,
	type ThreadCompletionFilter,
} from "@/components/layout/app-sidebar/projects-tree";
import { CodebasesTree } from "@/components/layout/app-sidebar/codebases-tree";
import {
	SidebarModeToggle,
	type SidebarMode,
} from "@/components/layout/app-sidebar/sidebar-mode-toggle";
import {
	ThreadReadTabs,
	type ThreadReadFilter,
} from "@/components/layout/app-sidebar/thread-read-tabs";
import { isDesktop } from "@/lib/desktop";
import {
	ThreadPlacementDialog,
	type ThreadPlacementTarget,
} from "@/components/layout/app-sidebar/thread-placement-dialog";
import {
	ThreadBulkMenu,
	toBulkThread,
} from "@/components/layout/app-sidebar/thread-bulk-menu";
import { toast } from "sonner";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";

type SidebarT = ReturnType<typeof useTranslations<"layout.sidebar">>;

/** Compact relative time for thread rows: now, 5m, 2h, 3d, 4w */
function shortTimeAgo(dateStr: string, t: SidebarT, locale: string): string {
	const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
	if (seconds < 60) return t("now");
	const narrow = (value: number, unit: "minute" | "hour" | "day" | "week") =>
		new Intl.NumberFormat(locale, {
			style: "unit",
			unit,
			unitDisplay: "narrow",
		}).format(value);
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return narrow(minutes, "minute");
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return narrow(hours, "hour");
	const days = Math.floor(hours / 24);
	if (days < 7) return narrow(days, "day");
	return narrow(Math.floor(days / 7), "week");
}

type ThreadListEntry =
	| { kind: "label"; label: string; awaitingCount?: number }
	| TriggerGroupEntry<Thread>;

/** A firing is titled `<trigger name> / <fired at>`. */
function triggerNameOf(thread: Thread): string | null {
	const title = thread.firstMessageContent?.trim();
	if (!title) return null;
	const cut = title.lastIndexOf(" / ");
	return cut > 0 ? title.slice(0, cut) : title;
}

function entryThreads(entry: TriggerGroupEntry<Thread>): Thread[] {
	return entry.kind === "thread" ? [entry.thread] : entry.group.threads;
}

/** Splits by local day of last activity, keeping the order; a running
 *  thread counts as today. A trigger group goes with its first thread. */
function groupThreadsByDay(
	entries: TriggerGroupEntry<Thread>[],
	activeRunThreadIds: Set<string>,
	now = new Date(),
): {
	today: TriggerGroupEntry<Thread>[];
	yesterday: TriggerGroupEntry<Thread>[];
	lastWeek: TriggerGroupEntry<Thread>[];
	lastMonth: TriggerGroupEntry<Thread>[];
	earlier: TriggerGroupEntry<Thread>[];
} {
	const startOfDaysAgo = (days: number) =>
		new Date(
			now.getFullYear(),
			now.getMonth(),
			now.getDate() - days,
		).getTime();
	const startOfToday = startOfDaysAgo(0);
	const startOfYesterday = startOfDaysAgo(1);
	const startOfLastWeek = startOfDaysAgo(7);
	const startOfLastMonth = startOfDaysAgo(30);
	const groups = {
		today: [] as TriggerGroupEntry<Thread>[],
		yesterday: [] as TriggerGroupEntry<Thread>[],
		lastWeek: [] as TriggerGroupEntry<Thread>[],
		lastMonth: [] as TriggerGroupEntry<Thread>[],
		earlier: [] as TriggerGroupEntry<Thread>[],
	};
	for (const entry of entries) {
		const [thread] = entryThreads(entry);
		if (!thread) continue;
		const activityAt = new Date(thread.updatedAt ?? thread.createdAt).getTime();
		if (activeRunThreadIds.has(thread.id) || activityAt >= startOfToday) {
			groups.today.push(entry);
		} else if (activityAt >= startOfYesterday) {
			groups.yesterday.push(entry);
		} else if (activityAt >= startOfLastWeek) {
			groups.lastWeek.push(entry);
		} else if (activityAt >= startOfLastMonth) {
			groups.lastMonth.push(entry);
		} else {
			groups.earlier.push(entry);
		}
	}
	return groups;
}

type ThreadListFilters = {
	/** Trimmed and lowercased. */
	search: string;
	source: ThreadSourceFilter;
	project: ThreadProjectFilter;
	completion: ThreadCompletionFilter;
	read: ThreadReadFilter;
	showArchived: boolean;
	tag: ThreadTagFilter;
	/** The user's own, which `tag` is read against. */
	tags: ThreadTag[];
	/** Stays listed under "unread" once opened, which marks it read. */
	openThreadId: string | null;
};

function matchesThreadFilters(
	thread: Thread,
	filters: ThreadListFilters,
): boolean {
	if (thread.archivedAt && !filters.showArchived) return false;
	if (!matchesTagFilter(thread.tagId, filters.tag, filters.tags)) return false;
	if (
		filters.read === "unread" &&
		!thread.isUnread &&
		thread.lastRunStatus !== "interrupted" &&
		thread.id !== filters.openThreadId
	) {
		return false;
	}
	if (
		filters.search &&
		![thread.firstMessageContent, thread.agentName].some((text) =>
			text?.toLowerCase().includes(filters.search),
		)
	) {
		return false;
	}
	if (filters.source !== "all") {
		const kind =
			thread.source === "trigger"
				? "triggers"
				: thread.source === "api"
					? "external"
					: thread.codebaseId
						? "codebases"
						: "conversations";
		if (kind !== filters.source) return false;
	}
	if (filters.project !== "all") {
		const inProject = thread.projectId != null;
		if (inProject !== (filters.project === "inProject")) return false;
	}
	if (filters.completion === "mixed") return true;
	if (filters.completion === "completed") return thread.completedAt != null;
	return thread.completedAt == null;
}

/** The server-side equivalent of `matchesThreadFilters`. */
function threadFilterParams(
	filters: Omit<ThreadListFilters, "openThreadId" | "tags">,
): Omit<threadsApi.ThreadPageParams, "limit" | "offset"> {
	return {
		q: filters.search || undefined,
		readStatus: filters.read,
		source:
			filters.source === "triggers"
				? "trigger"
				: filters.source === "external"
					? "api"
					: undefined,
		// The server leaves `api` threads out unless asked for them.
		includeApi: filters.source === "all" || filters.source === "external",
		excludeSource:
			filters.source === "conversations" || filters.source === "codebases"
				? "trigger"
				: undefined,
		hasCodebase:
			filters.source === "codebases"
				? true
				: filters.source === "conversations"
					? false
					: undefined,
		placement:
			filters.project === "inProject"
				? "assigned"
				: filters.project === "noProject"
					? "unassigned"
					: "all",
		completion: filters.completion === "mixed" ? "all" : filters.completion,
		archived: filters.showArchived ? "all" : "unarchived",
		...tagFilterParams(filters.tag),
	};
}

function threadFiltersActive(filters: ThreadListFilters): boolean {
	return (
		filters.read !== "all" ||
		filters.search !== "" ||
		filters.source !== "all" ||
		filters.project !== "all" ||
		filters.tag !== TAG_FILTER_ALL ||
		filters.completion !== "mixed"
	);
}

/** How many threads match `filters` on the server, null while unknown or
 *  when no filter is active. Refreshed whenever the loaded list changes in
 *  a way that can move a thread in or out of the filters. */
function useMatchingThreadTotal(
	filters: ThreadListFilters,
	refreshKey: string,
): number | null {
	const { search, source, project, completion, read, showArchived, tag } = filters;
	const active = threadFiltersActive(filters);
	const filtersKey = [
		search,
		source,
		project,
		completion,
		read,
		showArchived,
		tag,
	].join("\0");
	const [result, setResult] = useState<{
		filtersKey: string;
		total: number;
	} | null>(null);
	useEffect(() => {
		if (!active) return;
		let cancelled = false;
		const timer = window.setTimeout(() => {
			threadsApi
				.listThreads({
					...threadFilterParams({
						search,
						source,
						project,
						completion,
						read,
						showArchived,
						tag,
					}),
					limit: 1,
					offset: 0,
					order: "activity",
				})
				.then((page) => {
					if (!cancelled) setResult({ filtersKey, total: page.total });
				})
				.catch(() => {});
		}, 250);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [
		active,
		search,
		source,
		project,
		completion,
		read,
		showArchived,
		tag,
		filtersKey,
		refreshKey,
	]);
	// A list refresh keeps the previous answer until the next one lands, so
	// the button does not blink; a filter change discards it.
	if (!active || result?.filtersKey !== filtersKey) return null;
	return result.total;
}

function threadSection(
	label: string,
	entries: TriggerGroupEntry<Thread>[],
): ThreadListEntry[] {
	if (entries.length === 0) return [];
	return [{ kind: "label", label }, ...entries];
}

function showMoreLabel(count: number | null, t: SidebarT): string {
	return count ? t("showMoreCount", { count }) : t("showMore");
}

function sortRecentThreads(
	threads: Thread[],
	activeRunThreadIds: Set<string>,
): Thread[] {
	return [...threads].sort((left, right) => {
		const leftPriority = activeRunThreadIds.has(left.id)
			? 0
			: left.isUnread
				? 1
				: 2;
		const rightPriority = activeRunThreadIds.has(right.id)
			? 0
			: right.isUnread
				? 1
				: 2;
		if (leftPriority !== rightPriority) {
			return leftPriority - rightPriority;
		}

		const leftActivityAt = new Date(
			left.updatedAt ?? left.createdAt,
		).getTime();
		const rightActivityAt = new Date(
			right.updatedAt ?? right.createdAt,
		).getTime();
		return rightActivityAt - leftActivityAt;
	});
}

type FilterOption<T extends string> = {
	value: T;
	label: string;
	icon: LucideIcon;
	/** Shown as a dot instead of the icon. */
	color?: string;
};

/** An icon showing the current choice, which opens the list of choices. The
 * first option is the default one and fades the icon, the others tint it. */
function FilterMenu<T extends string>({
	name,
	value,
	options,
	onChange,
	extraItems = [],
}: {
	name: string;
	value: T;
	options: [FilterOption<T>, ...FilterOption<T>[]];
	onChange: (value: T) => void;
	extraItems?: DropdownItem[];
}) {
	const [defaultOption] = options;
	const current =
		options.find((option) => option.value === value) ?? defaultOption;
	const label = `${name}: ${current.label}`;
	return (
		<DropdownMenu
			trigger={
				<button
					type="button"
					title={label}
					aria-label={label}
					className={cn(
						"relative flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-[color,background-color,opacity] after:absolute after:-inset-1.5 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-foreground",
						current === defaultOption
							? "text-sidebar-muted opacity-40 hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
							: "text-sidebar-active-icon",
					)}
				>
					{current.color ? (
						<TagDot color={current.color} className="size-2.5" />
					) : (
						<current.icon className="size-3" />
					)}
				</button>
			}
			items={[
				{ sectionLabel: name },
				...options.map((option) => ({
					label: option.label,
					icon: option.color ? (
						<TagMenuIcon color={option.color} />
					) : (
						<option.icon />
					),
					active: option === current,
					onClick: () => {
						if (option !== current) onChange(option.value);
					},
				})),
				...extraItems,
			]}
		/>
	);
}

type ThreadSourceFilter =
	| "all"
	| "conversations"
	| "codebases"
	| "triggers"
	| "external";

type ThreadProjectFilter = "all" | "inProject" | "noProject";

const COLLAPSED_THREAD_ROWS = 10;
const THREAD_COMPLETION_FILTER_KEY = "harnesst:recent-threads-completion-filter";
const THREAD_SOURCE_FILTER_KEY = "harnesst:recent-threads-source-filter";
const THREAD_PROJECT_FILTER_KEY = "harnesst:recent-threads-project-filter";
const THREAD_READ_FILTER_KEY = "harnesst:recent-threads-read-filter";
const PROJECT_VISIBILITY_FILTER_KEY = "harnesst:projects-visibility-filter";

function parseThreadCompletionFilter(
	value: string | null,
): ThreadCompletionFilter | null {
	return value === "mixed" || value === "uncompleted" || value === "completed"
		? value
		: null;
}

function parseThreadSourceFilter(value: string | null): ThreadSourceFilter | null {
	return value === "all" ||
		value === "conversations" ||
		value === "codebases" ||
		value === "triggers" ||
		value === "external"
		? value
		: null;
}

function parseThreadProjectFilter(
	value: string | null,
): ThreadProjectFilter | null {
	return value === "all" || value === "inProject" || value === "noProject"
		? value
		: null;
}

function parseThreadReadFilter(value: string | null): ThreadReadFilter | null {
	return value === "all" || value === "unread" ? value : null;
}

function parseProjectVisibilityFilter(
	value: string | null,
): ProjectVisibilityFilter | null {
	return value === "all" ||
		value === "workspace" ||
		value === "teams" ||
		value === "personal"
		? value
		: null;
}

export function AppSidebar() {
	const tNav = useTranslations("layout.nav");
	const t = useTranslations("layout.sidebar");
	const tThread = useTranslations("layout.thread");
	const tAccount = useTranslations("layout.account");
	const tc = useTranslations("common");
	const tAwaiting = useTranslations("ui.threadBadge");
	const tSource = useTranslations("ui.threadSource");
	const locale = useLocale();
	const router = useRouter();
	const pathname = usePathname();
	const agents = useAgentsStore((state) => state.agents);
	const {
		threads,
		total,
		isInitialized: threadsInitialized,
		isLoadingMore,
		loadMoreThreads,
		refreshThreads,
		removeThread,
		setThreadCompleted,
		setThreadReadState,
	} = useThreadsStore();
	const refreshProjectTree = useProjectsStore((state) => state.refreshTree);
	const projectTree = useProjectsStore((state) => state.tree);
	const projectsById = new Map(
		projectTree.map((project) => [project.id, project]),
	);
	const hasMoreThreads = threads.length < total;
	const { user, logout } = useUserStore();
	const canDeleteThreads = user?.canDeleteThreads === true;
	const archiveThreads = useArchiveThreads();
	const codebases = useCodebasesStore((state) => state.codebases);
	const themeMenuItem = useThemeMenuItem();
	const { isMobile, setOpenMobile } = useSidebar();
	const [renamingThread, setRenamingThread] =
		useState<RenameThreadTarget | null>(null);
	const [openThreadMenuId, setOpenThreadMenuId] = useState<string | null>(null);
	const [aboutOpen, setAboutOpen] = useState(false);
	const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
	const [sidebarMode, setSidebarMode] = useState<SidebarMode>(
		"threads",
	);
	const [threadCompletionFilter, setThreadCompletionFilter] =
		useState<ThreadCompletionFilter>("mixed");
	const [threadSourceFilter, setThreadSourceFilter] =
		useState<ThreadSourceFilter>("all");
	const [threadProjectFilter, setThreadProjectFilter] =
		useState<ThreadProjectFilter>("all");
	const [threadReadFilter, setThreadReadFilter] =
		useState<ThreadReadFilter>("all");
	const showArchived = useArchivedThreadsStore((state) => state.showArchived);
	const setShowArchived = useArchivedThreadsStore(
		(state) => state.setShowArchived,
	);
	const tTags = useTranslations("layout.threadTags");
	const tags = useThreadTagsStore((state) => state.tags);
	const setTagsDialog = useThreadTagsStore((state) => state.setDialog);
	const setTagFilter = useThreadTagsStore((state) => state.setSidebarFilter);
	const tagFilter = resolveTagFilter(
		useThreadTagsStore((state) => state.sidebarFilter),
		tags,
	);
	const tagFilterOptions = useTagFilterOptions();
	const threadTagItem = useThreadTagMenuItem();
	const [projectVisibilityFilter, setProjectVisibilityFilter] =
		useState<ProjectVisibilityFilter>("all");
	const [movingThread, setMovingThread] =
		useState<ThreadPlacementTarget | null>(null);
	const [threadQuery, setThreadQuery] = useState("");
	const [showEarlierThreads, setShowEarlierThreads] = useState(false);
	const [openTriggerGroups, setOpenTriggerGroups] = useState<Set<string>>(
		new Set(),
	);
	const [shownByTriggerGroup, setShownByTriggerGroup] = useState<
		Record<string, number>
	>({});
	const searchNeedle = threadQuery.trim().toLowerCase();
	const unreadCount = threads.filter(
		(thread) => thread.isUnread && (showArchived || !thread.archivedAt),
	).length;
	const openThreadId = /\/chat\/([^/]+)$/.exec(pathname)?.[1] ?? null;
	const threadFilters: ThreadListFilters = {
		search: searchNeedle,
		source: threadSourceFilter,
		project: threadProjectFilter,
		completion: threadCompletionFilter,
		read: threadReadFilter,
		showArchived,
		tag: tagFilter,
		tags,
		openThreadId,
	};
	const matchedThreads = threads.filter((thread) =>
		matchesThreadFilters(thread, threadFilters),
	);
	// The open thread only stays under "unread" so the rows around it hold
	// still. Once nothing else is left there, the list is empty.
	const filteredThreads =
		threadReadFilter === "unread" &&
		matchedThreads.every(
			(thread) => !thread.isUnread && thread.lastRunStatus !== "interrupted",
		)
			? []
			: matchedThreads;
	const activeRunThreadIds = useActiveRunThreadIds(filteredThreads);
	const sortedThreads = sortRecentThreads(filteredThreads, activeRunThreadIds);
	const isAwaitingUser = (thread: Thread) =>
		thread.lastRunStatus === "interrupted" &&
		!activeRunThreadIds.has(thread.id);
	// Waiting on the user lifts a thread out of its day, and out of its
	// trigger group, into the section above all others.
	const awaitingThreads = sortedThreads.filter(isAwaitingUser);
	const threadDays = groupThreadsByDay(
		groupByTrigger(
			sortedThreads.filter((thread) => !isAwaitingUser(thread)),
			"recent",
			triggerNameOf,
		),
		activeRunThreadIds,
	);
	// Searching looks everywhere; otherwise older threads fill the list up to
	// a screenful before hiding behind "show more".
	const recentRowCount =
		awaitingThreads.length +
		threadDays.today.length +
		threadDays.yesterday.length +
		threadDays.lastWeek.length;
	const olderEntries = [...threadDays.lastMonth, ...threadDays.earlier];
	const shownOlderCount =
		showEarlierThreads || searchNeedle !== ""
			? olderEntries.length
			: Math.min(
					olderEntries.length,
					Math.max(0, COLLAPSED_THREAD_ROWS - recentRowCount),
				);
	const hiddenEarlier = olderEntries.slice(shownOlderCount);
	const threadEntries: ThreadListEntry[] = [
		...(awaitingThreads.length > 0
			? [
					{
						kind: "label" as const,
						label: t("needsYou"),
						awaitingCount: awaitingThreads.length,
					},
					...awaitingThreads.map((thread) => ({
						kind: "thread" as const,
						thread,
					})),
				]
			: []),
		...threadSection(t("today"), threadDays.today),
		...threadSection(t("yesterday"), threadDays.yesterday),
		...threadSection(t("lastWeek"), threadDays.lastWeek),
		...threadSection(
			t("lastMonth"),
			threadDays.lastMonth.slice(0, shownOlderCount),
		),
		...threadSection(
			t("earlier"),
			threadDays.earlier.slice(
				0,
				Math.max(0, shownOlderCount - threadDays.lastMonth.length),
			),
		),
	];
	// Bundled conversations keep their selection while their group is closed.
	const visibleThreads = threadEntries.flatMap((entry) =>
		entry.kind === "label" ? [] : entryThreads(entry),
	);
	const earlierThreadCount = hiddenEarlier.reduce(
		(count, entry) => count + entryThreads(entry).length,
		0,
	);
	// The store's total ignores the sidebar filters: with one active, the
	// server is asked how many threads match them.
	const filtersActive = threadFiltersActive(threadFilters);
	const matchingThreadTotal = useMatchingThreadTotal(
		threadFilters,
		`${total}\0${filteredThreads.length}`,
	);
	// The open thread kept under "unread" is not part of the server's count.
	const serverMatchedCount = filteredThreads.filter(
		(thread) => threadReadFilter === "all" || thread.isUnread,
	).length;
	const unloadedThreadCount = filtersActive
		? matchingThreadTotal == null
			? null
			: Math.max(0, matchingThreadTotal - serverMatchedCount)
		: Math.max(0, total - threads.length);
	const canRevealEarlier = hiddenEarlier.length > 0;
	const canLoadMore = hasMoreThreads && (unloadedThreadCount ?? 0) > 0;
	const threadListEmpty =
		threadsInitialized &&
		visibleThreads.length === 0 &&
		(searchNeedle !== "" || (!canRevealEarlier && !canLoadMore));
	const threadEmptyState: { icon: LucideIcon; title: string; hint?: string } =
		searchNeedle
			? { icon: Search, title: t("noMatch") }
			: threadReadFilter === "unread"
				? { icon: MailOpen, title: t("readTabs.empty") }
				: filtersActive
					? { icon: MessagesSquare, title: t("noFilterMatch") }
					: {
							icon: MessagesSquare,
							title: t("emptyTitle"),
							hint: t("emptyHint"),
						};
	const [isRevealingMore, setIsRevealingMore] = useState(false);
	// Loaded pages are unfiltered, so one may hold no matching thread: keep
	// loading until a match shows up or the server runs out.
	const loadMoreMatchingThreads = async () => {
		const matchingCount = () =>
			useThreadsStore
				.getState()
				.threads.filter((thread) => matchesThreadFilters(thread, threadFilters))
				.length;
		const initialMatches = matchingCount();
		setIsRevealingMore(true);
		try {
			for (;;) {
				const before = useThreadsStore.getState().threads.length;
				await loadMoreThreads();
				const { threads: loaded, total: loadedTotal } =
					useThreadsStore.getState();
				if (
					matchingCount() > initialMatches ||
					loaded.length === before ||
					loaded.length >= loadedTotal
				) {
					return;
				}
			}
		} finally {
			setIsRevealingMore(false);
		}
	};
	// Tagged conversations are often old ones: when none is loaded yet, fetch
	// up to the first match rather than leave the list blank.
	const searchedTagFilter = useRef<string | null>(null);
	useEffect(() => {
		if (tagFilter === TAG_FILTER_ALL) {
			searchedTagFilter.current = null;
			return;
		}
		if (
			sidebarMode !== "threads" ||
			filteredThreads.length > 0 ||
			!canLoadMore ||
			isRevealingMore ||
			isLoadingMore ||
			searchedTagFilter.current === tagFilter
		) {
			return;
		}
		searchedTagFilter.current = tagFilter;
		queueMicrotask(() => {
			void loadMoreMatchingThreads();
		});
	});
	const appearance = useAppearanceStore((state) => state.appearance);
	const panelVisible = isMobile || showsThreadPanel(pathname);
	const threadLongPress = useLongPress();
	const selection = useRowSelection({
		orderedIds: visibleThreads.map((thread) => thread.id),
	});
	const selectedThreads = visibleThreads.filter((thread) =>
		selection.selectedIds.has(thread.id),
	);
	// The selection's button unarchives once only archived threads are left.
	const threadsToArchive = selectedThreads.filter(
		(thread) => !thread.archivedAt,
	);
	const bulkArchives = threadsToArchive.length > 0;
	const bulkArchiveThreads = bulkArchives ? threadsToArchive : selectedThreads;
	const bulkArchiveLabel = t(
		bulkArchives ? "archiveSelected" : "unarchiveSelected",
		{ count: bulkArchiveThreads.length },
	);

	// Leaving a just-deleted conversation is not a navigation the user asked
	// for, so the mobile drawer stays open through it.
	const keepMobileOpenOnRouteChange = useRef(false);
	useEffect(() => {
		if (keepMobileOpenOnRouteChange.current) {
			keepMobileOpenOnRouteChange.current = false;
			return;
		}
		if (isMobile) setOpenMobile(false);
	}, [isMobile, pathname, setOpenMobile]);

	useEffect(() => {
		const saved = window.localStorage.getItem("harnesst:sidebar-mode");
		if (saved !== "projects" && saved !== "code") return;
		queueMicrotask(() => {
			setSidebarMode(saved);
		});
	}, []);

	useEffect(() => {
		const saved = parseThreadCompletionFilter(
			window.localStorage.getItem(THREAD_COMPLETION_FILTER_KEY),
		);
		if (saved === null) return;
		queueMicrotask(() => {
			setThreadCompletionFilter(saved);
		});
	}, []);

	useEffect(() => {
		const saved = parseThreadSourceFilter(
			window.localStorage.getItem(THREAD_SOURCE_FILTER_KEY),
		);
		if (saved === null) return;
		queueMicrotask(() => {
			setThreadSourceFilter(saved);
		});
	}, []);

	useEffect(() => {
		const saved = parseThreadProjectFilter(
			window.localStorage.getItem(THREAD_PROJECT_FILTER_KEY),
		);
		if (saved === null) return;
		queueMicrotask(() => {
			setThreadProjectFilter(saved);
		});
	}, []);

	useEffect(() => {
		const saved = parseThreadReadFilter(
			window.localStorage.getItem(THREAD_READ_FILTER_KEY),
		);
		if (saved === null) return;
		queueMicrotask(() => {
			setThreadReadFilter(saved);
		});
	}, []);

	useEffect(() => {
		const saved = parseProjectVisibilityFilter(
			window.localStorage.getItem(PROJECT_VISIBILITY_FILTER_KEY),
		);
		if (saved === null) return;
		queueMicrotask(() => {
			setProjectVisibilityFilter(saved);
		});
	}, []);

	const clearSelection = selection.clear;
	const applyShowArchived = useCallback(
		(next: boolean) => {
			clearSelection();
			setShowArchived(next);
			void refreshThreads();
			void refreshProjectTree().catch(() => {});
		},
		[clearSelection, refreshProjectTree, refreshThreads, setShowArchived],
	);
	useEffect(() => {
		// Fired only in the other tabs, when one of them saves a filter.
		const handleStorage = (event: StorageEvent) => {
			if (event.key === THREAD_COMPLETION_FILTER_KEY) {
				const next = parseThreadCompletionFilter(event.newValue);
				if (next === null) return;
				clearSelection();
				setThreadCompletionFilter(next);
			} else if (event.key === THREAD_SOURCE_FILTER_KEY) {
				const next = parseThreadSourceFilter(event.newValue);
				if (next === null) return;
				clearSelection();
				setThreadSourceFilter(next);
			} else if (event.key === THREAD_PROJECT_FILTER_KEY) {
				const next = parseThreadProjectFilter(event.newValue);
				if (next === null) return;
				clearSelection();
				setThreadProjectFilter(next);
			} else if (event.key === THREAD_READ_FILTER_KEY) {
				const next = parseThreadReadFilter(event.newValue);
				if (next === null) return;
				clearSelection();
				setThreadReadFilter(next);
			} else if (event.key === THREAD_TAG_FILTER_KEY) {
				clearSelection();
				setTagFilter(event.newValue ?? TAG_FILTER_ALL);
			} else if (event.key === PROJECT_VISIBILITY_FILTER_KEY) {
				const next = parseProjectVisibilityFilter(event.newValue);
				if (next === null) return;
				setProjectVisibilityFilter(next);
			} else if (event.key === SHOW_ARCHIVED_THREADS_KEY) {
				applyShowArchived(event.newValue === "true");
			}
		};
		window.addEventListener("storage", handleStorage);
		return () => {
			window.removeEventListener("storage", handleStorage);
		};
	}, [applyShowArchived, clearSelection, setTagFilter]);

	const changeSidebarMode = (mode: SidebarMode) => {
		if (mode !== "threads") selection.clear();
		setSidebarMode(mode);
		window.localStorage.setItem("harnesst:sidebar-mode", mode);
	};

	const changeThreadCompletionFilter = (next: ThreadCompletionFilter) => {
		selection.clear();
		setThreadCompletionFilter(next);
		window.localStorage.setItem(THREAD_COMPLETION_FILTER_KEY, next);
	};

	const changeThreadSourceFilter = (next: ThreadSourceFilter) => {
		selection.clear();
		setThreadSourceFilter(next);
		window.localStorage.setItem(THREAD_SOURCE_FILTER_KEY, next);
	};

	const changeThreadProjectFilter = (next: ThreadProjectFilter) => {
		selection.clear();
		setThreadProjectFilter(next);
		window.localStorage.setItem(THREAD_PROJECT_FILTER_KEY, next);
	};

	const changeTagFilter = (next: ThreadTagFilter) => {
		selection.clear();
		setTagFilter(next);
		window.localStorage.setItem(THREAD_TAG_FILTER_KEY, next);
	};

	const changeShowArchived = (next: boolean) => {
		window.localStorage.setItem(SHOW_ARCHIVED_THREADS_KEY, String(next));
		applyShowArchived(next);
	};

	const changeThreadReadFilter = (next: ThreadReadFilter) => {
		if (next === threadReadFilter) return;
		selection.clear();
		setThreadReadFilter(next);
		window.localStorage.setItem(THREAD_READ_FILTER_KEY, next);
	};

	const changeProjectVisibilityFilter = (next: ProjectVisibilityFilter) => {
		setProjectVisibilityFilter(next);
		window.localStorage.setItem(PROJECT_VISIBILITY_FILTER_KEY, next);
	};

	/** Leaves the open conversation for a new chat with its agent when it was
	 * just deleted; replaced so Back cannot return to it. */
	const leaveDeletedThreads = (threadIds: string[]) => {
		const open = threadIds.find((id) => pathname.endsWith(`/chat/${id}`));
		if (!open) return;
		keepMobileOpenOnRouteChange.current = true;
		router.replace(pathname.slice(0, -(open.length + 1)));
	};

	const handleDeleteThread = (threadId: string) => {
		if (!canDeleteThreads) return;
		threadsApi
			.deleteThread(threadId)
			.then(() => {
				removeThread(threadId);
				leaveDeletedThreads([threadId]);
			})
			.catch((error) => {
				console.error("Error deleting thread: ", error);
			});
	};

	const handleThreadCompletion = async (thread: Thread) => {
		try {
			await setThreadCompleted(thread.id, !thread.completedAt);
			void refreshProjectTree();
		} catch (error) {
			toast.error(getApiErrorMessage(error, tThread("updateError")));
		}
	};

	const handleThreadReadState = async (thread: Thread) => {
		try {
			await setThreadReadState(thread.id, !thread.isUnread);
		} catch (error) {
			toast.error(getApiErrorMessage(error, tThread("updateError")));
		}
	};

	const completionFilterMenu = (
		<FilterMenu
			name={t("filters.completionName")}
			value={threadCompletionFilter}
			options={[
				{
					value: "mixed",
					label: t("filters.completion.mixed.label"),
					icon: CircleDashed,
				},
				{
					value: "uncompleted",
					label: t("filters.completion.uncompleted.label"),
					icon: Circle,
				},
				{
					value: "completed",
					label: t("filters.completion.completed.label"),
					icon: CircleCheck,
				},
			]}
			onChange={changeThreadCompletionFilter}
		/>
	);
	const tagFilterMenu = (
		<FilterMenu
			name={tTags("filter.name")}
			value={tagFilter}
			options={tagFilterOptions}
			onChange={changeTagFilter}
			extraItems={[
				{ separator: true },
				{
					label: tags.length > 0 ? tTags("manage") : tTags("new"),
					icon: tags.length > 0 ? <Settings /> : <Plus />,
					onClick: () => {
						setTagsDialog({ mode: tags.length > 0 ? "manage" : "create" });
					},
				},
			]}
		/>
	);
	const archivedFilterMenu = (
		<FilterMenu
			name={t("filters.archivedName")}
			value={showArchived ? "shown" : "hidden"}
			options={[
				{
					value: "hidden",
					label: t("filters.archived.hidden.label"),
					icon: ArchiveX,
				},
				{
					value: "shown",
					label: t("filters.archived.shown.label"),
					icon: Archive,
				},
			]}
			onChange={(next) => {
				changeShowArchived(next === "shown");
			}}
		/>
	);

	const handleLogout = () => {
		void navigateWithUnsavedChanges(logout);
	};
	/** Where a new conversation goes: the open codebase page, the project
	 *  (and folder) the user is in, or the codebase or project of the open
	 *  conversation. */
	const newConversationPlacement = () => {
		const query = new URLSearchParams();
		const codebaseId =
			/^\/code\/([^/]+)$/.exec(pathname)?.[1] ??
			useChatHeaderStore.getState().codebaseId;
		if (codebaseId) {
			query.set("codebaseId", codebaseId);
			return query;
		}
		const projectPageId = /^\/projects\/([^/]+)$/.exec(pathname)?.[1];
		if (projectPageId) {
			query.set("projectId", projectPageId);
			const folderId = new URLSearchParams(window.location.search).get(
				"folder",
			);
			if (folderId) query.set("folderId", folderId);
			return query;
		}
		const headerProject = useChatHeaderStore.getState().project;
		if (headerProject) {
			query.set("projectId", headerProject.id);
			if (headerProject.folderId) query.set("folderId", headerProject.folderId);
		}
		return query;
	};
	const navigateTo = (href: string) => {
		void navigateWithUnsavedChanges(() => {
			router.push(href);
		}).then((navigated) => {
			if (navigated && isMobile) setOpenMobile(false);
		});
	};
	const renderTriggerGroup = (group: TriggerGroup<Thread>, i: number) => {
		// The first thread leads in sidebar order (running, then unread).
		const [lead] = group.threads;
		if (!lead) return null;
		const latestAt = group.threads.reduce(
			(latest, thread) =>
				thread.createdAt > latest ? thread.createdAt : latest,
			lead.createdAt,
		);
		const name = group.name ?? t("triggerGroup.fallbackName");
		const isOpen = openTriggerGroups.has(group.key);
		const shown = Math.min(
			group.threads.length,
			shownByTriggerGroup[group.key] ?? TRIGGER_GROUP_PAGE_SIZE,
		);
		const remaining = group.threads.length - shown;
		const ids = group.threads.map((thread) => thread.id);
		const selected = ids.every((id) => selection.isSelected(id));
		const running = group.threads.some((thread) =>
			activeRunThreadIds.has(thread.id),
		);
		const openCount = group.threads.filter(
			(thread) => thread.completedAt == null,
		).length;
		const meta = [
			t("triggerGroup.count", { count: group.threads.length }),
			...(openCount > 0 ? [t("triggerGroup.open", { count: openCount })] : []),
		].join(" / ");
		const toggleOpen = () => {
			setOpenTriggerGroups((current) => {
				const next = new Set(current);
				if (next.has(group.key)) next.delete(group.key);
				else next.add(group.key);
				return next;
			});
		};
		return [
			<SidebarMenuItem
				key={group.key}
				className="animate-in fade-in duration-300"
				style={{
					animationDelay: `${Math.min(i, 10) * 30}ms`,
					animationFillMode: "both",
				}}
			>
				<SidebarMenuButton
					asChild
					tooltip={name}
					data-selected={(selection.selectionMode && selected) || undefined}
					className="h-14 rounded-[10px] pr-[6px]! focus-visible:ring-inset hover:bg-sidebar-hover data-[selected=true]:bg-sidebar-accent"
				>
					<button
						type="button"
						aria-expanded={isOpen}
						aria-label={
							isOpen
								? t("triggerGroup.collapse", { name })
								: t("triggerGroup.expand", { name })
						}
						onClick={() => {
							if (selection.selectionMode) {
								selection.setMany(ids, !selected);
								return;
							}
							toggleOpen();
						}}
						className="flex w-full cursor-pointer items-center gap-2.5 px-[6px] text-left"
					>
						<span className="w-9 shrink-0" aria-hidden />
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-1.5">
								<span className="truncate text-[13.5px] leading-[1.45] font-semibold text-sidebar-foreground">
									{name}
								</span>
								{group.threads.some((thread) => thread.isUnread) && (
									<ThreadUnreadBadge />
								)}
							</div>
							<span className="block truncate text-[12px] text-sidebar-muted-highlight">
								{meta}
							</span>
						</div>
						<div className="flex min-w-8 shrink-0 flex-col items-end justify-center gap-1">
							<span className="font-mono text-[10px] text-sidebar-section-label">
								{shortTimeAgo(latestAt, t, locale)}
							</span>
							{running ? (
								<Loader2
									aria-label={tThread("running")}
									className="size-3 shrink-0 animate-spin text-sidebar-active-icon"
								/>
							) : isOpen ? (
								<ChevronDown className="size-3 shrink-0 text-sidebar-muted" />
							) : (
								<ChevronRight className="size-3 shrink-0 text-sidebar-muted" />
							)}
						</div>
					</button>
				</SidebarMenuButton>
				<SelectableLeading
					selected={selected}
					selectionMode={selection.selectionMode}
					label={t("triggerGroup.select", { name })}
					onToggle={() => {
						selection.setMany(ids, !selected);
					}}
					hoverOnSelf
					className="absolute left-[6px] top-1/2 z-10 size-9 -translate-y-1/2"
				>
					<span title={t("startedByTrigger")} className="relative flex size-9">
						<AgentAvatar
							agentId={lead.agentId}
							name={lead.agentName}
							imageRevision={lead.agentImageRevision}
							color={lead.agentColor}
							emoji={lead.agentEmoji}
							size="sm"
							className="size-9"
						/>
						<span className="absolute -right-1 -bottom-1 flex size-[15px] items-center justify-center rounded-full bg-sidebar-accent text-sidebar-foreground ring-2 ring-sidebar">
							<AlarmClock className="size-[9px]" strokeWidth={2.75} />
						</span>
					</span>
				</SelectableLeading>
			</SidebarMenuItem>,
			...(isOpen
				? group.threads
						.slice(0, shown)
						.map((thread, offset) => renderThreadItem(thread, i + offset, true))
				: []),
			isOpen && remaining > 0 && (
				<SidebarMenuItem key={`${group.key}:more`} className="ml-4">
					<button
						type="button"
						onClick={() => {
							setShownByTriggerGroup((current) => ({
								...current,
								[group.key]: shown + TRIGGER_GROUP_PAGE_SIZE,
							}));
						}}
						className="flex h-8 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-[12px] text-sidebar-muted-highlight transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
					>
						<ChevronDown className="size-3.5" />
						{t("showMoreCount", {
							count: Math.min(remaining, TRIGGER_GROUP_PAGE_SIZE),
						})}
					</button>
				</SidebarMenuItem>
			),
		];
	};

	const renderThreadItem = (
		thread: Thread,
		i: number,
		grouped: boolean,
	) => {
		const isActive =
			pathname ===
			`/agents/${thread.agentId}/chat/${thread.id}`;
		const isTriggerThread = thread.source === "trigger";
		// Trigger threads are titled by firing time; the trigger
		// name (stored as first_message_content) becomes the
		// subtitle in place of the agent name.
		const title = isTriggerThread
			? formatRunAt(
					thread.createdAt,
					Intl.DateTimeFormat().resolvedOptions().timeZone,
				)
			: (thread.firstMessageContent ??
				tThread("untitled"));
		// Inside a trigger group the banner already names the trigger.
		const subtitle = thread.agentArchived
			? t("archivedAgent")
			: isTriggerThread && !grouped
				? thread.firstMessageContent
				: thread.agentName;
		const project = thread.projectId
			? projectsById.get(thread.projectId)
			: undefined;
		// Where the conversation came from, always badged on the avatar; none
		// for the ones started here.
		const sourceLabel = {
			web: null,
			trigger: t("startedByTrigger"),
			slack: t("slackThread"),
			telegram: "Telegram",
			whatsapp: "WhatsApp",
			api: tSource("api"),
		}[thread.source];
		const isMenuOpen = openThreadMenuId === thread.id;
		const awaiting = isAwaitingUser(thread);
		const trailingMetadataClass = !selection.selectionMode
			? isMenuOpen
				? "max-md:mr-6 transition-opacity md:opacity-0"
				: "max-md:mr-6 transition-opacity md:group-hover/menu-item:opacity-0 md:group-focus-within/menu-item:opacity-0"
			: "";
		return (
			<SidebarMenuItem
				key={thread.id}
				className={cn("animate-in fade-in duration-300", grouped && "ml-4")}
				style={{
					animationDelay: `${Math.min(i, 10) * 30}ms`,
					animationFillMode: "both",
				}}
			>
				<SidebarMenuButton
					asChild
					isActive={isActive}
					tooltip={title}
					data-selected={
						selection.isSelected(thread.id) || undefined
					}
					className={`h-14 rounded-[10px] pr-[6px]! focus-visible:ring-inset hover:bg-sidebar-hover data-[active=true]:bg-sidebar-accent data-[selected=true]:bg-sidebar-accent ${
						isMenuOpen ? "bg-sidebar-hover" : ""
					}`}
				>
					<IntentPrefetchLink
						href={`/agents/${thread.agentId}/chat/${thread.id}`}
						{...threadLongPress.bind(() => {
							if (!selection.isSelected(thread.id)) {
								selection.toggle(thread.id);
							}
						})}
						onClickCapture={threadLongPress.onClickCapture}
						onClick={(event) => {
							if (selection.selectionMode) {
								event.preventDefault();
								selection.toggle(thread.id, event.shiftKey);
								return;
							}
							if (isMobile) setOpenMobile(false);
						}}
						className={cn(
							"flex items-center gap-2.5 px-[6px]",
							LONG_PRESS_TARGET_CLASS,
						)}
					>
						<span className="w-9 shrink-0" aria-hidden />
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-1.5">
								<span
									className="truncate text-[13.5px] leading-[1.45] font-semibold text-sidebar-foreground"
								>
									{title}
								</span>
								{thread.isUnread && <ThreadUnreadBadge />}
							</div>
							<div className="flex items-center gap-1.5">
								<span className="truncate text-[12px] text-sidebar-muted-highlight">
									{subtitle}
									{project && (
										<>
											<span className="text-sidebar-section-label">
												{" / "}
											</span>
											{project.emoji
												? `${project.emoji} ${project.name}`
												: project.name}
										</>
									)}
								</span>
								<ThreadTagBadge
									tagId={thread.tagId}
									className="max-w-[55%] text-sidebar-muted"
								/>
							</div>
						</div>
						<div
							className={`flex min-w-8 shrink-0 flex-col items-end justify-center gap-1 ${trailingMetadataClass}`}
						>
							<span className="font-mono text-[10px] text-sidebar-section-label">
								{shortTimeAgo(thread.createdAt, t, locale)}
							</span>
							<div className="flex items-center gap-[3px]">
								{!activeRunThreadIds.has(thread.id) &&
									(thread.lastRunStatus === "error" ||
										thread.lastRunStatus === "timeout") && (
										<AlertCircle
											aria-label={t("lastRunFailed")}
											className="size-3 shrink-0 text-destructive"
										>
											<title>{t("lastRunFailed")}</title>
										</AlertCircle>
									)}
								{thread.archivedAt && (
									<Archive
										aria-label={tThread("archived")}
										className="size-3 shrink-0 text-sidebar-muted"
									>
										<title>{tThread("archived")}</title>
									</Archive>
								)}
								{activeRunThreadIds.has(thread.id) ? (
									<Loader2
										aria-label={tThread("running")}
										className="size-3 shrink-0 animate-spin text-sidebar-active-icon"
									/>
								) : awaiting ? (
									<ThreadAwaitingBadge
										threadId={thread.id}
										lastRunStatus={thread.lastRunStatus}
									/>
								) : (
									<span
										aria-label={
											thread.completedAt
												? t("conversationCompleted")
												: t("conversationOpen")
										}
										title={
											thread.completedAt
												? tThread("completed")
												: tThread("open")
										}
										className={cn(
											"flex size-3 items-center justify-center rounded-full border",
											thread.completedAt
												? "border-emerald-600 bg-emerald-600 text-white"
												: "border-sidebar-muted-highlight text-transparent",
										)}
									>
										<Check
											className="size-2"
											strokeWidth={3}
										/>
									</span>
								)}
							</div>
						</div>
					</IntentPrefetchLink>
				</SidebarMenuButton>
				<SelectableLeading
					selected={selection.isSelected(thread.id)}
					selectionMode={selection.selectionMode}
					label={t("select", { title })}
					onToggle={(shiftKey) => {
						selection.toggle(thread.id, shiftKey);
					}}
					hoverOnSelf
					className="absolute left-[6px] top-1/2 z-10 size-9 -translate-y-1/2"
				>
					<span
						title={
							sourceLabel
								? sourceLabel
								: thread.codebaseId
									? t("onCodebase", {
											name:
												codebases.find((codebase) => codebase.id === thread.codebaseId)
													?.name ?? t("codebaseFallback"),
										})
									: undefined
						}
						className="relative flex size-9"
					>
						<AgentAvatar
							agentId={thread.agentId}
							name={thread.agentName}
							imageRevision={thread.agentImageRevision}
							color={thread.agentColor}
							emoji={thread.agentEmoji}
							size="sm"
							className="size-9"
						/>
						{awaiting ? (
							<AwaitingAvatarBadge label={tAwaiting("awaitingApproval")} />
						) : (sourceLabel || thread.codebaseId) && (
							<span
								role="img"
								aria-label={sourceLabel ?? t("codebaseFallback")}
								className="absolute -right-1 -bottom-1 flex size-[15px] items-center justify-center rounded-full bg-sidebar-accent text-sidebar-foreground ring-2 ring-sidebar"
							>
								{isTriggerThread ? (
									<AlarmClock
										className="size-[9px]"
										strokeWidth={2.75}
									/>
								) : thread.source === "slack" ? (
									<Image
										src="https://cdn.harnesst.run/assets/icons/slack.png"
										alt=""
										height={9}
										width={9}
										className="size-[9px]"
									/>
								) : thread.source === "telegram" ? (
									<TelegramLogo className="size-[9px]" />
								) : thread.source === "whatsapp" ? (
									<WhatsAppLogo className="size-[9px]" />
								) : thread.source === "api" ? (
									<Plug className="size-[9px]" strokeWidth={2.75} />
								) : (
									<GitBranch
										className="size-[9px]"
										strokeWidth={2.75}
									/>
								)}
							</span>
						)}
					</span>
				</SelectableLeading>
				{!selection.selectionMode && (
					<DropdownMenu
						onOpenChange={(open) => {
							setOpenThreadMenuId((current) =>
								open
									? thread.id
									: current === thread.id
										? null
										: current,
							);
						}}
						trigger={
							<SidebarMenuAction
								showOnHover
								className="z-20 cursor-pointer data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
							>
								<MoreVertical className="size-4" />
								<span className="sr-only">{t("moreOptions")}</span>
							</SidebarMenuAction>
						}
						side="right"
						align="start"
						items={[
							...(thread.completedAt == null
								? [
										{
											label: thread.isUnread
												? tThread("markRead")
												: tThread("markUnread"),
											icon: thread.isUnread ? (
												<MailOpen />
											) : (
												<Mail />
											),
											onClick: () => {
												void handleThreadReadState(thread);
											},
										},
									]
								: []),
							{
								label:
									thread.completedAt == null
										? tThread("markComplete")
										: tThread("reopen"),
								icon:
									thread.completedAt == null ? (
										<CircleCheck />
									) : (
										<Undo2 />
									),
								onClick: () => {
									void handleThreadCompletion(thread);
								},
							},
							{
								label: tThread("move"),
								icon: <FolderInput />,
								onClick: () => {
									setMovingThread({
										id: thread.id,
										title,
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
							threadTagItem([thread]),
							{
								label: thread.archivedAt
									? tThread("unarchive")
									: tThread("archive"),
								icon: thread.archivedAt ? <ArchiveRestore /> : <Archive />,
								onClick: () => {
									void archiveThreads([thread.id], !thread.archivedAt);
								},
							},
							...(canDeleteThreads
								? [
										{
											label: tc("delete"),
											icon: <Trash2 />,
											destructive: true,
											onClick: () => {
												handleDeleteThread(thread.id);
											},
										},
									]
								: []),
						]}
					/>
				)}
			</SidebarMenuItem>
		);
	};

	return (
		<>
			{panelVisible && (
			<Sidebar variant="panel" collapsible="offcanvas">
				<SidebarHeader className="gap-2.5 px-3 pt-3 pb-1">
					{isMobile && (
						<>
							<div className="flex h-9 items-center gap-2 pl-1">
								<Link
									href="/"
									title={tAccount("home")}
									aria-label={tAccount("home")}
									className="flex shrink-0 cursor-pointer items-center gap-2"
								>
									{usesDefaultBranding(appearance) ? (
										<BrandLogo className="h-[20px]" />
									) : (
										<>
											{appearance.logoRevision ? (
												// Browser-direct request avoids routing a workspace image
												// through Next's optimizer.
												// eslint-disable-next-line @next/next/no-img-element
												<img
													src={appearanceLogoUrl(appearance.logoRevision)}
													alt=""
													className="size-[22px] rounded-[5px] object-cover"
												/>
											) : (
												<BrandSymbol className="size-[22px]" />
											)}
											<span className="font-display text-[15.5px] font-semibold text-sidebar-foreground">
												{appearance.appName}
											</span>
										</>
									)}
								</Link>
								<SidebarTrigger className="ml-auto cursor-pointer text-sidebar-muted" />
							</div>
							<WorkspaceSwitcher />
						</>
					)}
					<div className="flex items-center gap-2">
						<label className="flex h-9 min-w-0 flex-1 cursor-text items-center gap-2 rounded-full border border-sidebar-border bg-black/[0.025] pl-3.5 pr-2 text-sidebar-muted-highlight transition-colors focus-within:border-border-hover dark:bg-black/25">
							<Search className="size-[15px] shrink-0" />
							<input
								value={threadQuery}
								onChange={(event) => {
									setThreadQuery(event.target.value);
									if (sidebarMode !== "threads") changeSidebarMode("threads");
								}}
								onKeyDown={(event) => {
									if (event.key === "Escape") setThreadQuery("");
								}}
								placeholder={tc("search")}
								aria-label={t("searchAria")}
								className="min-w-0 flex-1 bg-transparent text-[13px] text-sidebar-foreground outline-none placeholder:text-sidebar-muted-highlight"
							/>
							{threadQuery && (
								<button
									type="button"
									aria-label={t("clearSearch")}
									onClick={() => {
										setThreadQuery("");
									}}
									className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
								>
									<X className="size-3" />
								</button>
							)}
						</label>
						<Tooltip>
							<TooltipTrigger asChild>
								<button
									type="button"
									// Keep the composer focused when it is already the new conversation.
									onMouseDown={(event) => {
										event.preventDefault();
									}}
									onClick={() => {
										void pickNewConversationAgent(
											agents,
											user?.newConversationAgent,
										).then((agent) => {
											const target = agent ?? agents.at(0);
											if (!target) return;
											const query = newConversationPlacement().toString();
											navigateTo(
												`/agents/${target.id}/chat${query ? `?${query}` : ""}`,
											);
										});
									}}
									disabled={agents.length === 0}
									aria-label={t("newConversation")}
									className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-raised transition-[background-color,transform] hover:bg-primary/90 dark:bg-foreground dark:text-background dark:hover:bg-foreground/90 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring disabled:cursor-not-allowed disabled:opacity-50"
								>
									<Plus className="size-[18px]" strokeWidth={2.25} />
								</button>
							</TooltipTrigger>
							<TooltipContent side="bottom" sideOffset={6}>
								{t("newConversation")}
							</TooltipContent>
						</Tooltip>
					</div>
				</SidebarHeader>

				<SidebarContent>
					<SidebarGroup
						className={selection.selectionMode ? undefined : "hidden"}
					>
						<div className="flex items-center gap-1.5">
							{selection.selectionMode && selectedThreads.length > 0 && (
								<ThreadBulkMenu
									threads={selectedThreads.map(toBulkThread)}
									trigger={
										<button
											type="button"
											title={t("bulkOptions")}
											aria-label={t("bulkOptionsAria", {
												count: selection.selectedCount,
											})}
											className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input bg-card text-sidebar-foreground shadow-raised transition-[background-color,border-color,transform] duration-150 hover:border-border-hover active:scale-[0.97] data-[state=open]:border-border-hover data-[state=open]:bg-sidebar-accent group-data-[collapsible=icon]:w-[38px] animate-in fade-in zoom-in-95"
										>
											<MoreHorizontal className="size-4" />
										</button>
									}
								/>
							)}
							{selection.selectionMode && selectedThreads.length > 0 && (
								<button
									type="button"
									title={bulkArchiveLabel}
									aria-label={bulkArchiveLabel}
									onClick={() => {
										void archiveThreads(
											bulkArchiveThreads.map((thread) => thread.id),
											bulkArchives,
											selection.remove,
										);
									}}
									className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input bg-card text-sidebar-foreground shadow-raised transition-[background-color,border-color,transform] duration-150 hover:border-border-hover active:scale-[0.97] group-data-[collapsible=icon]:w-[38px] animate-in fade-in zoom-in-95"
								>
									{bulkArchives ? (
										<Archive className="size-4" />
									) : (
										<ArchiveRestore className="size-4" />
									)}
								</button>
							)}
							{canDeleteThreads && selection.selectionMode && (
								<button
									type="button"
									title={t("deleteSelected", {
										count: selection.selectedCount,
									})}
									aria-label={t("deleteSelected", {
										count: selection.selectedCount,
									})}
									onClick={() => {
										setBulkDeleteOpen(true);
									}}
									className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-destructive/20 bg-destructive/8 text-destructive shadow-raised transition-[background-color,border-color,transform] duration-150 hover:border-destructive/35 hover:bg-destructive/13 active:scale-[0.97] group-data-[collapsible=icon]:w-[38px] animate-in fade-in zoom-in-95"
								>
									<Trash2 className="size-4" />
									<span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-semibold leading-4 text-white ring-2 ring-sidebar">
										{selection.selectedCount}
									</span>
								</button>
							)}
						</div>
					</SidebarGroup>

					<SidebarGroup className="px-3 pt-1 pb-0">
						<SidebarModeToggle
							value={sidebarMode}
							onChange={changeSidebarMode}
							unreadCount={sidebarMode === "threads" ? 0 : unreadCount}
						/>
					</SidebarGroup>

					<SidebarGroup className="flex-1 min-h-0 overflow-hidden pt-0">
						{sidebarMode === "threads" ? (
							<>
								{/* mt-0 cancels shadcn's collapsed -mt-8 and nowrap keeps the
						    (invisible) label the same height in the narrow rail, so the
						 thread rows below don't move when collapsing */}
								<SidebarGroupLabel className="mb-1.5 h-9 items-stretch overflow-hidden whitespace-nowrap rounded-none border-b border-sidebar-border pl-1 pr-[5px] font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:mt-0">
									<ThreadReadTabs
										value={threadReadFilter}
										onChange={changeThreadReadFilter}
										unreadCount={unreadCount}
									/>
									<div className="ml-auto flex items-center gap-1">
										<FilterMenu
											name={t("filters.sourceName")}
											value={threadSourceFilter}
											options={[
												{
													value: "all",
													label: t("filters.source.all.label"),
													icon: MessagesSquare,
												},
												{
													value: "conversations",
													label: t("filters.source.conversations.label"),
													icon: MessageSquare,
												},
												{
													value: "codebases",
													label: t("filters.source.codebases.label"),
													icon: GitBranch,
												},
												{
													value: "triggers",
													label: t("filters.source.triggers.label"),
													icon: AlarmClock,
												},
												{
													value: "external",
													label: tSource("api"),
													icon: Plug,
												},
											]}
											onChange={changeThreadSourceFilter}
										/>
										<FilterMenu
											name={t("filters.projectName")}
											value={threadProjectFilter}
											options={[
												{
													value: "all",
													label: t("filters.project.all.label"),
													icon: Folders,
												},
												{
													value: "inProject",
													label: t("filters.project.inProject.label"),
													icon: FolderClosed,
												},
												{
													value: "noProject",
													label: t("filters.project.noProject.label"),
													icon: FolderX,
												},
											]}
											onChange={changeThreadProjectFilter}
										/>
										{tagFilterMenu}
										{completionFilterMenu}
										{archivedFilterMenu}
										<Link
											href="/settings?tab=profile&section=threads"
											title={t("viewAll")}
											aria-label={t("viewAll")}
											onClick={() => {
												if (isMobile) setOpenMobile(false);
											}}
											className="relative flex size-4 shrink-0 items-center justify-end rounded-[4px] text-sidebar-muted transition-colors after:absolute after:-inset-1.5 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
										>
											<List className="size-3" />
										</Link>
									</div>
								</SidebarGroupLabel>
								<SidebarGroupContent className="overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
									<SidebarMenu className="gap-px">
										{threadEntries.map((entry, i) => {
											if (entry.kind === "label") {
												return (
													<li
														key={`label:${entry.label}`}
														className={cn(
															"flex items-center gap-1.5 px-2 pb-1 font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:hidden",
															i === 0 ? "pt-1" : "pt-3",
														)}
													>
														{entry.label}
														{entry.awaitingCount != null && (
															<span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[10.5px] font-semibold tabular-nums text-white">
																{entry.awaitingCount}
															</span>
														)}
													</li>
												);
											}
											if (entry.kind === "trigger") {
												return renderTriggerGroup(entry.group, i);
											}
											return renderThreadItem(entry.thread, i, false);
										})}
										{(canRevealEarlier || canLoadMore) && (
											<SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
												<button
													type="button"
													disabled={isLoadingMore || isRevealingMore}
													onClick={() => {
														setShowEarlierThreads(true);
														if (!canRevealEarlier) void loadMoreMatchingThreads();
													}}
													className="mt-1 flex h-8 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-[12px] text-sidebar-muted-highlight transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground disabled:cursor-default disabled:opacity-60"
												>
													{isLoadingMore || isRevealingMore ? (
														<Loader2 className="size-3.5 animate-spin" />
													) : (
														<ChevronDown className="size-3.5" />
													)}
													{isLoadingMore || isRevealingMore
														? tc("loading")
														: showMoreLabel(
																canRevealEarlier
																	? earlierThreadCount +
																			(unloadedThreadCount ?? 0)
																	: unloadedThreadCount,
																t,
															)}
												</button>
											</SidebarMenuItem>
										)}
									</SidebarMenu>
								</SidebarGroupContent>
								{threadListEmpty && (
									<div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-16 text-center group-data-[collapsible=icon]:hidden animate-in fade-in">
										<threadEmptyState.icon
											className="mb-1 size-6 text-sidebar-muted"
											strokeWidth={1.5}
										/>
										<p className="text-[13px] font-medium text-sidebar-foreground">
											{threadEmptyState.title}
										</p>
										{threadEmptyState.hint && (
											<p className="max-w-[220px] text-[12px] leading-relaxed text-sidebar-muted-highlight">
												{threadEmptyState.hint}
											</p>
										)}
									</div>
								)}
							</>
						) : sidebarMode === "code" ? (
							<>
								<SidebarGroupLabel className="h-auto overflow-hidden whitespace-nowrap pl-2 pr-[5px] pt-2 pb-1.5 font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:mt-0">
									<Link
										href="/code"
										onClick={() => {
											if (isMobile) setOpenMobile(false);
										}}
										className="rounded-[3px] transition-colors hover:text-sidebar-foreground"
									>
										{t("codebases")}
									</Link>
									<div className="ml-auto flex items-center gap-1">
										{tagFilterMenu}
									</div>
								</SidebarGroupLabel>
								<SidebarGroupContent className="overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
									<CodebasesTree
										tagFilter={tagFilter}
										pathname={pathname}
										closeMobile={() => {
											if (isMobile) setOpenMobile(false);
										}}
									/>
								</SidebarGroupContent>
							</>
						) : (
							<>
								<SidebarGroupLabel className="h-auto overflow-hidden whitespace-nowrap pl-2 pr-[5px] pt-2 pb-1.5 font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:mt-0">
									<Link
										href="/projects"
										onClick={() => {
											if (isMobile) setOpenMobile(false);
										}}
										className="rounded-[3px] transition-colors hover:text-sidebar-foreground"
									>
										{t("projects")}
									</Link>
									<div className="ml-auto flex items-center gap-1">
										{!isDesktop && (
											<FilterMenu
												name={t("filters.visibilityName")}
												value={projectVisibilityFilter}
												options={[
													{
														value: "all",
														label: t("filters.visibility.all.label"),
														icon: Layers,
													},
													{
														value: "workspace",
														label: t("filters.visibility.workspace.label"),
														icon: Building2,
													},
													{
														value: "teams",
														label: t("filters.visibility.teams.label"),
														icon: Users,
													},
													{
														value: "personal",
														label: t("filters.visibility.personal.label"),
														icon: LockKeyhole,
													},
												]}
												onChange={changeProjectVisibilityFilter}
											/>
										)}
										{tagFilterMenu}
										{completionFilterMenu}
										{archivedFilterMenu}
										<Link
											href="/projects"
											title={t("viewAllProjects")}
											aria-label={t("viewAllProjects")}
											onClick={() => {
												if (isMobile) setOpenMobile(false);
											}}
											className="relative flex size-4 shrink-0 items-center justify-end rounded-[4px] text-sidebar-muted transition-colors after:absolute after:-inset-1.5 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
										>
											<List className="size-3" />
										</Link>
									</div>
								</SidebarGroupLabel>
								<SidebarGroupContent className="overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
									<ProjectsTree
										tagFilter={tagFilter}
										pathname={pathname}
										completionFilter={threadCompletionFilter}
										visibilityFilter={
											isDesktop ? "all" : projectVisibilityFilter
										}
										closeMobile={() => {
											if (isMobile) setOpenMobile(false);
										}}
									/>
								</SidebarGroupContent>
							</>
						)}
					</SidebarGroup>

				</SidebarContent>

				{isMobile && (
				<SidebarFooter className="border-t border-sidebar-border">
					<SidebarMenu>
						<SidebarMenuItem>
							<DropdownMenu
								modal={!isMobile}
								trigger={
									<SidebarMenuButton
										size="lg"
										tooltip={user?.name || tAccount("user")}
										// Collapsed, the avatar is the button's only visible
										// content and the name column is hidden — without this
										// the trigger has no accessible name (the tooltip is
										// aria-describedby, and the initials chip disappears
										// the moment the profile picture loads).
										aria-label={user?.name || tAccount("user")}
										className="h-11 cursor-pointer rounded-lg pl-[5px] pr-2 hover:bg-sidebar-hover data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:h-11! group-data-[collapsible=icon]:w-[38px]! group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:pl-[5px]!"
									>
										<UserAvatar
											name={user?.name}
											pictureUrl={user?.pictureUrl}
											userId={user?.id}
											imageRevision={user?.imageRevision}
											className="size-7 shrink-0"
											fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
										/>
										<div className="grid flex-1 text-left leading-tight min-w-0 group-data-[collapsible=icon]:hidden">
											<span className="truncate text-[12.5px] font-semibold text-sidebar-foreground">
												{user?.name || tAccount("user")}
											</span>
											<span className="truncate text-[10px] text-sidebar-muted-highlight">
												{user ? userRoleLabel(user) : ""}
											</span>
										</div>
										<MoreVertical className="ml-auto size-4 shrink-0 text-sidebar-muted-highlight group-data-[collapsible=icon]:hidden" />
									</SidebarMenuButton>
								}
								side="top"
								align="end"
								sideOffset={4}
								className="max-h-[70dvh] w-(--radix-dropdown-menu-trigger-width) min-w-56 overflow-y-auto overscroll-contain"
								items={[
									{
										label: tAccount("profile"),
										icon: <UserRound />,
										onClick: () => {
											navigateTo("/settings?tab=profile&section=information");
										},
									},
									{
										label: tc("settings"),
										icon: <Settings />,
										onClick: () => {
											navigateTo("/settings");
										},
									},
									{
										label: tAccount("about"),
										icon: <Info />,
										onClick: () => {
											setAboutOpen(true);
										},
									},
									{ separator: true },
									themeMenuItem,
									{ separator: true },
									{ sectionLabel: tAccount("workspace") },
									...navItems.map((item) => ({
										label: tNav(item.titleKey),
										icon: <item.icon />,
										active: isNavItemActive(item, pathname),
										onClick: () => {
											navigateTo(item.href);
										},
									})),
									{ separator: true },
									{
										label: tAccount("logOut"),
										icon: <LogOut />,
										destructive: true,
										onClick: handleLogout,
									},
								]}
							/>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarFooter>
				)}
			</Sidebar>
			)}
			<RenameThreadDialog
				thread={renamingThread}
				onOpenChange={(open) => {
					if (!open) setRenamingThread(null);
				}}
			/>
			<BulkConfirmDialog
				open={bulkDeleteOpen}
				onOpenChange={setBulkDeleteOpen}
				title={t("bulkDelete.title")}
				description={t("bulkDelete.description")}
				items={selectedThreads.map((thread) => ({
					id: thread.id,
					name: thread.firstMessageContent?.trim() || tThread("untitled"),
					note: thread.agentName
						? t("bulkDelete.agentNote", { name: thread.agentName })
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
							removeThread(item.id);
						} else {
							failures.push({
								id: item.id,
								name: item.name,
								message: getApiErrorMessage(
									result.reason,
									t("bulkDelete.failed"),
								),
							});
						}
					});
					selection.remove(succeeded);
					leaveDeletedThreads(succeeded);
					return failures;
				}}
			/>
			<ThreadPlacementDialog
				open={movingThread !== null}
				onOpenChange={(open) => {
					if (!open) setMovingThread(null);
				}}
				thread={movingThread}
			/>
			<AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
		</>
	);
}
