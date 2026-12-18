"use client";

import { useEffect, useState } from "react";
import { Building2, LockKeyhole, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { listTeams } from "@/lib/api/resources/teams";
import { compareTeams } from "@/lib/teams";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { Team } from "@/types/users";
import type { ResourceVisibility } from "@/types/visibility";

const TEAM_CACHE_TTL_MS = 30_000;
const teamCache = new Map<
	string,
	{
		teams: Team[] | null;
		loadedAt: number;
		promise: Promise<Team[]> | null;
	}
>();

function loadTeams(workspaceId: string | null, wanted: Set<string>): Promise<Team[]> {
	const key = workspaceId ?? "active";
	const cached = teamCache.get(key);
	const known = new Set(cached?.teams?.map((team) => team.id));
	if (
		cached?.teams &&
		Date.now() - cached.loadedAt < TEAM_CACHE_TTL_MS &&
		[...wanted].every((teamId) => known.has(teamId))
	) {
		return Promise.resolve(cached.teams);
	}
	if (cached?.promise) return cached.promise;

	// The active workspace, implicitly: naming it requires workspace admin.
	// `workspaceId` only keys the cache, so a switch reloads.
	const promise = listTeams()
		.then((teams) => {
			teamCache.set(key, {
				teams,
				loadedAt: Date.now(),
				promise: null,
			});
			return teams;
		})
		.catch((error: unknown) => {
			teamCache.delete(key);
			throw error;
		});
	teamCache.set(key, {
		teams: cached?.teams ?? null,
		loadedAt: cached?.loadedAt ?? 0,
		promise,
	});
	return promise;
}

function metaFor(visibility: ResourceVisibility) {
	switch (visibility) {
		case "personal":
			return { labelKey: "personal", Icon: LockKeyhole } as const;
		case "workspace":
			return { labelKey: "workspace", Icon: Building2 } as const;
		case "teams":
			return { labelKey: "teams", Icon: Users } as const;
	}
	throw new Error("Unsupported resource visibility");
}

export function VisibilityBadge({
	visibility,
	teamIds = [],
	showTeams = false,
}: {
	visibility: ResourceVisibility;
	teamIds?: string[];
	showTeams?: boolean;
}) {
	const t = useTranslations("ui.visibility");
	const { labelKey, Icon } = metaFor(visibility);
	const label = t(labelKey);
	const workspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
	const requestKey =
		visibility === "teams" ? [...teamIds].sort().join(",") : "";
	const [resolved, setResolved] = useState<{
		key: string;
		teams: Team[];
	}>({ key: "", teams: [] });
	useEffect(() => {
		let cancelled = false;
		if (!requestKey) {
			return () => {
				cancelled = true;
			};
		}
		const wanted = new Set(requestKey.split(","));
		void loadTeams(workspaceId, wanted)
			.then((teams) => {
				if (cancelled) return;
				setResolved({
					key: requestKey,
					teams: teams.filter((team) => wanted.has(team.id)),
				});
			})
			.catch(() => {
				if (!cancelled) setResolved({ key: requestKey, teams: [] });
			});
		return () => {
			cancelled = true;
		};
	}, [requestKey, workspaceId]);
	const resolvedTeams = resolved.key === requestKey ? resolved.teams : [];
	const teamsById = new Map(resolvedTeams.map((team) => [team.id, team]));
	const selectedTeams = teamIds
		.map((id) => ({ id, team: teamsById.get(id) }))
		.sort((a, b) => compareTeams(a.team, b.team));
	const teamNames = selectedTeams.flatMap(({ team }) => (team ? [team.name] : []));
	const text =
		showTeams && visibility === "teams" && teamNames.length > 0
			? t("withTeams", { label, teams: teamNames.join(", ") })
			: label;
	const badge = (
		<span className="inline-flex min-w-0 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] bg-hover px-2.5 py-1 text-[10.5px] font-semibold text-subtle dark:bg-white/10 dark:text-panel-body">
			<Icon className="size-3 shrink-0" />
			<span className="truncate">{text}</span>
			{!showTeams && visibility === "teams" && teamIds.length > 0 && (
				<span className="flex shrink-0 items-center -space-x-0.5" aria-hidden="true">
					{selectedTeams.slice(0, 4).map(({ id, team }) => (
						<span
							key={id}
							className="size-2 rounded-full border border-card"
							style={{ backgroundColor: team?.color ?? "#78909C" }}
						/>
					))}
					{teamIds.length > 4 && (
						<span className="ml-1 text-[9px] text-meta">
							+{teamIds.length - 4}
						</span>
					)}
				</span>
			)}
		</span>
	);
	if (visibility !== "teams" || teamIds.length === 0) return badge;

	return (
		<Tooltip>
			<TooltipTrigger asChild>{badge}</TooltipTrigger>
			<TooltipContent sideOffset={6}>
				<div className="space-y-1.5">
					<p className="font-semibold">{t("visibleToTeams")}</p>
					{selectedTeams.map(({ id, team }) => (
						<div
							key={id}
							className="flex items-center gap-2"
						>
							<span
								className="size-2 rounded-full"
								style={{ backgroundColor: team?.color ?? "#78909C" }}
							/>
							<span>{team?.name ?? t("selectedTeam")}</span>
						</div>
					))}
				</div>
			</TooltipContent>
		</Tooltip>
	);
}
