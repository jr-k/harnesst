"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
	Info,
	LogOut,
	MessagesSquare,
	Settings,
	UserRound,
	type LucideIcon,
} from "lucide-react";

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
import { threadTabHref } from "@/lib/thread-tabs";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useThreadTabsStore } from "@/stores/thread-tabs-store";
import { useUserStore } from "@/stores/user-store";

const railItemClass = (active: boolean) =>
	cn(
		"relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
		active
			? "border-black/[0.06] bg-chrome-accent text-chrome-foreground dark:border-white/[0.07]"
			: "border-transparent text-chrome-muted hover:bg-chrome-accent hover:text-chrome-foreground",
	);

function RailTip({
	label,
	children,
}: {
	label: string;
	children: React.ReactElement;
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent side="right" sideOffset={8}>
				{label}
			</TooltipContent>
		</Tooltip>
	);
}

function RailLink({
	href,
	label,
	icon: Icon,
	active,
}: {
	href: string;
	label: string;
	icon: LucideIcon;
	active: boolean;
}) {
	return (
		<RailTip label={label}>
			<Link
				href={href}
				aria-label={label}
				aria-current={active ? "page" : undefined}
				className={railItemClass(active)}
			>
				<Icon className="size-[18px]" strokeWidth={1.75} />
			</Link>
		</RailTip>
	);
}

/** Desktop window rail: brand, sections, workspace and account. */
export function AppRail() {
	const pathname = usePathname();
	const router = useRouter();
	const { open, setOpen } = useSidebar();
	const appearance = useAppearanceStore((state) => state.appearance);
	const agents = useAgentsStore((state) => state.agents);
	const { user, logout } = useUserStore();
	const themeMenuItem = useThemeMenuItem();
	const [aboutOpen, setAboutOpen] = useState(false);
	const isChat = CHAT_ROUTE.test(pathname);

	const navigateTo = (href: string) => {
		void navigateWithUnsavedChanges(() => {
			router.push(href);
		});
	};

	const openConversations = () => {
		if (isChat) {
			setOpen(!open);
			return;
		}
		setOpen(true);
		const { tabs, activeThreadId } = useThreadTabsStore.getState();
		const tab =
			tabs.find((candidate) => candidate.threadId === activeThreadId) ??
			tabs.at(-1);
		if (tab) {
			navigateTo(threadTabHref(tab));
			return;
		}
		const agent = agents.find((candidate) => candidate.isDefault) ?? agents.at(0);
		navigateTo(agent ? `/agents/${agent.id}/chat` : "/agents");
	};

	return (
		<nav
			aria-label="Main"
			className="hidden w-[60px] shrink-0 flex-col items-center gap-1 pt-2 pb-3 md:flex"
		>
			<Link
				href="/"
				aria-label="Home"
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

			<RailTip label={isChat && open ? "Hide conversations" : "Conversations"}>
				<button
					type="button"
					aria-label="Conversations"
					aria-pressed={isChat}
					onClick={openConversations}
					className={railItemClass(isChat)}
				>
					<MessagesSquare className="size-[18px]" strokeWidth={1.75} />
				</button>
			</RailTip>
			{navItems.map((item) => (
				<RailLink
					key={item.href}
					href={item.href}
					label={item.title}
					icon={item.icon}
					active={isNavItemActive(item, pathname)}
				/>
			))}

			<div className="mt-auto flex flex-col items-center gap-2">
				<WorkspaceSwitcher compact />
				<RailLink
					href="/settings"
					label="Settings"
					icon={Settings}
					active={pathname.startsWith("/settings")}
				/>
				<DropdownMenu
					trigger={
						<button
							type="button"
							aria-label={user?.name || "User"}
							title={user?.name || "User"}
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
							label: "Profile",
							icon: <UserRound />,
							onClick: () => {
								navigateTo("/settings?tab=profile");
							},
						},
						{
							label: "Settings",
							icon: <Settings />,
							onClick: () => {
								navigateTo("/settings");
							},
						},
						{
							label: "About",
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
										label: "Log out",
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
