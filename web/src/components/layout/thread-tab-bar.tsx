"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import {
	ArrowLeftToLine,
	ArrowRightToLine,
	Check,
	CircleCheck,
	Layers,
	LoaderCircle,
	MoreHorizontal,
	Plus,
	SquareStack,
	X,
	XCircle,
} from "lucide-react";

import { chatRouteAgentId } from "@/components/layout/app-navigation";
import { ThreadTagBadge } from "@/components/threads/thread-tag";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { MenuShortcut } from "@/components/ui/dropdown-menu";
import { useEnglishLabel } from "@/i18n/english-labels";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { useSidebar } from "@/components/ui/sidebar";
import {
	THREAD_ROUTE,
	threadTabFromThread,
	threadTabHref,
	threadTabTitle,
} from "@/lib/thread-tabs";
import {
	assignMenuShortcuts,
	handleMenuShortcutKeyDown,
	menuShortcutProps,
} from "@/lib/menu-shortcuts";
import { cn } from "@/lib/utils";
import { useActiveRunsStore } from "@/stores/active-runs-store";
import { useThreadTabsStore } from "@/stores/thread-tabs-store";
import { useThreadsStore } from "@/stores/threads-store";
import type { ThreadTab } from "@/types/thread-tabs";

interface TabAction {
	label: string;
	icon: ReactNode;
	disabled?: boolean;
	destructive?: boolean;
	onSelect: () => void;
}

type TabsT = ReturnType<typeof useTranslations<"layout.tabs">>;

/** The close actions offered for one tab (or, without one, for the bar). */
function tabActions(
	t: TabsT,
	tabs: ThreadTab[],
	index: number,
	close: (threadIds: string[]) => void,
	completedIds: string[],
): TabAction[][] {
	const ids = tabs.map((tab) => tab.threadId);
	const closeCompleted: TabAction = {
		label: t("closeCompleted"),
		icon: <CircleCheck />,
		disabled: completedIds.length === 0,
		onSelect: () => {
			close(completedIds);
		},
	};
	const closeAll: TabAction = {
		label: t("closeAll"),
		icon: <XCircle />,
		destructive: true,
		onSelect: () => {
			close(ids);
		},
	};
	if (index < 0) return [[closeCompleted], [closeAll]];
	return [
		[
			{
				label: t("closeTab"),
				icon: <X />,
				onSelect: () => {
					close([ids[index]]);
				},
			},
			{
				label: t("closeOthers"),
				icon: <Layers />,
				disabled: tabs.length < 2,
				onSelect: () => {
					close(ids.filter((_, position) => position !== index));
				},
			},
			{
				label: t("closeLeft"),
				icon: <ArrowLeftToLine />,
				disabled: index === 0,
				onSelect: () => {
					close(ids.slice(0, index));
				},
			},
			{
				label: t("closeRight"),
				icon: <ArrowRightToLine />,
				disabled: index === tabs.length - 1,
				onSelect: () => {
					close(ids.slice(index + 1));
				},
			},
			closeCompleted,
		],
		[closeAll],
	];
}

function TabMenuContent({
	groups,
	align = "end",
}: {
	groups: TabAction[][];
	align?: "start" | "end";
}) {
	const actions = groups.flat();
	const toEnglish = useEnglishLabel();
	const shortcuts = assignMenuShortcuts(actions, toEnglish);
	const shortcutFor = (action: TabAction) => shortcuts[actions.indexOf(action)];
	return (
		<DropdownMenuPrimitive.Portal>
			<DropdownMenuPrimitive.Content
				align={align}
				sideOffset={6}
				collisionPadding={8}
				className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[210px] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.2)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 dark:border-white/10"
				onKeyDown={handleMenuShortcutKeyDown}
			>
				{groups.map((group, groupIndex) => (
					<div key={groupIndex}>
						{groupIndex > 0 && (
							<DropdownMenuPrimitive.Separator className="mx-1 my-1 h-px bg-hairline dark:bg-white/10" />
						)}
						{group.map((action) => (
							<DropdownMenuPrimitive.Item
								key={action.label}
								disabled={action.disabled}
								onSelect={action.onSelect}
								{...menuShortcutProps(shortcutFor(action))}
								className={cn(
									"flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] whitespace-nowrap outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
									action.destructive
										? "text-[#B04A3A] focus:bg-[#FBEFED] dark:focus:bg-[#B04A3A]/10"
										: "text-ink focus:bg-hover dark:text-panel-button dark:focus:bg-white/5",
								)}
							>
								<span
									className={cn(
										"shrink-0 [&_svg]:size-[15px]",
										action.destructive ? "text-[#B04A3A]" : "text-label",
									)}
								>
									{action.icon}
								</span>
								{action.label}
								<MenuShortcut letter={shortcutFor(action)} />
							</DropdownMenuPrimitive.Item>
						))}
					</div>
				))}
			</DropdownMenuPrimitive.Content>
		</DropdownMenuPrimitive.Portal>
	);
}

