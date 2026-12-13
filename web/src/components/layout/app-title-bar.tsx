"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, PanelLeft } from "lucide-react";

import {
	CHAT_ROUTE,
	pageTitle,
	showsThreadPanel,
} from "@/components/layout/app-navigation";
import { ThreadTabBar } from "@/components/layout/thread-tab-bar";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

function TitleBarButton({
	label,
	onClick,
	className,
	children,
}: {
	label: string;
	onClick: () => void;
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<button
					type="button"
					aria-label={label}
					onClick={onClick}
					className={cn(
						"flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-chrome-muted outline-none transition-colors hover:bg-chrome-accent hover:text-chrome-foreground focus-visible:ring-2 focus-visible:ring-ring",
						className,
					)}
				>
					{children}
				</button>
			</TooltipTrigger>
			<TooltipContent side="bottom" sideOffset={6}>
				{label}
			</TooltipContent>
		</Tooltip>
	);
}

/**
 * Desktop window title bar above the content card: history controls, the
 * conversation panel toggle, then the open tabs (or the page title outside
 * chat). The chat actions sit below it, in the chat header.
 */
export function AppTitleBar() {
	const tPageTitles = useTranslations("layout.pageTitles");
	const t = useTranslations("layout.titleBar");
	const tc = useTranslations("common");
	const pathname = usePathname();
	const router = useRouter();
	const { open, isMobile, toggleSidebar } = useSidebar();
	if (isMobile) return null;

	const isChat = CHAT_ROUTE.test(pathname);
	const hasPanel = showsThreadPanel(pathname);
	const panelOpen = hasPanel && open;
	const titleKey = isChat ? null : pageTitle(pathname);
	const title = titleKey ? tPageTitles(titleKey) : null;

	return (
		<header className="hidden h-11 shrink-0 items-center gap-2 pr-2 md:flex">
			<div
				className={cn(
					"flex shrink-0 items-center gap-0.5",
					panelOpen && "w-(--sidebar-width) pr-2",
				)}
			>
				<TitleBarButton
					label={tc("back")}
					onClick={() => {
						router.back();
					}}
				>
					<ArrowLeft className="size-4" />
				</TitleBarButton>
				<TitleBarButton
					label={t("forward")}
					onClick={() => {
						router.forward();
					}}
				>
					<ArrowRight className="size-4" />
				</TitleBarButton>
				{hasPanel && (
					<TitleBarButton
						label={open ? t("hideConversations") : t("showConversations")}
						onClick={toggleSidebar}
						className={panelOpen ? "ml-auto" : "ml-1"}
					>
						<PanelLeft className="size-4" />
					</TitleBarButton>
				)}
			</div>
			{isChat ? (
				<div className="flex min-w-0 flex-1 items-center">
					<ThreadTabBar />
				</div>
			) : (
				title && (
					<span className="min-w-0 truncate pl-1 text-[13px] font-semibold text-chrome-foreground">
						{title}
					</span>
				)
			)}
		</header>
	);
}
