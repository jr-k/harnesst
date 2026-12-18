import {
	AlarmClock,
	Bot,
	ChartColumn,
	ScrollText,
	Server,
	Users,
	type LucideIcon,
} from "lucide-react";
import { isDesktop } from "@/lib/desktop";

export type NavTitleKey =
	| "agents"
	| "triggers"
	| "mcpServers"
	| "skills"
	| "usage"
	| "users";

export interface NavItem {
	/** Message key in `layout.nav`. */
	titleKey: NavTitleKey;
	href: string;
	icon: LucideIcon;
	match?: "prefix";
}

export const navItems: NavItem[] = [
	{ titleKey: "agents", href: "/agents", icon: Bot },
	{ titleKey: "triggers", href: "/triggers", icon: AlarmClock, match: "prefix" },
	{
		titleKey: "mcpServers",
		href: "/mcp-servers",
		icon: Server,
		match: "prefix",
	},
	{ titleKey: "skills", href: "/skills", icon: ScrollText, match: "prefix" },
	{ titleKey: "usage", href: "/usage", icon: ChartColumn },
	...(isDesktop
		? []
		: [{ titleKey: "users" as const, href: "/users", icon: Users }]),
];

export const CHAT_ROUTE = /^\/agents\/[^/]+\/chat(\/|$)/;
const CHAT_AGENT_ROUTE = /^\/agents\/([^/]+)\/chat(\/|$)/;
const PROJECTS_ROUTE = /^\/projects(\/|$)/;
const CODE_ROUTE = /^\/code(\/|$)/;

export function isNavItemActive(item: NavItem, pathname: string): boolean {
	if (item.href === "/agents") {
		return pathname === "/agents" || /^\/agents\/[^/]+(\/threads)?$/.test(pathname);
	}
	return item.match === "prefix"
		? pathname === item.href || pathname.startsWith(`${item.href}/`)
		: pathname === item.href;
}

/** Routes that keep the conversation list open beside the page. */
export function showsThreadPanel(pathname: string): boolean {
	return (
		CHAT_ROUTE.test(pathname) ||
		PROJECTS_ROUTE.test(pathname) ||
		CODE_ROUTE.test(pathname)
	);
}

export function chatRouteAgentId(pathname: string): string | null {
	const match = CHAT_AGENT_ROUTE.exec(pathname);
	return match ? decodeURIComponent(match[1]) : null;
}

const PAGE_TITLES = [
	[/^\/agents\/new$/, "newAgent"],
	[/^\/agents\/[^/]+\/threads$/, "agentThreads"],
	[/^\/agents\/[^/]+$/, "agent"],
	[/^\/agents$/, "agents"],
	[/^\/triggers\/new$/, "newTrigger"],
	[/^\/triggers/, "triggers"],
	[/^\/mcp-servers\/add/, "addMcpServer"],
	[/^\/mcp-servers/, "mcpServers"],
	[/^\/skills/, "skills"],
	[/^\/usage/, "usage"],
	[/^\/users/, "users"],
	[/^\/projects/, "projects"],
	[/^\/code/, "code"],
	[/^\/notifications/, "notifications"],
	[/^\/settings/, "settings"],
] as const;

export type PageTitleKey = (typeof PAGE_TITLES)[number][1];

/** Message key in `layout.pageTitles`. */
export function pageTitle(pathname: string): PageTitleKey | null {
	return PAGE_TITLES.find(([pattern]) => pattern.test(pathname))?.[1] ?? null;
}