function useTabThread(threadId: string) {
	return useThreadsStore(
		(state) =>
			state.threads.find((thread) => thread.id === threadId) ??
			state.tabThreads.find((thread) => thread.id === threadId),
	);
}

function useTabGone(threadId: string) {
	return useThreadsStore((state) => state.goneThreadIds.includes(threadId));
}

/** A tab's name, struck through once its conversation no longer exists. */
function TabTitle({
	tab,
	title,
	className,
}: {
	tab: ThreadTab;
	title: string;
	className?: string;
}) {
	const t = useTranslations("layout.tabs");
	const gone = useTabGone(tab.threadId);
	return (
		<span
			title={gone ? t("deleted") : undefined}
			className={cn(className, gone && "line-through opacity-50")}
		>
			{title}
		</span>
	);
}

function TabUnread({ tab }: { tab: ThreadTab }) {
	const t = useTranslations("layout.tabs");
	const thread = useTabThread(tab.threadId);
	if (!thread?.isUnread) return null;
	return (
		<span
			role="img"
			aria-label={t("unread")}
			title={t("unread")}
			className="size-1.5 shrink-0 rounded-full bg-brand dark:bg-panel-terminal"
		/>
	);
}

function TabTag({ tab, dotOnly }: { tab: ThreadTab; dotOnly?: boolean }) {
	const thread = useTabThread(tab.threadId);
	return <ThreadTagBadge tagId={thread?.tagId} dotOnly={dotOnly} />;
}

/** Running, or whether the conversation is completed, as the sidebar shows it. */
function TabProgress({ tab }: { tab: ThreadTab }) {
	const t = useTranslations("layout.thread");
	const running = useActiveRunsStore((state) =>
		state.confirmedThreadIds.includes(tab.threadId),
	);
	const thread = useTabThread(tab.threadId);
	if (running) {
		return (
			<LoaderCircle
				aria-label={t("running")}
				className="size-3 shrink-0 animate-spin text-meta"
			/>
		);
	}
	if (!thread) return null;
	const completed = thread.completedAt != null;
	return (
		<span
			role="img"
			aria-label={completed ? t("completed") : t("open")}
			title={completed ? t("completed") : t("open")}
			className={cn(
				"flex size-3 shrink-0 items-center justify-center rounded-full border",
				completed
					? "border-emerald-600 bg-emerald-600 text-white"
					: "border-meta text-transparent dark:border-panel-dim",
			)}
		>
			<Check className="size-2" strokeWidth={3} />
		</span>
	);
}

function TabStatus({ tab }: { tab: ThreadTab }) {
	return (
		<span className="flex shrink-0 items-center gap-1.5">
			<TabUnread tab={tab} />
			<TabProgress tab={tab} />
		</span>
	);
}

function TabAvatar({ tab, className }: { tab: ThreadTab; className?: string }) {
	return (
		<AgentAvatar
			agentId={tab.agentId}
			name={tab.agentName}
			emoji={tab.agentEmoji}
			color={tab.agentColor}
			imageRevision={tab.agentImageRevision}
			size="2xs"
			className={className}
		/>
	);
}

