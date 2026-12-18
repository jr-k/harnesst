"use client";

import Link from "next/link";
import {
	type ReactNode,
	useState,
	useCallback,
	useEffect,
	useMemo,
	useRef,
} from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import * as agentsApi from "@/lib/api/resources/agents";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import {
	usesUserCredentials,
	type MCPServer,
	type MCPServerAccount,
} from "@/types/mcp-servers";
import type { AgentResourceMCPServer, AgentResources } from "@/types/agents";
import type {
	ThreadResourceSettings,
	ThreadToolMode,
} from "@/types/threads";
import {
	BoxIcon,
	ExternalLinkIcon,
	GitForkIcon,
	InfoIcon,
	LoaderIcon,
	PlugIcon,
	SearchIcon,
	SparklesIcon,
	TriangleAlertIcon,
	XIcon,
	type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { ServerIconTile } from "@/app/(protected)/mcp-servers/components/server-icon-tile";
import { PersonalCredentialsDialog } from "@/app/(protected)/mcp-servers/components/personal-credentials-dialog";
import { useAccountAuthorization } from "@/app/(protected)/mcp-servers/lib/use-account-authorization";
import { useMcpOAuth } from "@/components/providers/mcp-oauth-provider";
import { SkillAvatar } from "@/components/ui/skill-avatar";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import {
	SettingsGroup,
	SettingsIconTile,
} from "@/app/(protected)/settings/settings-ui";
import { SandboxIcon } from "@/components/sandbox-icon";
import { cn } from "@/lib/utils";
import { SANDBOX_PROVIDER_LABELS } from "@/lib/sandbox-providers";
import { useIsMobile } from "@/hooks/use-mobile";

interface ConnectServersDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	agentId: string;
	disconnectedServers: MCPServer[];
	onConnectionChange: () => Promise<void>;
	toolMode: ThreadToolMode | null;
	resourceSettings: ThreadResourceSettings;
	onResourceSettingsChange: (settings: ThreadResourceSettings) => void;
	resourceSettingsSaving?: boolean;
	resourceWarning?: string | null;
}

type ResourceTab = "servers" | "skills" | "sandboxes" | "subagents";

