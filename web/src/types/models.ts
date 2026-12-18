export interface Model {
	id: string;
	name: string;
	chef: string;
	chefSlug: string;
	providers: string[];
	// The effective workspace default (admin-flagged model when available,
	// else the first available one) — pickers preselect this row.
	isDefault: boolean;
	// Whether the model accepts non-text input — gates composer attachments
	// per model (not per chef: GLM 5.3 Flash takes images, plain 5.3 doesn't).
	multimodal: boolean;
	// Maximum input tokens, null when the catalog doesn't know it.
	contextWindow: number | null;
	// Reasoning-effort values the user may pick for this model (empty = no
	// effort knob, render no picker) and the level in effect when they pick
	// nothing (null = provider-managed/dynamic, shown as Auto).
	reasoningEffortLevels: string[];
	reasoningEffortDefault: string | null;
	// The credentials able to pay for this model for the current user. The
	// composer offers the key/account switch only when both are listed.
	credentialSources: ModelCredentialSource[];
}

// Which credential pays for a conversation's tokens: the workspace API key
// or the user's personal subscription.
export type ModelCredentialSource = "api_key" | "account";

// One row of the admin Settings view (GET /model-providers/models/manage):
// a whitelist model with its enablement state, or an orphan enablement row
// whose model left the whitelist (deprecated).
export interface ManagedModel {
	provider: string;
	modelId: string;
	displayName: string;
	chef: string;
	chefSlug: string;
	multimodal: boolean;
	supportsStructuredOutput: boolean;
	supportsTools: boolean;
	isAvailable: boolean;
	isEnabled: boolean;
	// The explicit admin choice only (no fallback) — unset shows as unset.
	isDefault: boolean;
	// The workspace quick model (explicit choice): used for the runtime's
	// short intermediate calls such as lazy tool-discovery routing.
	isQuick: boolean;
	deprecated: boolean;
}

export type ModelProviderCredentialSource =
	| "database"
	| "environment"
	| "adc"
	| "none";

export interface ModelProviderConfig {
	name: string;
	isConfigured: boolean;
	source: ModelProviderCredentialSource;
	configurationType: "api_key" | "base_url";
	baseUrl: string | null;
	last4: string | null;
	keyLength: number | null;
	// Members can serve this provider's models with a personal subscription,
	// so its models may be enabled without a workspace API key.
	supportsSubscription: boolean;
}

export type SubscriptionProvider = "chatgpt" | "claude";

// A user's personal provider subscription (GET /model-providers/subscriptions).
export interface ModelSubscription {
	provider: SubscriptionProvider;
	// The model provider whose catalog the subscription serves.
	serves: string;
	isConnected: boolean;
	email: string | null;
	planType: string | null;
	// null = the provider did not report which models the plan includes.
	modelIds: string[] | null;
	connectedAt: string | null;
}

// One rolling usage limit of a subscription plan (5-hour, weekly...).
export interface SubscriptionQuotaWindow {
	label: string;
	// 0 to 100.
	usedPercent: number;
	resetsAt: string | null;
	// Set when the window only throttles one model family (e.g. "sonnet").
	modelFamily: string | null;
}

// GET /model-providers/subscriptions/{provider}/usage.
export interface SubscriptionUsage {
	provider: SubscriptionProvider;
	planType: string | null;
	// False when the provider could not be asked or did not answer.
	available: boolean;
	// A window that throttles every model is full.
	limitReached: boolean;
	// The provider keeps serving past the plan's limits, billed separately.
	extraUsage: boolean;
	windows: SubscriptionQuotaWindow[];
}

export interface DeviceLogin {
	userCode: string;
	verificationUrl: string;
	interval: number;
	expiresAt: string;
}

export interface DeviceLoginPoll {
	status: "pending" | "connected" | "expired";
	subscription: ModelSubscription | null;
}

export interface PkceLogin {
	authorizeUrl: string;
	expiresAt: string;
}

export interface PkceComplete {
	status: "connected";
	subscription: ModelSubscription;
}

export interface OllamaDiscoveryResult {
	config: ModelProviderConfig;
	discoveredCount: number;
	availableCount: number;
}

export interface WhitelistSyncResult {
	added: string[];
	removed: string[];
	modelCount: number;
	fetchedAt: string;
}
