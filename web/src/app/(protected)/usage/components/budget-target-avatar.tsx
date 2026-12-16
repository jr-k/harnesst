"use client";

import {
	AlarmClock,
	Bot,
	Cpu,
	Factory,
	Folder,
	ScrollText,
	Server,
	User,
	Users,
	UsersRound,
	type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { ServerIconTile } from "@/app/(protected)/mcp-servers/components/server-icon-tile";
import { SkillAvatar } from "@/components/ui/skill-avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import { WorkspaceAvatar } from "@/components/ui/workspace-avatar";
import { VendorMark } from "@/components/usage/usage-badge";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { UsageBudgetScope, UsageBudgetTargetAppearance } from "@/types/usage";

const SCOPE_ICONS: Record<Exclude<UsageBudgetScope, "workspace">, LucideIcon> = {
	per_user: UsersRound,
	team: Users,
	user: User,
	agent: Bot,
	project: Folder,
	trigger: AlarmClock,
	model: Cpu,
	vendor: Factory,
	mcp: Server,
	skill: ScrollText,
};

function Slot({ children }: { children: ReactNode }) {
	return (
		<span className="flex size-[22px] shrink-0 items-center justify-center">{children}</span>
	);
}

function ActiveWorkspaceAvatar() {
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);
	return (
		<WorkspaceAvatar
			workspaceId={workspace?.id}
			name={workspace?.name}
			emoji={workspace?.emoji}
			color={workspace?.color}
			imageRevision={workspace?.imageRevision}
			size="xs"
			className="size-[22px] rounded-[6px] text-[11px]"
		/>
	);
}

/** The scope's line icon; the workspace's own avatar for workspace budgets. */
export function BudgetScopeIcon({ scope }: { scope: UsageBudgetScope }) {
	if (scope === "workspace") return <ActiveWorkspaceAvatar />;
	const Icon = SCOPE_ICONS[scope];
	return (
		<Slot>
			<Icon />
		</Slot>
	);
}

/** What a budget caps, drawn the way the rest of the app draws it. */
export function BudgetTargetAvatar({
	scope,
	targetKey,
	label,
	vendor,
	appearance,
}: {
	scope: UsageBudgetScope;
	targetKey: string | null;
	label: string;
	vendor: string | null;
	appearance: UsageBudgetTargetAppearance | null;
}) {
	const id = targetKey ?? undefined;
	switch (scope) {
		case "workspace":
			return <ActiveWorkspaceAvatar />;
		case "model":
		case "vendor":
			return (
				<Slot>
					<VendorMark vendor={vendor} />
				</Slot>
			);
		case "user":
			return (
				<UserAvatar
					name={label}
					pictureUrl={appearance?.pictureUrl}
					userId={id}
					imageRevision={appearance?.imageRevision}
					className="size-[22px] shrink-0"
					fallbackClassName="text-[9px]"
				/>
			);
		case "team":
			return (
				<Slot>
					<span
						className="size-2.5 rounded-full"
						style={{ backgroundColor: appearance?.color ?? "#78909C" }}
					/>
				</Slot>
			);
		case "agent":
			return (
				<AgentAvatar
					agentId={id}
					name={label}
					emoji={appearance?.emoji}
					color={appearance?.color}
					imageRevision={appearance?.imageRevision}
					size="2xs"
				/>
			);
		case "project":
			return (
				<Slot>
					<ProjectGlyph
						project={{
							id: targetKey ?? "",
							emoji: appearance?.emoji ?? null,
							color: appearance?.color ?? null,
							imageRevision: appearance?.imageRevision ?? null,
						}}
						className="size-[18px] text-[15px]"
						folderClassName="size-4 text-meta"
					/>
				</Slot>
			);
		case "mcp":
			return (
				<ServerIconTile
					serverId={id}
					name={label}
					iconUrl={appearance?.iconUrl}
					imageRevision={appearance?.imageRevision}
					size={26}
					className="size-[22px] rounded-[6px] text-[11px]"
				/>
			);
		case "skill":
			return (
				<SkillAvatar
					skillId={id}
					name={label}
					emoji={appearance?.emoji}
					color={appearance?.color}
					imageRevision={appearance?.imageRevision}
					size="xs"
					className="size-[22px] rounded-[6px] text-[11px]"
				/>
			);
		case "per_user":
		case "trigger": {
			const Icon = SCOPE_ICONS[scope];
			return (
				<Slot>
					<Icon className="size-4 text-meta dark:text-panel-dim" />
				</Slot>
			);
		}
	}
}
