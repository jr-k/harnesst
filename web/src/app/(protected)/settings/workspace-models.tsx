"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ChevronRight,
	KeyRound,
	Loader2,
	RefreshCw,
	Sparkles,
	Trash2,
} from "lucide-react";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { SearchBar } from "@/components/ui/search-bar";
import { Switch } from "@/components/ui/switch";
import { useModelAccess } from "@/hooks/use-model-access";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import * as modelsApi from "@/lib/api/resources/models";
import { isApiError } from "@/lib/api/errors";
import { useModelsStore } from "@/stores/models-store";
import type {
	ManagedModel,
	ModelProviderConfig,
	WhitelistSyncResult,
} from "@/types/models";
import {
	SettingsGroup,
	SettingsIconTile,
	SettingsRow,
	SettingsSection,
	SettingsSelect,
	settingsButtonClass,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

const PROVIDER_LABELS = new Map<string, string>([
	["openai", "OpenAI"],
	["anthropic", "Anthropic"],
	["google", "Google"],
	["deepseek", "DeepSeek"],
	["xiaomi", "Xiaomi"],
	["openrouter", "OpenRouter"],
	["meta", "Meta"],
	["ollama", "Ollama"],
]);

function providerLabel(provider: string): string {
	return PROVIDER_LABELS.get(provider) ?? provider;
}

function apiErrorDetail(error: unknown): string | null {
	return isApiError(error) ? error.detail : null;
}

function syncSummary(result: WhitelistSyncResult): string {
	const changes = [
		result.added.length > 0 && `${result.added.length} added`,
		result.removed.length > 0 && `${result.removed.length} removed`,
	]
		.filter(Boolean)
		.join(", ");
	return `Catalog synced, ${changes || "no changes"} (${result.modelCount} models).`;
}

function orderManagedModels(models: ManagedModel[]): ManagedModel[] {
	return [...models].sort(
		(a, b) => Number(b.isEnabled) - Number(a.isEnabled),
	);
}

function preserveManagedModelOrder(
	current: ManagedModel[],
	incoming: ManagedModel[],
): ManagedModel[] {
	const byKey = new Map(
		incoming.map((model) => [`${model.provider}/${model.modelId}`, model]),
	);
	const ordered = current.flatMap((model) => {
		const updated = byKey.get(`${model.provider}/${model.modelId}`);
		if (!updated) return [];
		byKey.delete(`${model.provider}/${model.modelId}`);
		return [updated];
	});
	return [...ordered, ...byKey.values()];
}

/** Small pill next to a model name: its workspace role. */
function RolePill({ children }: { children: React.ReactNode }) {
	return (
		<span className="shrink-0 rounded-full bg-brand-chip px-2 py-px text-[11px] font-medium text-foreground">
			{children}
		</span>
	);
}

function StatusDot({ on }: { on: boolean }) {
	return (
		<span
			aria-hidden
			className={`size-1.5 shrink-0 rounded-full ${on ? "bg-emerald-500" : "bg-faint"}`}
		/>
	);
}

function credentialSummary(
	provider: ModelProviderConfig,
	apiKeysEnabled = true,
): string {
	if (!apiKeysEnabled) return "Member subscriptions only";
	if (provider.configurationType === "base_url") {
		return provider.baseUrl ? `Connected to ${provider.baseUrl}` : "Endpoint not configured";
	}
	switch (provider.source) {
		case "database":
			return provider.last4 ? `API key ending in ${provider.last4}` : "API key configured";
		case "environment":
			return "Deployment environment key";
		case "adc":
			return "Google Application Default Credentials";
		default:
			return provider.supportsSubscription
				? "No API key, member subscriptions only"
				: "No API key";
	}
}

/** Whether a model can be picked as the default or quick model. */
function isSelectable(
	model: ManagedModel,
	provider: ModelProviderConfig | undefined,
	apiKeysEnabled: boolean,
) {
	return (
		model.isEnabled &&
		(!!provider?.isConfigured ||
			(!apiKeysEnabled && !!provider?.supportsSubscription)) &&
		model.supportsTools &&
		!model.deprecated
	);
}

interface WorkspaceModelsProps {
	onForbidden: () => void;
	/** Reports usable models: enabled and backed by configured credentials. */
	onCountChange?: (count: number) => void;
	/** Refresh the remote catalog once before the initial list is loaded. */
	syncOnMount?: boolean;
	showSyncControl?: boolean;
	/** Change it to reload the list after models were changed elsewhere. */
	reloadKey?: number;
	/** The quick model row; onboarding only sets the default. */
	showQuickModel?: boolean;
	/** List providers above the defaults, for a first-time setup. */
	providersFirst?: boolean;
}

export default function WorkspaceModels({
	onForbidden,
	onCountChange,
	syncOnMount = false,
	showSyncControl = true,
	reloadKey = 0,
	showQuickModel = true,
	providersFirst = false,
}: WorkspaceModelsProps) {
	const refreshModels = useModelsStore((state) => state.refreshModels);
	const { apiKeysEnabled, subscriptionsEnabled } = useModelAccess();
	const [models, setModels] = useState<ManagedModel[]>([]);
	const [storedProviders, setProviders] = useState<ModelProviderConfig[]>([]);
	// A mode the instance owner turned off keeps its credentials stored: the
	// providers are shown as if they were absent.
	const providers = useMemo(
		() =>
			storedProviders.flatMap((provider) => {
				if (!apiKeysEnabled && !provider.supportsSubscription) return [];
				return [
					{
						...provider,
						isConfigured: apiKeysEnabled && provider.isConfigured,
						source: apiKeysEnabled ? provider.source : ("none" as const),
						supportsSubscription:
							subscriptionsEnabled && !!provider.supportsSubscription,
					},
				];
			}),
		[apiKeysEnabled, storedProviders, subscriptionsEnabled],
	);
	const [searchQuery, setSearchQuery] = useState("");
	const [selectedProvider, setSelectedProvider] = useQueryParamState("provider");
	const [keyDrafts, setKeyDrafts] = useState<
		Partial<Record<string, string>>
	>({});
	const [keyEditorProvider, setKeyEditorProvider] = useState<string | null>(
		null,
	);
	const [ollamaUrlDraft, setOllamaUrlDraft] = useState("");
	const [pendingProviders, setPendingProviders] = useState<ReadonlySet<string>>(
		new Set(),
	);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [isSyncing, setIsSyncing] = useState(false);
	// Keys with a PUT in flight — a Set so overlapping toggles on different
	// rows don't re-enable each other's switch mid-request.
	const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
		new Set(),
	);
	// Default changes rewrite every row's flag, so they are serialized: all
	// stars lock while one request is in flight.
	const [isDefaultUpdating, setIsDefaultUpdating] = useState(false);
	// Same serialization for the quick-model flag.
	const [isQuickUpdating, setIsQuickUpdating] = useState(false);
	const [status, setStatus] = useState<{
		kind: "info" | "error";
		text: string;
	} | null>(null);

	// Latest-callback ref: keeps loadManaged's identity stable (its consumer
	// is a mount effect) without freezing the first render's onForbidden.
	const onForbiddenRef = useRef(onForbidden);
	useEffect(() => {
		onForbiddenRef.current = onForbidden;
	}, [onForbidden]);

	const onCountChangeRef = useRef(onCountChange);
	useEffect(() => {
		onCountChangeRef.current = onCountChange;
	}, [onCountChange]);

	const hasSyncedOnMountRef = useRef(false);
	const hasLoadedModelsRef = useRef(false);
	useEffect(() => {
		if (!hasLoadedModelsRef.current) return;
		const configuredProviders = new Set(
			providers
				.filter(
					(provider) =>
						provider.isConfigured ||
						(!apiKeysEnabled && provider.supportsSubscription),
				)
				.map((provider) => provider.name),
		);
		onCountChangeRef.current?.(
			models.filter(
				(model) =>
					model.isEnabled &&
					model.isAvailable &&
					model.supportsTools &&
					configuredProviders.has(model.provider),
			).length,
		);
	}, [apiKeysEnabled, models, providers]);

	const loadManaged = useCallback(async () => {
		setIsLoading(true);
		setLoadFailed(false);
		if (syncOnMount && !hasSyncedOnMountRef.current) {
			hasSyncedOnMountRef.current = true;
			setIsSyncing(true);
			try {
				await modelsApi.syncWhitelist();
			} catch (error: unknown) {
				if (isApiError(error) && error.status === 403) {
					onForbiddenRef.current();
					setIsLoading(false);
					return;
				}
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						"Catalog sync failed. The existing catalog is shown instead.",
				});
			} finally {
				setIsSyncing(false);
			}
		}
		try {
			const [managed, providerConfigs] = await Promise.all([
				modelsApi.listManagedModels(),
				modelsApi.listProviderConfigs(),
			]);
			setModels(orderManagedModels(managed));
			setProviders(providerConfigs);
			const ollama = providerConfigs.find(
				(provider) => provider.name === "ollama",
			);
			setOllamaUrlDraft((current) => current || ollama?.baseUrl || "");
			// Only model state originating from a successful fetch reports a count;
			// the initial empty array must not show a misleading "Models 0".
			hasLoadedModelsRef.current = true;
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbiddenRef.current();
			} else {
				console.error("Error fetching workspace models:", error);
				// Distinct from an empty catalog — "no providers configured"
				// would send the admin chasing the wrong problem.
				setLoadFailed(true);
			}
		} finally {
			setIsLoading(false);
		}
	}, [syncOnMount]);

	useEffect(() => {
		const timeoutId = window.setTimeout(() => {
			void loadManaged();
		}, 0);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [loadManaged]);

	const loadedReloadKeyRef = useRef(reloadKey);
	useEffect(() => {
		if (loadedReloadKeyRef.current === reloadKey) return;
		const timeoutId = window.setTimeout(() => {
			loadedReloadKeyRef.current = reloadKey;
			void loadManaged();
		}, 0);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [loadManaged, reloadKey]);

	// The order is frozen from the last load: toggling a row updates it in place
	// instead of making it jump between the enabled and disabled sections.
	const providerGroups = useMemo(
		() =>
			providers.map((provider) => {
				const providerModels = models.filter(
					(model) => model.provider === provider.name,
				);
				return {
					provider,
					models: providerModels,
					enabledCount: providerModels.filter((model) => model.isEnabled)
						.length,
					totalCount: providerModels.length,
				};
			}),
		[models, providers],
	);

	const selectedGroup =
		providerGroups.find(
			({ provider }) => provider.name === selectedProvider,
		) ??
		providerGroups.find(({ provider }) => provider.isConfigured) ??
		providerGroups[0];

	// Every provider starts collapsed so the whole list is visible on arrival.
	const [isCollapsed, setIsCollapsed] = useState(true);
	const expandedProvider = isCollapsed ? null : selectedGroup?.provider.name;

	const visibleModels = useMemo(() => {
		const query = searchQuery.trim().toLocaleLowerCase();
		if (!selectedGroup || !query) return selectedGroup?.models ?? [];
		return selectedGroup.models.filter(
			(model) =>
				model.displayName.toLocaleLowerCase().includes(query) ||
				model.modelId.toLocaleLowerCase().includes(query),
		);
	}, [selectedGroup, searchQuery]);

	const closeKeyEditor = () => {
		if (keyEditorProvider) {
			setKeyDrafts((current) => ({ ...current, [keyEditorProvider]: "" }));
		}
		setKeyEditorProvider(null);
	};

	const updateProvider = (updated: ModelProviderConfig) => {
		setProviders((current) =>
			current.map((provider) =>
				provider.name === updated.name ? updated : provider,
			),
		);
	};

	const handleProviderKeySave = async (provider: ModelProviderConfig) => {
		const apiKey = keyDrafts[provider.name]?.trim();
		if (!apiKey) return;
		setPendingProviders((current) => new Set(current).add(provider.name));
		setStatus(null);
		try {
			updateProvider(
				await modelsApi.setProviderApiKey(provider.name, apiKey),
			);
			setKeyDrafts((current) => ({ ...current, [provider.name]: "" }));
			setKeyEditorProvider(null);
			setStatus({
				kind: "info",
				text: `${providerLabel(provider.name)} API key saved.`,
			});
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not save the ${providerLabel(provider.name)} API key.`,
				});
			}
		} finally {
			setPendingProviders((current) => {
				const next = new Set(current);
				next.delete(provider.name);
				return next;
			});
		}
	};

	const handleProviderKeyDelete = async (provider: ModelProviderConfig) => {
		setPendingProviders((current) => new Set(current).add(provider.name));
		setStatus(null);
		try {
			const updated = await modelsApi.deleteProviderApiKey(provider.name);
			updateProvider(updated);
			if (!updated.isConfigured) {
				setModels((current) =>
					current.map((model) =>
						model.provider === provider.name
							? { ...model, isDefault: false }
							: model,
					),
				);
			}
			setKeyDrafts((current) => ({ ...current, [provider.name]: "" }));
			setKeyEditorProvider(null);
			setStatus({
				kind: "info",
				text:
					updated.source === "environment"
						? `${providerLabel(provider.name)} now uses the deployment environment key.`
						: updated.source === "adc"
							? `${providerLabel(provider.name)} now uses Google Application Default Credentials.`
						: `${providerLabel(provider.name)} API key removed.`,
			});
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not remove the ${providerLabel(provider.name)} API key.`,
				});
			}
		} finally {
			setPendingProviders((current) => {
				const next = new Set(current);
				next.delete(provider.name);
				return next;
			});
		}
	};

	const refreshManagedModels = async () => {
		const managed = await modelsApi.listManagedModels();
		setModels((current) => preserveManagedModelOrder(current, managed));
		await refreshModels().catch(() => {});
	};

	const handleOllamaConnect = async () => {
		const baseUrl = ollamaUrlDraft.trim();
		if (!baseUrl) return;
		setPendingProviders((current) => new Set(current).add("ollama"));
		setStatus(null);
		try {
			const result = await modelsApi.connectOllama(baseUrl);
			updateProvider(result.config);
			setOllamaUrlDraft(result.config.baseUrl ?? baseUrl);
			await refreshManagedModels();
			setStatus({
				kind: "info",
				text: `Ollama connected. ${result.discoveredCount} models discovered, ${result.availableCount} support tools.`,
			});
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						"Could not connect to Ollama. Check that the URL is reachable from the backend.",
				});
			}
		} finally {
			setPendingProviders((current) => {
				const next = new Set(current);
				next.delete("ollama");
				return next;
			});
		}
	};

	const handleOllamaDiscover = async () => {
		setPendingProviders((current) => new Set(current).add("ollama"));
		setStatus(null);
		try {
			const result = await modelsApi.discoverOllama();
			updateProvider(result.config);
			await refreshManagedModels();
			setStatus({
				kind: "info",
				text: `Ollama refreshed. ${result.discoveredCount} models found, ${result.availableCount} support tools.`,
			});
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						"Could not refresh models from Ollama.",
				});
			}
		} finally {
			setPendingProviders((current) => {
				const next = new Set(current);
				next.delete("ollama");
				return next;
			});
		}
	};

	const handleOllamaDisconnect = async () => {
		setPendingProviders((current) => new Set(current).add("ollama"));
		setStatus(null);
		try {
			const updated = await modelsApi.disconnectOllama();
			updateProvider(updated);
			setOllamaUrlDraft("");
			setModels((current) =>
				current.filter((model) => model.provider !== "ollama"),
			);
			await refreshModels().catch(() => {});
			setStatus({ kind: "info", text: "Ollama disconnected." });
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text: apiErrorDetail(error) ?? "Could not disconnect Ollama.",
				});
			}
		} finally {
			setPendingProviders((current) => {
				const next = new Set(current);
				next.delete("ollama");
				return next;
			});
		}
	};

	const handleToggle = async (model: ManagedModel, isEnabled: boolean) => {
		const key = `${model.provider}/${model.modelId}`;
		setPendingKeys((prev) => new Set(prev).add(key));
		setStatus(null);
		// Optimistic flip; reverted on failure. Disabling the default also
		// clears its flag (the backend auto-unsets — back to automatic).
		setModels((prev) =>
			prev.map((m) =>
				m.provider === model.provider && m.modelId === model.modelId
					? {
							...m,
							isEnabled,
							isDefault: isEnabled ? m.isDefault : false,
							isQuick: isEnabled ? m.isQuick : false,
						}
					: m,
			),
		);
		try {
			await modelsApi.setModelEnabled(model.provider, model.modelId, isEnabled);
			// Every open model picker reflects the change without a reload.
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			// A connection can fail after the backend has committed the change.
			// Reconcile before reporting an error so the UI reflects persisted state.
			let persisted = false;
			try {
				const managed = await modelsApi.listManagedModels();
				persisted =
					managed.find(
						(item) =>
							item.provider === model.provider &&
							item.modelId === model.modelId,
					)?.isEnabled === isEnabled;
				setModels((current) => preserveManagedModelOrder(current, managed));
			} catch {
				setModels((prev) =>
					prev.map((m) =>
						m.provider === model.provider && m.modelId === model.modelId
							? {
									...m,
									isEnabled: !isEnabled,
									isDefault: model.isDefault,
									isQuick: model.isQuick,
								}
							: m,
					),
				);
			}
			if (persisted) {
				await refreshModels().catch(() => {});
				return;
			}
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not update ${model.displayName}. Please retry.`,
				});
			}
		} finally {
			setPendingKeys((prev) => {
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		}
	};

	const handleSetDefault = async (model: ManagedModel) => {
		const key = `${model.provider}/${model.modelId}`;
		// Clicking the current default's star unsets it (back to automatic).
		const makeDefault = !model.isDefault;
		setIsDefaultUpdating(true);
		setPendingKeys((prev) => new Set(prev).add(key));
		setStatus(null);
		// Optimistic: exactly one default at a time — flag the target, clear
		// the rest.
		setModels((prev) =>
			prev.map((m) => ({
				...m,
				isDefault:
					makeDefault &&
					m.provider === model.provider &&
					m.modelId === model.modelId,
			})),
		);
		try {
			if (makeDefault) {
				await modelsApi.setDefaultModel(model.provider, model.modelId);
			} else {
				await modelsApi.clearDefaultModel();
			}
			// Every open model picker preselects the new default without a reload.
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			// Refetch instead of reverting from a snapshot: the persisted state
			// is the only reliable source after a failure.
			await loadManaged();
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not update the default model. Please retry.`,
				});
			}
		} finally {
			setIsDefaultUpdating(false);
			setPendingKeys((prev) => {
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		}
	};

	const handleSetQuick = async (model: ManagedModel) => {
		const key = `${model.provider}/${model.modelId}`;
		// Clicking the current quick model's bolt unsets it.
		const makeQuick = !model.isQuick;
		setIsQuickUpdating(true);
		setPendingKeys((prev) => new Set(prev).add(key));
		setStatus(null);
		// Optimistic: exactly one quick model at a time.
		setModels((prev) =>
			prev.map((m) => ({
				...m,
				isQuick:
					makeQuick &&
					m.provider === model.provider &&
					m.modelId === model.modelId,
			})),
		);
		try {
			if (makeQuick) {
				await modelsApi.setQuickModel(model.provider, model.modelId);
			} else {
				await modelsApi.clearQuickModel();
			}
		} catch (error: unknown) {
			await loadManaged();
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not update the quick model. Please retry.`,
				});
			}
		} finally {
			setIsQuickUpdating(false);
			setPendingKeys((prev) => {
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		}
	};

	const handleSync = async () => {
		setIsSyncing(true);
		setStatus(null);
		let summary: string;
		try {
			summary = syncSummary(await modelsApi.syncWhitelist());
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text: apiErrorDetail(error) ?? "Catalog sync failed. Please retry.",
				});
			}
			setIsSyncing(false);
			return;
		}
		// The sync itself succeeded — a refetch hiccup must not report it as
		// failed (the backend has already applied the new catalog).
		try {
			const managed = await modelsApi.listManagedModels();
			setModels((current) => preserveManagedModelOrder(current, managed));
			setStatus({ kind: "info", text: summary });
		} catch {
			setStatus({
				kind: "info",
				text: `${summary} The list below could not be refreshed, reload the page.`,
			});
		} finally {
			setIsSyncing(false);
		}
		await refreshModels().catch(() => {});
	};

	const defaultModel = models.find((model) => model.isDefault);
	const quickModel = models.find((model) => model.isQuick);
	const roleOptions = (current: ManagedModel | undefined, automaticLabel: string) => [
		{ value: "", label: automaticLabel },
		...providers.flatMap((provider) =>
			models
				.filter(
					(model) =>
						model.provider === provider.name &&
						(isSelectable(model, provider, apiKeysEnabled) || model === current),
				)
				.map((model) => ({
					value: `${model.provider}/${model.modelId}`,
					label: model.displayName,
					icon: <ModelSelectorLogo provider={model.chefSlug} className="size-3.5" />,
					group: providerLabel(provider.name),
				})),
		),
	];
	const chooseRole = (
		key: string,
		current: ManagedModel | undefined,
		apply: (model: ManagedModel) => Promise<void>,
	) => {
		if (!key) {
			if (current) void apply(current);
			return;
		}
		const model = models.find((item) => `${item.provider}/${item.modelId}` === key);
		if (model && model !== current) void apply(model);
	};
	const roleIcon = (model: ManagedModel | undefined) => (
		<SettingsIconTile>
			{model ? (
				<ModelSelectorLogo provider={model.chefSlug} className="size-4" />
			) : (
				<Sparkles className="size-3.5" />
			)}
		</SettingsIconTile>
	);

	const defaultsSection = (
		<SettingsSection
			title="Defaults"
			description="Used whenever a chat, trigger or Slack message does not pick a model."
		>
			<SettingsRow
				icon={roleIcon(defaultModel)}
				title="Default model"
				description="New chats and Slack conversations start with it."
				control={
					<SettingsSelect
						aria-label="Default model"
						className="w-[220px] max-sm:w-full"
						value={defaultModel ? `${defaultModel.provider}/${defaultModel.modelId}` : ""}
						disabled={isLoading || isSyncing || isDefaultUpdating}
						options={roleOptions(defaultModel, "Automatic")}
						onChange={(key) => {
							chooseRole(key, defaultModel, handleSetDefault);
						}}
					/>
				}
			/>
			{showQuickModel && (
				<SettingsRow
					icon={roleIcon(quickModel)}
					title="Quick model"
					description="Runs short intermediate steps, such as picking tools."
					control={
						<SettingsSelect
							aria-label="Quick model"
							className="w-[220px] max-sm:w-full"
							value={quickModel ? `${quickModel.provider}/${quickModel.modelId}` : ""}
							disabled={isLoading || isSyncing || isQuickUpdating}
							options={roleOptions(quickModel, "Same as the conversation")}
							onChange={(key) => {
								chooseRole(key, quickModel, handleSetQuick);
							}}
						/>
					}
				/>
			)}
		</SettingsSection>
	);

	return (
		<div>
			{status && (
				<p
					role="status"
					className={`mb-5 rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-medium ${
						status.kind === "error"
							? "bg-destructive/10 text-destructive"
							: "bg-hover text-subtle dark:bg-white/[0.05] dark:text-panel-body"
					}`}
				>
					{status.text}
				</p>
			)}

			{!providersFirst && defaultsSection}

			<SettingsSection
				title="Providers"
				description={
					apiKeysEnabled
						? "Connect a provider, then enable the models members can pick in chats and triggers. New catalog models start disabled."
						: "API keys are turned off for this workspace: enabled models run on each member's own Claude or ChatGPT subscription. New catalog models start disabled."
				}
				bare
			>
				<SettingsGroup>
					{isLoading ? (
						<div className="flex items-center justify-center gap-2 px-4 py-12 text-[13px] font-medium text-meta dark:text-panel-dim">
							<Loader2 className="size-4 animate-spin" aria-hidden="true" />
							<span>Loading…</span>
						</div>
					) : loadFailed ? (
						<div className="px-4 py-12 text-center">
							<p className="mb-3 text-[13px] font-medium text-meta dark:text-panel-dim">
								Could not load the workspace models.
							</p>
							<button
								type="button"
								className={settingsButtonClass}
								onClick={() => {
									void loadManaged();
								}}
							>
								Retry
							</button>
						</div>
					) : providerGroups.length === 0 ? (
						<div className="px-4 py-12 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
							No model providers are available.
						</div>
					) : (
						providerGroups.map(({ provider, enabledCount, totalCount }) => {
							const isOpen = provider.name === expandedProvider;
							return (
								<div key={provider.name}>
									<button
										type="button"
										aria-expanded={isOpen}
										onClick={() => {
											closeKeyEditor();
											setSearchQuery("");
											if (!isOpen) setSelectedProvider(provider.name);
											setIsCollapsed(isOpen);
										}}
										className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors ${
											isOpen
												? "sticky top-0 z-10 border-b border-hairline bg-card dark:border-white/[0.06] dark:bg-[color-mix(in_srgb,var(--color-background)_97.5%,white)]"
												: "hover:bg-hover/60 dark:hover:bg-white/[0.03]"
										}`}
									>
										<SettingsIconTile>
											<ModelSelectorLogo provider={provider.name} className="size-4" />
										</SettingsIconTile>
										<span className="min-w-0 flex-1">
											<span className="flex items-center gap-2">
												<span className="truncate text-[13.5px] font-medium text-foreground">
													{providerLabel(provider.name)}
												</span>
												<StatusDot on={provider.isConfigured} />
											</span>
											<span className="mt-0.5 block truncate text-[12px] text-subtle dark:text-panel-body">
												{credentialSummary(provider, apiKeysEnabled)}
											</span>
										</span>
										<span className="hidden shrink-0 text-[12px] text-meta tabular-nums sm:block dark:text-panel-dim">
											{totalCount === 0
												? "No models"
												: `${enabledCount} of ${totalCount} enabled`}
										</span>
										<ChevronRight
											aria-hidden
											className={`size-4 shrink-0 text-meta transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}
										/>
									</button>
									{isOpen && renderProviderDetail(provider, totalCount)}
								</div>
							);
						})
					)}
				</SettingsGroup>
			</SettingsSection>

			{providersFirst && defaultsSection}

			{showSyncControl && (
				<SettingsSection title="Catalog">
					<SettingsRow
						title="Model catalog"
						description="Fetch the latest list of models, prices and capabilities for every provider."
						control={
							<button
								type="button"
								disabled={isSyncing}
								onClick={() => {
									void handleSync();
								}}
								className={settingsButtonClass}
							>
								<RefreshCw className={isSyncing ? "animate-spin" : undefined} />
								{isSyncing ? "Syncing…" : "Sync catalog"}
							</button>
						}
					/>
				</SettingsSection>
			)}
		</div>
	);

	function renderProviderDetail(provider: ModelProviderConfig, totalCount: number) {
		const pending = pendingProviders.has(provider.name);
		const isEditingKey = keyEditorProvider === provider.name;
		const showsKeySummary =
			provider.configurationType !== "base_url" && !isEditingKey && provider.isConfigured;
		const subscriptionNote = provider.supportsSubscription
			? `Members can also run enabled models on their own ${
					provider.name === "anthropic" ? "Claude" : "ChatGPT"
				} subscription, connected from their profile.`
			: null;
		return (
			<div className="bg-hover/30 dark:bg-black/10">
				<div className="px-4 py-3.5 sm:pl-[60px]">
					{!apiKeysEnabled ? null : provider.configurationType === "base_url" ? (
						<div>
							<form
								className="flex flex-col gap-2 sm:flex-row sm:items-center"
								onSubmit={(event) => {
									event.preventDefault();
									void handleOllamaConnect();
								}}
							>
								<input
									type="url"
									value={ollamaUrlDraft}
									onChange={(event) => {
										setOllamaUrlDraft(event.target.value);
									}}
									placeholder="http://localhost:11434"
									aria-label="Ollama base URL"
									disabled={pending}
									className={`h-8 flex-1 font-mono text-[12px] ${settingsInputClass}`}
								/>
								<div className="flex items-center gap-2">
									<button
										type="submit"
										disabled={pending || !ollamaUrlDraft.trim()}
										className={settingsPrimaryButtonClass}
									>
										{pending
											? "Connecting…"
											: provider.isConfigured
												? "Connect and refresh"
												: "Connect"}
									</button>
									{provider.isConfigured && (
										<>
											<button
												type="button"
												disabled={pending}
												onClick={() => {
													void handleOllamaDiscover();
												}}
												className={settingsButtonClass}
											>
												<RefreshCw />
												Refresh
											</button>
											<button
												type="button"
												disabled={pending}
												onClick={() => {
													void handleOllamaDisconnect();
												}}
												className={settingsDangerButtonClass}
											>
												Disconnect
											</button>
										</>
									)}
								</div>
							</form>
							<p className="mt-2 text-[12px] leading-relaxed text-meta dark:text-panel-dim">
								Use <span className="font-mono">localhost:11434</span> when the
								backend runs on the host,{" "}
								<span className="font-mono">host.docker.internal:11434</span> from
								Docker, or any URL the backend can reach.
							</p>
						</div>
					) : isEditingKey || !provider.isConfigured ? (
						<form
							className="flex flex-col gap-2 sm:flex-row sm:items-center"
							onSubmit={(event) => {
								event.preventDefault();
								void handleProviderKeySave(provider);
							}}
							onKeyDown={(event) => {
								if (event.key === "Escape") {
									event.preventDefault();
									closeKeyEditor();
								}
							}}
						>
							<input
								type="password"
								autoComplete="new-password"
								autoFocus={isEditingKey}
								value={keyDrafts[provider.name] ?? ""}
								onChange={(event) => {
									setKeyDrafts((current) => ({
										...current,
										[provider.name]: event.target.value,
									}));
								}}
								placeholder={
									provider.isConfigured
										? "New API key to replace the current one"
										: `${providerLabel(provider.name)} API key`
								}
								aria-label={`${providerLabel(provider.name)} API key`}
								disabled={pending}
								className={`h-8 flex-1 font-mono text-[12px] placeholder:font-sans ${settingsInputClass}`}
							/>
							<div className="flex items-center gap-2">
								<button
									type="submit"
									disabled={pending || !keyDrafts[provider.name]?.trim()}
									className={settingsPrimaryButtonClass}
								>
									{pending ? "Saving…" : "Save key"}
								</button>
								{isEditingKey && (
									<button
										type="button"
										onClick={closeKeyEditor}
										className={settingsButtonClass}
									>
										Cancel
									</button>
								)}
							</div>
						</form>
					) : (
						<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
							<div className="min-w-0 flex-1">
								<p className="flex min-w-0 items-center gap-2 text-[12.5px] text-foreground">
									<KeyRound aria-hidden className="size-3.5 shrink-0 text-meta" />
									<span className="truncate">{credentialSummary(provider)}</span>
								</p>
								{subscriptionNote && (
									<p className="mt-1 text-[12px] leading-[1.45] text-meta text-pretty dark:text-panel-dim">
										{subscriptionNote}
									</p>
								)}
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<button
									type="button"
									onClick={() => {
										setKeyEditorProvider(provider.name);
									}}
									className={settingsButtonClass}
								>
									Replace key
								</button>
								{provider.source === "database" && (
									<button
										type="button"
										disabled={pending}
										onClick={() => {
											void handleProviderKeyDelete(provider);
										}}
										className={settingsDangerButtonClass}
									>
										<Trash2 />
										Remove
									</button>
								)}
							</div>
						</div>
					)}
					{subscriptionNote && !showsKeySummary && (
						<p
							className={`text-[12px] leading-[1.45] text-meta dark:text-panel-dim ${
								apiKeysEnabled ? "mt-2" : ""
							}`}
						>
							{subscriptionNote}
						</p>
					)}
				</div>

				{totalCount > 8 && (
					<div className="border-t border-hairline px-4 py-2.5 sm:pl-[60px] dark:border-white/[0.05]">
						<SearchBar
							value={searchQuery}
							onChange={setSearchQuery}
							placeholder={`Search ${providerLabel(provider.name)} models`}
						/>
					</div>
				)}

				{visibleModels.length === 0 ? (
					<div className="border-t border-hairline px-4 py-8 text-center text-[12.5px] text-meta dark:border-white/[0.05] dark:text-panel-dim">
						{searchQuery.trim()
							? "No models match your search."
							: "No models available for this provider."}
					</div>
				) : (
					<ul>
						{visibleModels.map((model) => {
							const key = `${model.provider}/${model.modelId}`;
							const warning = model.deprecated
								? model.provider === "ollama"
									? "Not found on Ollama"
									: "No longer supported"
								: !model.supportsTools && model.isAvailable
									? "No tool support"
									: null;
							const capabilities = [
								model.multimodal && "Multimodal",
								model.supportsStructuredOutput && "Structured output",
							].filter(Boolean);
							return (
								<li
									key={key}
									className="flex items-center gap-3 border-t border-hairline px-4 py-2.5 sm:pl-[60px] dark:border-white/[0.05]"
								>
									<div className="min-w-0 flex-1">
										<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
											<span
												className={`truncate text-[13px] font-medium ${
													model.isEnabled
														? "text-foreground"
														: "text-subtle dark:text-panel-body"
												}`}
											>
												{model.displayName}
											</span>
											{model.isDefault && <RolePill>Default</RolePill>}
											{showQuickModel && model.isQuick && <RolePill>Quick</RolePill>}
										</div>
										<p className="mt-0.5 truncate text-[11.5px] text-meta dark:text-panel-dim">
											<span className="font-mono">{model.modelId}</span>
											{capabilities.length > 0 && ` / ${capabilities.join(" / ")}`}
											{warning && (
												<span className="text-destructive"> / {warning}</span>
											)}
										</p>
									</div>
									<Switch
										checked={model.isEnabled}
										aria-label={`Enable ${model.displayName} (${model.modelId})`}
										disabled={
											pendingKeys.has(key) ||
											isSyncing ||
											(!provider.isConfigured &&
												!provider.supportsSubscription &&
												!model.isEnabled) ||
											(!model.supportsTools && !model.isEnabled) ||
											(model.deprecated && !model.isEnabled)
										}
										onCheckedChange={(checked) => {
											void handleToggle(model, checked);
										}}
									/>
								</li>
							);
						})}
					</ul>
				)}
			</div>
		);
	}
}
