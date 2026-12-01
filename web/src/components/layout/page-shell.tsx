"use client";

import { usePathname } from "next/navigation";

import { CHAT_ROUTE } from "@/components/layout/app-navigation";
import { ChatHeader } from "@/components/layout/chat-header";
import { SupervisionBanner } from "@/components/layout/supervision-banner";
import { ThreadTabBar } from "@/components/layout/thread-tab-bar";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { useUserStore } from "@/stores/user-store";
import { cn } from "@/lib/utils";

// Chat is the only surface that keeps the floating card; workspace list
// pages own their full-height chrome (top bar + scroll) via WorkspacePage,
// the agent editor (/agents/new, /agents/{id}) its own two-panel shell, and
// the MCP server subpages (add / custom / detail) their SubpageHeader shell;
// every other route renders in the default padded scroll container.
const WORKSPACE_ROUTE = /^\/(agents|users)$/;
const AGENT_THREADS_ROUTE = /^\/agents\/[^/]+\/threads$/;
const AGENT_EDITOR_ROUTE = /^\/agents\/[^/]+$/;
const MCP_SERVERS_ROUTE = /^\/mcp-servers(\/|$)/;
const TRIGGERS_ROUTE = /^\/triggers(\/|$)/;
const PROJECTS_ROUTE = /^\/projects\/[^/]+(\/|$)/;
const SETTINGS_ROUTE = /^\/settings(\/|$)/;

export function PageShell({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const { isMobile } = useSidebar();
	const isSupervising = useUserStore(
		(state) => Boolean(state.user?.supervision),
	);
	const isChat = CHAT_ROUTE.test(pathname);
	const isWorkspace =
		WORKSPACE_ROUTE.test(pathname) ||
		AGENT_THREADS_ROUTE.test(pathname) ||
		AGENT_EDITOR_ROUTE.test(pathname) ||
		MCP_SERVERS_ROUTE.test(pathname) ||
		TRIGGERS_ROUTE.test(pathname) ||
		PROJECTS_ROUTE.test(pathname) ||
		SETTINGS_ROUTE.test(pathname);

	return (
		<>
			{/* Below md the sidebar is an off-canvas sheet that needs an
			    out-of-sheet control to reopen it; desktop uses the window rail. */}
			{!isChat && (
				<SidebarTrigger
					className={cn(
						"fixed left-3 z-50 size-9 cursor-pointer rounded-lg border border-sidebar-border bg-sidebar shadow-raised md:hidden",
						isSupervising ? "top-[51px]" : "top-[7px]",
					)}
				/>
			)}

			{/* Every main is `relative` so no absolutely positioned descendant can
			    fall back to the viewport as containing block, escape the shell's
			    overflow and make the document scroll behind the page. On desktop
			    the main fills the window card instead of the viewport. */}
			{isChat ? (
				<main className="relative flex h-svh min-w-0 flex-1 flex-col overflow-hidden bg-background md:h-full">
					<SupervisionBanner />
					{/* Desktop shows the tabs and the header in the title bar. */}
					{isMobile && <ThreadTabBar />}
					{isMobile && <ChatHeader />}
					<div className="flex flex-1 flex-col min-h-0 overflow-hidden">
						{children}
					</div>
				</main>
			) : isWorkspace ? (
				<main className="relative flex h-svh min-w-0 flex-1 flex-col overflow-hidden md:h-full">
					<SupervisionBanner />
					<div className="flex min-h-0 flex-1 overflow-hidden [&>*]:!h-full">
						{children}
					</div>
				</main>
			) : (
				<main className="relative flex h-svh min-w-0 flex-1 flex-col overflow-hidden md:h-full">
					<SupervisionBanner />
					<div className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&>*]:!h-full [&::-webkit-scrollbar]:hidden">
						{children}
					</div>
				</main>
			)}
		</>
	);
}
