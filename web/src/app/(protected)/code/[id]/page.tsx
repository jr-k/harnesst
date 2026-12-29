"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	Archive,
	ArrowUpRight,
	Loader2,
	MessageSquarePlus,
	MoreVertical,
	Pencil,
	Play,
	Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { relativeTime } from "@/app/(protected)/skills/lib/relative-time";
import { useActiveRunThreadIdSet } from "@/hooks/use-active-runs";
import { useThreadTagMenuItem } from "@/hooks/use-thread-tag-menu";
import { useArchiveThreads } from "@/hooks/use-archive-threads";
import { CodebaseDialog } from "@/components/codebases/codebase-dialog";
import {
	CodebaseGlyph,
	codebaseLocation,
	codebaseWebUrl,
	isGitHubUrl,
} from "@/components/codebases/codebase-glyph";
import {
	CodePanel,
	type CodePanelView,
	parseCodePanelTab,
} from "@/components/codebases/code-panel";
import { GitHubLogo } from "@/components/github-logo";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { ThreadTagBadge } from "@/components/threads/thread-tag";
import { ThreadTagFilterButton } from "@/components/threads/thread-tag-filter";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Select } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getCodebase, runCodebaseBuildAction } from "@/lib/api/resources/codebases";
import { createThread, deleteThread, listThreads } from "@/lib/api/resources/threads";
import { isDesktop } from "@/lib/desktop";
import {
	resolveTagFilter,
	tagFilterParams,
	TAG_FILTER_ALL,
	type ThreadTagFilter,
} from "@/lib/thread-tags";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useCodebasesStore } from "@/stores/codebases-store";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useWorkspaceEventsStore } from "@/stores/workspace-events-store";
import type { Codebase } from "@/types/codebases";
import type { Thread } from "@/types/threads";

const AGENT_KEY = "harnesst:code-agent";

const ASIDE_WIDTH_KEY = "harnesst:code-conversations-width";
const ASIDE_DEFAULT = 320;
const ASIDE_MIN = 260;
const CODE_MIN = 420;

// What the page shows lives in the URL, so a reload reopens it.
const PANEL_PARAMS = ["tab", "file", "agentFile"] as const;

function setParam(params: URLSearchParams, key: string, value: string | null) {
	if (value) params.set(key, value);
	else params.delete(key);
}

function AsideResizeHandle({
	container,
	width,
	label,
	onResize,
}: {
	container: React.RefObject<HTMLDivElement | null>;
	width: number;
	label: string;
	onResize: (width: number) => void;
}) {
	const resize = (next: number) => {
		const total = container.current?.getBoundingClientRect().width ?? 0;
		onResize(Math.round(Math.max(ASIDE_MIN, Math.min(next, total - CODE_MIN))));
	};
	return (
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label={label}
			aria-valuenow={width}
			tabIndex={0}
			onPointerDown={(event) => {
				event.currentTarget.setPointerCapture(event.pointerId);
				document.body.style.userSelect = "none";
			}}
			onPointerMove={(event) => {
				if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
				const right = container.current?.getBoundingClientRect().right ?? 0;
				resize(right - event.clientX);
			}}
			onPointerUp={() => {
				document.body.style.userSelect = "";
			}}
			onLostPointerCapture={() => {
				document.body.style.userSelect = "";
			}}
			onKeyDown={(event) => {
				if (event.key === "ArrowLeft") resize(width + 32);
				if (event.key === "ArrowRight") resize(width - 32);
			}}
			className="group absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none max-md:hidden"
		>
			<span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors group-hover:w-0.5 group-hover:bg-primary group-focus-visible:w-0.5 group-focus-visible:bg-primary group-active:w-0.5 group-active:bg-primary" />
		</div>
	);
}