function DesktopTab({
	tab,
	active,
	groups,
	onClose,
	tabRef,
	frozenWidth,
}: {
	tab: ThreadTab;
	active: boolean;
	groups: TabAction[][];
	onClose: () => void;
	tabRef: (element: HTMLDivElement | null) => void;
	frozenWidth: number | null;
}) {
	const t = useTranslations("layout.tabs");
	const [menuOpen, setMenuOpen] = useState(false);
	const title = threadTabTitle(tab);
	return (
		<DropdownMenuPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
			<div
				ref={tabRef}
				onContextMenu={(event) => {
					event.preventDefault();
					setMenuOpen(true);
				}}
				onKeyDown={(event) => {
					if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
						event.preventDefault();
						setMenuOpen(true);
					}
				}}
				onAuxClick={(event) => {
					if (event.button !== 1) return;
					event.preventDefault();
					onClose();
				}}
				style={
					frozenWidth === null ? undefined : { flex: `0 0 ${frozenWidth}px` }
				}
				className={cn(
					"group relative flex h-[30px] min-w-[120px] flex-[0_1_210px] items-center rounded-[9px] border transition-colors",
					active
						? "border-black/[0.07] bg-background text-chrome-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:border-white/[0.07] dark:bg-card"
						: "border-transparent text-chrome-muted hover:bg-chrome-accent hover:text-chrome-foreground",
				)}
			>
				{/* Anchors the right-click menu; the tab itself stays a plain link. */}
				<DropdownMenuPrimitive.Trigger asChild>
					<span
						aria-hidden
						className="pointer-events-none absolute inset-x-0 bottom-0 h-0"
					/>
				</DropdownMenuPrimitive.Trigger>
				<Link
					href={threadTabHref(tab)}
					// Open tabs are few and likely next, so switching should not wait
					// on a server round trip.
					prefetch
					title={tab.agentName ? `${title} / ${tab.agentName}` : title}
					aria-current={active ? "page" : undefined}
					className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-[9px] pl-1.5 pr-1 text-[12.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
				>
					<TabAvatar tab={tab} className="size-5 text-[10.5px]" />
					<TabTitle tab={tab} title={title} className="min-w-0 flex-1 truncate" />
					<TabTag tab={tab} dotOnly />
					<TabUnread tab={tab} />
				</Link>
				{/* The close button takes the progress mark's place on hover. */}
				<span className="relative mr-1 flex size-5 shrink-0 items-center justify-center">
					<span className="pointer-events-none flex transition-opacity group-hover:opacity-0 group-has-[:focus-visible]:opacity-0">
						<TabProgress tab={tab} />
					</span>
					<button
						type="button"
						aria-label={t("closeNamed", { title })}
						onClick={onClose}
						className="absolute inset-0 flex cursor-pointer items-center justify-center rounded-[6px] text-chrome-muted opacity-0 transition-[opacity,colors] hover:bg-chrome-accent hover:text-chrome-foreground group-hover:opacity-100 group-has-[:focus-visible]:opacity-100"
					>
						<X className="size-3.5" />
					</button>
				</span>
			</div>
			<TabMenuContent groups={groups} align="start" />
		</DropdownMenuPrimitive.Root>
	);
}

