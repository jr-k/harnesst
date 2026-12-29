"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	Archive,
	ChevronDown,
	ChevronRight,
	Copy,
	ExternalLink,
	GitBranch,
	MoreVertical,
	Pencil,
	Plus,
	SquarePen,
	Star,
	StarOff,
	Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { CodebaseDialog } from "@/components/codebases/codebase-dialog";
import { CodebaseGlyph, codebaseWebUrl } from "@/components/codebases/codebase-glyph";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { type DropdownItem, DropdownMenu } from "@/components/ui/dropdown-menu";
import { ThreadTagBadge } from "@/components/threads/thread-tag";
import { IntentPrefetchLink } from "@/components/ui/intent-prefetch-link";
import { useArchiveThreads } from "@/hooks/use-archive-threads";
import { useThreadTagMenuItem } from "@/hooks/use-thread-tag-menu";
import { navigateWithUnsavedChanges } from "@/hooks/use-unsaved-changes-warning";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as threadsApi from "@/lib/api/resources/threads";
import { isDesktop } from "@/lib/desktop";
import {
	matchesTagFilter,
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
import { useAccessMenuItem, useWorkspaceTeams, VisibilityIcon } from "./resource-access";

const EXPANDED_KEY = "harnesst:codebases-expanded";
const MAX_THREADS = 8;
const MAX_FILTERED_THREADS = 100;

export function CodebasesTree({
	pathname,
	tagFilter,
	closeMobile,
}: {
	pathname: string;
	tagFilter: ThreadTagFilter;
	closeMobile: () => void;
}) {
	const t = useTranslations("code.sidebar");
	const tDelete = useTranslations("code.page.delete");
	const tThread = useTranslations("layout.thread");
	const archiveThreads = useArchiveThreads();
	const tc = useTranslations("common");
	const router = useRouter();
	const confirm = useConfirmDialog();
	const codebases = useCodebasesStore((state) => state.codebases);
	const isInitialized = useCodebasesStore((state) => state.isInitialized);
	const fetchCodebases = useCodebasesStore((state) => state.fetchCodebases);
	const deleteCodebase = useCodebasesStore((state) => state.deleteCodebase);
	const setCodebaseFavorite = useCodebasesStore((state) => state.setCodebaseFavorite);
	const threads = useThreadsStore((state) => state.threads);
	const removeStoredThread = useThreadsStore((state) => state.removeThread);
	const canDeleteThreads = useUserStore((state) => state.user?.canDeleteThreads === true);
	const refreshCodebases = useCodebasesStore((state) => state.refreshCodebases);
	const allAgents = useAgentsStore((state) => state.agents);
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
	const [dialog, setDialog] = useState<{ codebase: Codebase | null } | null>(null);
	const teams = useWorkspaceTeams();
	const accessItem = useAccessMenuItem();

	useEffect(() => {
		void fetchCodebases().catch(() => {});
	}, [fetchCodebases]);

	useEffect(() => {
		const saved = window.localStorage.getItem(EXPANDED_KEY);
		if (!saved) return;
		queueMicrotask(() => {
			setExpanded(new Set(saved.split(",").filter(Boolean)));
		});
	}, []);

	const activeThreadId = /^\/agents\/[^/]+\/chat\/([^/]+)/.exec(pathname)?.[1];
	const activeCodebaseId =
		/^\/code\/([^/]+)/.exec(pathname)?.[1] ??
		threads.find((thread) => thread.id === activeThreadId)?.codebaseId ??
		undefined;

	// The store only holds the latest conversations; a filter looks at all.
	const threadsVersion = useWorkspaceEventsStore((state) => state.threadsVersion);
	const tags = useThreadTagsStore((state) => state.tags);
	const [filtered, setFiltered] = useState<{
		tagFilter: ThreadTagFilter;
		threads: Thread[];
	} | null>(null);
	useEffect(() => {
		if (tagFilter === TAG_FILTER_ALL) return;
		let cancelled = false;
		threadsApi
			.listThreads({
				limit: MAX_FILTERED_THREADS,
				offset: 0,
				hasCodebase: true,
				order: "activity",
				...tagFilterParams(tagFilter),
			})
			.then((page) => {
				if (!cancelled) setFiltered({ tagFilter, threads: page.items });
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [tagFilter, threadsVersion]);
	const patchFiltered = (update: (threads: Thread[]) => Thread[]) => {
		setFiltered((current) =>
			current ? { ...current, threads: update(current.threads) } : current,
		);
	};
	const tagItem = useThreadTagMenuItem((threadIds, tagId) => {
		patchFiltered((items) =>
			items.map((item) => (threadIds.includes(item.id) ? { ...item, tagId } : item)),
		);
	});

	const threadsByCodebase = useMemo(() => {
		const grouped = new Map<string, typeof threads>();
		const loaded = new Set(threads.map((thread) => thread.id));
		const candidates =
			tagFilter !== TAG_FILTER_ALL && filtered?.tagFilter === tagFilter
				? [...threads, ...filtered.threads.filter((thread) => !loaded.has(thread.id))]
				: threads;
		for (const thread of candidates) {
			if (!thread.codebaseId || thread.archivedAt) continue;
			if (!matchesTagFilter(thread.tagId, tagFilter, tags)) continue;
			const list = grouped.get(thread.codebaseId) ?? [];
			list.push(thread);
			grouped.set(thread.codebaseId, list);
		}
		return grouped;
	}, [filtered, tagFilter, tags, threads]);

	const favoriteCodebases = codebases.filter((codebase) => codebase.isFavorite);
	const otherCodebases = codebases.filter((codebase) => !codebase.isFavorite);
	// Section labels only once something is pinned; otherwise the list reads
	// as before.
	const entries: ({ kind: "label"; label: string } | { kind: "codebase"; codebase: Codebase })[] =
		favoriteCodebases.length === 0
			? otherCodebases.map((codebase) => ({ kind: "codebase", codebase }))
			: [
					{ kind: "label", label: t("favorites") },
					...favoriteCodebases.map((codebase) => ({
						kind: "codebase" as const,
						codebase,
					})),
					...(otherCodebases.length > 0
						? [{ kind: "label" as const, label: t("allCodebases") }]
						: []),
					...otherCodebases.map((codebase) => ({
						kind: "codebase" as const,
						codebase,
					})),
				];

	const toggleFavorite = async (codebase: Codebase) => {
		try {
			await setCodebaseFavorite(codebase.id, !codebase.isFavorite);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("favoriteError")));
		}
	};

	const startConversation = (codebase: Codebase) => {
		const usable = allAgents.filter(
			(agent) => !agent.isArchived && agent.currentUserPermission != null,
		);
		const lastAgentId = (threadsByCodebase.get(codebase.id) ?? threads)[0]?.agentId;
		const agent = usable.find((item) => item.id === lastAgentId) ?? usable[0];
		if (!agent) {
			router.push(`/code/${codebase.id}`);
			return;
		}
		void navigateWithUnsavedChanges(() => {
			router.push(`/agents/${agent.id}/chat?codebaseId=${codebase.id}`);
		}).then((navigated) => {
			if (navigated) closeMobile();
		});
	};

	const copyLocation = async (location: string) => {
		try {
			await navigator.clipboard.writeText(location);
			toast.success(tc("copied"));
		} catch {
			toast.error(tc("copyFailed"));
		}
	};

	const remove = async (codebase: Codebase) => {
		const accepted = await confirm({
			title: tDelete("title", { name: codebase.name }),
			description:
				codebase.source === "local" ? tDelete("descriptionLocal") : tDelete("description"),
			confirmLabel: tDelete("confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteCodebase(codebase.id);
			if (activeCodebaseId === codebase.id && pathname.startsWith("/code/")) {
				router.push("/code");
			}
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, tDelete("error")));
		}
	};

	const removeConversation = async (codebase: Codebase, thread: Thread) => {
		const isolated = codebase.source === "git" && !isDesktop;
		const accepted = await confirm({
			title: t("deleteConversation.title"),
			description: isolated
				? t("deleteConversation.descriptionIsolated", {
						branch: `harnesst/${thread.id.slice(0, 8)}`,
					})
				: t("deleteConversation.description"),
			confirmLabel: t("deleteConversation.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await threadsApi.deleteThread(thread.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("deleteConversation.error")));
			return;
		}
		removeStoredThread(thread.id);
		patchFiltered((items) => items.filter((item) => item.id !== thread.id));
		if (activeThreadId === thread.id) router.replace(`/code/${codebase.id}`);
		void refreshCodebases().catch(() => {});
	};

	const archiveConversation = (thread: Thread) => {
		void archiveThreads([thread.id], true, (_, archived) => {
			if (archived) {
				patchFiltered((items) => items.filter((item) => item.id !== thread.id));
			}
			void refreshCodebases().catch(() => {});
		});
	};

	const menuItems = (codebase: Codebase): DropdownItem[] => {
		const location = codebase.source === "local" ? codebase.localPath : codebase.gitUrl;
		const webUrl = codebaseWebUrl(codebase);
		return [
			{
				label: t("newConversation"),
				icon: <SquarePen />,
				onClick: () => {
					startConversation(codebase);
				},
			},
			{ separator: true },
			{
				label: codebase.isFavorite ? t("removeFavorite") : t("addFavorite"),
				icon: codebase.isFavorite ? <StarOff /> : <Star />,
				onClick: () => {
					void toggleFavorite(codebase);
				},
			},
			...(isDesktop
				? []
				: [
						accessItem(
							codebase,
							teams,
							codebase.canEdit
								? () => {
										setDialog({ codebase });
									}
								: undefined,
						),
					]),
			...(location || webUrl ? [{ separator: true as const }] : []),
			...(location
				? [
						{
							label: codebase.source === "local" ? t("copyPath") : t("copyUrl"),
							icon: <Copy />,
							onClick: () => {
								void copyLocation(location);
							},
						},
					]
				: []),
			...(webUrl
				? [
						{
							label: t("openRepository"),
							icon: <ExternalLink />,
							onClick: () => {
								window.open(webUrl, "_blank", "noopener,noreferrer");
							},
						},
					]
				: []),
			...(codebase.canEdit
				? [
						{ separator: true as const },
						{
							label: t("edit"),
							icon: <Pencil />,
							onClick: () => {
								setDialog({ codebase });
							},
						},
						{ separator: true as const },
						{
							label: tDelete("confirm"),
							icon: <Trash2 />,
							destructive: true,
							onClick: () => {
								void remove(codebase);
							},
						},
					]
				: []),
		];
	};

	const toggle = (codebaseId: string) => {
		setExpanded((current) => {
			const next = new Set(current);
			if (next.has(codebaseId)) next.delete(codebaseId);
			else next.add(codebaseId);
			window.localStorage.setItem(EXPANDED_KEY, [...next].join(","));
			return next;
		});
	};

	return (
		<>
			<ul className="flex flex-col gap-px">
				<li className="mb-1">
					<button
						type="button"
						onClick={() => {
							setDialog({ codebase: null });
						}}
						className="flex h-8 w-full cursor-pointer items-center gap-2 whitespace-nowrap rounded-[7px] px-2 text-[11.5px] font-semibold text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
					>
						<Plus className="size-3.5" />
						{t("add")}
					</button>
				</li>
				{isInitialized && codebases.length === 0 && (
					<li className="px-2 py-6 text-center text-[12px] leading-[18px] text-sidebar-muted-highlight group-data-[collapsible=icon]:hidden">
						{t("empty")}
					</li>
				)}
				{entries.map((entry, index) => {
					if (entry.kind === "label") {
						return (
							<li
								key={`label:${entry.label}`}
								className={cn(
									"px-2 pb-1 font-sans text-[11.5px] font-medium text-sidebar-section-label group-data-[collapsible=icon]:hidden",
									index === 0 ? "pt-1" : "pt-3",
								)}
							>
								{entry.label}
							</li>
						);
					}
					const { codebase } = entry;
					const isOpen = expanded.has(codebase.id);
					const isActive = activeCodebaseId === codebase.id;
					const conversations = threadsByCodebase.get(codebase.id) ?? [];
					return (
						<li key={codebase.id} className="group/codebase">
							<div
								className={cn(
									"relative flex h-9 items-center rounded-[7px] hover:bg-sidebar-hover",
									isActive && "bg-sidebar-accent",
								)}
							>
								<button
									type="button"
									aria-label={
										isOpen
											? t("collapse", { name: codebase.name })
											: t("expand", { name: codebase.name })
									}
									aria-expanded={isOpen}
									onClick={() => {
										toggle(codebase.id);
									}}
									className="ml-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-sidebar-muted hover:bg-sidebar-hover"
								>
									{isOpen ? (
										<ChevronDown className="size-3.5" />
									) : (
										<ChevronRight className="size-3.5" />
									)}
								</button>
								<Link
									href={`/code/${codebase.id}`}
									onClick={closeMobile}
									className="flex min-w-0 flex-1 items-center gap-2 self-stretch pr-9 text-left"
								>
									<CodebaseGlyph
										codebase={codebase}
										className="size-4 text-[14px]"
										iconClassName="size-3.5 text-sidebar-active-icon"
									/>
									<span
										className={cn(
											"truncate text-[12.5px] text-sidebar-foreground",
											isActive ? "font-semibold" : "font-medium",
										)}
									>
										{codebase.name}
									</span>
									<span className="ml-auto font-mono text-[10px] text-sidebar-section-label">
										{codebase.threadCount}
									</span>
								</Link>
								{!isDesktop && (
									<VisibilityIcon
										resource={codebase}
										teams={teams}
										className="group-hover/codebase:opacity-0"
									/>
								)}
								<DropdownMenu
									side="right"
									align="start"
									trigger={
										<button
											type="button"
											aria-label={t("moreOptions", { name: codebase.name })}
											className="absolute right-1 z-10 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/codebase:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-sidebar-accent data-[state=open]:opacity-100"
										>
											<MoreVertical className="size-3.5" />
										</button>
									}
									items={menuItems(codebase)}
								/>
							</div>
							{isOpen && (
								<ul className="ml-[18px] flex flex-col gap-px border-l border-sidebar-border py-0.5 pl-1.5">
									<li>
										<Link
											href={`/code/${codebase.id}`}
											onClick={closeMobile}
											className="flex h-8 items-center gap-2 rounded-[6px] px-1.5 text-[11.5px] text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
										>
											<SquarePen className="size-3.5 shrink-0" />
											{t("newConversation")}
										</Link>
									</li>
									{conversations.slice(0, MAX_THREADS).map((thread) => {
										const title = thread.firstMessageContent?.trim() || t("untitled");
										const isolated = codebase.source === "git" && !isDesktop;
										return (
											<li key={thread.id} className="group/thread relative">
												<IntentPrefetchLink
													href={`/agents/${thread.agentId}/chat/${thread.id}`}
													onClick={closeMobile}
													title={
														isolated
															? t("conversationBranch", {
																	branch: `harnesst/${thread.id.slice(0, 8)}`,
																})
															: undefined
													}
													className={cn(
														"flex h-8 items-center gap-1.5 rounded-[6px] px-1.5 text-[11.5px] text-sidebar-foreground hover:bg-sidebar-hover",
														"pr-8",
														activeThreadId === thread.id && "bg-sidebar-accent font-semibold",
													)}
												>
													{isolated && <GitBranch className="size-3 shrink-0 text-sidebar-muted" />}
													<span className="truncate">{title}</span>
													<ThreadTagBadge
														tagId={thread.tagId}
														className="ml-auto max-w-[45%] text-sidebar-muted"
													/>
												</IntentPrefetchLink>
													<DropdownMenu
														side="right"
														align="start"
														trigger={
															<button
																type="button"
																aria-label={t("conversationOptions", { title })}
																className="absolute top-1 right-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted opacity-0 hover:bg-sidebar-accent group-hover/thread:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-sidebar-accent data-[state=open]:opacity-100"
															>
																<MoreVertical className="size-3.5" />
															</button>
														}
														items={[
															tagItem([thread]),
															{
																label: tThread("archiveConversation"),
																icon: <Archive />,
																onClick: () => {
																	archiveConversation(thread);
																},
															},
															...(canDeleteThreads
																? [
																		{
																			label: t("deleteConversation.confirm"),
																			icon: <Trash2 />,
																			destructive: true,
																			onClick: () => {
																				void removeConversation(codebase, thread);
																			},
																		},
																	]
																: []),
														]}
													/>
											</li>
										);
									})}
									{conversations.length > MAX_THREADS && (
										<li>
											<Link
												href={`/code/${codebase.id}`}
												onClick={closeMobile}
												className="flex h-7 items-center rounded-[6px] px-1.5 text-[11px] text-sidebar-muted-highlight hover:bg-sidebar-hover hover:text-sidebar-foreground"
											>
												{t("showAll")}
											</Link>
										</li>
									)}
								</ul>
							)}
						</li>
					);
				})}
			</ul>
			<CodebaseDialog
				open={dialog !== null}
				onOpenChange={(open) => {
					if (!open) setDialog(null);
				}}
				codebase={dialog?.codebase ?? null}
			/>
		</>
	);
}
