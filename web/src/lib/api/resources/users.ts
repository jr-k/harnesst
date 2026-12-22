/**
 * User resource — `/users`. Workspace membership, roles and team assignment.
 * Plain functions over the axios client; failures reject with `ApiError`.
 */
import type { Locale } from "@/i18n/config";
import { api } from "@/lib/api/client";
import { browserTimeZone } from "@/lib/usage/format";
import type { Paginated } from "@/types/api";
import type { CurrentUser, NewConversationAgent } from "@/types/auth";
import type { ModelCredentialSource } from "@/types/models";
import type { ThreadTab } from "@/types/thread-tabs";
import type {
	InstanceUser,
	RoleCounts,
	User,
	UserModelAccess,
	UserPromptActivity,
	WorkspaceRole,
} from "@/types/users";

export interface UserListParams {
	limit: number;
	offset: number;
	/** Only members holding this role. */
	role?: WorkspaceRole;
	/** Name or email substring. */
	search?: string;
	/** Only members assigned to this team. */
	teamId?: string;
	/** Role and team are the user's in the active workspace; "this month"
	 * is measured in the browser's time zone. */
	sort?: UserSort;
	direction?: "asc" | "desc";
}

export const USER_SORTS = [
	"name",
	"email",
	"role",
	"team",
	"last_prompt",
	"usage",
	"workspaces",
	"can_create_workspace",
	"can_delete_threads",
	"model_access",
] as const;
export type UserSort = (typeof USER_SORTS)[number];

export async function listUsers(params: UserListParams): Promise<Paginated<User>> {
	const response = await api.get<Paginated<User>>("/users", {
		params: { ...params, tz: browserTimeZone() },
	});
	return response.data;
}

export async function listInstanceUsers(
	params: UserListParams,
): Promise<Paginated<InstanceUser>> {
	const response = await api.get<Paginated<InstanceUser>>("/users/instance", {
		params: { ...params, tz: browserTimeZone() },
	});
	return response.data;
}

export async function getRoleCounts(): Promise<RoleCounts> {
	const response = await api.get<RoleCounts>("/users/role-counts");
	return response.data;
}

export async function getPromptActivity(
	userIds: string[],
): Promise<UserPromptActivity[]> {
	if (userIds.length === 0) return [];
	const query = userIds
		.map((userId) => `user_ids=${encodeURIComponent(userId)}`)
		.join("&");
	const response = await api.get<UserPromptActivity[]>(
		`/users/prompt-activity?${query}`,
	);
	return response.data;
}

export async function setUserRole(userId: string, role: WorkspaceRole): Promise<void> {
	await api.patch(`/users/${userId}/role`, { role });
}

export async function setUserTeam(userId: string, teamId: string | null): Promise<void> {
	await api.patch(`/users/${userId}/team`, { teamId });
}

export async function setCanCreateWorkspace(
	userId: string,
	canCreateWorkspace: boolean,
): Promise<User> {
	const response = await api.patch<User>(`/users/${userId}`, { canCreateWorkspace });
	return response.data;
}

export async function setCanDeleteThreads(
	userId: string,
	canDeleteThreads: boolean,
): Promise<User> {
	const response = await api.patch<User>(`/users/${userId}`, { canDeleteThreads });
	return response.data;
}

/** `null` hands the choice back to the workspace. */
export async function setModelAccess(
	userId: string,
	modelAccess: UserModelAccess | null,
): Promise<User> {
	const response = await api.patch<User>(`/users/${userId}`, { modelAccess });
	return response.data;
}

export async function deleteUser(userId: string): Promise<void> {
	await api.delete(`/users/${userId}`);
}

export async function updateProfile(payload: {
	firstName: string;
	lastName: string;
}): Promise<CurrentUser> {
	const response = await api.patch<CurrentUser>("/users/me", payload);
	return response.data;
}

export async function updatePreferencesOnboarding(
	version: number,
): Promise<number> {
	const response = await api.put<{ version: number }>(
		"/users/me/preferences-onboarding",
		{ version },
	);
	return response.data.version;
}

export async function getThreadTabs(): Promise<ThreadTab[]> {
	const response = await api.get<{ tabs: ThreadTab[] }>("/users/me/thread-tabs");
	return response.data.tabs;
}

/** `keepalive` lets a save started while the page unloads still land. */
export async function saveThreadTabs(
	tabs: ThreadTab[],
	{ keepalive = false }: { keepalive?: boolean } = {},
): Promise<void> {
	await api.put(
		"/users/me/thread-tabs",
		{ tabs },
		keepalive ? { adapter: "fetch", fetchOptions: { keepalive: true } } : undefined,
	);
}