export default function CodebasePage() {
	const t = useTranslations("code.ide");
	const tSidebar = useTranslations("code.sidebar");
	const tThread = useTranslations("layout.thread");
	const confirm = useConfirmDialog();
	const user = useUserStore((state) => state.user);
	const removeStoredThread = useThreadsStore((state) => state.removeThread);
	const archiveThreads = useArchiveThreads();
	const refreshCodebases = useCodebasesStore((state) => state.refreshCodebases);
	const params = useParams();
	const router = useRouter();
	const searchParams = useSearchParams();
	const codebaseId = params.id as string;
	const stored = useCodebasesStore((state) =>
		state.codebases.find((item) => item.id === codebaseId),
	);
	const [loaded, setLoaded] = useState<Codebase>();
	const [loadError, setLoadError] = useState<string>();
	const codebase = stored ?? (loaded?.id === codebaseId ? loaded : undefined);
	const webUrl = codebase ? codebaseWebUrl(codebase) : null;
	const isGitHub = webUrl !== null && isGitHubUrl(webUrl);
	const agents = useAgentsStore((state) => state.agents);
	const agentsInitialized = useAgentsStore((state) => state.isInitialized);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);
	const [threads, setThreads] = useState<Thread[]>();
	// Kept apart from `threads`, which also picks the working copy shown.
	const [filtered, setFiltered] = useState<{
		key: string;
		threads: Thread[];
	} | null>(null);
	const tTags = useTranslations("layout.threadTags");
	const tags = useThreadTagsStore((state) => state.tags);
	const [savedTagFilter, setTagFilter] = useState<ThreadTagFilter>(TAG_FILTER_ALL);
	const tagFilter = resolveTagFilter(savedTagFilter, tags);
	const filterKey = `${codebaseId}:${tagFilter}`;
	const listed =
		tagFilter === TAG_FILTER_ALL
			? threads
			: filtered?.key === filterKey
				? filtered.threads
				: undefined;
	/** Applies a change to both lists. */
	const patchThreads = (update: (threads: Thread[]) => Thread[]) => {
		setThreads((current) => current && update(current));
		setFiltered((current) =>
			current ? { ...current, threads: update(current.threads) } : current,
		);
	};
	const [tagVersion, setTagVersion] = useState(0);
	const tagItem = useThreadTagMenuItem((threadIds, tagId) => {
		patchThreads((items) =>
			items.map((item) => (threadIds.includes(item.id) ? { ...item, tagId } : item)),
		);
		setTagVersion((current) => current + 1);
	});
	const [agentId, setAgentId] = useState<string>("");
	const [editing, setEditing] = useState(false);
	// Set from the click until the URL opens the launched conversation: the
	// panel reads its tab once, when it mounts.
	const [launch, setLaunch] = useState<{ threadId: string | null } | null>(null);
	const launching = launch !== null;
	const splitRef = useRef<HTMLDivElement>(null);
	const [asideWidth, setAsideWidth] = useState(ASIDE_DEFAULT);
	useEffect(() => {
		const saved = Number(window.localStorage.getItem(ASIDE_WIDTH_KEY));
		if (saved >= ASIDE_MIN) {
			queueMicrotask(() => {
				setAsideWidth(saved);
			});
		}
	}, []);
	const resizeAside = (width: number) => {
		setAsideWidth(width);
		window.localStorage.setItem(ASIDE_WIDTH_KEY, String(width));
	};
	const runningThreadIds = useActiveRunThreadIdSet();
	const threadsVersion = useWorkspaceEventsStore((state) => state.threadsVersion);

	useEffect(() => {
		let cancelled = false;
		getCodebase(codebaseId)
			.then((next) => {
				if (!cancelled) setLoaded(next);
			})
			.catch((cause: unknown) => {
				if (!cancelled) setLoadError(getApiErrorMessage(cause, t("loadError")));
			});
		return () => {
			cancelled = true;
		};
	}, [codebaseId, t]);

	useEffect(() => {
		if (!agentsInitialized) void fetchAgents().catch(() => {});
	}, [agentsInitialized, fetchAgents]);

	useEffect(() => {
		let cancelled = false;
		listThreads({ limit: 50, offset: 0, codebaseId, order: "activity" })
			.then((page) => {
				if (!cancelled) setThreads(page.items);
			})
			.catch(() => {
				if (!cancelled) setThreads([]);
			});
		return () => {
			cancelled = true;
		};
	}, [codebaseId, threadsVersion]);

	useEffect(() => {
		if (tagFilter === TAG_FILTER_ALL) return;
		let cancelled = false;
		listThreads({
			limit: 50,
			offset: 0,
			codebaseId,
			order: "activity",
			...tagFilterParams(tagFilter),
		})
			.then((page) => {
				if (!cancelled) setFiltered({ key: filterKey, threads: page.items });
			})
			.catch(() => {
				if (!cancelled) setFiltered({ key: filterKey, threads: [] });
			});
		return () => {
			cancelled = true;
		};
	}, [codebaseId, filterKey, tagFilter, tagVersion, threadsVersion]);

	const usableAgents = useMemo(
		() => agents.filter((agent) => !agent.isArchived && agent.currentUserPermission !== null),
		[agents],
	);

	useEffect(() => {
		if (agentId || usableAgents.length === 0) return;
		const saved = window.localStorage.getItem(AGENT_KEY);
		const lastUsed = threads?.[0]?.agentId;
		const next =
			usableAgents.find((agent) => agent.id === saved) ??
			usableAgents.find((agent) => agent.id === lastUsed) ??
			usableAgents[0];
		if (!next) return;
		queueMicrotask(() => {
			setAgentId(next.id);
		});
	}, [agentId, threads, usableAgents]);

	// A Git codebase on a server has no files outside a conversation's sandbox:
	// it opens on the latest conversation's working copy.
	const sandboxed = codebase?.source === "git" && !isDesktop;
	const requestedThreadId = searchParams.get("conversation");
	useEffect(() => {
		if (launch?.threadId == null || launch.threadId !== requestedThreadId) return;
		queueMicrotask(() => {
			setLaunch(null);
		});
	}, [launch, requestedThreadId]);
	const exploredThreadId =
		requestedThreadId &&
		(threads === undefined || threads.some((thread) => thread.id === requestedThreadId))
			? requestedThreadId
			: null;
	const explored = exploredThreadId ?? (sandboxed ? (threads?.[0]?.id ?? null) : null);
	const initialView: CodePanelView = {
		tab: parseCodePanelTab(searchParams.get("tab")),
		file: searchParams.get("file"),
		agentFile: searchParams.get("agentFile"),
	};

	const explore = (threadId: string | null) => {
		if (threadId === explored) return;
		const next = new URLSearchParams(searchParams.toString());
		setParam(next, "conversation", threadId);
		for (const key of PANEL_PARAMS) next.delete(key);
		router.replace(`?${next.toString()}`, { scroll: false });
	};

	const saveView = (view: CodePanelView) => {
		const next = new URLSearchParams(searchParams.toString());
		// Pinned: the latest conversation shown by default may change.
		setParam(next, "conversation", explored);
		setParam(next, "tab", view.tab === "files" ? null : view.tab);
		setParam(next, "file", view.file);
		setParam(next, "agentFile", view.agentFile);
		router.replace(`?${next.toString()}`, { scroll: false });
	};

	// Owners archive and delete their conversations, admins anyone's.
	const canArchive = (thread: Thread) =>
		user != null && (thread.userId === user.id || user.role === "admin");
	const canDelete = (thread: Thread) =>
		user?.canDeleteThreads === true && canArchive(thread);

	const archiveConversation = (thread: Thread) => {
		void archiveThreads([thread.id], true, (_, archived) => {
			if (archived) {
				patchThreads((items) => items.filter((item) => item.id !== thread.id));
				if (exploredThreadId === thread.id) explore(null);
			} else {
				setThreads((current) =>
					current?.some((item) => item.id === thread.id)
						? current
						: [thread, ...(current ?? [])],
				);
				setTagVersion((current) => current + 1);
			}
			void refreshCodebases().catch(() => {});
		});
	};

	const removeConversation = async (thread: Thread) => {
		const accepted = await confirm({
			title: tSidebar("deleteConversation.title"),
			description: sandboxed
				? tSidebar("deleteConversation.descriptionIsolated", {
						branch: `harnesst/${thread.id.slice(0, 8)}`,
					})
				: tSidebar("deleteConversation.description"),
			confirmLabel: tSidebar("deleteConversation.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteThread(thread.id);
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, tSidebar("deleteConversation.error")));
			return;
		}
		patchThreads((items) => items.filter((item) => item.id !== thread.id));
		if (exploredThreadId === thread.id) explore(null);
		removeStoredThread(thread.id);
		void refreshCodebases().catch(() => {});
	};

	const startConversation = () => {
		if (!agentId) return;
		window.localStorage.setItem(AGENT_KEY, agentId);
		router.push(`/agents/${agentId}/chat?codebaseId=${codebaseId}`);
	};

	// A conversation with its own copy of the repository, cloned and
	// previewed without waiting for a first message.
	const launchProject = async () => {
		if (!agentId || launching) return;
		window.localStorage.setItem(AGENT_KEY, agentId);
		setLaunch({ threadId: null });
		let thread: Thread;
		try {
			thread = await createThread({
				agentId,
				codebaseId,
				firstMessageContent: t("launch.conversationTitle"),
			});
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, t("launch.error")));
			setLaunch(null);
			return;
		}
		let previewing = true;
		try {
			await runCodebaseBuildAction(codebaseId, "preview", thread.id);
		} catch (cause) {
			previewing = false;
			toast.error(getApiErrorMessage(cause, t("launch.previewError")));
		}
		setThreads((current) => [
			thread,
			...(current ?? []).filter((item) => item.id !== thread.id),
		]);
		setLaunch({ threadId: thread.id });
		const next = new URLSearchParams(searchParams.toString());
		for (const key of PANEL_PARAMS) next.delete(key);
		next.set("conversation", thread.id);
		if (previewing) next.set("tab", "preview");
		router.replace(`?${next.toString()}`, { scroll: false });
	};

	if (loadError && !codebase) {
		return (
			<div className="flex h-svh flex-1 items-center justify-center px-6">
				<div className="text-center">
					<p className="text-[14px] font-semibold text-foreground">{loadError}</p>
					<Link
						href="/code"
						className="mt-3 inline-block text-[13px] text-meta underline-offset-2 hover:underline"
					>
						{t("backToList")}
					</Link>
				</div>
			</div>
		);
	}

	return (
		<div className="flex h-svh min-w-0 flex-1 flex-col bg-background">
			<header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border pl-14 pr-4 md:px-6">
				<nav className="flex min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap text-[13px] leading-none text-label dark:text-panel-dim">
					<Link
						href="/code"
						className="shrink-0 rounded-[3px] transition-colors hover:text-foreground"
					>
						{t("breadcrumb")}
					</Link>
					<span className="shrink-0 text-ghost dark:text-panel-dim">/</span>
					{codebase ? (
						<span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
							<CodebaseGlyph codebase={codebase} className="size-4" iconClassName="size-3.5" />
							<span className="truncate leading-[1.4]">{codebase.name}</span>
						</span>
					) : (
						<Loader2 className="size-3.5 animate-spin" />
					)}
					{codebase && webUrl ? (
						<a
							href={webUrl}
							target="_blank"
							rel="noopener noreferrer"
							title={isGitHub ? t("openOnGitHub") : t("openRepository")}
							className="ml-1 hidden h-6 min-w-0 items-center gap-1.5 rounded-[6px] px-1.5 font-mono text-[11.5px] text-meta transition-colors hover:bg-hover hover:text-foreground lg:inline-flex"
						>
							{isGitHub && <GitHubLogo className="size-3.5" />}
							<span className="truncate leading-[1.4]">{codebaseLocation(codebase)}</span>
							<ArrowUpRight className="size-3 shrink-0" />
						</a>
					) : codebase ? (
						<span className="ml-1 hidden min-w-0 truncate font-mono text-[11.5px] leading-[1.4] text-meta lg:inline">
							{codebaseLocation(codebase)}
						</span>
					) : null}
				</nav>
				{codebase?.canEdit && (
					<button
						type="button"
						aria-label={t("settings")}
						title={t("settings")}
						onClick={() => {
							setEditing(true);
						}}
						className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground"
					>
						<Pencil className="size-3.5" />
					</button>
				)}
			</header>

			<div ref={splitRef} className="flex min-h-0 flex-1 max-md:flex-col">
				<section className="flex min-h-0 min-w-0 flex-1 flex-col max-md:h-[55%] max-md:flex-none">
					{codebase ? (
						sandboxed && threads !== undefined && (!explored || launching) ? (
							<div className="flex flex-1 flex-col items-center justify-center gap-3 px-6">
								<button
									type="button"
									disabled={!agentId || launching}
									onClick={() => {
										void launchProject();
									}}
									className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[8px] bg-foreground px-4 text-[13px] font-medium text-background transition-colors hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-60"
								>
									{launching ? (
										<Loader2 className="size-4 animate-spin" />
									) : (
										<Play className="size-4" />
									)}
									{launching ? t("launch.running") : t("launch.action")}
								</button>
								{launching && (
									<p className="max-w-80 text-center text-[12.5px] leading-5 text-meta">
										{t("launch.hint")}
									</p>
								)}
							</div>
						) : (
							<CodePanel
								key={explored ?? "codebase"}
								codebaseId={codebase.id}
								showTitle={false}
								threadId={explored}
								running={explored ? runningThreadIds.has(explored) : false}
								editable={false}
								canWriteFiles={explored ? true : codebase.canEdit}
								layout="split"
								initialView={initialView}
								onViewChange={saveView}
							/>
						)
					) : (
						<div className="flex flex-1 items-center justify-center">
							<Loader2 className="size-4 animate-spin text-meta" />
						</div>
					)}
				</section>

				<aside
					style={{ "--aside-w": `${asideWidth}px` } as React.CSSProperties}
					className="relative flex min-h-0 shrink-0 flex-col border-l border-border max-md:w-full max-md:flex-1 max-md:border-l-0 max-md:border-t md:w-[var(--aside-w)] dark:border-white/10"
				>
					<AsideResizeHandle
						container={splitRef}
						width={asideWidth}
						label={t("resizeConversations")}
						onResize={resizeAside}
					/>
					<div className="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-3">
						{usableAgents.length > 0 ? (
							<>
								<Select
									size="sm"
									className="min-w-0 flex-1"
									value={agentId}
									onChange={setAgentId}
									aria-label={t("agent")}
									options={usableAgents.map((agent) => ({
										value: agent.id,
										label: agent.name,
										icon: (
											<AgentAvatar
												agentId={agent.id}
												name={agent.name}
												emoji={agent.emoji}
												color={agent.color}
												imageRevision={agent.imageRevision}
												size="2xs"
											/>
										),
									}))}
								/>
								<Tooltip>
									<TooltipTrigger asChild>
										<button
											type="button"
											disabled={!agentId || !codebase}
											onClick={startConversation}
											aria-label={t("newConversation")}
											className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-foreground text-background transition-colors hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
										>
											<MessageSquarePlus className="size-4" />
										</button>
									</TooltipTrigger>
									<TooltipContent side="bottom">{t("newConversation")}</TooltipContent>
								</Tooltip>
							</>
						) : agentsInitialized ? (
							<p className="text-[12.5px] text-meta">{t("noAgent")}</p>
						) : (
							<Loader2 className="mx-auto size-4 animate-spin text-meta" />
						)}
					</div>
					<div className="px-4 pb-1.5 pt-3">
						<div className="flex min-h-6 items-center justify-between gap-2">
							<p className="text-[11.5px] font-medium text-sidebar-section-label">
								{t("conversations")}
							</p>
							<ThreadTagFilterButton
								compact
								value={tagFilter}
								onChange={setTagFilter}
							/>
						</div>
						{sandboxed && (
							<p className="mt-1 text-[11.5px] leading-4 text-meta">{t("conversationsHint")}</p>
						)}
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
						{listed === undefined ? (
							<Loader2 className="mx-auto mt-6 size-4 animate-spin text-meta" />
						) : listed.length === 0 ? (
							<p className="px-2 py-6 text-center text-[12.5px] leading-5 text-meta">
								{tagFilter === TAG_FILTER_ALL
									? t("noConversations")
									: tTags("filter.empty")}
							</p>
						) : (
							<ul className="space-y-px">
								{!sandboxed && (
									<li>
										<button
											type="button"
											onClick={() => {
												explore(null);
											}}
											className={cn(
												"flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-2 text-left text-[13px] transition-colors hover:bg-hover",
												explored === null && "bg-hover font-medium",
											)}
										>
											<span className="min-w-0 flex-1 truncate">{t("workingCopy")}</span>
										</button>
									</li>
								)}
								{listed.map((thread) => (
									<li key={thread.id} className="group relative">
										<button
											type="button"
											title={t("exploreConversation")}
											onClick={() => {
												explore(thread.id);
											}}
											className={cn(
												"flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] py-2 pl-2 pr-9 text-left transition-colors hover:bg-hover",
												explored === thread.id && "bg-hover",
											)}
										>
											<AgentAvatar
												agentId={thread.agentId}
												name={thread.agentName}
												emoji={thread.agentEmoji}
												color={thread.agentColor}
												imageRevision={thread.agentImageRevision}
												size="2xs"
											/>
											<span className="min-w-0 flex-1">
												<span
													className={cn(
														"block truncate text-[13px] text-foreground",
														explored === thread.id && "font-medium",
													)}
												>
													{thread.firstMessageContent?.trim() || t("untitled")}
												</span>
												<span className="flex items-center gap-2 text-[11.5px] text-meta">
													<span className="truncate">
														{runningThreadIds.has(thread.id)
															? t("running")
															: relativeTime(thread.createdAt)}
													</span>
													<ThreadTagBadge tagId={thread.tagId} />
												</span>
											</span>
										</button>
										<DropdownMenu
											align="end"
											trigger={
												<button
													type="button"
													aria-label={tSidebar("conversationOptions", {
														title: thread.firstMessageContent?.trim() || t("untitled"),
													})}
													className={cn(
														"absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-meta opacity-0 transition-colors hover:bg-background hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-background data-[state=open]:opacity-100",
														explored === thread.id && "opacity-100",
													)}
												>
													<MoreVertical className="size-3.5" />
												</button>
											}
											items={[
												{
													label: t("openConversation"),
													icon: <ArrowUpRight />,
													href: `/agents/${thread.agentId}/chat/${thread.id}`,
												},
												...(thread.userId === user?.id ? [tagItem([thread])] : []),
												...(canArchive(thread)
													? [
															{ separator: true as const },
															{
																label: tThread("archiveConversation"),
																icon: <Archive />,
																onClick: () => {
																	archiveConversation(thread);
																},
															},
														]
													: []),
												...(canDelete(thread)
													? [
															{
																label: tSidebar("deleteConversation.confirm"),
																icon: <Trash2 />,
																destructive: true,
																onClick: () => {
																	void removeConversation(thread);
																},
															},
														]
													: []),
											]}
										/>
									</li>
								))}
							</ul>
						)}
					</div>
				</aside>
			</div>

			<CodebaseDialog open={editing} onOpenChange={setEditing} codebase={codebase ?? null} />
		</div>
	);
}
