"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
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

export type TabLabelKey =
	| "general"
	| "appearance"
	| "notifications"
	| "keyboard"
	| "computer"
	| "profile"
	| "security"
	| "connectedAccounts"
	| "memories"
	| "threads"
	| "tokens"
	| "advanced"
	| "about"
	| "models"
	| "sandboxes"
	| "authentication"
	| "messaging"
	| "observability"
	| "branding";

export type TabShortLabelKey =
	| "appearance"
	| "notifications"
	| "keyboard"
	| "connectedAccounts"
	| "tokens"
	| "authentication"
	| "observability";

export type TabGroupKey = "account" | "app" | "ai" | "access" | "integrations" | "workspace";

export interface TabDefinition {
	key: string;
	labelKey: TabLabelKey;
	shortLabelKey?: TabShortLabelKey;
	icon: LucideIcon;
	/** Nav group heading; the first group has none. */
	groupKey?: TabGroupKey;
	/** Extra words the settings search matches, besides the translated ones. */
	keywords?: string;
}

export const PROFILE_TABS: TabDefinition[] = [
	{
		key: "general",
		labelKey: "general",
		icon: SlidersHorizontal,
		keywords: "send shortcut enter agent steps reasoning external links onboarding",
	},
	{
		key: "appearance",
		labelKey: "appearance",
		shortLabelKey: "appearance",
		icon: Palette,
		keywords: "theme dark light system",
	},
	{
		key: "notifications",
		labelKey: "notifications",
		shortLabelKey: "notifications",
		icon: Bell,
		keywords: "browser push sound response",
	},
	{
		key: "keyboard",
		labelKey: "keyboard",
		shortLabelKey: "keyboard",
		icon: Keyboard,
		keywords: "shortcuts hotkeys",
	},
	{
		key: "computer",
		labelKey: "computer",
		icon: Monitor,
		keywords: "approval allow deny shell commands files system",
	},
	{
		key: "information",
		labelKey: "profile",
		icon: UserRound,
		groupKey: "account",
		keywords: "name email photo avatar activity stats tokens streak",
	},
	{
		key: "security",
		labelKey: "security",
		icon: ShieldCheck,
		groupKey: "account",
		keywords: "password two-factor 2fa authenticator backup codes",
	},
	{
		key: "connected-accounts",
		labelKey: "connectedAccounts",
		shortLabelKey: "connectedAccounts",
		icon: Link2,
		groupKey: "account",
		keywords: "slack telegram whatsapp chatgpt claude subscription mcp oauth",
	},
	{
		key: "memories",
		labelKey: "memories",
		icon: Brain,
		groupKey: "account",
		keywords: "memory",
	},
	{
		key: "threads",
		labelKey: "threads",
		icon: MessagesSquare,
		groupKey: "account",
		keywords: "conversations archive",
	},
	{
		key: "tokens",
		labelKey: "tokens",
		shortLabelKey: "tokens",
		icon: KeyRound,
		groupKey: "account",
		keywords: "api personal access token pat developer",
	},
	{
		key: "advanced",
		labelKey: "advanced",
		icon: Wrench,
		groupKey: "app",
		keywords:
			"environment variables env step limit recursion timeout duration retention logs debug server",
	},
	{
		key: "about",
		labelKey: "about",
		icon: Info,
		groupKey: "app",
		keywords: "version license github",
	},
];

export const ADMIN_TABS: TabDefinition[] = [
	{
		key: "models",
		labelKey: "models",
		icon: Cpu,
		groupKey: "ai",
		keywords: "llm provider api key openai anthropic ollama default quick",
	},
	{
		key: "sandboxes",
		labelKey: "sandboxes",
		icon: Container,
		groupKey: "ai",
		keywords: "code execution daytona opensandbox",
	},
	{
		key: "authentication",
		labelKey: "authentication",
		shortLabelKey: "authentication",
		icon: LockKeyhole,
		groupKey: "access",
		keywords: "google oauth 2fa two-factor",
	},
	{
		key: "messaging",
		labelKey: "messaging",
		icon: MessageCircle,
		groupKey: "integrations",
		keywords: "slack telegram whatsapp",
	},
	{
		key: "observability",
		labelKey: "observability",
		shortLabelKey: "observability",
		icon: Activity,
		groupKey: "integrations",
		keywords: "langfuse traces",
	},
	{
		key: "appearance",
		labelKey: "branding",
		icon: SwatchBook,
		groupKey: "workspace",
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
			({ key, labelKey, shortLabelKey, icon }) => ({
				key,
				labelKey,
				shortLabelKey,
				icon,
				href: `/settings?tab=profile&section=${key}`,
				active: profileSection === key,
			}),
		);
	}
	if (!isAdmin) return [];
	return ADMIN_TABS.filter(({ key }) => isSettingsTabAvailable(key)).map(
		({ key, labelKey, shortLabelKey, icon }) => ({
			key,
			labelKey,
			shortLabelKey,
			icon,
			href: `/settings?tab=${key}`,
			active: tab === key,
		}),
	);
}

export interface SettingsTabBarItem {
	key: string;
	/** Full section name, read by screen readers instead of `shortLabelKey`. */
	labelKey: TabLabelKey;
	/** Compact caption under the icon; defaults to `labelKey`. */
	shortLabelKey?: TabShortLabelKey;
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
	const t = useTranslations("settings.tabs");
	if (items.length === 0) return null;
	return (
		<nav
			aria-label={label}
			data-settings-tab-bar=""
			className="shrink-0 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
		>
			<ul className="flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				{items.map(({ key, labelKey, shortLabelKey, icon: Icon, href, active }) => (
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
								{shortLabelKey ? t(`shortLabels.${shortLabelKey}`) : t(`labels.${labelKey}`)}
							</span>
							<span className="sr-only">{t(`labels.${labelKey}`)}</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
