import { cookies } from "next/headers";

import { SidebarProvider } from "@/components/ui/sidebar";
import { AppRail } from "@/components/layout/app-rail";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppTitleBar } from "@/components/layout/app-title-bar";
import { CommandPalette } from "@/components/layout/command-palette";
import { PageShell } from "@/components/layout/page-shell";
import { ThreadTagsDialog } from "@/components/threads/thread-tags-dialog";
import { WorkspacesProvider } from "@/components/providers/workspaces-provider";
import { McpOAuthProvider } from "@/components/providers/mcp-oauth-provider";
import { PromptInputProvider } from "@/components/ai-elements/prompt-input";
import { WebPushProvider } from "@/components/providers/web-push-provider";
import { PreferencesOnboardingProvider } from "@/components/providers/preferences-onboarding-provider";

export default async function ProtectedLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const cookieStore = await cookies();
	const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

	return (
		<WorkspacesProvider>
			<WebPushProvider>
				<PreferencesOnboardingProvider>
					<McpOAuthProvider>
						<PromptInputProvider>
							<SidebarProvider
								defaultOpen={defaultOpen}
								className="bg-chrome md:h-svh md:overflow-hidden"
							>
								<AppRail />
								<div className="flex min-w-0 flex-1 flex-col">
									<AppTitleBar />
									<div className="relative flex min-h-0 flex-1 bg-background md:mr-2 md:mb-2 md:overflow-hidden md:rounded-[14px] md:border md:border-black/[0.07] md:shadow-[0_1px_3px_rgba(0,0,0,0.05)] md:dark:border-white/[0.08]">
										<AppSidebar />
										<PageShell>{children}</PageShell>
									</div>
								</div>
							</SidebarProvider>
							<ThreadTagsDialog />
							<CommandPalette />
						</PromptInputProvider>
					</McpOAuthProvider>
				</PreferencesOnboardingProvider>
			</WebPushProvider>
		</WorkspacesProvider>
	);
}
