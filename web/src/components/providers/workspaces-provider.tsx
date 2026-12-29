"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { NoWorkspaceScreen } from "@/components/layout/no-workspace-screen";
import { WorkspaceEventsProvider } from "@/components/providers/workspace-events-provider";
import { useRecentThreadsPoll } from "@/hooks/use-recent-threads-poll";
import { useWorkspaceResourcesSync } from "@/hooks/use-workspace-resources-sync";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useTriggersStore } from "@/stores/triggers-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";

let bootstrap: Promise<void> | null = null;

async function bootstrapProtectedApp(hydrate: () => Promise<void>): Promise<void> {
	await hydrate();
	const { isInitialized, activeWorkspaceId } = useWorkspacesStore.getState();
	if (!isInitialized || activeWorkspaceId === null) return;

	await Promise.allSettled([
		useAgentsStore.getState().fetchAgents(),
		useThreadsStore.getState().fetchThreads(),
		useThreadTagsStore.getState().fetchTags(),
		useProjectsStore.getState().fetchProjects(),
		useTriggersStore.getState().fetchTriggers(),
		useMcpServersStore.getState().fetchMcpServers(),
		useSkillsStore.getState().fetchSkills(),
		useAppearanceStore.getState().fetchAppearance(),
	]);
}

export function FullPageLoader() {
	const t = useTranslations("providers.workspaces");
	return (
		<div
			role="status"
			aria-live="polite"
			aria-label={t("loadingLabel")}
			className="fixed inset-0 z-[100] flex min-h-svh items-center justify-center bg-background"
		>
			<div className="flex flex-col items-center">
				<span className="size-10 animate-spin rounded-full border-2 border-brand/15 border-t-brand motion-reduce:animate-none dark:border-white/10 dark:border-t-panel-terminal" />
				<p className="mt-3 text-[11px] font-medium text-meta dark:text-panel-dim">
					{t("loading")}
				</p>
			</div>
		</div>
	);
}

export function WorkspacesProvider({ children }: { children: React.ReactNode }) {
	const hydrate = useWorkspacesStore((state) => state.hydrate);
	const hasNoWorkspace = useWorkspacesStore(
		(state) => state.isInitialized && state.activeWorkspaceId === null,
	);
	const [isReady, setIsReady] = useState(false);
	useRecentThreadsPoll(isReady && !hasNoWorkspace);
	useWorkspaceResourcesSync();

	useEffect(() => {
		let active = true;
		bootstrap ??= bootstrapProtectedApp(hydrate);
		void bootstrap
			.catch((error: unknown) => {
				console.error("Failed to bootstrap the protected app:", error);
			})
			.finally(() => {
				if (active) setIsReady(true);
			});
		return () => {
			active = false;
		};
	}, [hydrate]);

	if (!isReady) return <FullPageLoader />;
	if (hasNoWorkspace) return <NoWorkspaceScreen />;
	return <WorkspaceEventsProvider>{children}</WorkspaceEventsProvider>;
}