export async function setLanguage(language: Locale): Promise<Locale | null> {
	const response = await api.put<{ language: Locale | null }>(
		"/users/me/language",
		{ language },
	);
	return response.data.language;
}

export async function setTimezone(timezone: string): Promise<string> {
	const response = await api.put<{ timezone: string }>("/users/me/timezone", {
		timezone,
	});
	return response.data.timezone;
}

export async function getNotificationsEnabled(): Promise<boolean> {
	const response = await api.get<{ enabled: boolean }>(
		"/users/me/notifications",
	);
	return response.data.enabled;
}

export async function updateNotificationsEnabled(
	enabled: boolean,
): Promise<boolean> {
	const response = await api.put<{ enabled: boolean }>(
		"/users/me/notifications",
		{ enabled },
	);
	return response.data.enabled;
}

export async function updateNewConversationAgent(
	agent: NewConversationAgent,
): Promise<NewConversationAgent> {
	const response = await api.put<{ agent: NewConversationAgent }>(
		"/users/me/new-conversation-agent",
		{ agent },
	);
	return response.data.agent;
}

export async function updateComputerApprovals(
	autoApprove: boolean,
): Promise<boolean> {
	const response = await api.put<{ autoApprove: boolean }>(
		"/users/me/computer-approvals",
		{ autoApprove },
	);
	return response.data.autoApprove;
}

export async function updateModelCredentialFallback(
	enabled: boolean,
): Promise<boolean> {
	const response = await api.put<{ enabled: boolean }>(
		"/users/me/model-credential-fallback",
		{ enabled },
	);
	return response.data.enabled;
}

export async function updateSideChannelCredentialSource(
	source: ModelCredentialSource | null,
): Promise<ModelCredentialSource | null> {
	const response = await api.put<{ source: ModelCredentialSource | null }>(
		"/users/me/side-channel-credential-source",
		{ source },
	);
	return response.data.source;
}

export async function updateWebCredentialSource(
	source: ModelCredentialSource | null,
): Promise<ModelCredentialSource | null> {
	const response = await api.put<{ source: ModelCredentialSource | null }>(
		"/users/me/web-credential-source",
		{ source },
	);
	return response.data.source;
}

export async function changePassword(payload: {
	currentPassword: string | null;
	newPassword: string;
}): Promise<void> {
	await api.put("/users/me/password", payload);
}

export function userImageUrl(userId: string, revision: string): string {
	return `/api/backend/users/${userId}/image?v=${encodeURIComponent(revision)}`;
}

export async function uploadProfileImage(file: File): Promise<string> {
	const form = new FormData();
	form.append("file", file);
	const response = await api.put<{ imageRevision: string }>("/users/me/image", form);
	return response.data.imageRevision;
}

export async function deleteProfileImage(): Promise<void> {
	await api.delete("/users/me/image");
}

export interface TwoFactorStatus {
	enabled: boolean;
	backupCodesRemaining: number;
}

export interface TwoFactorSetup {
	secret: string;
	otpauthUri: string;
	qrCodeDataUrl: string;
	setupToken: string;
}

export async function getTwoFactorStatus(): Promise<TwoFactorStatus> {
	const response = await api.get<TwoFactorStatus>("/users/me/two-factor");
	return response.data;
}

export async function beginTwoFactorSetup(
	currentPassword: string | null,
): Promise<TwoFactorSetup> {
	const response = await api.post<TwoFactorSetup>("/users/me/two-factor/setup", {
		currentPassword,
	});
	return response.data;
}

export async function confirmTwoFactorSetup(
	setupToken: string,
	code: string,
): Promise<string[]> {
	const response = await api.post<{ backupCodes: string[] }>(
		"/users/me/two-factor/confirm",
		{ setupToken, code },
	);
	return response.data.backupCodes;
}

export async function disableTwoFactor(payload: {
	currentPassword: string | null;
	code: string;
}): Promise<void> {
	await api.post("/users/me/two-factor/disable", payload);
}

export async function regenerateBackupCodes(payload: {
	currentPassword: string | null;
	code: string;
}): Promise<string[]> {
	const response = await api.post<{ backupCodes: string[] }>(
		"/users/me/two-factor/backup-codes",
		payload,
	);
	return response.data.backupCodes;
}
