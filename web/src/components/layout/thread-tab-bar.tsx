"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import {
	ArrowLeftToLine,
	ArrowRightToLine,
	Layers,
	LoaderCircle,
	MoreHorizontal,
	X,
	XCircle,
} from "lucide-react";

import { AgentAvatar } from "@/components/ui/agent-avatar";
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

/** The close actions offered for one tab (or, without one, for the bar). */
function tabActions(
	tabs: ThreadTab[],
	index: number,
	close: (threadIds: string[]) => void,
): TabAction[][] {
	const ids = tabs.map((tab) => tab.threadId);
	const closeAll: TabAction = {
		label: "Close all tabs",
		icon: <XCircle />,
		destructive: true,
		onSelect: () => {
			close(ids);
		},
	};
	if (index < 0) return [[closeAll]];
	return [
		[
			{
				label: "Close tab",
				icon: <X />,
				onSelect: () => {
					close([ids[index]]);
				},
			},
			{
				label: "Close other tabs",
				icon: <Layers />,
				disabled: tabs.length < 2,
				onSelect: () => {
					close(ids.filter((_, position) => position !== index));
				},
			},
			{
				label: "Close tabs to the left",
				icon: <ArrowLeftToLine />,
				disabled: index === 0,
				onSelect: () => {
					close(ids.slice(0, index));
				},
			},
			{
				label: "Close tabs to the right",
				icon: <ArrowRightToLine />,
				disabled: index === tabs.length - 1,
				onSelect: () => {
					close(ids.slice(index + 1));
				},
			},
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
	return (
		<DropdownMenuPrimitive.Portal>
			<DropdownMenuPrimitive.Content
				align={align}
				sideOffset={6}
				className="z-50 min-w-[210px] rounded-lg border border-border bg-popover p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.2)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 dark:border-white/10"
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
							</DropdownMenuPrimitive.Item>
						))}
					</div>
				))}
			</DropdownMenuPrimitive.Content>
		</DropdownMenuPrimitive.Portal>
	);
}