export function ConnectServersDialog({
	open,
	onOpenChange,
	agentId,
	disconnectedServers,
	onConnectionChange,
	toolMode,
	resourceSettings,
	onResourceSettingsChange,
	resourceSettingsSaving = false,
	resourceWarning = null,
}: ConnectServersDialogProps) {
	const t = useTranslations("chat.resources");
	const tModes = useTranslations("chat.toolModes");
	const { startAuthorization } = useMcpOAuth();
	const [activeTab, setActiveTab] = useState<ResourceTab>("servers");
	const [resources, setResources] = useState<AgentResources | null>(null);
	const [resourcesAgentId, setResourcesAgentId] = useState<string | null>(null);
	const [loadFailedFor, setLoadFailedFor] = useState<string | null>(null);
	const [connectedIds, setConnectedIds] = useState<Set<string>>(new Set());
	const [connectingId, setConnectingId] = useState<string | null>(null);
	const [checkingAgain, setCheckingAgain] = useState(false);
	const [credentialsServer, setCredentialsServer] =
		useState<AgentResourceMCPServer | null>(null);
	const [searchQuery, setSearchQuery] = useState("");
	const [accounts, setAccounts] = useState<MCPServerAccount[]>([]);
	const {
		authorize: authorizeAccount,
		pendingKey: pendingAccountKey,
		cancel: cancelAccountAuthorization,
	} = useAccountAuthorization();
	const isMobile = useIsMobile();
	const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const resourceRequestRef = useRef(0);
	const rangeAnchorRef = useRef<Record<ResourceTab, string | null>>({
		servers: null,
		skills: null,
		sandboxes: null,
		subagents: null,
	});

	const disconnectedIds = useMemo(
		() => new Set(disconnectedServers.map((server) => server.id)),
		[disconnectedServers],
	);
	const servers = resources?.mcpServers ?? [];
	const skills = resources?.skills ?? [];
	const sandboxes = resources?.sandboxes ?? [];
	const subagents = resources?.subagents ?? [];
	const orderedServers = useMemo(
		() =>
			[...(resources?.mcpServers ?? [])].sort((left, right) => {
				const leftDisconnected =
					disconnectedIds.has(left.id) && !connectedIds.has(left.id);
				const rightDisconnected =
					disconnectedIds.has(right.id) && !connectedIds.has(right.id);
				return Number(rightDisconnected) - Number(leftDisconnected);
			}),
		[connectedIds, disconnectedIds, resources?.mcpServers],
	);
	const normalizedSearchQuery = searchQuery.trim().toLocaleLowerCase();
	const matchesSearch = (...values: Array<string | null | undefined>) =>
		normalizedSearchQuery.length === 0 ||
		values.some((value) =>
			value?.toLocaleLowerCase().includes(normalizedSearchQuery),
		);
	const filteredServers = orderedServers.filter((server) =>
		matchesSearch(server.name),
	);
	const filteredSkills = skills.filter((skill) =>
		matchesSearch(skill.name, skill.description),
	);
	const filteredSandboxes = sandboxes.filter((sandbox) =>
		matchesSearch(sandbox.name, SANDBOX_PROVIDER_LABELS[sandbox.provider]),
	);
	const filteredSubagents = subagents.filter((subagent) =>
		matchesSearch(subagent.name, subagent.description),
	);
	const activeResourceCount =
		activeTab === "servers"
			? servers.length
			: activeTab === "skills"
				? skills.length
				: activeTab === "sandboxes"
					? sandboxes.length
					: subagents.length;
	const visibleResourceCount =
		activeTab === "servers"
			? filteredServers.length
			: activeTab === "skills"
				? filteredSkills.length
				: activeTab === "sandboxes"
					? filteredSandboxes.length
					: filteredSubagents.length;
	const searchPlaceholder =
		activeTab === "servers"
			? t("search.servers")
			: activeTab === "skills"
				? t("search.skills")
				: activeTab === "sandboxes"
					? t("search.sandboxes")
					: t("search.subagents");
	const disabledServerIds = useMemo(
		() => new Set(resourceSettings.disabledMcpServerIds),
		[resourceSettings.disabledMcpServerIds],
	);
	const disabledAccountIds = useMemo(
		() => new Set(resourceSettings.disabledMcpAccountIds),
		[resourceSettings.disabledMcpAccountIds],
	);
	const accountsByServer = useMemo(() => {
		const grouped = new Map<string, MCPServerAccount[]>();
		for (const account of accounts) {
			grouped.set(account.mcpServerId, [
				...(grouped.get(account.mcpServerId) ?? []),
				account,
			]);
		}
		return grouped;
	}, [accounts]);
	const disabledSkillIds = useMemo(
		() => new Set(resourceSettings.disabledSkillIds),
		[resourceSettings.disabledSkillIds],
	);
	const disabledSandboxIds = useMemo(
		() => new Set(resourceSettings.disabledSandboxIds),
		[resourceSettings.disabledSandboxIds],
	);
	const disabledSubagentIds = useMemo(
		() => new Set(resourceSettings.disabledSubagentIds),
		[resourceSettings.disabledSubagentIds],
	);
	// Lazy and Force all enable every resource, No tools none: the selections
	// are shown as the mode applies them and can't be changed.
	const modeOverride =
		toolMode === "lazy" || toolMode === "force_all"
			? true
			: toolMode === "no_tools"
				? false
				: null;
	const selectionsLocked = modeOverride !== null;
	const isServerEnabled = (id: string) =>
		modeOverride ?? !disabledServerIds.has(id);
	const isSkillEnabled = (id: string) =>
		modeOverride ?? !disabledSkillIds.has(id);
	const isSandboxEnabled = (id: string) =>
		modeOverride ?? !disabledSandboxIds.has(id);
	const isSubagentEnabled = (id: string) =>
		modeOverride ?? !disabledSubagentIds.has(id);
	const enabledServerCount = servers.filter((server) =>
		isServerEnabled(server.id),
	).length;
	const enabledSkillCount = skills.filter((skill) =>
		isSkillEnabled(skill.id),
	).length;
	const enabledSandboxCount = sandboxes.filter((sandbox) =>
		isSandboxEnabled(sandbox.id),
	).length;
	const enabledSubagentCount = subagents.filter((subagent) =>
		isSubagentEnabled(subagent.id),
	).length;
	const allServersEnabled =
		servers.length > 0 && enabledServerCount === servers.length;
	const someServersEnabled = enabledServerCount > 0;
	const allSkillsEnabled =
		skills.length > 0 && enabledSkillCount === skills.length;
	const someSkillsEnabled = enabledSkillCount > 0;
	const allSandboxesEnabled =
		sandboxes.length > 0 && enabledSandboxCount === sandboxes.length;
	const someSandboxesEnabled = enabledSandboxCount > 0;
	const allSubagentsEnabled =
		subagents.length > 0 && enabledSubagentCount === subagents.length;
	const someSubagentsEnabled = enabledSubagentCount > 0;
	const isLoadingResources =
		open && resourcesAgentId !== agentId && loadFailedFor !== agentId;
	const modeNotice =
		toolMode === "lazy"
			? {
					label: t("modeOverride", { mode: tModes("lazy") }),
					detail: t("modeDetail.lazy", {
						eager: tModes("eager"),
						precision: tModes("precision"),
					}),
				}
			: toolMode === "no_tools"
				? {
						label: t("modeOverride", { mode: tModes("noTools") }),
						detail: t("modeDetail.noTools", {
							eager: tModes("eager"),
							precision: tModes("precision"),
						}),
					}
				: toolMode === "force_all"
					? {
							label: t("modeOverride", { mode: tModes("forceAll") }),
							detail: t("modeDetail.forceAll", {
								eager: tModes("eager"),
								precision: tModes("precision"),
							}),
						}
					: null;

	const clearPolling = useCallback(() => {
		if (pollRef.current) clearInterval(pollRef.current);
		if (timeoutRef.current) clearTimeout(timeoutRef.current);
		pollRef.current = null;
		timeoutRef.current = null;
	}, []);

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) {
			clearPolling();
			cancelAccountAuthorization();
			setConnectingId(null);
			setSearchQuery("");
			rangeAnchorRef.current = {
				servers: null,
				skills: null,
				sandboxes: null,
				subagents: null,
			};
		}
		onOpenChange(nextOpen);
	};

	useEffect(() => {
		if (!open) return;
		const requestId = ++resourceRequestRef.current;
		void agentsApi
			.getAgentResources(agentId)
			.then((loadedResources) => {
				if (requestId !== resourceRequestRef.current) return;
				setResources(loadedResources);
				setResourcesAgentId(agentId);
				setLoadFailedFor(null);
			})
			.catch((error: unknown) => {
				if (requestId !== resourceRequestRef.current) return;
				console.error("Failed to load agent resources:", error);
				setResources(null);
				setResourcesAgentId(null);
				setLoadFailedFor(agentId);
			});
		return () => {
			resourceRequestRef.current += 1;
		};
	}, [agentId, open]);

	const loadAccounts = useCallback(async () => {
		try {
			setAccounts(await mcpServersApi.listAllMyMcpAccounts());
		} catch (error: unknown) {
			console.error("Failed to load MCP accounts:", error);
		}
	}, []);

	useEffect(() => {
		if (!open) return;
		let active = true;
		void mcpServersApi
			.listAllMyMcpAccounts()
			.then((loaded) => {
				if (active) setAccounts(loaded);
			})
			.catch((error: unknown) => {
				console.error("Failed to load MCP accounts:", error);
			});
		return () => {
			active = false;
		};
	}, [open]);

	useEffect(() => clearPolling, [clearPolling]);

	const markConnected = useCallback(
		(serverId: string) => {
			setConnectedIds((previous) => new Set(previous).add(serverId));
			setConnectingId(null);
			void loadAccounts();
			void onConnectionChange();
		},
		[loadAccounts, onConnectionChange],
	);

	const handleCheckAgain = useCallback(async () => {
		setCheckingAgain(true);
		try {
			await onConnectionChange();
		} finally {
			setCheckingAgain(false);
		}
	}, [onConnectionChange]);

	const handleConnect = useCallback(
		async (server: AgentResourceMCPServer) => {
			// Personal API-key / custom HTTP servers ask for the user's own
			// secret in place: there is no provider page to open.
			if (usesUserCredentials(server)) {
				setCredentialsServer(server);
				return;
			}
			setConnectingId(server.id);
			const popup = window.open("", "_blank", "width=600,height=700");

			try {
				const result = await mcpServersApi.listMcpServerTools(server.id);

				if (result.status === "ok") {
					if (popup && !popup.closed) popup.close();
					markConnected(server.id);
					return;
				}
				if (result.status === "credentials_required") {
					if (popup && !popup.closed) popup.close();
					setConnectingId(null);
					setCredentialsServer(server);
					return;
				}
				if (result.status === "error") {
					if (popup && !popup.closed) popup.close();
					setConnectingId(null);
					toast.error(result.title, {
						description: [result.detail, result.action]
							.filter(Boolean)
							.join(" "),
					});
					return;
				}

				if (
					!startAuthorization({
						authUrl: result.authUrl,
						redirectMode: result.oauthRedirectMode,
						signInUrl: result.oauthSignInUrl,
						serverId: server.id,
						serverName: server.name,
						popup,
						onSuccess: () => {
							clearPolling();
							markConnected(server.id);
						},
					})
				) {
					setConnectingId(null);
					return;
				}

				let connectionHandled = false;
				const poll = async () => {
					try {
						const connected = await mcpServersApi.isMcpServerConnected(
							server.id,
						);
						if (!connected || connectionHandled) return;
						connectionHandled = true;
						clearPolling();
						if (popup && !popup.closed) popup.close();
						markConnected(server.id);
					} catch {
						// A transient probe failure should not stop OAuth polling.
					}
				};
				pollRef.current = setInterval(() => {
					void poll();
				}, 2000);
				timeoutRef.current = setTimeout(() => {
					clearPolling();
					setConnectingId(null);
					toast.error(t("connectTimeout", { name: server.name }));
				}, result.oauthRedirectMode === "loopback_manual" ? 600000 : 60000);
			} catch (error: unknown) {
				if (popup && !popup.closed) popup.close();
				console.error("Failed to connect:", error);
				setConnectingId(null);
				toast.error(t("connectError", { name: server.name }));
			}
		},
		[clearPolling, markConnected, startAuthorization, t],
	);

	const setResourceEnabled = (
		type: ResourceTab,
		resourceId: string,
		enabled: boolean,
		shiftKey = false,
	) => {
		const disabledKey =
			type === "servers"
				? "disabledMcpServerIds"
				: type === "skills"
					? "disabledSkillIds"
					: type === "sandboxes"
						? "disabledSandboxIds"
						: "disabledSubagentIds";
		const orderedIds =
			type === "servers"
				? orderedServers
						.filter(
							(server) =>
								!disconnectedIds.has(server.id) || connectedIds.has(server.id),
						)
						.map((server) => server.id)
				: type === "skills"
					? skills.map((skill) => skill.id)
					: type === "sandboxes"
						? sandboxes.map((sandbox) => sandbox.id)
						: subagents.map((subagent) => subagent.id);
		const previousAnchor = rangeAnchorRef.current[type];
		rangeAnchorRef.current[type] = resourceId;
		let targetIds = [resourceId];
		if (shiftKey && previousAnchor) {
			const anchorIndex = orderedIds.indexOf(previousAnchor);
			const targetIndex = orderedIds.indexOf(resourceId);
			if (anchorIndex >= 0 && targetIndex >= 0) {
				const from = Math.min(anchorIndex, targetIndex);
				const to = Math.max(anchorIndex, targetIndex);
				targetIds = orderedIds.slice(from, to + 1);
			}
		}
		const disabledIds = new Set(resourceSettings[disabledKey]);
		for (const id of targetIds) {
			if (enabled) disabledIds.delete(id);
			else disabledIds.add(id);
		}
		onResourceSettingsChange({
			...resourceSettings,
			[disabledKey]: [...disabledIds],
		});
	};

	const setAccountEnabled = (accountKey: string, enabled: boolean) => {
		const disabledIds = new Set(resourceSettings.disabledMcpAccountIds);
		if (enabled) disabledIds.delete(accountKey);
		else disabledIds.add(accountKey);
		onResourceSettingsChange({
			...resourceSettings,
			disabledMcpAccountIds: [...disabledIds],
		});
	};

	const connectAccount = (
		server: AgentResourceMCPServer,
		account: MCPServerAccount,
	) => {
		const accountId = account.id;
		if (!accountId) {
			void handleConnect(server);
			return;
		}
		void authorizeAccount({
			key: accountId,
			serverId: server.id,
			accountName: account.toolPrefix,
			start: () => mcpServersApi.authorizeMcpAccount(server.id, accountId),
			onConnected: () => {
				toast.success(t("serverConnected", { name: account.toolPrefix }));
				markConnected(server.id);
			},
		});
	};

	const setAllResourcesEnabled = (type: ResourceTab, enabled: boolean) => {
		const disabledKey =
			type === "servers"
				? "disabledMcpServerIds"
				: type === "skills"
					? "disabledSkillIds"
					: type === "sandboxes"
						? "disabledSandboxIds"
						: "disabledSubagentIds";
		const resourceIds =
			type === "servers"
				? servers.map((server) => server.id)
				: type === "skills"
					? skills.map((skill) => skill.id)
					: type === "sandboxes"
						? sandboxes.map((sandbox) => sandbox.id)
						: subagents.map((subagent) => subagent.id);
		const disabledIds = new Set(resourceSettings[disabledKey]);
		for (const id of resourceIds) {
			if (enabled) disabledIds.delete(id);
			else disabledIds.add(id);
		}
		rangeAnchorRef.current[type] = null;
		onResourceSettingsChange({
			...resourceSettings,
			[disabledKey]: [...disabledIds],
		});
	};

	const resourcesLoaded = resourcesAgentId === agentId;
	const resourceTabs = [
		{
			key: "servers" as const,
			label: isMobile ? "MCP" : t("tabs.servers"),
			icon: PlugIcon,
			count: `${enabledServerCount}/${servers.length}`,
		},
		{
			key: "skills" as const,
			label: t("tabs.skills"),
			icon: SparklesIcon,
			count: `${enabledSkillCount}/${skills.length}`,
		},
		{
			key: "sandboxes" as const,
			label: t("tabs.sandbox"),
			icon: BoxIcon,
			count: `${enabledSandboxCount}/${sandboxes.length}`,
		},
		{
			key: "subagents" as const,
			label: isMobile ? t("tabs.agents") : t("tabs.subagents"),
			icon: GitForkIcon,
			count: `${enabledSubagentCount}/${subagents.length}`,
		},
	].map((tab) =>
		isMobile
			? { ...tab, icon: undefined, count: undefined }
			: resourcesLoaded
				? tab
				: { ...tab, count: undefined },
	);
	const isServerDisconnected = (server: AgentResourceMCPServer) =>
		disconnectedIds.has(server.id) && !connectedIds.has(server.id);
	const renderServer = (server: AgentResourceMCPServer) => {
		const isEnabled = isServerEnabled(server.id);
		const isDisconnected = isServerDisconnected(server);
		const isConnecting = connectingId === server.id;
		const serverAccounts = accountsByServer.get(server.id) ?? [];
		const row = (
			<ResourceRow
				key={server.id}
				enabled={isDisconnected || isEnabled}
				leading={
					<ServerIconTile
						iconUrl={server.iconUrl}
						serverId={server.id}
						imageRevision={server.imageRevision}
						name={server.name}
						size={32}
					/>
				}
				title={server.name}
				description={
					isDisconnected ? t("connectAccount") : undefined
				}
				trailing={
					isDisconnected ? (
						<button
							type="button"
							disabled={connectingId !== null}
							onClick={() => {
								void handleConnect(server);
							}}
							className="inline-flex h-8 min-w-[92px] shrink-0 cursor-pointer items-center whitespace-nowrap justify-center gap-1.5 rounded-[8px] bg-foreground px-3 text-[12.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
						>
							{isConnecting ? (
								<LoaderIcon className="size-3.5 animate-spin" />
							) : (
								<PlugIcon className="size-3.5" />
							)}
							{isConnecting ? t("waiting") : t("connect")}
						</button>
					) : (
						<>
							<ConnectionStatusBadge />
							<Checkbox
								checked={isEnabled}
								disabled={selectionsLocked}
								aria-disabled={resourceSettingsSaving}
								onCheckedChange={(checked, event) => {
									setResourceEnabled(
										"servers",
										server.id,
										checked,
										event.shiftKey,
									);
								}}
								aria-label={t(isEnabled ? "disableForConversation" : "enableForConversation", { name: server.name })}
							/>
						</>
					)
				}
			/>
		);
		if (isDisconnected || serverAccounts.length < 2) return row;
		return (
			<div key={server.id}>
				{row}
				{serverAccounts.map((account) => {
					const accountKey = account.id ?? server.id;
					const accountEnabled =
						modeOverride ?? !disabledAccountIds.has(accountKey);
					const pending =
						pendingAccountKey === account.id ||
						(account.id === null && connectingId === server.id);
					return (
						<AccountRow
							key={accountKey}
							enabled={isEnabled && account.connected && accountEnabled}
							title={account.label ?? t("firstAccount")}
							description={
								account.connected
									? (account.identity ?? account.toolPrefix)
									: t("accountNotConnected")
							}
							trailing={
								account.connected ? (
									<Checkbox
										checked={accountEnabled}
										disabled={selectionsLocked || !isEnabled}
										aria-disabled={resourceSettingsSaving}
										onCheckedChange={(checked) => {
											setAccountEnabled(accountKey, checked);
										}}
										aria-label={t(
											accountEnabled
												? "disableForConversation"
												: "enableForConversation",
											{ name: account.toolPrefix },
										)}
									/>
								) : (
									<button
										type="button"
										disabled={
											pendingAccountKey !== null || connectingId !== null
										}
										onClick={() => {
											connectAccount(server, account);
										}}
										className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-2.5 text-[12px] font-medium text-foreground transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-55 dark:border-white/10 dark:hover:bg-white/5"
									>
										{pending && <LoaderIcon className="size-3 animate-spin" />}
										{pending ? t("waiting") : t("connect")}
									</button>
								)
							}
						/>
					);
				})}
			</div>
		);
	};
	const disconnectedServerRows = filteredServers.filter(isServerDisconnected);
	const connectedServerRows = filteredServers.filter(
		(server) => !isServerDisconnected(server),
	);

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden! p-0 sm:h-[min(640px,calc(100dvh-4rem))] sm:max-w-[840px]">
				<DialogHeader className="shrink-0 gap-1 px-5 pt-5 pr-12">
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription className="text-[12.5px]">
						{t("description")}
					</DialogDescription>
				</DialogHeader>

				{(resourceWarning || modeNotice) && (
					<div className="flex shrink-0 flex-col gap-2 px-5 pt-3">
						{resourceWarning && (
							<div className="flex items-center gap-2.5 rounded-[10px] border border-warning/25 bg-warning-bg px-3 py-2 dark:bg-amber-950/30">
								<TriangleAlertIcon className="size-3.5 shrink-0 text-warning dark:text-amber-400" />
								<p
									title={resourceWarning}
									className="line-clamp-2 min-w-0 flex-1 text-[12px] leading-[1.45] text-warning dark:text-amber-400"
								>
									{t("resourceWarning", { warning: resourceWarning })}
								</p>
								{checkingAgain ? (
									<LoaderIcon
										role="status"
										aria-label={t("checkAgain")}
										className="size-3.5 shrink-0 animate-spin text-warning dark:text-amber-400"
									/>
								) : (
									<button
										type="button"
										onClick={() => {
											void handleCheckAgain();
										}}
										className="shrink-0 cursor-pointer whitespace-nowrap text-[12px] font-semibold text-warning underline-offset-2 hover:underline dark:text-amber-400"
									>
										{t("checkAgain")}
									</button>
								)}
							</div>
						)}
						{modeNotice && (
							<div className="flex items-start gap-2.5 rounded-[10px] border border-border bg-hover/60 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
								<InfoIcon className="mt-[3px] size-3.5 shrink-0 text-brand dark:text-panel-terminal" />
								<p className="min-w-0 flex-1 text-[12px] leading-[1.45] text-subtle dark:text-panel-body">
									<span className="font-semibold text-foreground">
										{modeNotice.label}
									</span>{" "}
									{modeNotice.detail}
								</p>
							</div>
						)}
					</div>
				)}

				<div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-hairline px-5 pt-4 pb-4 dark:border-white/[0.06]">
					<SegmentedTabs
						idPrefix="conversation-resources"
						className="max-md:flex max-md:w-full"
						tabClassName="px-3 max-md:flex-auto max-sm:gap-1.5 max-sm:px-2"
						value={activeTab}
						onChange={setActiveTab}
						tabs={resourceTabs}
					/>
					{!isLoadingResources && activeResourceCount > 0 && (
						<div className="relative min-w-[160px] flex-1 md:ml-auto md:max-w-[240px]">
							<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-meta dark:text-panel-dim" />
							<input
								type="text"
								value={searchQuery}
								onChange={(event) => {
									setSearchQuery(event.target.value);
								}}
								onKeyDown={(event) => {
									if (event.key === "Escape" && searchQuery) {
										event.preventDefault();
										event.stopPropagation();
										setSearchQuery("");
									}
								}}
								placeholder={searchPlaceholder}
								aria-label={searchPlaceholder}
								autoComplete="off"
								className={cn(
									"h-9 w-full rounded-[9px] border border-input bg-card pl-8 text-[12.5px] text-foreground shadow-raised outline-none transition-colors placeholder:text-meta hover:border-border-hover focus:border-brand dark:border-white/10 dark:bg-white/[0.05] dark:placeholder:text-panel-dim",
									searchQuery ? "pr-16" : "pr-3",
								)}
							/>
							<div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
								{normalizedSearchQuery && (
									<span className="font-mono text-[10.5px] text-meta tabular-nums dark:text-panel-dim">
										{visibleResourceCount}/{activeResourceCount}
									</span>
								)}
								{searchQuery && (
									<button
										type="button"
										onClick={() => {
											setSearchQuery("");
										}}
										aria-label={t("clearSearch")}
										className="flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:text-panel-dim dark:hover:bg-white/8 dark:hover:text-panel-button"
									>
										<XIcon className="size-3.5" />
									</button>
								)}
							</div>
						</div>
					)}
				</div>

				<div
					id={`conversation-resources-panel-${activeTab}`}
					role="tabpanel"
					aria-labelledby={`conversation-resources-tab-${activeTab}`}
					className="min-h-0 flex-1 overflow-y-auto bg-background/50 px-5 py-4 [scrollbar-width:thin] dark:bg-black/10"
				>
					{isLoadingResources ? (
						<div className="flex min-h-[220px] items-center justify-center gap-2 text-[13px] text-meta dark:text-panel-dim">
							<LoaderIcon className="size-4 animate-spin" />
							{t("loading")}
						</div>
					) : activeTab === "servers" ? (
						servers.length > 0 ? (
							filteredServers.length > 0 ? (
								<ResourceList
									enabled={enabledServerCount}
									total={servers.length}
									allToggle={
										<ResourceAllToggle
											checked={
												allServersEnabled
													? true
													: someServersEnabled
														? "indeterminate"
														: false
											}
											disabled={resourceSettingsSaving}
											locked={selectionsLocked}
											label={t("all.servers")}
											onCheckedChange={(checked) => {
												setAllResourcesEnabled("servers", checked);
											}}
										/>
									}
								>
									{disconnectedServerRows.length > 0 && (
										<>
											<ResourceGroupLabel>{t("needsConnection")}</ResourceGroupLabel>
											<SettingsGroup>
												{disconnectedServerRows.map(renderServer)}
											</SettingsGroup>
											{connectedServerRows.length > 0 && (
												<ResourceGroupLabel className="mt-5">
													{t("connected")}
												</ResourceGroupLabel>
											)}
										</>
									)}
									{connectedServerRows.length > 0 && (
										<SettingsGroup>
											{connectedServerRows.map(renderServer)}
										</SettingsGroup>
									)}
								</ResourceList>
							) : (
								<SearchEmptyState query={searchQuery} />
							)
						) : (
							<EmptyState
								icon={PlugIcon}
								title={t("empty.servers.title")}
								description={t("empty.servers.description")}
							/>
						)
					) : activeTab === "skills" ? (
						skills.length > 0 ? (
							filteredSkills.length > 0 ? (
								<ResourceList
									enabled={enabledSkillCount}
									total={skills.length}
									allToggle={
										<ResourceAllToggle
											checked={
												allSkillsEnabled
													? true
													: someSkillsEnabled
														? "indeterminate"
														: false
											}
											disabled={resourceSettingsSaving}
											locked={selectionsLocked}
											label={t("all.skills")}
											onCheckedChange={(checked) => {
												setAllResourcesEnabled("skills", checked);
											}}
										/>
									}
								>
									<SettingsGroup>
										{filteredSkills.map((skill) => {
											const isEnabled = isSkillEnabled(skill.id);
											return (
												<ResourceRow
													key={skill.id}
													enabled={isEnabled}
													href={`/skills/${skill.id}`}
													leading={
														<SkillAvatar
															skillId={skill.id}
															name={skill.name}
															emoji={skill.emoji}
															color={skill.color}
															imageRevision={skill.imageRevision}
															size="sm"
														/>
													}
													title={skill.name}
													description={skill.description}
													trailing={
														<Checkbox
															checked={isEnabled}
															disabled={selectionsLocked}
															aria-disabled={resourceSettingsSaving}
															onCheckedChange={(checked, event) => {
																setResourceEnabled(
																	"skills",
																	skill.id,
																	checked,
																	event.shiftKey,
																);
															}}
															aria-label={t(isEnabled ? "disableForConversation" : "enableForConversation", { name: skill.name })}
														/>
													}
												/>
											);
										})}
									</SettingsGroup>
								</ResourceList>
							) : (
								<SearchEmptyState query={searchQuery} />
							)
						) : (
							<EmptyState
								icon={SparklesIcon}
								title={t("empty.skills.title")}
								description={t("empty.skills.description")}
							/>
						)
					) : activeTab === "sandboxes" ? (
						sandboxes.length > 0 ? (
							filteredSandboxes.length > 0 ? (
								<ResourceList
									enabled={enabledSandboxCount}
									total={sandboxes.length}
									allToggle={
										<ResourceAllToggle
											checked={
												allSandboxesEnabled
													? true
													: someSandboxesEnabled
														? "indeterminate"
														: false
											}
											disabled={resourceSettingsSaving}
											locked={selectionsLocked}
											label={t("all.sandboxes")}
											onCheckedChange={(checked) => {
												setAllResourcesEnabled("sandboxes", checked);
											}}
										/>
									}
								>
									<SettingsGroup>
										{filteredSandboxes.map((sandbox) => {
											const isEnabled = isSandboxEnabled(sandbox.id);
											return (
												<ResourceRow
													key={sandbox.id}
													enabled={isEnabled}
													leading={
														<span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-border bg-background dark:border-white/10 dark:bg-white/[0.04]">
															<SandboxIcon
																sandboxId={sandbox.id}
																imageRevision={sandbox.imageRevision}
																provider={sandbox.provider}
																size={17}
															/>
														</span>
													}
													title={sandbox.name}
													description={SANDBOX_PROVIDER_LABELS[sandbox.provider]}
													trailing={
														<>
															<ConnectionStatusBadge />
															<Checkbox
																checked={isEnabled}
																disabled={selectionsLocked}
																aria-disabled={resourceSettingsSaving}
																onCheckedChange={(checked, event) => {
																	setResourceEnabled(
																		"sandboxes",
																		sandbox.id,
																		checked,
																		event.shiftKey,
																	);
																}}
																aria-label={t(isEnabled ? "disableForConversation" : "enableForConversation", { name: sandbox.name })}
															/>
														</>
													}
												/>
											);
										})}
									</SettingsGroup>
								</ResourceList>
							) : (
								<SearchEmptyState query={searchQuery} />
							)
						) : (
							<EmptyState
								icon={BoxIcon}
								title={t("empty.sandboxes.title")}
								description={t("empty.sandboxes.description")}
							/>
						)
					) : subagents.length > 0 ? (
						filteredSubagents.length > 0 ? (
							<ResourceList
								enabled={enabledSubagentCount}
								total={subagents.length}
								allToggle={
									<ResourceAllToggle
										checked={
											allSubagentsEnabled
												? true
												: someSubagentsEnabled
													? "indeterminate"
													: false
										}
										disabled={resourceSettingsSaving}
										locked={selectionsLocked}
										label={t("all.subagents")}
										onCheckedChange={(checked) => {
											setAllResourcesEnabled("subagents", checked);
										}}
									/>
								}
							>
								<SettingsGroup>
									{filteredSubagents.map((subagent) => {
										const isEnabled = isSubagentEnabled(subagent.id);
										return (
											<ResourceRow
												key={subagent.id}
												enabled={isEnabled}
												leading={
													<AgentAvatar
														agentId={subagent.id}
														name={subagent.name}
														emoji={subagent.emoji}
														color={subagent.color}
														imageRevision={subagent.imageRevision}
														size="sm"
													/>
												}
												title={subagent.name}
												description={subagent.description}
												trailing={
													<>
														<ConnectionStatusBadge />
														<Checkbox
															checked={isEnabled}
															disabled={selectionsLocked}
															aria-disabled={resourceSettingsSaving}
															onCheckedChange={(checked, event) => {
																setResourceEnabled(
																	"subagents",
																	subagent.id,
																	checked,
																	event.shiftKey,
																);
															}}
															aria-label={t(isEnabled ? "disableForConversation" : "enableForConversation", { name: subagent.name })}
														/>
													</>
												}
											/>
										);
									})}
								</SettingsGroup>
							</ResourceList>
						) : (
							<SearchEmptyState query={searchQuery} />
						)
					) : (
						<EmptyState
							icon={GitForkIcon}
							title={t("empty.subagents.title")}
							description={t("empty.subagents.description")}
						/>
					)}
				</div>
			</DialogContent>
			<PersonalCredentialsDialog
				server={credentialsServer}
				onOpenChange={(nextOpen) => {
					if (!nextOpen) setCredentialsServer(null);
				}}
				onSaved={(serverId) => {
					setCredentialsServer(null);
					toast.success(
						credentialsServer
							? t("serverConnected", { name: credentialsServer.name })
							: t("serverConnectedFallback"),
					);
					markConnected(serverId);
				}}
			/>
		</Dialog>
	);
}

