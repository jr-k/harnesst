"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import {
	X,
	Plus,
	Copy,
	Check,
	Mail,
	ChevronDown,
	MoreVertical,
	Pencil,
	Trash2,
	Users,
	UserRound,
	Eye,
	Loader2,
	Unplug,
	UserMinus,
	Bot,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import InviteDialog from "./invite-dialog";
import NewTeamDialog, { type Team } from "./new-team-dialog";
import { TeamAgentsDialog, useConfigurableAgents } from "./team-agents-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
	DataTable,
	DataTablePaginationFooter,
	formatSortParam,
	parseSortParam,
	type DataTableColumn,
	type DataTableSort,
} from "@/components/ui/data-table";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Switch } from "@/components/ui/switch";
import { ViewToggle } from "@/components/ui/view-toggle";
import { UsageBadge } from "@/components/usage/usage-badge";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import * as invitesApi from "@/lib/api/resources/invites";
import * as teamsApi from "@/lib/api/resources/teams";
import * as usersApi from "@/lib/api/resources/users";
import * as authApi from "@/lib/api/resources/auth";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { DisconnectSummaryDialog } from "../mcp-servers/components/disconnect-summary-dialog";
import type { MCPConnectionDisconnectSummary } from "@/types/mcp-servers";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import type {
	InstanceUserMembership,
	Invite,
	RoleCounts,
	User,
	UserModelAccess,
	UserPromptActivity,
	WorkspaceRole,
} from "@/types/users";

type Role = WorkspaceRole;

const MODEL_ACCESS_OPTIONS = [
	{ value: "both", labelKey: "both" },
	{ value: "account", labelKey: "account" },
	{ value: "api_key", labelKey: "apiKey" },
] as const satisfies readonly { value: UserModelAccess; labelKey: string }[];
type ListedUser = User & {
	memberships?: InstanceUserMembership[];
};

const PAGE_SIZE = 20;

// Only the dot is tinted; the role-control chrome stays neutral (design 13c).
const ROLE_DOT: Record<Role, string> = {
	admin: "#9A3459",
	editor: "#E8A755",
	member: "#A3A3A3",
};

// Bordered dropdown chip shared by the role and team controls.
const CHIP_CLASS =
	"inline-flex items-center gap-[7px] rounded-[7px] border border-border bg-card px-2.5 py-[5px] text-[12.5px] font-medium text-foreground cursor-pointer transition-colors hover:border-border-hover dark:border-white/10";

const TEAM_ACTION_CLASS =
	"inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-3 text-[12px] font-medium text-subtle transition-colors hover:bg-card hover:text-foreground dark:border-white/10 dark:text-muted-foreground dark:hover:bg-white/5";

// Fits the widest translated role label inside the 154px role column.
const ROLE_CHIP_WIDTH = "w-[150px]";

const ROLE_FILTERS = [
	{ key: "all", labelKey: "roleFilters.all" },
	{ key: "admin", labelKey: "roleFilters.admin" },
	{ key: "editor", labelKey: "roleFilters.editor" },
	{ key: "member", labelKey: "roleFilters.member" },
] as const satisfies readonly { key: "all" | Role; labelKey: string }[];

function timeAgo(dateStr: string, locale: string): string {
	const diff = Date.now() - new Date(dateStr).getTime();
	const days = Math.floor(diff / (1000 * 60 * 60 * 24));
	return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
}

/** Compact elapsed time; null under a minute. */
function promptTimeAgo(dateStr: string, locale: string): string | null {
	const elapsedSeconds = Math.max(
		0,
		Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000),
	);
	if (elapsedSeconds < 60) return null;
	const format = new Intl.RelativeTimeFormat(locale, { style: "narrow" });
	const minutes = Math.floor(elapsedSeconds / 60);
	if (minutes < 60) return format.format(-minutes, "minute");
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return format.format(-hours, "hour");
	const days = Math.floor(hours / 24);
	if (days < 30) return format.format(-days, "day");
	const months = Math.floor(days / 30);
	if (months < 12) return format.format(-months, "month");
	return format.format(-Math.floor(months / 12), "year");
}

function getInviterShortName(name: string | null): string | null {
	if (!name) return null;
	const parts = name.trim().split(" ");
	if (parts.length >= 2) {
		return `${parts[0]} ${parts[parts.length - 1][0]}.`;
	}
	return parts[0];
}

