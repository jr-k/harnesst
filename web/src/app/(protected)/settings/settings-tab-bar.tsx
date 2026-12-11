"use client";

import Link from "next/link";
import {
	Activity,
	Bell,
	Brain,
	Container,
	Cpu,
	Info,
	Keyboard,
	KeyRound,
	Link2,
	LockKeyhole,
	MessageCircle,
	MessagesSquare,
	Monitor,
	Palette,
	ShieldCheck,
	SlidersHorizontal,
	SwatchBook,
	UserRound,
	Wrench,
	type LucideIcon,
} from "lucide-react";
import { isDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";

export interface TabDefinition {
	key: string;
	label: string;
	shortLabel?: string;
	icon: LucideIcon;
	/** Nav group heading; the first group has none. */
	group?: string;
	/** Extra words the settings search matches. */
	keywords?: string;
}

export const PROFILE_TABS: TabDefinition[] = [
	{
		key: "general",
		label: "General",
		icon: SlidersHorizontal,
		keywords: "send shortcut enter agent steps reasoning external links onboarding",
	},
	{
		key: "appearance",
		label: "Appearance",
		shortLabel: "Theme",
		icon: Palette,
		keywords: "theme dark light system",
	},
	{
		key: "notifications",
		label: "Notifications",
		shortLabel: "Alerts",
		icon: Bell,
		keywords: "browser push sound response",
	},
	{
		key: "keyboard",
		label: "Keyboard",
		shortLabel: "Keys",
		icon: Keyboard,
		keywords: "shortcuts hotkeys",
	},
	{
		key: "computer",
		label: "Computer",
		icon: Monitor,
		keywords: "approval allow deny shell commands files system",
	},
	{
		key: "information",
		label: "Profile",
		icon: UserRound,
		group: "Account",
		keywords: "name email photo avatar activity stats tokens streak",
	},
	{
		key: "security",
		label: "Security",
		icon: ShieldCheck,
		group: "Account",
		keywords: "password two-factor 2fa authenticator backup codes",
	},
	{
		key: "connected-accounts",
		label: "Connected accounts",
		shortLabel: "Accounts",
		icon: Link2,
		group: "Account",
		keywords: "slack telegram whatsapp chatgpt claude subscription mcp oauth",
	},
	{
		key: "memories",
		label: "Memories",
		icon: Brain,
		group: "Account",
		keywords: "memory",
	},
	{
		key: "threads",
		label: "Threads",
		icon: MessagesSquare,
		group: "Account",
		keywords: "conversations archive",
	},
	{
		key: "tokens",
		label: "Access tokens",
		shortLabel: "Tokens",
		icon: KeyRound,
		group: "Account",
		keywords: "api personal access token pat developer",
	},
	{
		key: "advanced",
		label: "Advanced",
		icon: Wrench,
		group: "App",
		keywords:
			"environment variables env step limit recursion timeout duration retention logs debug server",
	},
	{
		key: "about",
		label: "About",
		icon: Info,
		group: "App",
		keywords: "version license github",
	},
];

export const ADMIN_TABS: TabDefinition[] = [
	{
		key: "models",
		label: "Models",
		icon: Cpu,
		group: "AI",
		keywords: "llm provider api key openai anthropic ollama default quick",
	},
	{
		key: "sandboxes",
		label: "Sandboxes",
		icon: Container,
		group: "AI",
		keywords: "code execution daytona opensandbox",
	},
	{
		key: "authentication",
		label: "Authentication",
		shortLabel: "Sign-in",
		icon: LockKeyhole,
		group: "Access",
		keywords: "google oauth 2fa two-factor",
	},
	{
		key: "messaging",
		label: "Messaging",
		icon: MessageCircle,
		group: "Integrations",
		keywords: "slack telegram whatsapp",
	},
	{
		key: "observability",
		label: "Observability",
		shortLabel: "Tracing",
		icon: Activity,
		group: "Integrations",
		keywords: "langfuse traces",
	},
	{
		key: "appearance",
		label: "Branding",
		icon: SwatchBook,
		group: "Workspace",
		keywords: "name logo appearance badge",
	},
];

// Password, two-factor, sign-in methods and webhook-based messaging channels
// need accounts or a public URL, which the desktop app has neither of.
const DESKTOP_HIDDEN_TABS = new Set(["security", "authentication", "messaging"]);
// The local server's environment, which only the desktop app starts.
const DESKTOP_ONLY_TABS = new Set(["advanced"]);

export function isSettingsTabAvailable(key: string): boolean {
	return isDesktop ? !DESKTOP_HIDDEN_TABS.has(key) : !DESKTOP_ONLY_TABS.has(key);
}

/** Tabs for the page's current family: every personal section, or the
 * workspace settings tabs, which only admins can reach. */
export function settingsTabBarItems({
	tab,
	profileSection,
	isAdmin,
}: {
	tab: string;
	profileSection: string;
	isAdmin: boolean;
}): SettingsTabBarItem[] {
	if (tab === "profile") {
		return PROFILE_TABS.filter(({ key }) => isSettingsTabAvailable(key)).map(
			({ key, label, shortLabel, icon }) => ({
				key,
				label,
				shortLabel,
				icon,
				href: `/settings?tab=profile&section=${key}`,
				active: profileSection === key,
			}),
		);
	}
	if (!isAdmin) return [];
	return ADMIN_TABS.filter(({ key }) => isSettingsTabAvailable(key)).map(
		({ key, label, shortLabel, icon }) => ({
			key,
			label,
			shortLabel,
			icon,
			href: `/settings?tab=${key}`,
			active: tab === key,
		}),
	);
}

export interface SettingsTabBarItem {
	key: string;
	/** Full section name, read by screen readers instead of `shortLabel`. */
	label: string;
	/** Compact caption under the icon; defaults to `label`. */
	shortLabel?: string;
	icon: LucideIcon;
	href: string;
	active: boolean;
}

/**
 * Bottom tab bar for the settings page below `lg`, where the left nav is
 * hidden. It is the last row of the page's flex column rather than a fixed
 * overlay, so the scrolling content always ends above it and it never covers
 * the off-canvas sidebar or any global navigation. It scrolls sideways when
 * the tabs do not fit.
 */
export function SettingsTabBar({
	label,
	items,
}: {
	label: string;
	items: SettingsTabBarItem[];
}) {
	if (items.length === 0) return null;
	return (
		<nav
			aria-label={label}
			data-settings-tab-bar=""
			className="shrink-0 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
		>
			<ul className="flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				{items.map(({ key, label: itemLabel, shortLabel, icon: Icon, href, active }) => (
					<li key={key} className="min-w-[68px] flex-1">
						<Link
							href={href}
							replace
							scroll={false}
							aria-current={active ? "page" : undefined}
							className={cn(
								"relative flex min-h-14 w-full flex-col items-center justify-center gap-1 pt-1.5 pb-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/25",
								active
									? "text-foreground dark:text-foreground"
									: "text-meta hover:text-foreground dark:text-panel-dim dark:hover:text-panel-body",
							)}
						>
							<span
								aria-hidden
								className={cn(
									"absolute inset-x-2 top-0 h-0.5 rounded-b-full",
									active ? "bg-foreground" : "bg-transparent",
								)}
							/>
							<span
								aria-hidden
								className={cn(
									"flex h-6 w-10 max-w-full items-center justify-center rounded-full transition-colors",
									active && "bg-hover dark:bg-white/10",
								)}
							>
								<Icon className="size-[17px]" />
							</span>
							<span
								aria-hidden
								className={cn(
									"line-clamp-2 w-full text-center text-[9px] leading-[1.15] break-words",
									active ? "font-semibold" : "font-medium",
								)}
							>
								{shortLabel ?? itemLabel}
							</span>
							<span className="sr-only">{itemLabel}</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