function ResourceList({
	enabled,
	total,
	allToggle,
	children,
}: {
	enabled: number;
	total: number;
	allToggle: ReactNode;
	children: ReactNode;
}) {
	const t = useTranslations("chat.resources");
	return (
		<>
			<div className="mb-2.5 flex items-center gap-3 px-0.5">
				<p className="min-w-0 flex-1 text-[12.5px] text-subtle dark:text-panel-body">
					{t.rich("enabledCount", {
						enabled,
						total,
						strong: (chunks) => (
							<span className="font-medium text-foreground tabular-nums">
								{chunks}
							</span>
						),
					})}
				</p>
				{allToggle}
			</div>
			{children}
		</>
	);
}

function ResourceGroupLabel({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p
			className={cn(
				"mb-2 px-0.5 text-[12px] font-medium text-meta dark:text-panel-dim",
				className,
			)}
		>
			{children}
		</p>
	);
}

function ResourceRow({
	enabled,
	leading,
	title,
	description,
	href,
	trailing,
}: {
	enabled: boolean;
	leading: ReactNode;
	title: string;
	description?: string | null;
	href?: string;
	trailing: ReactNode;
}) {
	const body = (
		<>
			<span className="flex shrink-0 items-center">{leading}</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate text-[13.5px] font-medium text-foreground">
					{title}
				</span>
				{description && (
					<span className="mt-0.5 block truncate text-[12px] text-subtle dark:text-panel-body">
						{description}
					</span>
				)}
			</span>
			{href && (
				<ExternalLinkIcon className="size-3.5 shrink-0 text-meta opacity-0 transition-[opacity,color] group-hover:opacity-100 group-hover:text-brand dark:text-panel-dim" />
			)}
		</>
	);
	const bodyClass = cn(
		"flex min-w-0 flex-1 items-center gap-3 transition-opacity",
		!enabled && "opacity-50",
	);
	return (
		<div className="flex min-h-[56px] items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-hover/40 dark:hover:bg-white/[0.02]">
			{href ? (
				<Link
					href={href}
					target="_blank"
					rel="noreferrer"
					className={cn(bodyClass, "group rounded-[6px]")}
				>
					{body}
				</Link>
			) : (
				<div className={bodyClass}>{body}</div>
			)}
			<div className="flex shrink-0 items-center gap-3">{trailing}</div>
		</div>
	);
}