export default function UsersPage() {
	const t = useTranslations("users");
	const tc = useTranslations("common");
	const locale = useLocale();
	const confirmDialog = useConfirmDialog();
	const currentUser = useUserStore((state) => state.user);
	const activeWorkspaceId = useWorkspacesStore((state) => state.activeWorkspaceId);
	const isOwner = currentUser?.isInstanceOwner === true;
	const actsAsOwner = isOwner && currentUser.supervision === null;
	const isAdmin = currentUser?.role === "admin" || actsAsOwner;
	const [mcpDisconnect, setMcpDisconnect] = useState<{
		who: string | null;
		summary: MCPConnectionDisconnectSummary;
	} | null>(null);
	// Per-user usage is a workspace-scope read, which needs the admin role itself.
	const canSeeUsage = currentUser?.role === "admin";
	const fetchUsersTicket = useRef(0);
	const [users, setUsers] = useState<ListedUser[]>([]);
	const [promptActivityByUser, setPromptActivityByUser] = useState<
		Record<string, UserPromptActivity>
	>({});
	const [total, setTotal] = useState(0);
	const [offset, setOffset] = useState(0);
	const [roleCounts, setRoleCounts] = useState<RoleCounts | null>(null);
	const [invites, setInvites] = useState<Invite[]>([]);
	const [teams, setTeams] = useState<Team[]>([]);
	const [search, setSearch] = useQueryParamState("q");
	const [viewMode, setViewMode] = usePersistedViewMode("users:view-mode");
	// Seed the debounced value from the restored search so back navigation
	// doesn't flash an unfiltered page before the debounce settles.
	const [debouncedSearch, setDebouncedSearch] = useState(search.trim());
	const [roleFilterParam, setRoleFilter] = useQueryParamState("role", "all");
	const [teamFilterId, setTeamFilterId] = useQueryParamState("team");
	const [viewParam, setView] = useQueryParamState("view", "users");
	const view: "users" | "teams" = viewParam === "teams" ? "teams" : "users";
	const [teamSearch, setTeamSearch] = useState("");
	const visibleTeams = useMemo(() => {
		const needle = teamSearch.trim().toLowerCase();
		return needle
			? teams.filter((team) => team.name.toLowerCase().includes(needle))
			: teams;
	}, [teams, teamSearch]);
	const [sortParam, setSortParam] = useQueryParamState("sort");
	const sort = parseSortParam(
		sortParam,
		usersApi.USER_SORTS.filter(
			(key) =>
				(key !== "last_prompt" || isAdmin) && (key !== "usage" || canSeeUsage),
		),
	);
	const sortKey = sort?.key as usersApi.UserSort | undefined;
	const sortDirection = sort?.direction;
	const roleFilter: "all" | Role =
		roleFilterParam === "admin" ||
		roleFilterParam === "editor" ||
		roleFilterParam === "member"
			? roleFilterParam
			: "all";
	const [isLoading, setIsLoading] = useState(true);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
	const [agentsTeam, setAgentsTeam] = useState<Team | null>(null);
	const canManageTeamAgents = useConfigurableAgents().length > 0;
	const [newTeamDialogOpen, setNewTeamDialogOpen] = useState(false);
	const [pendingTeamUserId, setPendingTeamUserId] = useState<string | null>(null);
	const [editingTeam, setEditingTeam] = useState<Team | null>(null);
	const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
	const [workspaceListUser, setWorkspaceListUser] =
		useState<ListedUser | null>(null);

	useEffect(() => {
		const timeout = setTimeout(() => {
			setDebouncedSearch(search.trim());
			setOffset(0);
		}, 300);
		return () => {
			clearTimeout(timeout);
		};
	}, [search]);

	const fetchUsers = useCallback(async () => {
		const ticket = ++fetchUsersTicket.current;
		setIsLoading(true);
		try {
			const params = {
				limit: PAGE_SIZE,
				offset,
				...(roleFilter !== "all" && { role: roleFilter }),
				...(debouncedSearch && { search: debouncedSearch }),
				...(teamFilterId && { teamId: teamFilterId }),
				...(sortKey && { sort: sortKey, direction: sortDirection }),
			};
			const page = isOwner
				? await usersApi.listInstanceUsers(params)
				: await usersApi.listUsers(params);
			if (ticket !== fetchUsersTicket.current) return;
			setUsers(
				page.items.map((user) => {
					if (!("memberships" in user)) return user;
					const activeMembership =
						user.memberships.find(
							(membership) =>
								membership.workspaceId === activeWorkspaceId,
						);
					return {
						...user,
						role: activeMembership?.role ?? "member",
						teamId: activeMembership?.teamId ?? null,
					};
				}),
			);
			setTotal(page.total);
		} catch (error) {
			if (ticket !== fetchUsersTicket.current) return;
			console.error("Error fetching users:", error);
		} finally {
			if (ticket === fetchUsersTicket.current) setIsLoading(false);
		}
	}, [
		offset,
		roleFilter,
		debouncedSearch,
		teamFilterId,
		sortKey,
		sortDirection,
		isOwner,
		activeWorkspaceId,
	]);

	const fetchRoleCounts = useCallback(async () => {
		if (isOwner) {
			setRoleCounts(null);
			return;
		}
		try {
			setRoleCounts(await usersApi.getRoleCounts());
		} catch (error) {
			console.error("Error fetching role counts:", error);
		}
	}, [isOwner]);

	const fetchTeams = useCallback(async () => {
		try {
			setTeams(
				(await teamsApi.listTeams()).sort((a, b) =>
					a.name.localeCompare(b.name),
				),
			);
		} catch (error) {
			console.error("Error fetching teams:", error);
		}
	}, []);

	useEffect(() => {
		void fetchUsers();
	}, [fetchUsers]);

	const visibleUserIds = useMemo(() => users.map((user) => user.id), [users]);

	useEffect(() => {
		if (!isAdmin || visibleUserIds.length === 0) return;
		let cancelled = false;

		const refreshPromptActivity = async () => {
			try {
				const activity = await usersApi.getPromptActivity(visibleUserIds);
				if (cancelled) return;
				setPromptActivityByUser(
					Object.fromEntries(activity.map((item) => [item.userId, item])),
				);
			} catch (error) {
				if (!cancelled) {
					console.error("Error fetching prompt activity:", error);
				}
			}
		};

		void refreshPromptActivity();
		const interval = window.setInterval(() => {
			void refreshPromptActivity();
		}, 5000);
		return () => {
			cancelled = true;
			window.clearInterval(interval);
		};
	}, [isAdmin, visibleUserIds]);

	useEffect(() => {
		void fetchRoleCounts();
		void fetchTeams();
		const fetchInvites = async () => {
			try {
				setInvites(
					(await invitesApi.listInvites()).sort((a, b) =>
						a.email.localeCompare(b.email),
					),
				);
			} catch (error) {
				console.error("Error fetching invites:", error);
			}
		};
		void fetchInvites();
	}, [fetchRoleCounts, fetchTeams]);

	const teamsById = useMemo(
		() => new Map(teams.map((t) => [t.id, t])),
		[teams],
	);
	const filteredTeam = teamFilterId ? teamsById.get(teamFilterId) : undefined;

	const handleRoleFilterChange = (key: "all" | Role) => {
		setRoleFilter(key);
		setOffset(0);
	};

	const handleSortChange = (next: DataTableSort | null) => {
		setSortParam(formatSortParam(next));
		setOffset(0);
	};

	const handleCopyInviteLink = async (invite: Invite) => {
		if (!invite.inviteUrl) return;
		await navigator.clipboard.writeText(invite.inviteUrl);
		setCopiedInviteId(invite.id);
		setTimeout(() => { setCopiedInviteId(null); }, 2000);
	};

	const handleDeleteInvite = async (inviteId: string) => {
		try {
			await invitesApi.deleteInvite(inviteId);
			setInvites((prev) => prev.filter((i) => i.id !== inviteId));
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error deleting invite:", error);
			}
		}
	};

	const handleRoleChange = async (userId: string, newRole: Role) => {
		try {
			await usersApi.setUserRole(userId, newRole);
			if (roleFilter === "all") {
				setUsers((prev) =>
					prev.map((user) =>
						user.id === userId
							? {
									...user,
									role: newRole,
									memberships: user.memberships?.map((membership) =>
										membership.workspaceId === activeWorkspaceId
											? { ...membership, role: newRole }
											: membership,
									),
								}
							: user,
					),
				);
			} else {
				// The row may no longer match the active filter — resync the page.
				void fetchUsers();
			}
			void fetchRoleCounts();
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error updating role:", error);
			}
		}
	};

	const handleWorkspaceCreationChange = async (userId: string, allowed: boolean) => {
		try {
			const updated = await usersApi.setCanCreateWorkspace(userId, allowed);
			setUsers((previous) =>
				previous.map((user) =>
					user.id === userId ? { ...user, ...updated } : user,
				),
			);
			if (userId === currentUser?.id) {
				useUserStore.getState().setUser({ ...currentUser, canCreateWorkspace: allowed });
			}
		} catch {
			setErrorDialogOpen(true);
		}
	};

	const handleThreadDeletionChange = async (userId: string, allowed: boolean) => {
		try {
			const updated = await usersApi.setCanDeleteThreads(userId, allowed);
			setUsers((previous) =>
				previous.map((user) =>
					user.id === userId ? { ...user, ...updated } : user,
				),
			);
			if (userId === currentUser?.id) {
				useUserStore
					.getState()
					.setUser({ ...currentUser, canDeleteThreads: allowed });
			}
		} catch {
			setErrorDialogOpen(true);
		}
	};

	const handleModelAccessChange = async (
		userId: string,
		modelAccess: UserModelAccess | null,
	) => {
		try {
			const updated = await usersApi.setModelAccess(userId, modelAccess);
			setUsers((previous) =>
				previous.map((user) =>
					user.id === userId ? { ...user, ...updated } : user,
				),
			);
			if (userId === currentUser?.id) {
				useUserStore.getState().setUser({ ...currentUser, modelAccess });
			}
		} catch {
			setErrorDialogOpen(true);
		}
	};

	const handleTeamChange = async (userId: string, teamId: string | null) => {
		try {
			await usersApi.setUserTeam(userId, teamId);
			setUsers((prev) =>
				prev.map((u) => (u.id === userId ? { ...u, teamId } : u)),
			);
			// Team member counts come from the backend — resync them.
			void fetchTeams();
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error updating team:", error);
			}
		}
	};

	const handleOpenNewTeam = (userId: string) => {
		setEditingTeam(null);
		setPendingTeamUserId(userId);
		setNewTeamDialogOpen(true);
	};

	const handleTeamCreated = (team: Team) => {
		setTeams((prev) =>
			[...prev, team].sort((a, b) => a.name.localeCompare(b.name)),
		);
		if (pendingTeamUserId) {
			void handleTeamChange(pendingTeamUserId, team.id);
			setPendingTeamUserId(null);
		}
	};

	const handleTeamUpdated = (team: Team) => {
		// The PATCH response reports memberCount 0 — keep the count we have.
		setTeams((prev) =>
			prev
				.map((t) => (t.id === team.id ? { ...team, memberCount: t.memberCount } : t))
				.sort((a, b) => a.name.localeCompare(b.name)),
		);
	};

	const openCreateTeam = () => {
		setEditingTeam(null);
		setPendingTeamUserId(null);
		setNewTeamDialogOpen(true);
	};

	const openEditTeam = (team: Team) => {
		setEditingTeam(team);
		setPendingTeamUserId(null);
		setNewTeamDialogOpen(true);
	};

	const handleViewTeamMembers = (team: Team) => {
		setSearch("");
		setRoleFilter("all");
		setTeamFilterId(team.id);
		setOffset(0);
		setView("users");
	};

	const handleDeleteTeam = async (team: Team) => {
		const memberCount = team.memberCount;
		const confirmed = await confirmDialog({
			title: t("deleteTeam.title", { name: team.name }),
			description:
				memberCount > 0
					? t("deleteTeam.descriptionWithMembers", { count: memberCount })
					: t("deleteTeam.description"),
			confirmLabel: t("deleteTeam.confirm"),
			destructive: true,
		});
		if (!confirmed) return;

		try {
			await teamsApi.deleteTeam(team.id);
			setTeams((prev) => prev.filter((t) => t.id !== team.id));
			if (teamFilterId === team.id) {
				setTeamFilterId("");
			}
			// Mirror the DB's ON DELETE SET NULL so the table reflects reality.
			setUsers((prev) =>
				prev.map((u) => (u.teamId === team.id ? { ...u, teamId: null } : u)),
			);
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error deleting team:", error);
			}
		}
	};

	const handleRemoveUser = async (userId: string, userName: string | null) => {
		const confirmed = await confirmDialog({
			title: userName
				? t("removeUser.title", { name: userName })
				: t("removeUser.titleFallback"),
			description: t("removeUser.description"),
			confirmLabel: t("removeUser.confirm"),
			destructive: true,
		});
		if (!confirmed) return;

		try {
			await usersApi.deleteUser(userId);
			// Resync page, counts and team membership from the server.
			void fetchUsers();
			void fetchRoleCounts();
			void fetchTeams();
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error removing user:", error);
			}
		}
	};

	/** Mirrors the backend rule: the instance owner can disconnect anyone in
	 * the active workspace, an admin only members and editors. */
	const canDisconnectMcp = (user: ListedUser) => {
		if (user.id === currentUser?.id) return false;
		const role = user.memberships
			? user.memberships.find(
					(membership) => membership.workspaceId === activeWorkspaceId,
				)?.role
			: user.role;
		if (!role) return false;
		if (actsAsOwner) return true;
		return isAdmin && role !== "admin" && !user.isInstanceOwner;
	};

	const handleDisconnectMcp = async (user: ListedUser) => {
		const who = user.name || user.email || null;
		const confirmed = await confirmDialog({
			title: who
				? t("disconnectMcp.title", { name: who })
				: t("disconnectMcp.titleFallback"),
			description: t("disconnectMcp.description"),
			confirmLabel: t("disconnectMcp.confirm"),
			destructive: true,
		});
		if (!confirmed) return;
		try {
			const summary = await mcpServersApi.disconnectUserMcpConnections(
				user.id,
			);
			setMcpDisconnect({ who, summary });
		} catch (error) {
			console.error("Error disconnecting MCP accounts:", error);
			setErrorDialogOpen(true);
		}
	};

	const disconnectMcpItem = (user: ListedUser) => ({
		label: t("disconnectMcp.menuItem"),
		icon: <Unplug />,
		destructive: true,
		onClick: () => {
			void handleDisconnectMcp(user);
		},
	});

	const handleSupervise = async (
		user: ListedUser,
		membership: InstanceUserMembership,
	) => {
		const displayName = user.name || user.email || null;
		const confirmed = await confirmDialog({
			title: displayName
				? t("supervise.title", { name: displayName })
				: t("supervise.titleFallback"),
			description: t("supervise.description", { workspace: membership.workspaceName }),
			confirmLabel: t("supervise.confirm"),
		});
		if (!confirmed) return;
		try {
			await authApi.startSupervision(user.id, membership.workspaceId);
			window.location.assign("/agents");
		} catch (error) {
			console.error("Error starting supervision:", error);
			setErrorDialogOpen(true);
		}
	};

	const supervisionItems = (user: ListedUser) =>
		(user.memberships ?? []).map((membership) => ({
			label:
				(user.memberships?.length ?? 0) > 1
					? t("supervise.inWorkspace", { workspace: membership.workspaceName })
					: t("supervise.asUser"),
			icon: <Eye />,
			onClick: () => {
				void handleSupervise(user, membership);
			},
		}));

	const renderRoleControl = (user: ListedUser) => {
		if (user.isInstanceOwner) {
			return (
				<span
					className={`inline-flex ${ROLE_CHIP_WIDTH} items-center justify-center whitespace-nowrap rounded-[7px] border border-transparent bg-amber-500/12 px-2.5 py-[5px] text-[12.5px] font-semibold text-amber-800 dark:bg-amber-400/15 dark:text-amber-200`}
				>
					{t("roles.owner")}
				</span>
			);
		}
		const activeMembership = user.memberships?.find(
			(membership) => membership.workspaceId === activeWorkspaceId,
		);
		if (user.memberships && !activeMembership) {
			return (
				<span className="inline-flex px-2.5 py-[5px] text-[12.5px] font-medium text-meta">
					{t("noAccess")}
				</span>
			);
		}
		const role = activeMembership?.role ?? user.role;
		const isCurrentUser = user.id === currentUser?.id;
		return isCurrentUser || !isAdmin ? (
			<span className="inline-flex items-center gap-[7px] px-2.5 py-[5px] text-[12.5px] font-medium text-subtle dark:text-muted-foreground">
				<span
					className="size-1.5 rounded-full"
					style={{ background: ROLE_DOT[role] }}
				/>
				{t("roles.label", { role })}
			</span>
		) : (
			<DropdownMenu
				trigger={
					<button
						className={`${CHIP_CLASS} ${ROLE_CHIP_WIDTH} whitespace-nowrap`}
					>
						<span
							className="size-1.5 rounded-full"
							style={{ background: ROLE_DOT[role] }}
						/>
						{t("roles.label", { role })}
						<ChevronDown className="ml-auto size-3.5 text-meta" />
					</button>
				}
				items={[
					{
						label: t("roles.label", { role: "admin" }),
						onClick: () => {
							void handleRoleChange(user.id, "admin");
						},
						active: role === "admin",
					},
					{
						label: t("roles.label", { role: "editor" }),
						onClick: () => {
							void handleRoleChange(user.id, "editor");
						},
						active: role === "editor",
					},
					{
						label: t("roles.label", { role: "member" }),
						onClick: () => {
							void handleRoleChange(user.id, "member");
						},
						active: role === "member",
					},
				]}
			/>
		);
	};

	const renderWorkspaceCreationControl = (user: ListedUser) => (
		<div className="flex items-center gap-2">
			<Switch
				checked={user.isInstanceOwner || user.canCreateWorkspace}
				disabled={
					user.isInstanceOwner ||
					!isAdmin ||
					(Boolean(user.memberships) &&
						!user.memberships?.some(
							(membership) =>
								membership.workspaceId === activeWorkspaceId,
						))
				}
				onCheckedChange={(checked) => {
					void handleWorkspaceCreationChange(user.id, checked);
				}}
				aria-label={t("permissions.allowCreateWorkspaces", {
					name: user.name ?? user.email ?? t("userFallback"),
				})}
			/>
			<span className="text-[11px] text-meta">
				{user.isInstanceOwner
					? t("roles.owner")
					: user.canCreateWorkspace
						? t("permissions.allowed")
						: tc("no")}
			</span>
		</div>
	);

	const renderThreadDeletionControl = (user: ListedUser) => (
		<div className="flex items-center gap-2">
			<Switch
				checked={user.canDeleteThreads}
				disabled={
					!isAdmin ||
					(Boolean(user.memberships) &&
						!user.memberships?.some(
							(membership) =>
								membership.workspaceId === activeWorkspaceId,
						))
				}
				onCheckedChange={(checked) => {
					void handleThreadDeletionChange(user.id, checked);
				}}
				aria-label={t("permissions.allowDeleteConversations", {
					name: user.name ?? user.email ?? t("userFallback"),
				})}
			/>
			<span className="text-[11px] text-meta">
				{user.canDeleteThreads ? t("permissions.allowed") : tc("no")}
			</span>
		</div>
	);

	const renderModelAccessControl = (user: ListedUser) => {
		const access = user.modelAccess;
		const label = access
			? t(
					`modelAccess.${MODEL_ACCESS_OPTIONS.find((option) => option.value === access)?.labelKey ?? "both"}`,
				)
			: t("modelAccess.workspace");
		const canEdit =
			isAdmin &&
			(!user.memberships ||
				user.memberships.some(
					(membership) => membership.workspaceId === activeWorkspaceId,
				));
		if (!canEdit) {
			return (
				<span
					className={`inline-flex px-2.5 py-[5px] text-[12.5px] font-medium ${access ? "text-subtle dark:text-muted-foreground" : "text-meta"}`}
				>
					{label}
				</span>
			);
		}
		return (
			<DropdownMenu
				align="start"
				trigger={
					<button
						aria-label={t("modelAccess.ariaLabel", {
							name: user.name ?? user.email ?? t("userFallback"),
						})}
						className={`${CHIP_CLASS} max-w-full whitespace-nowrap ${access ? "" : "text-meta"}`}
					>
						<span className="truncate">{label}</span>
						<ChevronDown className="ml-auto size-3.5 shrink-0 text-meta" />
					</button>
				}
				items={[
					{
						label: t("modelAccess.workspace"),
						active: access === null,
						onClick: () => {
							void handleModelAccessChange(user.id, null);
						},
					},
					{ separator: true as const },
					...MODEL_ACCESS_OPTIONS.map((option) => ({
						label: t(`modelAccess.${option.labelKey}`),
						active: access === option.value,
						onClick: () => {
							void handleModelAccessChange(user.id, option.value);
						},
					})),
				]}
			/>
		);
	};

	const renderTeamControl = (user: User) => {
		const team = user.teamId ? teamsById.get(user.teamId) : undefined;
		if (!isAdmin) {
			return team ? (
				<span className="flex min-w-0 items-center gap-[7px] text-[12.5px] font-medium text-subtle dark:text-muted-foreground">
					<span
						className="size-1.5 shrink-0 rounded-full"
						style={{ background: team.color ?? "#9E9E9E" }}
					/>
					<span className="truncate">{team.name}</span>
				</span>
			) : (
				<span className="text-[12.5px] font-medium text-meta dark:text-panel-dim">
					{t("teams.noTeam")}
				</span>
			);
		}
		return (
			<DropdownMenu
				align="start"
				trigger={
					team ? (
						<button className={`${CHIP_CLASS} max-w-full`}>
							<span
								className="size-1.5 shrink-0 rounded-full"
								style={{ background: team.color ?? "#9E9E9E" }}
							/>
							<span className="truncate">{team.name}</span>
							<ChevronDown className="size-3.5 shrink-0 text-meta" />
						</button>
					) : (
						<button className="inline-flex cursor-pointer items-center gap-[7px] rounded-[7px] border border-dashed border-input bg-transparent px-2.5 py-[5px] text-[12.5px] font-medium text-meta transition-colors hover:border-border-hover hover:text-subtle dark:border-white/15">
							<span className="size-1.5 shrink-0 rounded-full border border-faint dark:border-white/20" />
							{t("teams.noTeam")}
							<ChevronDown className="size-3.5 shrink-0 text-meta" />
						</button>
					)
				}
				items={[
					{
						label: t("teams.noTeam"),
						icon: (
							<span className="block size-2 rounded-full border border-border-hover dark:border-white/25" />
						),
						onClick: () => {
							void handleTeamChange(user.id, null);
						},
						active: !user.teamId,
					},
					...teams.map((candidate) => ({
						label: candidate.name,
						icon: (
							<span
								className="block size-2 rounded-full"
								style={{ background: candidate.color ?? "#9E9E9E" }}
							/>
						),
						onClick: () => {
							void handleTeamChange(user.id, candidate.id);
						},
						active: user.teamId === candidate.id,
					})),
					{ separator: true as const },
					{
						label: t("teams.newTeam"),
						icon: <Plus />,
						onClick: () => {
							handleOpenNewTeam(user.id);
						},
					},
				]}
			/>
		);
	};

	const renderPromptActivity = (user: ListedUser) => {
		const activity = promptActivityByUser[user.id];
		if (!activity) {
			return <span className="text-[12px] text-meta">{tc("loading")}</span>;
		}
		return (
			<div className="flex items-center gap-1.5">
				<span
					className="font-mono text-[11.5px] text-subtle dark:text-muted-foreground"
					title={
						activity.lastPromptAt
							? new Date(activity.lastPromptAt).toLocaleString(locale)
							: undefined
					}
				>
					{activity.lastPromptAt
						? (promptTimeAgo(activity.lastPromptAt, locale) ?? t("lastPrompt.justNow"))
						: t("lastPrompt.never")}
				</span>
				{activity.hasActivePrompt && (
					<Loader2
						className="size-3.5 shrink-0 animate-spin text-brand motion-reduce:animate-none"
						aria-label={t("lastPrompt.running")}
					/>
				)}
			</div>
		);
	};

	const renderRowActions = (user: ListedUser) => {
		if (user.id === currentUser?.id) return null;
		const trigger = (
			<button
				type="button"
				aria-label={t("actionsFor", { name: user.name || user.email || t("userFallback") })}
				className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover dark:hover:bg-white/10"
			>
				<MoreVertical className="size-[16px]" />
			</button>
		);
		if (isOwner && (user.memberships?.length ?? 0) > 0) {
			return (
				<DropdownMenu
					trigger={trigger}
					items={[
						...supervisionItems(user),
						...(canDisconnectMcp(user)
							? [{ separator: true as const }, disconnectMcpItem(user)]
							: []),
					]}
				/>
			);
		}
		if (!isOwner && isAdmin && canDisconnectMcp(user)) {
			return (
				<DropdownMenu
					trigger={trigger}
					items={[
						disconnectMcpItem(user),
						{
							label: t("removeUser.confirm"),
							icon: <UserMinus />,
							destructive: true,
							onClick: () => {
								void handleRemoveUser(user.id, user.name);
							},
						},
					]}
				/>
			);
		}
		if (!isOwner && isAdmin) {
			return (
				<button
					type="button"
					aria-label={t("removeUser.ariaLabel", { name: user.name || user.email || t("userFallback") })}
					className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-ghost opacity-100 transition-all hover:bg-[#FBEFED] hover:text-[#B04A3A] md:opacity-0 md:group-hover:opacity-100 dark:hover:bg-rose-950"
					onClick={() => { void handleRemoveUser(user.id, user.name); }}
				>
					<X className="size-[15px]" />
				</button>
			);
		}
		return null;
	};

	const columns: DataTableColumn<ListedUser>[] = [
		{
			key: "name",
			header: tc("name"),
			width: "minmax(150px, 1.5fr)",
			sortable: true,
			cell: (user) => {
				const isCurrentUser = user.id === currentUser?.id;
				return (
					<div className="flex min-w-0 items-center gap-3">
						<UserAvatar
							name={user.name}
							pictureUrl={user.pictureUrl}
							userId={user.id}
							imageRevision={user.imageRevision}
							className="shrink-0"
						/>
						<div className="min-w-0 flex-1">
							<div className="flex min-w-0 items-center gap-2">
								<span className="truncate text-[13.5px] font-semibold text-foreground">
									{user.name || t("unnamed")}
								</span>
								{isCurrentUser && (
									<span className="shrink-0 rounded-[4px] bg-hover px-1.5 py-0.5 text-[9px] font-bold text-foreground dark:bg-white/10 dark:text-foreground">
										{t("you")}
									</span>
								)}
							</div>
						</div>
					</div>
				);
			},
		},
		{
			key: "email",
			header: t("columns.email"),
			width: "minmax(130px, 1fr)",
			sortable: true,
			cell: (user) => (
				<span className="block truncate font-mono text-[11.5px] text-subtle dark:text-muted-foreground">
					{user.email}
				</span>
			),
		},
		...(isAdmin
			? [
					{
						key: "last_prompt",
						header: t("columns.lastPrompt"),
						width: "100px",
						sortable: true,
						cell: renderPromptActivity,
					},
				]
			: []),
		...(canSeeUsage
			? [
					{
						key: "usage",
						header: t("columns.thisMonth"),
						width: "90px",
						sortable: true,
						cell: (user: ListedUser) => (
							<UsageBadge
								dimension="user"
								id={user.id}
								title={user.name || user.email || t("userFallbackTitle")}
								variant="pill"
							/>
						),
					},
				]
			: []),
		...(isOwner
			? [
					{
						key: "workspaces",
						header: t("columns.workspaces"),
						width: "80px",
						sortable: true,
						align: "center" as const,
						cell: (user: ListedUser) => (
							<button
								type="button"
								aria-label={t("viewWorkspaces", { name: user.name || user.email || t("userFallback") })}
								onClick={() => {
									setWorkspaceListUser(user);
								}}
								className="mx-auto flex size-8 cursor-pointer items-center justify-center rounded-full bg-hover font-mono text-[11px] font-semibold text-label transition-colors hover:bg-hover hover:text-brand dark:bg-white/5 dark:text-panel-body dark:hover:bg-white/10 dark:hover:text-panel-terminal"
							>
								{user.memberships?.length ?? 0}
							</button>
						),
					},
				]
			: []),
		{
			key: "role",
			header: t("columns.role"),
			width: "154px",
			mobileWidth: "auto",
			sortable: true,
			cell: renderRoleControl,
		},
		{
			key: "can_create_workspace",
			header: t("columns.createWorkspaces"),
			width: "135px",
			mobileWidth: "auto",
			sortable: true,
			cell: renderWorkspaceCreationControl,
		},
		{
			key: "can_delete_threads",
			header: t("columns.deleteConversations"),
			width: "145px",
			mobileWidth: "auto",
			sortable: true,
			cell: renderThreadDeletionControl,
		},
		{
			key: "model_access",
			header: t("columns.modelAccess"),
			width: "170px",
			mobileWidth: "auto",
			sortable: true,
			cell: renderModelAccessControl,
		},
		...(!isOwner
			? [
					{
						key: "team",
						header: t("columns.team"),
						width: "150px",
						sortable: true,
						cell: renderTeamControl,
					},
				]
			: []),
		{
			key: "actions",
			header: "",
			width: "44px",
			cell: (user) => (
				<div className="flex justify-end pr-2">{renderRowActions(user)}</div>
			),
		},
	];
	// Sum of each column's minimum track plus DataTable's row padding
	// (px-[18px]) and column gaps (gap-4), so the last column is never clipped.
	const tableMinWidth =
		36 +
		16 * (columns.length - 1) +
		columns.reduce(
			(sum, column) =>
				sum + Number.parseInt(column.width?.match(/\d+/)?.[0] ?? "0", 10),
			0,
		);

	return (
		<WorkspacePage
			slug="users"
			title={t("page.title")}
			intro={isOwner ? t("page.introOwner") : t("page.intro")}
			search={
				view === "teams"
					? {
							placeholder: t("page.searchTeams"),
							value: teamSearch,
							onChange: setTeamSearch,
						}
					: {
							placeholder: t("page.searchUsers"),
							value: search,
							onChange: setSearch,
						}
			}
			actions={
				isAdmin ? (
					<WorkspaceTopBarButton
						aria-label={t("page.inviteUser")}
						title={t("page.inviteUser")}
						className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
						onClick={() => {
							setInviteDialogOpen(true);
						}}
					>
						<Plus className="size-3.5" />
						<span className="hidden lg:inline">{t("page.inviteUser")}</span>
					</WorkspaceTopBarButton>
				) : undefined
			}
		>
			<Dialog
				open={workspaceListUser !== null}
				onOpenChange={(open) => {
					if (!open) setWorkspaceListUser(null);
				}}
			>
				<DialogContent className="gap-4 sm:max-w-[440px]">
					<DialogHeader>
						<DialogTitle>
							{t("workspacesDialog.title", {
								name: workspaceListUser?.name || workspaceListUser?.email || t("userFallbackTitle"),
							})}
						</DialogTitle>
						<DialogDescription>
							{t("workspacesDialog.count", {
								count: workspaceListUser?.memberships?.length ?? 0,
							})}
						</DialogDescription>
					</DialogHeader>
					<div className="overflow-hidden rounded-[10px] border border-border bg-card dark:border-white/10">
						{workspaceListUser?.memberships?.map((membership) => (
							<div
								key={membership.workspaceId}
								className="flex items-center justify-between gap-4 border-b border-hairline px-3.5 py-3 last:border-b-0 dark:border-white/5"
							>
								<span className="min-w-0 truncate text-[13px] font-semibold text-foreground">
									{membership.workspaceName}
								</span>
								<span className="shrink-0 rounded-full bg-hover px-2.5 py-1 text-[11px] font-medium text-label dark:bg-white/5 dark:text-panel-body">
									{t("roles.label", { role: membership.role })}
								</span>
							</div>
						))}
					</div>
				</DialogContent>
			</Dialog>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title={t("forbidden.title")}
				message={t("forbidden.message")}
			/>
			<DisconnectSummaryDialog
				open={mcpDisconnect !== null}
				onOpenChange={(open) => {
					if (!open) setMcpDisconnect(null);
				}}
				summary={mcpDisconnect?.summary ?? null}
				title={
					mcpDisconnect?.who
						? t("disconnectMcp.summaryTitle", { name: mcpDisconnect.who })
						: t("disconnectMcp.summaryTitleFallback")
				}
			/>
			<TeamAgentsDialog
				team={agentsTeam}
				onOpenChange={(open) => {
					if (!open) setAgentsTeam(null);
				}}
			/>
			{isAdmin && (
				<InviteDialog
					open={inviteDialogOpen}
					onOpenChange={setInviteDialogOpen}
					onInviteCreated={(invite) => {
						if (invite.workspaceId === activeWorkspaceId) {
							setInvites((prev) =>
								[...prev, invite].sort((a, b) =>
									a.email.localeCompare(b.email),
								),
							);
						}
					}}
				/>
			)}
			{isAdmin && newTeamDialogOpen && (
				<NewTeamDialog
					open
					onOpenChange={(open) => {
						setNewTeamDialogOpen(open);
						if (!open) {
							setPendingTeamUserId(null);
							setEditingTeam(null);
						}
					}}
					team={editingTeam}
					onTeamCreated={handleTeamCreated}
					onTeamUpdated={handleTeamUpdated}
				/>
			)}
			<div className="flex flex-wrap items-center gap-3 pb-4 pt-1.5">
				<SegmentedTabs
					idPrefix="users-view"
					className="max-sm:flex max-sm:w-full"
					tabClassName="max-sm:flex-auto max-sm:gap-1.5 max-sm:px-2"
					value={view}
					onChange={setView}
					tabs={[
						{
							key: "users",
							label: t("tabs.users"),
							icon: UserRound,
							count: isOwner ? undefined : roleCounts?.total,
						},
						{
							key: "teams",
							label: t("tabs.teams"),
							icon: Users,
							count: teams.length,
						},
					]}
				/>
				{view === "teams" && isAdmin && (
					<button
						type="button"
						onClick={openCreateTeam}
						className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-3 py-1.5 text-[12px] font-semibold text-subtle transition-colors hover:bg-sidebar max-sm:ml-0 dark:border-white/10 dark:text-muted-foreground dark:hover:bg-white/5"
					>
						<Plus className="size-3.5" />
						{t("teams.newTeam")}
					</button>
				)}
			</div>
			{view === "users" && (
				<>
					{/* Role filter chips (design 13c: pills above the table) */}
					<div className="flex flex-wrap items-center gap-2 pb-[18px]">
						{ROLE_FILTERS.map((filter) => {
							const active = roleFilter === filter.key;
							const count =
								filter.key === "all"
									? isOwner
										? total
										: roleCounts?.total
									: roleCounts?.[filter.key];
							return (
								<button
									key={filter.key}
									type="button"
									onClick={() => {
										handleRoleFilterChange(filter.key);
									}}
									className={
										active
											? "inline-flex cursor-pointer items-center gap-[7px] rounded-full bg-hover px-[13px] py-1.5 text-[12.5px] font-semibold text-foreground dark:bg-white/10 dark:text-foreground"
											: "inline-flex cursor-pointer items-center gap-[7px] rounded-full border border-border px-[13px] py-1.5 text-[12.5px] font-medium text-subtle transition-colors hover:bg-sidebar dark:border-white/10 dark:text-panel-body dark:hover:bg-white/5"
									}
								>
									{t(filter.labelKey)}
									{count !== undefined && (
										<span
											className={`font-mono text-[10.5px] ${active ? "opacity-70" : "text-meta dark:text-panel-dim"}`}
										>
											{count}
										</span>
									)}
								</button>
							);
						})}
						{(teams.length > 0 || teamFilterId) && (
							<span
								className="h-4 w-px bg-border dark:bg-white/10"
								aria-hidden
							/>
						)}
						{(teams.length > 0 || teamFilterId) && (
							<div className="inline-flex items-center">
								<DropdownMenu
									align="start"
									trigger={
										<button
											type="button"
											aria-label={
												teamFilterId
													? t("teamFilter.active", { name: filteredTeam?.name ?? t("columns.team") })
													: t("teamFilter.label")
											}
											className={
												teamFilterId
													? "inline-flex cursor-pointer items-center gap-[7px] rounded-l-full bg-hover py-1.5 pl-[13px] pr-2 text-[12.5px] font-semibold text-foreground dark:bg-white/10 dark:text-foreground"
													: "inline-flex cursor-pointer items-center gap-[7px] rounded-full border border-border px-[13px] py-1.5 text-[12.5px] font-medium text-subtle transition-colors hover:bg-sidebar dark:border-white/10 dark:text-panel-body dark:hover:bg-white/5"
											}
										>
											{teamFilterId ? (
												<span
													className="size-1.5 rounded-full"
													style={{
														background: filteredTeam?.color ?? "#9E9E9E",
													}}
												/>
											) : (
												<Users className="size-3.5 text-meta" />
											)}
											{teamFilterId ? (filteredTeam?.name ?? t("columns.team")) : t("columns.team")}
											<ChevronDown className="size-3.5 opacity-70" />
										</button>
									}
									items={[
										{
											label: t("teamFilter.all"),
											icon: <Users />,
											active: !teamFilterId,
											onClick: () => {
												setTeamFilterId("");
												setOffset(0);
											},
										},
										{ separator: true },
										...teams.map((team) => ({
											label: team.name,
											icon: (
												<span
													className="block size-2 rounded-full"
													style={{ background: team.color ?? "#9E9E9E" }}
												/>
											),
											active: team.id === teamFilterId,
											onClick: () => {
												setTeamFilterId(team.id);
												setOffset(0);
											},
										})),
									]}
								/>
								{teamFilterId && (
									<button
										type="button"
										aria-label={
											filteredTeam
												? t("teamFilter.clear", { name: filteredTeam.name })
												: t("teamFilter.clearFallback")
										}
										onClick={() => {
											setTeamFilterId("");
											setOffset(0);
										}}
										className="inline-flex cursor-pointer items-center self-stretch rounded-r-full bg-hover pl-1 pr-2.5 text-foreground transition-colors hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15"
									>
										<X className="size-3.5 opacity-70" />
									</button>
								)}
							</div>
						)}
						<ViewToggle
							value={viewMode}
							onChange={setViewMode}
							className="ml-auto"
						/>
					</div>

					{/* Member list */}
					<div>
						{viewMode === "table" ? (
							<DataTable
								columns={columns}
								rows={users}
								rowKey={(user) => user.id}
								isLoading={isLoading}
								sort={sort}
								onSortChange={handleSortChange}
								minTableWidth={`${tableMinWidth}px`}
								bleedOnNarrow
								emptyMessage={
									debouncedSearch || roleFilter !== "all" || teamFilterId
										? t("empty.filtered")
										: isOwner
											? t("empty.instance")
											: t("empty.workspace")
								}
								pagination={{
									total,
									limit: PAGE_SIZE,
									offset,
									onOffsetChange: setOffset,
									itemLabel: t("itemLabel", { count: total }),
								}}
							/>
						) : isLoading && users.length === 0 ? (
							<div className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3">
								{Array.from({ length: 6 }, (_, index) => (
									<div
										key={index}
										className="h-[190px] animate-pulse rounded-xl border border-border bg-card dark:border-white/10"
									/>
								))}
							</div>
						) : users.length === 0 ? (
							<div className="flex min-h-48 items-center justify-center rounded-[10px] border border-dashed border-border px-6 text-center text-[13px] text-subtle">
								{debouncedSearch || roleFilter !== "all" || teamFilterId
									? t("empty.filtered")
									: isOwner
										? t("empty.instance")
										: t("empty.workspace")}
							</div>
						) : (
							<>
								<div
									className={`grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3 transition-opacity ${
										isLoading ? "opacity-60" : ""
									}`}
								>
									{users.map((user) => {
										const isCurrentUser = user.id === currentUser?.id;
										return (
											<article
												key={user.id}
												className="group flex min-h-[190px] flex-col rounded-xl border border-hairline bg-card p-4 transition-[border-color,box-shadow] hover:border-border-hover hover:shadow-[0_3px_10px_rgba(0,0,0,0.06)] dark:border-white/10 dark:hover:border-white/20"
											>
												<div className="flex min-w-0 items-start gap-3">
													<UserAvatar
														name={user.name}
														pictureUrl={user.pictureUrl}
														userId={user.id}
														imageRevision={user.imageRevision}
														className="shrink-0"
													/>
													<div className="min-w-0 flex-1">
														<div className="flex min-w-0 items-center gap-2">
															<h2 className="truncate text-[13.5px] font-semibold text-foreground">
																{user.name || t("unnamed")}
															</h2>
															{isCurrentUser && (
																<span className="shrink-0 rounded-[4px] bg-hover px-1.5 py-0.5 text-[9px] font-bold text-foreground dark:bg-white/10 dark:text-foreground">
																	{t("you")}
																</span>
															)}
														</div>
														<p className="mt-0.5 truncate font-mono text-[11.5px] text-subtle dark:text-muted-foreground">
															{user.email}
														</p>
													</div>
													{isOwner &&
														!isCurrentUser &&
														(user.memberships?.length ?? 0) > 0 && (
															<DropdownMenu
																trigger={
																	<button
																		type="button"
																		aria-label={t("actionsFor", { name: user.name || user.email || t("userFallback") })}
																		className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover dark:hover:bg-white/10"
																	>
																		<MoreVertical className="size-[16px]" />
																	</button>
																}
																items={supervisionItems(user)}
															/>
														)}
													{!isOwner && isAdmin && !isCurrentUser && (
														<button
															type="button"
															aria-label={t("removeUser.ariaLabel", { name: user.name || user.email || t("userFallback") })}
															className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-ghost transition-colors hover:bg-[#FBEFED] hover:text-[#B04A3A] dark:hover:bg-rose-950"
															onClick={() => {
																void handleRemoveUser(user.id, user.name);
															}}
														>
															<X className="size-[15px]" />
														</button>
													)}
												</div>
												<div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4">
													<div className="min-w-0">
														<p className="mb-1.5 text-[10px] font-semibold text-meta">
															{t("columns.role")}
														</p>
														{renderRoleControl(user)}
													</div>
													{isAdmin && (
														<div className="min-w-0">
															<p className="mb-1.5 text-[10px] font-semibold text-meta">
																{t("columns.lastPrompt")}
															</p>
															<div className="flex min-h-[28px] items-center">
																{renderPromptActivity(user)}
															</div>
														</div>
													)}
													{!isOwner && (
														<div className="min-w-0">
															<p className="mb-1.5 text-[10px] font-semibold text-meta">
																{t("columns.team")}
															</p>
															{renderTeamControl(user)}
														</div>
													)}
												</div>
												<div className="mt-auto pt-4">
													<div className="grid grid-cols-2 gap-3 border-t border-hairline pt-3 dark:border-white/5">
														<div>
															<p className="mb-1.5 text-[10px] font-semibold text-meta">
																{t("columns.createWorkspaces")}
															</p>
															{renderWorkspaceCreationControl(user)}
														</div>
														<div>
															<p className="mb-1.5 text-[10px] font-semibold text-meta">
																{t("columns.deleteConversations")}
															</p>
															{renderThreadDeletionControl(user)}
														</div>
														<div className="col-span-2">
															<p className="mb-1.5 text-[10px] font-semibold text-meta">
																{t("columns.modelAccess")}
															</p>
															{renderModelAccessControl(user)}
														</div>
													</div>
												</div>
											</article>
										);
									})}
								</div>
								<DataTablePaginationFooter
									total={total}
									limit={PAGE_SIZE}
									offset={offset}
									onOffsetChange={setOffset}
									itemLabel={t("itemLabel", { count: total })}
								/>
							</>
						)}
					</div>
				</>
			)}

			{view === "teams" &&
				(teams.length === 0 ? (
					<div className="rounded-[10px] border border-dashed border-input bg-transparent px-[18px] py-8 text-center text-[14px] font-medium text-faint dark:border-white/10 dark:text-muted-foreground">
						{t("teams.empty")}
					</div>
				) : visibleTeams.length === 0 ? (
					<div className="rounded-[10px] border border-dashed border-input bg-transparent px-[18px] py-8 text-center text-[14px] font-medium text-faint dark:border-white/10 dark:text-muted-foreground">
						{t("teams.noMatch")}
					</div>
				) : (
					<div className="overflow-hidden rounded-[10px] border border-border bg-card dark:border-white/10">
						{visibleTeams.map((team) => (
							<div
								key={team.id}
								className="group flex items-center gap-3 border-b border-hairline px-4 py-[11px] transition-colors duration-[110ms] last:border-b-0 hover:bg-sidebar dark:border-white/5 dark:hover:bg-white/5"
							>
								{isAdmin ? (
									<button
										type="button"
										aria-label={t("teams.changeColorOf", { name: team.name })}
										title={t("teams.changeColor")}
										onClick={() => {
											openEditTeam(team);
										}}
										className="-m-1.5 flex shrink-0 cursor-pointer items-center justify-center rounded-full p-1.5 outline-none transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-brand/40"
									>
										<span
											className="block size-[9px] rounded-full"
											style={{ background: team.color ?? "#9E9E9E" }}
										/>
									</button>
								) : (
									<span
										className="block size-[9px] shrink-0 rounded-full"
										style={{ background: team.color ?? "#9E9E9E" }}
									/>
								)}
								<button
									type="button"
									title={t("teams.viewMembers")}
									onClick={() => {
										handleViewTeamMembers(team);
									}}
									className="min-w-0 flex-1 cursor-pointer truncate text-left text-[13.5px] font-semibold text-foreground outline-none hover:underline focus-visible:underline"
								>
									{team.name}
								</button>
								<span className="shrink-0 whitespace-nowrap text-[10.5px] text-meta dark:text-panel-dim">
									{t.rich("teams.memberCount", {
										count: team.memberCount,
										mono: (chunks) => <span className="font-mono">{chunks}</span>,
									})}
								</span>
								<div className="hidden shrink-0 items-center gap-1.5 md:flex">
									<button
										type="button"
										onClick={() => {
											handleViewTeamMembers(team);
										}}
										className={TEAM_ACTION_CLASS}
									>
										<Users className="size-3.5" />
										{t("teams.viewMembers")}
									</button>
									{canManageTeamAgents && (
										<button
											type="button"
											onClick={() => {
												setAgentsTeam(team);
											}}
											className={TEAM_ACTION_CLASS}
										>
											<Bot className="size-3.5" />
											{t("teams.agents")}
										</button>
									)}
									{isAdmin && (
										<>
											<button
												type="button"
												onClick={() => {
													openEditTeam(team);
												}}
												className={TEAM_ACTION_CLASS}
											>
												<Pencil className="size-3.5" />
												{tc("edit")}
											</button>
											<button
												type="button"
												aria-label={t("teams.deleteNamed", { name: team.name })}
												title={t("deleteTeam.confirm")}
												onClick={() => {
													void handleDeleteTeam(team);
												}}
												className="flex size-[30px] cursor-pointer items-center justify-center rounded-[7px] border border-border text-[#B04A3A] transition-colors hover:bg-[#FBEFED] dark:border-white/10 dark:hover:bg-rose-950"
											>
												<Trash2 className="size-3.5" />
											</button>
										</>
									)}
								</div>
								{isAdmin && (
									<DropdownMenu
										trigger={
											<button className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-all hover:bg-hover md:hidden dark:hover:bg-white/10">
												<MoreVertical className="size-[18px]" />
											</button>
										}
										items={[
											{
												label: t("teams.viewMembers"),
												icon: <Users />,
												onClick: () => {
													handleViewTeamMembers(team);
												},
											},
											...(canManageTeamAgents
												? [
														{
															label: t("teams.agents"),
															icon: <Bot />,
															onClick: () => {
																setAgentsTeam(team);
															},
														},
													]
												: []),
											{ separator: true },
											{
												label: t("teams.editNameAndColor"),
												icon: <Pencil />,
												onClick: () => {
													openEditTeam(team);
												},
											},
											{
												label: tc("delete"),
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													void handleDeleteTeam(team);
												},
											},
										]}
									/>
								)}
							</div>
						))}
					</div>
				))}

			{/* Pending invites */}
			{view === "users" && invites.length > 0 && (
				<>
					<div className="flex items-baseline gap-2.5 pt-[22px] pb-3">
						<span className="text-[14px] font-bold tracking-[-0.01em] text-foreground">
							{t("invites.title")}
						</span>
						<span className="font-mono text-[10.5px] text-meta dark:text-panel-dim">
							{invites.length}
						</span>
						<span className="h-px flex-1 self-center bg-border dark:bg-white/10" />
					</div>

					<div className="overflow-hidden rounded-[10px] border border-border bg-card dark:border-white/10">
						{invites.map((invite) => (
							<div
								key={invite.id}
								className="flex flex-col gap-3 border-b border-hairline px-4 py-[11px] last:border-b-0 md:grid md:grid-cols-[1fr_150px_auto] md:items-center md:gap-4 dark:border-white/5"
							>
								{/* Envelope + email + meta */}
								<div className="flex min-w-0 items-center gap-3">
									<span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-input text-meta dark:border-white/15">
										<Mail className="size-[14px]" />
									</span>
									<div className="min-w-0">
										<div className="truncate font-mono text-[12px] font-medium text-foreground">
											{invite.email}
										</div>
										<div className="mt-0.5 truncate text-[11.5px] text-meta dark:text-panel-dim">
											{t("invites.invitedBy", {
												time: timeAgo(invite.createdAt, locale),
												name: getInviterShortName(invite.invitedByName) ?? tc("unknown"),
											})}
										</div>
									</div>
								</div>

								{/* Status pill */}
								<span className="inline-flex w-fit items-center gap-1.5 rounded-[4px] bg-warning-bg px-2.5 py-1 text-[11px] font-semibold text-warning dark:bg-amber-950 dark:text-amber-300">
									<span className="size-[5px] rounded-full bg-warning" />
									{t("invites.roleInvite", { role: invite.role })}
								</span>

								{/* Actions */}
								<div className="flex items-center gap-1.5">
									{invite.inviteUrl && (
										<button
											className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-3 py-1.5 text-[12px] font-medium text-subtle transition-colors hover:bg-sidebar dark:border-white/10 dark:text-muted-foreground dark:hover:bg-white/5"
											onClick={() => { void handleCopyInviteLink(invite); }}
										>
											{copiedInviteId === invite.id ? (
												<Check className="size-3.5" />
											) : (
												<Copy className="size-3.5" />
											)}
											{copiedInviteId === invite.id ? t("invites.copied") : t("invites.copyLink")}
										</button>
									)}
									{isAdmin && (
										<button
											className="cursor-pointer whitespace-nowrap rounded-[7px] border border-border px-3 py-1.5 text-[12px] font-medium text-[#B04A3A] transition-colors hover:bg-[#FBEFED] dark:border-white/10 dark:hover:bg-rose-950"
											onClick={() => { void handleDeleteInvite(invite.id); }}
										>
											{t("invites.revoke")}
										</button>
									)}
								</div>
							</div>
						))}
					</div>
				</>
			)}
		</WorkspacePage>
	);
}
