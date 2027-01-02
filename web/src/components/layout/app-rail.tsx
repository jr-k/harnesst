"use client";

import { useEffect, useEffectEvent, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
	Info,
	LogOut,
	MessagesSquare,
	Search,
	Settings,
	UserRound,
	type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { AboutDialog } from "@/components/layout/app-sidebar/about-dialog";
import { WorkspaceSwitcher } from "@/components/layout/app-sidebar/workspace-switcher";
import {
	CHAT_ROUTE,
	isNavItemActive,
	navItems,
} from "@/components/layout/app-navigation";
import { useThemeMenuItem } from "@/components/layout/use-theme-menu-item";
import { BrandSymbol, usesDefaultBranding } from "@/components/brand-logo";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/ui/user-avatar";
import { navigateWithUnsavedChanges } from "@/hooks/use-unsaved-changes-warning";
import { appearanceLogoUrl } from "@/lib/api/resources/appearance";
import { isDesktop } from "@/lib/desktop";
import { pickNewConversationAgent } from "@/lib/new-conversation-agent";
import { threadTabHref } from "@/lib/thread-tabs";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useCommandPaletteStore } from "@/stores/command-palette-store";
import { useThreadTabsStore } from "@/stores/thread-tabs-store";
import { useUserStore } from "@/stores/user-store";

const railItemClass = (active: boolean) =>
	cn(
		"relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
		active
			? "border-black/[0.06] bg-chrome-accent text-chrome-foreground dark:border-white/[0.07]"
			: "border-transparent text-chrome-muted hover:bg-chrome-accent hover:text-chrome-foreground",
	);

/** Digit keys 1 to 9, by physical position so AZERTY layouts work too. */
function shortcutIndex(event: KeyboardEvent): number | null {
	if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
		return null;
	}
	const match = /^Digit([1-9])$/.exec(event.code);
	return match ? Number(match[1]) - 1 : null;
}

const HOLD_HINT_DELAY_MS = 600;

/** True while ⌘ or Ctrl has been held for a moment with no other key pressed. */
function useModifierHold(): boolean {
	const [held, setHeld] = useState(false);
	useEffect(() => {
		let timer: number | undefined;
		const reset = () => {
			window.clearTimeout(timer);
			timer = undefined;
			setHeld(false);
		};
		const start = () => {
			timer = window.setTimeout(() => {
				setHeld(true);
			}, HOLD_HINT_DELAY_MS);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
				reset();
				return;
			}
			const isModifier = event.key === "Meta" || event.key === "Control";
			if (!isModifier) {
				// The modifier never repeats its keydown, so a combo restarts the wait.
				reset();
				start();
				return;
			}
			if (timer === undefined) start();
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === "Meta" || event.key === "Control") reset();
		};
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("keyup", onKeyUp);
		window.addEventListener("blur", reset);
		window.addEventListener("pointerdown", reset);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("keydown", onKeyDown);
			window.removeEventListener("keyup", onKeyUp);
			window.removeEventListener("blur", reset);
			window.removeEventListener("pointerdown", reset);
		};
	}, []);
	return held;
}