/** One account of a multi-account server, nested under the server's row. */
function AccountRow({
	enabled,
	title,
	description,
	trailing,
}: {
	enabled: boolean;
	title: string;
	description: string;
	trailing: ReactNode;
}) {
	return (
		<div className="flex min-h-[44px] items-center gap-3 py-2 pr-3.5 pl-[60px]">
			<span
				className={cn(
					"min-w-0 flex-1 transition-opacity",
					!enabled && "opacity-50",
				)}
			>
				<span className="block truncate text-[12.5px] font-medium text-foreground">
					{title}
				</span>
				<span className="block truncate text-[11.5px] text-subtle dark:text-panel-body">
					{description}
				</span>
			</span>
			<div className="flex shrink-0 items-center gap-3">{trailing}</div>
		</div>
	);
}

function ResourceAllToggle({
	checked,
	disabled,
	locked,
	label,
	onCheckedChange,
}: {
	checked: boolean | "indeterminate";
	disabled: boolean;
	locked: boolean;
	label: string;
	onCheckedChange: (checked: boolean) => void;
}) {
	const t = useTranslations("chat.resources");
	return (
		<div className="flex shrink-0 items-center gap-2 pr-3.5">
			<span className="whitespace-nowrap text-[12px] font-medium text-subtle dark:text-panel-body">
				{label}
			</span>
			<Checkbox
				checked={checked}
				disabled={locked}
				aria-disabled={disabled}
				onCheckedChange={onCheckedChange}
				aria-label={t(
					checked === true ? "disableForConversation" : "enableForConversation",
					{ name: label },
				)}
			/>
		</div>
	);
}

function ConnectionStatusBadge() {
	const t = useTranslations("chat.resources");
	return (
		<span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-success max-sm:hidden dark:text-emerald-400">
			<span className="size-1.5 rounded-full bg-success dark:bg-emerald-400" />
			{t("connected")}
		</span>
	);
}

function SearchEmptyState({ query }: { query: string }) {
	const t = useTranslations("chat.resources");
	return (
		<EmptyState
			icon={SearchIcon}
			title={t("noMatches")}
			description={t("noMatchesDescription", { query: query.trim() })}
		/>
	);
}

function EmptyState({
	icon: Icon,
	title,
	description,
}: {
	icon: LucideIcon;
	title: string;
	description: string;
}) {
	return (
		<div className="flex min-h-[240px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border px-6 text-center dark:border-white/10">
			<SettingsIconTile className="size-10 rounded-[10px]">
				<Icon className="size-[18px]" />
			</SettingsIconTile>
			<p className="mt-3.5 text-[14px] font-semibold text-foreground">{title}</p>
			<p className="mt-1 max-w-[320px] truncate text-[12.5px] text-subtle dark:text-panel-body">
				{description}
			</p>
		</div>
	);
}