function TabStatus({ tab, active }: { tab: ThreadTab; active: boolean }) {
	const running = useActiveRunsStore((state) =>
		state.confirmedThreadIds.includes(tab.threadId),
	);
	const unread = useThreadsStore(
		(state) =>
			state.threads.find((thread) => thread.id === tab.threadId)?.isUnread ===
			true,
	);
	if (running) {
		return (
			<LoaderCircle
				aria-label="Running"
				className="size-3 shrink-0 animate-spin text-meta"
			/>
		);
	}
	if (unread && !active) {
		return (
			<span
				aria-label="Unread"
				className="size-1.5 shrink-0 rounded-full bg-brand dark:bg-panel-terminal"
			/>
		);
	}
	return null;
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
}: {
	tab: ThreadTab;
	active: boolean;
	groups: TabAction[][];
	onClose: () => void;
	tabRef: (element: HTMLDivElement | null) => void;
}) {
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
				className={cn(
					"group relative flex h-7 min-w-[110px] flex-[0_1_200px] items-center rounded-[7px] border transition-colors",
					active
						? "border-border bg-card text-foreground shadow-raised dark:border-white/10 dark:bg-white/[0.07]"
						: "border-transparent text-meta hover:bg-hover hover:text-foreground dark:hover:bg-white/5",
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
					title={tab.agentName ? `${title} / ${tab.agentName}` : title}
					aria-current={active ? "page" : undefined}
					className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-[7px] pl-1.5 pr-1 text-[12.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
				>
					<TabAvatar tab={tab} className="size-[18px] text-[10px]" />
					<span className="min-w-0 flex-1 truncate">{title}</span>
					<TabStatus tab={tab} active={active} />
				</Link>
				<button
					type="button"
					aria-label={`Close ${title}`}
					onClick={onClose}
					className={cn(
						"mr-1 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta transition-[opacity,colors] hover:bg-hover hover:text-foreground focus-visible:opacity-100 dark:hover:bg-white/10",
						active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
					)}
				>
					<X className="size-3.5" />
				</button>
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
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	tabs: ThreadTab[];
	activeIndex: number;
	onSelect: (tab: ThreadTab) => void;
	close: (threadIds: string[]) => void;
}) {
	const ids = tabs.map((tab) => tab.threadId);
	const activeId = activeIndex >= 0 ? ids[activeIndex] : null;
	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent
				side="bottom"
				className="max-h-[85svh] gap-0 rounded-t-[18px] border-sidebar-border bg-sidebar p-0"
			>
				<SheetHeader className="border-b border-sidebar-border px-5 pb-4 pt-5 pr-12">
					<SheetTitle className="text-[18px]">Open tabs</SheetTitle>
					<SheetDescription className="text-[14px] leading-5">
						{tabs.length === 1 ? "1 conversation" : `${tabs.length} conversations`}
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
											<span className="block truncate text-[15px] font-semibold text-sidebar-foreground">
												{title}
											</span>
											{tab.agentName && (
												<span className="block truncate text-[13px] text-sidebar-muted">
													{tab.agentName}
												</span>
											)}
										</span>
										<TabStatus tab={tab} active={active} />
									</button>
									<button
										type="button"
										aria-label={`Close ${title}`}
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
						disabled={activeId === null || tabs.length < 2}
						onClick={() => {
							close(ids.filter((id) => id !== activeId));
						}}
						className="h-11 touch-manipulation cursor-pointer rounded-[10px] border border-sidebar-border bg-card text-[14px] font-semibold text-sidebar-foreground transition-[background-color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
					>
						Close others
					</button>
					<button
						type="button"
						onClick={() => {
							close(ids);
						}}
						className="h-11 touch-manipulation cursor-pointer rounded-[10px] bg-foreground text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] active:scale-[0.98]"
					>
						Close all
					</button>
				</div>
			</SheetContent>
		</Sheet>
	);
}

/**
 * Conversations kept open as tabs above the chat header. Opening a thread
 * adds its tab; the tabs are saved per user and workspace.
 */
export function ThreadTabBar() {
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
	const [sheetOpen, setSheetOpen] = useState(false);
	const tabElements = useRef(new Map<string, HTMLElement>());

	const match = THREAD_ROUTE.exec(pathname);
	const routeAgentId = match ? decodeURIComponent(match[1]) : null;
	const activeThreadId = match ? decodeURIComponent(match[2]) : null;
	const activeIndex = tabs.findIndex((tab) => tab.threadId === activeThreadId);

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
			threads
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
	}, [sync, threads]);

	useEffect(() => {
		if (!activeThreadId) return;
		tabElements.current
			.get(activeThreadId)
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [activeThreadId, tabs.length, isMobile]);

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

	if (tabs.length === 0) return null;

	if (isMobile) {
		const active = activeIndex >= 0 ? tabs[activeIndex] : null;
		return (
			<div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-sidebar/60 pl-3 pr-2">
				<div className="flex min-w-0 flex-1 snap-x snap-mandatory items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
									aria-current={isActive ? "page" : undefined}
									className={cn(
										"flex h-full min-w-0 touch-manipulation items-center gap-2 pl-1.5 text-[13.5px] font-medium",
										isActive ? "pr-0.5" : "pr-3",
									)}
								>
									<TabAvatar tab={tab} className="size-6 text-[12px]" />
									<span className="min-w-0 truncate">{title}</span>
									<TabStatus tab={tab} active={isActive} />
								</Link>
								{isActive && (
									<button
										type="button"
										aria-label={`Close ${title}`}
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
					aria-label={`Show all ${tabs.length} open tabs`}
					onClick={() => {
						setSheetOpen(true);
					}}
					className="flex h-9 min-w-9 shrink-0 touch-manipulation cursor-pointer items-center justify-center gap-1 rounded-lg border border-sidebar-border bg-sidebar px-2 text-[13px] font-semibold tabular-nums text-sidebar-foreground shadow-raised active:bg-sidebar-accent"
				>
					{tabs.length}
					<MoreHorizontal className="size-4 text-sidebar-muted" />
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
				/>
			</div>
		);
	}

	return (
		<div className="flex h-10 shrink-0 items-center gap-1 border-b border-border bg-sidebar/50 pl-2 pr-1.5">
			<nav
				aria-label="Open conversations"
				className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				{tabs.map((tab, index) => (
					<DesktopTab
						key={tab.threadId}
						tab={tab}
						active={index === activeIndex}
						groups={tabActions(tabs, index, close)}
						onClose={() => {
							close([tab.threadId]);
						}}
						tabRef={(element) => {
							if (element) tabElements.current.set(tab.threadId, element);
							else tabElements.current.delete(tab.threadId);
						}}
					/>
				))}
			</nav>
			<DropdownMenuPrimitive.Root>
				<DropdownMenuPrimitive.Trigger asChild>
					<button
						type="button"
						aria-label="Tab options"
						title="Tab options"
						className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground data-[state=open]:bg-hover data-[state=open]:text-foreground dark:hover:bg-white/10 dark:data-[state=open]:bg-white/10"
					>
						<MoreHorizontal className="size-4" />
					</button>
				</DropdownMenuPrimitive.Trigger>
				<TabMenuContent groups={tabActions(tabs, activeIndex, close)} />
			</DropdownMenuPrimitive.Root>
		</div>
	);
}
