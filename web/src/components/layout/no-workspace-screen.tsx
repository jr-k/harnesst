"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { AuthShell } from "@/components/auth/auth-shell";
import { CreateWorkspaceDialog } from "@/components/layout/app-sidebar/create-workspace-dialog";
import { WorkspaceAvatar } from "@/components/ui/workspace-avatar";
import { isDesktop } from "@/lib/desktop";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";

export function NoWorkspaceScreen() {
	const t = useTranslations("layout.noWorkspace");
	const user = useUserStore((state) => state.user);
	const logout = useUserStore((state) => state.logout);
	const workspaces = useWorkspacesStore((state) => state.workspaces);
	const selectWorkspace = useWorkspacesStore((state) => state.selectWorkspace);
	const [createOpen, setCreateOpen] = useState(false);
	const [selectingId, setSelectingId] = useState<string | null>(null);
	const canCreate =
		Boolean(user?.isInstanceOwner) ||
		Boolean(user?.canCreateWorkspace) ||
		workspaces.length === 0;

	const choose = async (workspaceId: string) => {
		setSelectingId(workspaceId);
		try {
			await selectWorkspace(workspaceId);
			window.location.assign("/");
		} catch {
			setSelectingId(null);
			toast.error(t("openError"));
		}
	};

	return (
		<>
			<AuthShell
				title={workspaces.length > 0 ? t("chooseTitle") : t("createTitle")}
				description={
					workspaces.length > 0
						? t("chooseDescription")
						: t("createDescription")
				}
				footer={
					isDesktop ? undefined : (
						<button
							type="button"
							onClick={() => {
								void logout();
							}}
							className="cursor-pointer font-semibold text-foreground hover:underline"
						>
							{t("signOut")}
						</button>
					)
				}
			>
				{workspaces.length > 0 && (
					<div className="flex flex-col gap-1 rounded-[12px] border border-border bg-card p-1.5">
						{workspaces.map((workspace) => (
							<button
								key={workspace.id}
								type="button"
								disabled={selectingId !== null}
								onClick={() => {
									void choose(workspace.id);
								}}
								className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2.5 text-left text-[13px] font-medium text-foreground outline-none transition-colors hover:bg-hover focus-visible:bg-hover disabled:cursor-default disabled:opacity-60 dark:hover:bg-white/5"
							>
								<WorkspaceAvatar
									workspaceId={workspace.id}
									name={workspace.name}
									emoji={workspace.emoji}
									color={workspace.color}
									imageRevision={workspace.imageRevision}
									size="xs"
								/>
								<span className="min-w-0 flex-1 truncate">{workspace.name}</span>
								{selectingId === workspace.id && (
									<Loader2 className="size-3.5 animate-spin text-meta" />
								)}
							</button>
						))}
					</div>
				)}
				{canCreate && (
					<button
						type="button"
						disabled={selectingId !== null}
						onClick={() => {
							setCreateOpen(true);
						}}
						className="flex w-fit shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[7px] bg-foreground px-4 py-2.5 text-[12.5px] font-semibold text-background hover:opacity-90 disabled:cursor-default disabled:opacity-50"
					>
						<Plus className="size-3.5" />
						{t("createWorkspace")}
					</button>
				)}
			</AuthShell>
			<CreateWorkspaceDialog open={createOpen} onOpenChange={setCreateOpen} />
		</>
	);
}
