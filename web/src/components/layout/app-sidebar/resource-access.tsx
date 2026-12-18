"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, LockKeyhole, Settings2, Users } from "lucide-react";

import type { DropdownItem } from "@/components/ui/dropdown-menu";
import * as teamsApi from "@/lib/api/resources/teams";
import { compareTeams } from "@/lib/teams";
import { cn } from "@/lib/utils";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { Team } from "@/types/users";
import type { ResourceVisibility, VisibilityFields } from "@/types/visibility";

const FALLBACK_TEAM_COLOR = "#78909C";

const VISIBILITY_ICON: Record<ResourceVisibility, typeof Users> = {
	personal: LockKeyhole,
	workspace: Building2,
	teams: Users,
};

function resolveTeams(teamIds: string[], teams: Team[]): Team[] {
	return teamIds
		.flatMap((teamId) => teams.find((team) => team.id === teamId) ?? [])
		.sort(compareTeams);
}

/** The active workspace's teams, to name the ones a resource is shared with. */
export function useWorkspaceTeams(): Team[] {
	const workspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
	const [teams, setTeams] = useState<Team[]>([]);
	useEffect(() => {
		let cancelled = false;
		// The active workspace, implicitly: naming it requires workspace admin.
		void teamsApi
			.listTeams()
			.then((nextTeams) => {
				if (!cancelled) setTeams(nextTeams);
			})
			.catch(() => {
				if (!cancelled) setTeams([]);
			});
		return () => {
			cancelled = true;
		};
	}, [workspaceId]);
	return teams;
}

/** Sits where the row's "more" button appears on hover: `className` hides it
 * then (`group-hover/<row>:opacity-0`). */
export function VisibilityIcon({
	resource,
	teams,
	className,
}: {
	resource: VisibilityFields;
	teams: Team[];
	className?: string;
}) {
	const t = useTranslations("layout.projectsTree.visibility");
	const { visibility, teamIds } = resource;
	const Icon = VISIBILITY_ICON[visibility];
	const selectedTeams = visibility === "teams" ? resolveTeams(teamIds, teams) : [];
	const detail =
		visibility === "personal"
			? t("personal")
			: visibility === "teams"
				? selectedTeams.length > 0
					? t("teamsNamed", {
							teams: selectedTeams.map((team) => team.name).join(", "),
						})
					: t("teams")
				: t("workspace");
	return (
		<span
			aria-label={detail}
			title={detail}
			className={cn(
				"pointer-events-none absolute right-1 flex size-6 items-center justify-center text-sidebar-muted transition-opacity",
				className,
			)}
		>
			<span className="flex items-center gap-0.5">
				<Icon className="size-3.5" />
				{visibility === "teams" && teamIds.length > 0 && (
					<span className="flex -space-x-0.5" aria-hidden="true">
						{teamIds
							.map((id) => ({ id, team: teams.find((candidate) => candidate.id === id) }))
							.sort((a, b) => compareTeams(a.team, b.team))
							.slice(0, 2)
							.map(({ id, team }) => (
								<span
									key={id}
									className="size-1.5 rounded-full border border-sidebar"
									style={{ backgroundColor: team?.color ?? FALLBACK_TEAM_COLOR }}
								/>
							))}
					</span>
				)}
			</span>
		</span>
	);
}

/** The "Who can see it" entry of a row's menu; `onManage` when the viewer
 * may change it. */
export function useAccessMenuItem(): (
	resource: VisibilityFields,
	teams: Team[],
	onManage?: () => void,
) => DropdownItem {
	const t = useTranslations("layout.projectsTree");
	return useCallback(
		(resource, teams, onManage) => {
			const { visibility, teamIds } = resource;
			const Icon = VISIBILITY_ICON[visibility];
			const sharedWith = resolveTeams(teamIds, teams);
			const audience: DropdownItem[] =
				visibility === "personal"
					? [{ label: t("access.ownerOnly"), icon: <LockKeyhole /> }]
					: visibility === "workspace"
						? [{ label: t("access.everyone"), icon: <Building2 /> }]
						: sharedWith.length > 0
							? sharedWith.map((team) => ({
									label: team.name,
									icon: (
										<span className="flex size-[15px] items-center justify-center">
											<span
												className="size-2.5 rounded-full"
												style={{ backgroundColor: team.color ?? FALLBACK_TEAM_COLOR }}
											/>
										</span>
									),
								}))
							: [{ label: t("access.teamCount", { count: teamIds.length }), icon: <Users /> }];
			return {
				label: t("access.label"),
				icon: <Icon />,
				description:
					visibility === "teams"
						? t("access.teamCount", { count: teamIds.length })
						: t(`access.${visibility}`),
				submenu: [
					{ sectionLabel: t("access.sectionLabel") },
					...audience,
					...(onManage
						? [
								{ separator: true as const },
								{ label: t("access.manage"), icon: <Settings2 />, onClick: onManage },
							]
						: []),
				],
			};
		},
		[t],
	);
}
