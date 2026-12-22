import type { Locale } from "@/i18n/config";
import type { ModelCredentialSource } from "@/types/models";
import type { UserModelAccess, WorkspaceRole } from "@/types/users";

/** Which agent a new conversation opens with. */
export type NewConversationAgent = "default" | "last_used";

/** `GET /auth/me`. */
export interface CurrentUser {
	id: string;
	name: string | null;
	firstName: string | null;
	lastName: string | null;
	email: string | null;
	role: WorkspaceRole;
	workspaceId: string | null;
	canCreateWorkspace: boolean;
	canDeleteThreads: boolean;
	modelAccess: UserModelAccess | null;
	isInstanceOwner: boolean;
	teamId: string | null;
	pictureUrl: string | null;
	imageRevision: string | null;
	twoFactorEnabled: boolean;
	twoFactorEnforced: boolean;
	twoFactorRequired: boolean;
	preferencesOnboardingVersion: number;
	notificationsEnabled: boolean;
	newConversationAgent: NewConversationAgent;
	/** Desktop only: Computer actions run without asking for approval. */
	autoApproveComputerTools: boolean;
	/** Continue a run on the other credential when one runs out of quota. */
	modelCredentialFallback: boolean;
	/** Credential for conversations started from Slack, Telegram or WhatsApp;
	 * null = the subscription when it serves the model. */
	sideChannelCredentialSource: ModelCredentialSource | null;
	/** Where a new web conversation's billing switch starts;
	 * null = the subscription when it serves the model. */
	webCredentialSource: ModelCredentialSource | null;
	timezone: string | null;
	/** Interface language; null follows the browser. */
	language: Locale | null;
	supervision: {
		actorId: string;
		actorName: string | null;
		actorEmail: string | null;
		workspaceId: string;
	} | null;
	createdAt: string;
	updatedAt: string;
}

/** `GET /auth/providers` — which sign-in methods the workspace offers. */
export interface AuthProviders {
	password: boolean;
	passwordReset: boolean;
	google: boolean;
	/** Generic OpenID Connect provider (Authentik, Zitadel, Keycloak…). */
	oidc: boolean;
	oidcName: string | null;
	setupRequired: boolean;
}

export interface OidcAuthenticationSettings {
	enabled: boolean;
	isConfigured: boolean;
	displayName: string | null;
	issuer: string | null;
	scopes: string;
	allowUnverifiedEmail: boolean;
	clientIdLast4: string | null;
	callbackUrl: string;
}

/** Google fields sit at the top level; the OpenID Connect provider is nested. */
export interface WorkspaceAuthenticationSettings {
	enabled: boolean;
	isConfigured: boolean;
	ssoExclusive: boolean;
	enforceTwoFactor: boolean;
	clientIdLast4: string | null;
	clientIdLength: number | null;
	callbackUrl: string;
	oidc: OidcAuthenticationSettings;
}

export interface OidcAuthenticationUpdate {
	enabled?: boolean;
	displayName?: string;
	issuer?: string;
	scopes?: string;
	allowUnverifiedEmail?: boolean;
	clientId?: string;
	clientSecret?: string;
}

export interface WorkspaceAuthenticationUpdate {
	enabled?: boolean;
	ssoExclusive?: boolean;
	enforceTwoFactor?: boolean;
	clientId?: string;
	clientSecret?: string;
	oidc?: OidcAuthenticationUpdate;
}

export interface SignInResult {
	twoFactorRequired: boolean;
}

/** `GET /auth/invite/{token}` — what an invitee sees before accepting. */
export interface InviteInfo {
	email: string;
	role: string;
	workspaceName: string;
	passwordEnabled: boolean;
	googleEnabled: boolean;
	oidcEnabled: boolean;
	oidcName: string | null;
}

export interface PersonalAccessToken {
	id: string;
	name: string;
	prefix: string;
	createdAt: string;
}

/** `POST /auth/tokens` — the plaintext is shown once and never stored. */
export interface PersonalAccessTokenCreated extends PersonalAccessToken {
	token: string;
}