function MobileTabsSheet({
	open,
	onOpenChange,
	tabs,
	activeIndex,
	onSelect,
	close,
	completedIds,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	tabs: ThreadTab[];
	activeIndex: number;
	onSelect: (tab: ThreadTab) => void;
	close: (threadIds: string[]) => void;
	completedIds: string[];
}) {
	const t = useTranslations("layout.tabs");
	const ids = tabs.map((tab) => tab.threadId);
	const activeId = activeIndex >= 0 ? ids[activeIndex] : null;
	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent
				side="bottom"
				className="max-h-[85svh] gap-0 rounded-t-[18px] border-sidebar-border bg-sidebar p-0"
			>
				<SheetHeader className="border-b border-sidebar-border px-5 pb-4 pt-5 pr-12">
					<SheetTitle className="text-[18px]">{t("sheetTitle")}</SheetTitle>
					<SheetDescription className="text-[14px] leading-5">
						{t("conversationCount", { count: tabs.length })}
					</SheetDescription>
				</SheetHeader>
				<ul className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
					{tabs.map((tab) => {
						const active = tab.threadId === activeId;
						const title = threadTabTitle(tab);
						return (
							<li key={tab.threadId}>
								<div
									className={cn(
										"flex min-h-14 items-center gap-3 rounded-[12px] pl-3",
										active && "bg-sidebar-accent",
									)}
								>
									<button
										type="button"
										onClick={() => {
											onSelect(tab);
										}}
										aria-current={active ? "page" : undefined}
										className="flex min-w-0 flex-1 touch-manipulation cursor-pointer items-center gap-3 py-2 text-left"
									>
										<TabAvatar tab={tab} />
										<span className="min-w-0 flex-1">
											<TabTitle
												tab={tab}
												title={title}
												className="block truncate text-[15px] font-semibold text-sidebar-foreground"
											/>
											{tab.agentName && (
												<span className="block truncate text-[13px] text-sidebar-muted">
													{tab.agentName}
												</span>
											)}
										</span>
										<TabTag tab={tab} />
										<TabStatus tab={tab} />
									</button>
									<button
										type="button"
										aria-label={t("closeNamed", { title })}
										onClick={() => {
											close([tab.threadId]);
										}}
										className="flex size-11 shrink-0 touch-manipulation cursor-pointer items-center justify-center rounded-full text-sidebar-muted transition-colors hover:text-sidebar-foreground active:bg-sidebar-accent"
									>
										<X className="size-[18px]" />
									</button>
								</div>
							</li>
						);
					})}
				</ul>
				<div className="grid grid-cols-2 gap-2 border-t border-sidebar-border px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
					<button
						type="button"
						disabled={completedIds.length === 0}
						onClick={() => {
							close(completedIds);
						}}
						className="col-span-2 h-11 touch-manipulation cursor-pointer whitespace-nowrap rounded-[10px] border border-sidebar-border bg-card text-[14px] font-semibold text-sidebar-foreground transition-[background-color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
					>
						{completedIds.length > 0
							? t("closeCompletedCount", { count: completedIds.length })
							: t("closeCompletedShort")}
					</button>
					<button
						type="button"
						disabled={activeId === null || tabs.length < 2}
						onClick={() => {
							close(ids.filter((id) => id !== activeId));
						}}
						className="h-11 touch-manipulation cursor-pointer whitespace-nowrap rounded-[10px] border border-sidebar-border bg-card px-2 text-[14px] font-semibold text-sidebar-foreground transition-[background-color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
					>
						{t("closeOthersShort")}
					</button>
					<button
						type="button"
						onClick={() => {
							close(ids);
						}}
						className="h-11 touch-manipulation cursor-pointer whitespace-nowrap rounded-[10px] bg-foreground px-2 text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] active:scale-[0.98]"
					>
						{t("closeAllShort")}
					</button>
				</div>
			</SheetContent>
		</Sheet>
	);
}

/**
 * Conversations kept open as tabs: in the window title bar on desktop, above
 * the chat header on mobile. Opening a thread
 * adds its tab; the tabs are saved per user and workspace.
 */
