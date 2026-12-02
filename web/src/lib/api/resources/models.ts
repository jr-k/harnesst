/**
 * Model resource — `/model-providers`: the models members can pick, and the
 * admin-side catalog management (enable/disable, workspace default, whitelist sync).
 *
 * Plain functions over the axios client: routes, params and response types
 * live here and nowhere else. No React, no stores, no toasts; failures reject
 * with `ApiError`. Cache updates belong to the store that calls these.
 */
import { api } from "@/lib/api/client";
import type {
	DeviceLogin,
	DeviceLoginPoll,
	ManagedModel,
	Model,
	ModelProviderConfig,
	ModelSubscription,
	OllamaDiscoveryResult,
	PkceComplete,
	PkceLogin,
	SubscriptionProvider,
	SubscriptionUsage,
	WhitelistSyncResult,
} from "@/types/models";

/** Models enabled for the workspace — what pickers offer. */
export async function listModels(): Promise<Model[]> {
	const response = await api.get<Model[]>("/model-providers/models");
	return response.data;
}

/** The whole catalog with its enablement flags — admin only (403 otherwise). */
export async function listManagedModels(): Promise<ManagedModel[]> {
	const response = await api.get<ManagedModel[]>(
		"/model-providers/models/manage",
	);
	return response.data;
}

/** Every supported provider and its write-only credential status. */
export async function listProviderConfigs(): Promise<ModelProviderConfig[]> {
	const response = await api.get<ModelProviderConfig[]>(
		"/model-providers/manage",
	);
	return response.data;
}

/** Store or replace one provider key. The plaintext value is never returned. */
export async function setProviderApiKey(
	provider: string,
	apiKey: string,
): Promise<ModelProviderConfig> {
	const response = await api.put<ModelProviderConfig>(
		`/model-providers/manage/${encodeURIComponent(provider)}/api-key`,
		{ apiKey },
	);
	return response.data;
}

/** Remove the DB key. A deployment-level fallback may remain active. */
export async function deleteProviderApiKey(
	provider: string,
): Promise<ModelProviderConfig> {
	const response = await api.delete<ModelProviderConfig>(
		`/model-providers/manage/${encodeURIComponent(provider)}/api-key`,
	);
	return response.data;
}

/** Validate, store, and discover models from a workspace Ollama endpoint. */
export async function connectOllama(
	baseUrl: string,
): Promise<OllamaDiscoveryResult> {
	const response = await api.put<OllamaDiscoveryResult>(
		"/model-providers/manage/ollama",
		{ baseUrl },
	);
	return response.data;
}

/** Refresh models from the currently configured Ollama endpoint. */
export async function discoverOllama(): Promise<OllamaDiscoveryResult> {
	const response = await api.post<OllamaDiscoveryResult>(
		"/model-providers/manage/ollama/discover",
	);
	return response.data;
}

/** Disconnect Ollama while retaining model enablement decisions for reconnect. */
export async function disconnectOllama(): Promise<ModelProviderConfig> {
	const response = await api.delete<ModelProviderConfig>(
		"/model-providers/manage/ollama",
	);
	return response.data;
}

/** Enable or disable one catalog model for the workspace. */
export async function setModelEnabled(
	provider: string,
	modelId: string,
	isEnabled: boolean,
): Promise<void> {
	const modelPath = modelId.split("/").map(encodeURIComponent).join("/");
	await api.put(
		`/model-providers/models/${encodeURIComponent(provider)}/${modelPath}`,
		{ isEnabled },
	);
}

/** Make one model the workspace default (preselects pickers, used by Slack). */
export async function setDefaultModel(
	provider: string,
	modelId: string,
): Promise<void> {
	await api.put("/model-providers/models/default", { provider, modelId });
}

/** Back to automatic: the first available model is used. */
export async function clearDefaultModel(): Promise<void> {
	await api.delete("/model-providers/models/default");
}

/** Make one model the workspace quick model: the runtime's short
 * intermediate calls (lazy tool-discovery routing) run on it. */
export async function setQuickModel(
	provider: string,
	modelId: string,
): Promise<void> {
	await api.put("/model-providers/models/quick", { provider, modelId });
}

/** Unset the quick model: the thread's model at minimal effort is used. */
export async function clearQuickModel(): Promise<void> {
	await api.delete("/model-providers/models/quick");
}

/** The current user's personal subscriptions, connected or not. */
export async function listSubscriptions(): Promise<ModelSubscription[]> {
	const response = await api.get<ModelSubscription[]>(
		"/model-providers/subscriptions",
	);
	return response.data;
}

/** The quota windows of the current user's subscription, as its provider reports them. */
export async function getSubscriptionUsage(
	provider: SubscriptionProvider,
): Promise<SubscriptionUsage> {
	const response = await api.get<SubscriptionUsage>(
		`/model-providers/subscriptions/${provider}/usage`,
	);
	return response.data;
}

/** Start a device-code sign-in: show the code, then poll until connected. */
export async function startSubscriptionLogin(
	provider: SubscriptionProvider,
): Promise<DeviceLogin> {
	const response = await api.post<DeviceLogin>(
		`/model-providers/subscriptions/${provider}/device`,
	);
	return response.data;
}

export async function pollSubscriptionLogin(
	provider: SubscriptionProvider,
): Promise<DeviceLoginPoll> {
	const response = await api.post<DeviceLoginPoll>(
		`/model-providers/subscriptions/${provider}/device/poll`,
	);
	return response.data;
}

/** Start a PKCE sign-in (Claude): open authorizeUrl, then complete with the pasted code. */
export async function startSubscriptionPkce(
	provider: SubscriptionProvider,
): Promise<PkceLogin> {
	const response = await api.post<PkceLogin>(
		`/model-providers/subscriptions/${provider}/pkce`,
	);
	return response.data;
}

export async function completeSubscriptionPkce(
	provider: SubscriptionProvider,
	code: string,
	state?: string,
): Promise<PkceComplete> {
	const response = await api.post<PkceComplete>(
		`/model-providers/subscriptions/${provider}/pkce/complete`,
		{ code, state: state ?? null },
	);
	return response.data;
}

export async function disconnectSubscription(
	provider: SubscriptionProvider,
): Promise<ModelSubscription> {
	const response = await api.delete<ModelSubscription>(
		`/model-providers/subscriptions/${provider}`,
	);
	return response.data;
}

/** Re-pull the CDN whitelist; reports what was added and removed. */
export async function syncWhitelist(): Promise<WhitelistSyncResult> {
	const response = await api.post<WhitelistSyncResult>(
		"/model-providers/whitelist/sync",
	);
	return response.data;
}
