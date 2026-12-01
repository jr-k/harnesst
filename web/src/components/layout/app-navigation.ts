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

export interface NavItem {
	title: string;
	href: string;
	icon: LucideIcon;
	match?: "prefix";
}

export const navItems: NavItem[] = [
	{ title: "Agents", href: "/agents", icon: Bot },
	{ title: "Triggers", href: "/triggers", icon: AlarmClock, match: "prefix" },
	{ title: "MCP servers", href: "/mcp-servers", icon: Server, match: "prefix" },
	{ title: "Skills", href: "/skills", icon: ScrollText, match: "prefix" },
	{ title: "Usage", href: "/usage", icon: ChartColumn },
	...(isDesktop ? [] : [{ title: "Users", href: "/users", icon: Users }]),
];

export const CHAT_ROUTE = /^\/agents\/[^/]+\/chat(\/|$)/;
const CHAT_AGENT_ROUTE = /^\/agents\/([^/]+)\/chat(\/|$)/;
const PROJECTS_ROUTE = /^\/projects(\/|$)/;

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
	return CHAT_ROUTE.test(pathname) || PROJECTS_ROUTE.test(pathname);
}

export function chatRouteAgentId(pathname: string): string | null {
	const match = CHAT_AGENT_ROUTE.exec(pathname);
	return match ? decodeURIComponent(match[1]) : null;
}

const PAGE_TITLES: [RegExp, string][] = [
	[/^\/agents\/new$/, "New agent"],
	[/^\/agents\/[^/]+\/threads$/, "Agent threads"],
	[/^\/agents\/[^/]+$/, "Agent"],
	[/^\/agents$/, "Agents"],
	[/^\/triggers\/new$/, "New trigger"],
	[/^\/triggers/, "Triggers"],
	[/^\/mcp-servers\/add/, "Add MCP server"],
	[/^\/mcp-servers/, "MCP servers"],
	[/^\/skills/, "Skills"],
	[/^\/usage/, "Usage"],
	[/^\/users/, "Users"],
	[/^\/projects/, "Projects"],
	[/^\/notifications/, "Notifications"],
	[/^\/settings/, "Settings"],
];

export function pageTitle(pathname: string): string | null {
	return PAGE_TITLES.find(([pattern]) => pattern.test(pathname))?.[1] ?? null;
}