function ShortcutBadge({ index }: { index: number }) {
	return (
		<span
			aria-hidden
			className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-[4px] bg-[#e2e2df] text-[9px] font-medium leading-none text-chrome-muted ring-1 ring-[#d6d6d3] animate-in fade-in-0 zoom-in-75 dark:bg-[#262626] dark:ring-[#333333]"
		>
			{index + 1}
		</span>
	);
}

function ShortcutHint({ shortcut }: { shortcut: string }) {
	const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
	return (
		<span className="ml-2 text-background/60">
			{isMac ? `⌘${shortcut}` : `Ctrl+${shortcut}`}
		</span>
	);
}

function RailTip({
	label,
	shortcut,
	children,
}: {
	label: string;
	/** A section's index, or a letter. */
	shortcut?: number | string;
	children: React.ReactElement;
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent side="right" sideOffset={8}>
				{label}
				{typeof shortcut === "string" && <ShortcutHint shortcut={shortcut} />}
				{typeof shortcut === "number" && shortcut < 9 && (
					<ShortcutHint shortcut={String(shortcut + 1)} />
				)}
			</TooltipContent>
		</Tooltip>
	);
}

function RailLink({
	href,
	label,
	icon: Icon,
	active,
	shortcut,
	showShortcut = false,
}: {
	href: string;
	label: string;
	icon: LucideIcon;
	active: boolean;
	shortcut?: number;
	showShortcut?: boolean;
}) {
	return (
		<RailTip label={label} shortcut={shortcut}>
			<Link
				href={href}
				// Section pages fetch their data in the browser, so their full
				// render is cheap to prefetch and the click paints at once.
				prefetch
				aria-label={label}
				aria-current={active ? "page" : undefined}
				className={railItemClass(active)}
			>
				<Icon className="size-[18px]" strokeWidth={1.75} />
				{showShortcut && shortcut !== undefined && shortcut < 9 && (
					<ShortcutBadge index={shortcut} />
				)}
			</Link>
		</RailTip>
	);
}

/** Desktop window rail: brand, sections, workspace and account. */
export function AppRail() {
	const tNav = useTranslations("layout.nav");
	const t = useTranslations("layout.rail");
	const tAccount = useTranslations("layout.account");
	const tc = useTranslations("common");
	const pathname = usePathname();
	const router = useRouter();
	const { open, setOpen } = useSidebar();
	const appearance = useAppearanceStore((state) => state.appearance);
	const { user, logout } = useUserStore();
	const canCreateAgents = !!user && user.role !== "member";
	const themeMenuItem = useThemeMenuItem();
	const [aboutOpen, setAboutOpen] = useState(false);
	const showShortcuts = useModifierHold();
	const isChat = CHAT_ROUTE.test(pathname);

	const navigateTo = (href: string) => {
		void navigateWithUnsavedChanges(() => {
			router.push(href);
		});
	};

	const showConversations = () => {
		setOpen(true);
		if (isChat) return;
		const { tabs, activeThreadId } = useThreadTabsStore.getState();
		const tab =
			tabs.find((candidate) => candidate.threadId === activeThreadId) ??
			tabs.at(-1);
		if (tab) {
			navigateTo(threadTabHref(tab));
			return;
		}
		void openFirstAgentChat();
	};

	const openFirstAgentChat = async () => {
		const store = useAgentsStore.getState();
		if (!store.isInitialized) await store.fetchAgents().catch(() => undefined);
		const { agents } = useAgentsStore.getState();
		const agent =
			(await pickNewConversationAgent(agents, user?.newConversationAgent)) ??
			agents.at(0);
		if (agent) {
			navigateTo(`/agents/${agent.id}/chat`);
			return;
		}
		toast.info(t("noAgentTitle"), {
			description: canCreateAgents ? t("noAgentCreate") : t("noAgentAsk"),
			action: canCreateAgents
				? {
						label: t("createAgent"),
						onClick: () => {
							navigateTo("/agents/new");
						},
					}
				: undefined,
		});
	};

	const openConversations = () => {
		if (isChat && open) {
			setOpen(false);
			return;
		}
		showConversations();
	};

	const onShortcut = useEffectEvent((event: KeyboardEvent) => {
		const index = shortcutIndex(event);
		if (index === null) return;
		if (index === 0) {
			event.preventDefault();
			showConversations();
			return;
		}
		const item = navItems.at(index - 1);
		if (!item) return;
		event.preventDefault();
		if (pathname !== item.href) navigateTo(item.href);
	});

	useEffect(() => {
		window.addEventListener("keydown", onShortcut);
		return () => {
			window.removeEventListener("keydown", onShortcut);
		};
	}, []);

	return (
		<nav
			aria-label={t("main")}
			className="hidden w-[60px] shrink-0 flex-col items-center gap-1 pt-2 pb-3 md:flex"
		>
			<Link
				href="/"
				aria-label={tAccount("home")}
				title={appearance.appName}
				className="mb-2 flex size-9 shrink-0 items-center justify-center rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				{!usesDefaultBranding(appearance) && appearance.logoRevision ? (
					// Browser-direct request avoids routing a workspace image
					// through Next's optimizer.
					// eslint-disable-next-line @next/next/no-img-element
					<img
						src={appearanceLogoUrl(appearance.logoRevision)}
						alt={appearance.appName}
						className="size-[26px] rounded-[7px] object-cover"
					/>
				) : (
					<BrandSymbol className="size-[26px]" />
				)}
			</Link>

			<RailTip label={tc("search")} shortcut="K">
				<button
					type="button"
					aria-label={tc("search")}
					aria-haspopup="dialog"
					onClick={() => {
						useCommandPaletteStore.getState().setOpen(true);
					}}
					className={railItemClass(false)}
				>
					<Search className="size-[18px]" strokeWidth={1.75} />
				</button>
			</RailTip>
			<RailTip
				label={isChat && open ? t("hideConversations") : t("conversations")}
				shortcut={0}
			>
				<button
					type="button"
					aria-label={t("conversations")}
					aria-pressed={isChat}
					onClick={openConversations}
					className={railItemClass(isChat)}
				>
					<MessagesSquare className="size-[18px]" strokeWidth={1.75} />
					{showShortcuts && <ShortcutBadge index={0} />}
				</button>
			</RailTip>
			{navItems.map((item, index) => (
				<RailLink
					key={item.href}
					href={item.href}
					label={tNav(item.titleKey)}
					icon={item.icon}
					active={isNavItemActive(item, pathname)}
					shortcut={index + 1}
					showShortcut={showShortcuts}
				/>
			))}

			<div className="mt-auto flex flex-col items-center gap-2">
				<WorkspaceSwitcher compact />
				<RailLink
					href="/settings"
					label={tc("settings")}
					icon={Settings}
					active={pathname.startsWith("/settings")}
				/>
				<DropdownMenu
					trigger={
						<button
							type="button"
							aria-label={user?.name || tAccount("user")}
							title={user?.name || tAccount("user")}
							className="flex size-9 cursor-pointer items-center justify-center rounded-full outline-none transition-shadow hover:ring-2 hover:ring-chrome-accent focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:ring-2 data-[state=open]:ring-chrome-accent"
						>
							<UserAvatar
								name={user?.name}
								pictureUrl={user?.pictureUrl}
								userId={user?.id}
								imageRevision={user?.imageRevision}
								className="size-8"
								fallbackClassName="bg-primary text-[11px] text-primary-foreground dark:bg-primary"
							/>
						</button>
					}
					side="right"
					align="end"
					sideOffset={12}
					className="min-w-56"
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
						...(isDesktop
							? []
							: [
									{ separator: true as const },
									{
										label: tAccount("logOut"),
										icon: <LogOut />,
										destructive: true,
										onClick: () => {
											void navigateWithUnsavedChanges(logout);
										},
									},
								]),
					]}
				/>
			</div>
			<AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
		</nav>
	);
}