export function ThreadTabBar() {
	const t = useTranslations("layout.tabs");
	const pathname = usePathname();
	const router = useRouter();
	const { isMobile } = useSidebar();
	const tabs = useThreadTabsStore((state) => state.tabs);
	const loaded = useThreadTabsStore((state) => state.loaded);
	const load = useThreadTabsStore((state) => state.load);
	const open = useThreadTabsStore((state) => state.open);
	const sync = useThreadTabsStore((state) => state.sync);
	const closeTabs = useThreadTabsStore((state) => state.close);
	const threads = useThreadsStore((state) => state.threads);
	const tabThreads = useThreadsStore((state) => state.tabThreads);
	const refreshTabThreads = useThreadsStore((state) => state.refreshTabThreads);
	const [sheetOpen, setSheetOpen] = useState(false);
	// While the pointer stays on the strip after a close, the remaining tabs
	// keep their width so the next close button lands under the cursor.
	const [frozenTabWidth, setFrozenTabWidth] = useState<number | null>(null);
	const tabElements = useRef(new Map<string, HTMLElement>());

	const match = THREAD_ROUTE.exec(pathname);
	const routeAgentId = match ? decodeURIComponent(match[1]) : null;
	const activeThreadId = match ? decodeURIComponent(match[2]) : null;
	const activeIndex = tabs.findIndex((tab) => tab.threadId === activeThreadId);
	const completedThreadIds = new Set(
		[...threads, ...tabThreads]
			.filter((thread) => thread.completedAt != null)
			.map((thread) => thread.id),
	);
	const completedTabIds = tabs
		.map((tab) => tab.threadId)
		.filter((threadId) => completedThreadIds.has(threadId));

	useEffect(() => {
		if (!loaded) void load();
	}, [load, loaded]);

	useEffect(() => {
		if (!activeThreadId || !routeAgentId) return;
		const known = useThreadsStore
			.getState()
			.threads.find((thread) => thread.id === activeThreadId);
		open(
			known
				? threadTabFromThread(known)
				: {
						threadId: activeThreadId,
						agentId: routeAgentId,
						title: null,
						agentName: null,
						agentEmoji: null,
						agentColor: null,
						agentImageRevision: null,
					},
		);
	}, [activeThreadId, open, routeAgentId]);

	useEffect(() => {
		const current = new Map(
			useThreadTabsStore.getState().tabs.map((tab) => [tab.threadId, tab]),
		);
		sync(
			[...threads, ...tabThreads]
				.filter((thread) => current.has(thread.id))
				.map((thread) => {
					const tab = threadTabFromThread(thread);
					// Sidebar rows built client-side omit the image revision.
					return thread.agentImageRevision === undefined
						? {
								...tab,
								agentImageRevision:
									current.get(thread.id)?.agentImageRevision ?? null,
							}
						: tab;
				}),
		);
	}, [sync, tabThreads, threads]);

	// A tab opened on a thread beyond the sidebar's pages still shows its state.
	const tabIdsKey = tabs.map((tab) => tab.threadId).join(",");
	useEffect(() => {
		if (!loaded || !tabIdsKey) return;
		void refreshTabThreads();
	}, [loaded, refreshTabThreads, tabIdsKey]);

	const stripRef = useRef<HTMLElement | null>(null);
	useEffect(() => {
		if (!activeThreadId) return;
		const reveal = () => {
			tabElements.current
				.get(activeThreadId)
				?.scrollIntoView({ block: "nearest", inline: "nearest" });
		};
		reveal();
		// Keep the active tab in view when the strip is resized.
		const strip = stripRef.current;
		if (!strip) return;
		const observer = new ResizeObserver(reveal);
		observer.observe(strip);
		return () => {
			observer.disconnect();
		};
	}, [activeThreadId, tabs.length, isMobile]);

	const [stripOverflow, setStripOverflow] = useState({
		start: false,
		end: false,
	});
	useEffect(() => {
		const strip = stripRef.current;
		if (!isMobile || !strip) return;
		const update = () => {
			const { scrollLeft, scrollWidth, clientWidth } = strip;
			const start = scrollLeft > 1;
			const end = scrollLeft + clientWidth < scrollWidth - 1;
			setStripOverflow((previous) =>
				previous.start === start && previous.end === end
					? previous
					: { start, end },
			);
		};
		update();
		strip.addEventListener("scroll", update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(strip);
		for (const child of strip.children) observer.observe(child);
		return () => {
			strip.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [isMobile, tabs]);

	const close = (threadIds: string[]) => {
		if (threadIds.length === 0) return;
		const closing = new Set(threadIds);
		if (activeThreadId !== null && closing.has(activeThreadId)) {
			const index = tabs.findIndex((tab) => tab.threadId === activeThreadId);
			const next =
				tabs.slice(index + 1).find((tab) => !closing.has(tab.threadId)) ??
				tabs
					.slice(0, Math.max(index, 0))
					.reverse()
					.find((tab) => !closing.has(tab.threadId));
			router.push(next ? threadTabHref(next) : `/agents/${routeAgentId}/chat`);
		}
		closeTabs(threadIds);
		if (closing.size >= tabs.length) setSheetOpen(false);
	};

	if (isMobile) {
		if (tabs.length === 0) return null;
		const active = activeIndex >= 0 ? tabs[activeIndex] : null;
		const fadeStart = stripOverflow.start ? "transparent 0, #000 20px" : "#000 0";
		const fadeEnd = stripOverflow.end
			? "#000 calc(100% - 40px), transparent 100%"
			: "#000 100%";
		const stripMask = `linear-gradient(to right, ${fadeStart}, ${fadeEnd})`;
		return (
			<div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-sidebar/60 pl-3 pr-2">
				<div
					ref={(element) => {
						stripRef.current = element;
					}}
					style={{ maskImage: stripMask, WebkitMaskImage: stripMask }}
					className="flex min-w-0 flex-1 snap-x snap-mandatory items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{tabs.map((tab) => {
						const isActive = tab.threadId === active?.threadId;
						const title = threadTabTitle(tab);
						return (
							<div
								key={tab.threadId}
								ref={(element) => {
									if (element) tabElements.current.set(tab.threadId, element);
									else tabElements.current.delete(tab.threadId);
								}}
								className={cn(
									"flex h-9 max-w-[min(180px,100%)] shrink-0 snap-start items-center rounded-full border",
									isActive
										? "border-border bg-card text-foreground shadow-raised dark:border-white/10 dark:bg-white/[0.08]"
										: "border-transparent bg-sidebar-accent/60 text-sidebar-muted",
								)}
							>
								<Link
									href={threadTabHref(tab)}
									prefetch
									aria-current={isActive ? "page" : undefined}
									className={cn(
										"flex h-full min-w-0 touch-manipulation items-center gap-2 pl-1.5 text-[13.5px] font-medium",
										isActive ? "pr-0.5" : "pr-3",
									)}
								>
									<TabAvatar tab={tab} className="size-6 text-[12px]" />
									<TabTitle tab={tab} title={title} className="min-w-0 truncate" />
									<TabTag tab={tab} dotOnly />
									<TabStatus tab={tab} />
								</Link>
								{isActive && (
									<button
										type="button"
										aria-label={t("closeNamed", { title })}
										onClick={() => {
											close([tab.threadId]);
										}}
										className="flex size-9 shrink-0 touch-manipulation cursor-pointer items-center justify-center rounded-full text-meta active:bg-hover"
									>
										<X className="size-4" />
									</button>
								)}
							</div>
						);
					})}
				</div>
				<button
					type="button"
					aria-label={t("showAll", { count: tabs.length })}
					onClick={() => {
						setSheetOpen(true);
					}}
					className="flex h-9 min-w-9 shrink-0 touch-manipulation cursor-pointer items-center justify-center gap-1 rounded-lg border border-sidebar-border bg-sidebar px-2 text-[13px] font-semibold tabular-nums text-sidebar-foreground shadow-raised active:bg-sidebar-accent"
				>
					<SquareStack className="size-4 text-sidebar-muted" />
					{tabs.length}
				</button>
				<MobileTabsSheet
					open={sheetOpen}
					onOpenChange={setSheetOpen}
					tabs={tabs}
					activeIndex={activeIndex}
					onSelect={(tab) => {
						setSheetOpen(false);
						router.push(threadTabHref(tab));
					}}
					close={close}
					completedIds={completedTabIds}
				/>
			</div>
		);
	}

	const newChatAgentId = chatRouteAgentId(pathname);

	return (
		<div className="flex h-full min-w-0 flex-1 items-center gap-1">
			<nav
				ref={stripRef}
				aria-label={t("openConversations")}
				onPointerLeave={() => {
					setFrozenTabWidth(null);
				}}
				className="flex min-w-0 flex-[0_1_auto] items-center gap-1 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				{tabs.map((tab, index) => (
					<DesktopTab
						key={tab.threadId}
						tab={tab}
						active={index === activeIndex}
						groups={tabActions(t, tabs, index, close, completedTabIds)}
						frozenWidth={frozenTabWidth}
						onClose={() => {
							const width = tabElements.current
								.get(tab.threadId)
								?.getBoundingClientRect().width;
							if (width && tabs.length > 1) setFrozenTabWidth(width);
							close([tab.threadId]);
						}}
						tabRef={(element) => {
							if (element) tabElements.current.set(tab.threadId, element);
							else tabElements.current.delete(tab.threadId);
						}}
					/>
				))}
			</nav>
			{newChatAgentId && (
				<Link
					href={`/agents/${encodeURIComponent(newChatAgentId)}/chat`}
					aria-label={t("newConversation")}
					title={t("newConversation")}
					// Keep the composer focused when it is already the new conversation.
					onMouseDown={(event) => {
						event.preventDefault();
					}}
					className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-chrome-muted outline-none transition-colors hover:bg-chrome-accent hover:text-chrome-foreground focus-visible:ring-2 focus-visible:ring-ring"
				>
					<Plus className="size-4" />
				</Link>
			)}
			{tabs.length > 0 && (
				<DropdownMenuPrimitive.Root>
					<DropdownMenuPrimitive.Trigger asChild>
						<button
							type="button"
							aria-label={t("options")}
							title={t("options")}
							className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-chrome-muted transition-colors hover:bg-chrome-accent hover:text-chrome-foreground data-[state=open]:bg-chrome-accent data-[state=open]:text-chrome-foreground"
						>
							<MoreHorizontal className="size-4" />
						</button>
					</DropdownMenuPrimitive.Trigger>
					<TabMenuContent
						groups={tabActions(t, tabs, activeIndex, close, completedTabIds)}
					/>
				</DropdownMenuPrimitive.Root>
			)}
		</div>
	);
}
