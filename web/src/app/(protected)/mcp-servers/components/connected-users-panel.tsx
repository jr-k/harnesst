"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
	isPersonalAuth,
	MCPAuthType,
	MCPConnectionDisconnectSummary,
	MCPCredentialScope,
	MCPServerConnection,
	usesUserCredentials,
} from "@/types/mcp-servers";
import { DisconnectSummaryDialog } from "./disconnect-summary-dialog";
import { useUserStore } from "@/stores/user-store";
import { MyOAuthAccounts } from "./my-oauth-accounts";
import { PersonalCredentialsDialog } from "./personal-credentials-dialog";

const LIST_CARD =
	"min-h-0 overflow-y-auto rounded-[10px] border border-border bg-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

function StatusBadge({ status }: { status: MCPServerConnection["status"] }) {
	const t = useTranslations("mcpServers.connectedUsers");
	const active = status === "active";
	return (
		<span
			title={active ? undefined : t("expiredHint")}
			className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] px-2 py-[3px] text-[9.5px] font-semibold ${
				active
					? "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300"
					: "bg-warning-bg text-warning dark:bg-amber-950 dark:text-amber-300"
			}`}
		>
			<span
				className={`size-[5px] rounded-full ${active ? "bg-success" : "bg-warning"}`}
			/>
			{active ? t("active") : t("expired")}
		</span>
	);
}

/** Right panel of a non-OAuth server: nothing per-user to manage. */
function CredentialNote({
	authType,
}: {
	authType: Exclude<MCPAuthType, "oauth2">;
}) {
	const t = useTranslations("mcpServers.credentialNote");
	const isApiKey = authType === "api_key";
	const isServiceIdentity = authType === "service_identity";
	const isCustomHttp = authType === "custom_http";
	return (
		<div className="flex items-start gap-3.5 rounded-[10px] border border-border bg-card p-[18px]">
			<div className="min-w-0">
				<div className="text-[13.5px] font-semibold text-foreground">
					{isApiKey
						? t("apiKeyTitle")
						: isCustomHttp
							? t("customHttpTitle")
							: isServiceIdentity
								? t("serviceIdentityTitle")
								: t("openTitle")}
				</div>
				<div className="mt-1 text-[12.5px] leading-[1.55] text-subtle dark:text-panel-body">
					{isApiKey
						? t("apiKeyDescription")
						: isCustomHttp
							? t("customHttpDescription")
							: isServiceIdentity
								? t("serviceIdentityDescription")
								: t("openDescription")}
				</div>
			</div>
		</div>
	);
}

interface ConnectedUsersPanelProps {
	serverId: string;
	serverName: string;
	authType: MCPAuthType;
	credentialScope?: MCPCredentialScope;
	personalHeaderNames?: string[];
	isAdmin: boolean;
	/** Confirms + calls the reset endpoint; resolves true when it ran. */
	onResetAll: () => Promise<boolean>;
	onReconnect: () => void;
	connectionRevision: string;
}

/**
 * CONNECTED USERS panel (detail page, personal servers): every user holding a
 * stored OAuth token or their own API key / header values, with status and a
 * per-user Revoke. Admin-only — the backend endpoints are admin-gated. On an
 * OAuth server the caller comes first, their accounts nested under them.
 */
export function ConnectedUsersPanel({
	serverId,
	serverName,
	authType,
	credentialScope,
	personalHeaderNames,
	isAdmin,
	onResetAll,
	onReconnect,
	connectionRevision,
}: ConnectedUsersPanelProps) {
	const t = useTranslations("mcpServers.connectedUsers");
	const tAccounts = useTranslations("mcpServers.accounts");
	const tc = useTranslations("common");
	const currentUser = useUserStore((state) => state.user);
	const personal = isPersonalAuth({ authType, credentialScope });
	const userEntered = usesUserCredentials({ authType, credentialScope });
	const [credentialsOpen, setCredentialsOpen] = useState(false);
	const confirmDialog = useConfirmDialog();
	const [connections, setConnections] = useState<MCPServerConnection[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [revokingId, setRevokingId] = useState<string | null>(null);
	const [personalConnected, setPersonalConnected] = useState<boolean | null>(null);
	const [personalError, setPersonalError] = useState<string | null>(null);
	const [isDisconnecting, setIsDisconnecting] = useState(false);
	const [disconnectSummary, setDisconnectSummary] =
		useState<MCPConnectionDisconnectSummary | null>(null);
	const [summaryOpen, setSummaryOpen] = useState(false);
	const canView = personal && isAdmin;

	const fetchConnections = useCallback(async () => {
		try {
			setConnections(await mcpServersApi.listMcpServerConnections(serverId));
			setError(null);
		} catch (err) {
			setError(
				getApiErrorMessage(
					err,
					getTranslator("mcpServers.connectedUsers")("loadError"),
				),
			);
		} finally {
			setIsLoading(false);
		}
	}, [serverId]);

	useEffect(() => {
		if (!canView) return;
		let active = true;
		void mcpServersApi
			.listMcpServerConnections(serverId)
			.then((nextConnections) => {
				if (!active) return;
				setConnections(nextConnections);
				setError(null);
			})
			.catch((err: unknown) => {
				if (!active) return;
				setError(
					getApiErrorMessage(
						err,
						getTranslator("mcpServers.connectedUsers")("loadError"),
					),
				);
			})
			.finally(() => {
				if (active) setIsLoading(false);
			});
		return () => {
			active = false;
		};
	}, [canView, serverId]);

	useEffect(() => {
		if (!userEntered) return;
		let active = true;
		setPersonalConnected(null);
		void mcpServersApi
			.isMcpServerConnected(serverId)
			.then((connected) => {
				if (!active) return;
				setPersonalConnected(connected);
				setPersonalError(null);
			})
			.catch((err: unknown) => {
				if (!active) return;
				setPersonalError(
					getApiErrorMessage(
						err,
						getTranslator("mcpServers.connectedUsers")("statusLoadError"),
					),
				);
			});
		return () => {
			active = false;
		};
	}, [userEntered, connectionRevision, serverId]);

	if (!personal && authType !== "oauth2") {
		return <CredentialNote authType={authType} />;
	}

	const handleResetAll = async () => {
		if (await onResetAll()) {
			await fetchConnections();
		}
	};

	const handlePersonalDisconnect = async () => {
		if (
			!(await confirmDialog({
				title: userEntered
					? t("removeCredentialsTitle")
					: t("disconnectAccountTitle"),
				description: userEntered
					? t("removeCredentialsDescription")
					: t("disconnectAccountDescription"),
				confirmLabel: userEntered
					? t("removeCredentialsConfirm")
					: t("disconnectAccount"),
				destructive: true,
			}))
		)
			return;
		setIsDisconnecting(true);
		setPersonalError(null);
		try {
			const result = await mcpServersApi.disconnectMyMcpConnection(serverId);
			setDisconnectSummary(result);
			setSummaryOpen(true);
			if (result.failed.length === 0) setPersonalConnected(false);
			if (isAdmin) await fetchConnections();
		} catch (err) {
			setPersonalError(getApiErrorMessage(err, t("disconnectError")));
		} finally {
			setIsDisconnecting(false);
		}
	};

	const handleRevoke = async (connection: MCPServerConnection) => {
		const who = connection.name || connection.email;
		if (
			!(await confirmDialog({
				title: who
					? t("revokeTitle", { name: who })
					: t("revokeTitleUnknown"),
				description: t("revokeDescription"),
				confirmLabel: t("revokeConfirm"),
				destructive: true,
			}))
		)
			return;
		setRevokingId(connection.userId);
		try {
			await mcpServersApi.deleteMcpServerConnection(
				serverId,
				connection.userId,
			);
			setConnections((prev) =>
				prev.filter((c) => c.userId !== connection.userId),
			);
			setError(null);
		} catch (err) {
			setError(getApiErrorMessage(err, t("revokeError")));
		} finally {
			setRevokingId(null);
		}
	};

	const listHeader = (
		<div className="mb-3 flex flex-none items-baseline gap-2.5">
			<span className="text-[10.5px] font-semibold text-subtle dark:text-panel-dim">
				{isAdmin ? t("heading") : tAccounts("title")}
			</span>
			{isAdmin && (
				<span className="text-[10.5px] text-meta dark:text-panel-dim">
					{isLoading ? (
						"…"
					) : error && connections.length === 0 ? (
						t("notAvailable")
					) : (
						<span className="font-mono">{connections.length}</span>
					)}
				</span>
			)}
			<span className="flex-1" />
			{isAdmin && connections.length > 0 && (
				<button
					type="button"
					title={t("resetAllHint")}
					onClick={() => {
						void handleResetAll();
					}}
					className="shrink-0 cursor-pointer whitespace-nowrap text-[12px] font-semibold text-[#B04A3A] transition-colors hover:text-destructive"
				>
					{t("resetAll")}
				</button>
			)}
		</div>
	);

	const listError = isAdmin && error && (
		<div className="mb-3 flex-none rounded-[10px] bg-destructive/10 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
			{error}
		</div>
	);

	const retryButton = (
		<button
			type="button"
			onClick={() => {
				setIsLoading(true);
				void fetchConnections();
			}}
			className="cursor-pointer text-[13px] font-semibold text-brand hover:underline dark:text-panel-terminal"
		>
			{t("retry")}
		</button>
	);

	const connectionRow = (connection: MCPServerConnection) => (
		<div
			key={connection.userId}
			className="flex items-center gap-3 border-t border-hairline px-4 py-[11px] transition-colors first:border-t-0 hover:bg-sidebar dark:border-white/5 dark:hover:bg-white/5"
		>
			<UserAvatar
				name={connection.name}
				pictureUrl={connection.pictureUrl}
				userId={connection.userId}
				imageRevision={connection.imageRevision}
				className="shrink-0"
			/>
			<span className="min-w-0 flex-1">
				<span className="block truncate text-[13.5px] font-semibold text-foreground">
					{connection.name || t("unknownUser")}
				</span>
				<span className="mt-px block truncate font-mono text-[10.5px] text-meta dark:text-panel-dim">
					{connection.email || connection.userId}
				</span>
			</span>
			<StatusBadge status={connection.status} />
			<button
				type="button"
				disabled={!connection.canRevoke || revokingId === connection.userId}
				title={connection.canRevoke ? undefined : t("revokeOwnerOnly")}
				onClick={() => {
					void handleRevoke(connection);
				}}
				className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-border px-3 py-[5px] text-[12px] font-medium text-[#B04A3A] transition-colors hover:border-[#F0D5D0] hover:bg-[#FBEFED] disabled:cursor-default disabled:opacity-50 dark:hover:bg-rose-950"
			>
				{revokingId === connection.userId ? t("revoking") : t("revoke")}
			</button>
		</div>
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{authType === "oauth2" ? (
				<>
					{listHeader}
					{listError}
					<div className={LIST_CARD}>
						<MyOAuthAccounts
							serverId={serverId}
							serverName={serverName}
							user={currentUser}
							connectionRevision={connectionRevision}
							onConnectFirst={onReconnect}
							onSummary={(summary) => {
								setDisconnectSummary(summary);
								setSummaryOpen(true);
							}}
							onChanged={() => {
								if (isAdmin) void fetchConnections();
							}}
						/>
						{isAdmin &&
							(isLoading ? (
								<p className="border-t border-hairline px-4 py-3 text-[12px] text-meta dark:border-white/5 dark:text-panel-dim">
									{t("loading")}
								</p>
							) : error && connections.length === 0 ? (
								<div className="border-t border-hairline px-4 py-3 dark:border-white/5">
									{retryButton}
								</div>
							) : (
								connections
									.filter((connection) => connection.userId !== currentUser?.id)
									.map(connectionRow)
							))}
					</div>
				</>
			) : (
			<>
			<div className="rounded-[10px] border border-border bg-card p-4">
				<div className="flex items-center gap-3">
					<div className="min-w-0 flex-1">
						<p className="text-[13.5px] font-semibold text-foreground">
							{t("yourConnection")}
						</p>
						<p className="mt-0.5 text-[12px] text-meta dark:text-panel-dim">
							{personalConnected === null
								? t("checkingAccount")
								: userEntered
									? personalConnected
										? authType === "api_key"
											? t("apiKeySaved")
											: t("headersSaved")
										: authType === "api_key"
											? t("apiKeyMissing")
											: t("headersMissing")
									: personalConnected
										? t("oauthConnected")
										: t("noAccount")}
						</p>
					</div>
					{userEntered && personalConnected !== null && (
						<button
							type="button"
							onClick={() => {
								setCredentialsOpen(true);
							}}
							className={
								personalConnected
									? "shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-border px-3 py-[6px] text-[12px] font-semibold text-foreground transition-colors hover:bg-hover dark:hover:bg-white/5"
									: "shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] bg-foreground px-3 py-[6px] text-[12px] font-semibold text-background transition-colors hover:bg-foreground/90"
							}
						>
							{personalConnected ? t("replace") : t("connect")}
						</button>
					)}
					{!userEntered && personalConnected === false && (
						<button
							type="button"
							onClick={() => {
								onReconnect();
							}}
							className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] bg-foreground px-3 py-[6px] text-[12px] font-semibold text-background transition-colors hover:bg-foreground/90"
						>
							{t("reconnect")}
						</button>
					)}
					{personalConnected === true && (
						<button
							type="button"
							disabled={isDisconnecting}
							onClick={() => {
								void handlePersonalDisconnect();
							}}
							className="shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-border px-3 py-[6px] text-[12px] font-semibold text-[#B04A3A] transition-colors hover:bg-[#FBEFED] disabled:cursor-default disabled:opacity-50 dark:hover:bg-rose-950"
						>
							{isDisconnecting
								? t("disconnecting")
								: userEntered
									? tc("remove")
									: t("disconnectAccount")}
						</button>
					)}
				</div>
				{personalError && (
					<p className="mt-3 rounded-[8px] bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
						{personalError}
					</p>
				)}
			</div>
			{isAdmin && (
				<div className="mt-5 flex min-h-0 flex-1 flex-col">
					{listHeader}
					{listError}
					<div className={LIST_CARD}>
						{isLoading ? (
							<div className="px-4 py-8 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
								{t("loading")}
							</div>
						) : error && connections.length === 0 ? (
							<div className="px-4 py-8 text-center">{retryButton}</div>
						) : connections.length === 0 ? (
							<div className="px-4 py-8 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
								{t("empty")}
							</div>
						) : (
							connections.map(connectionRow)
						)}
					</div>
				</div>
			)}
			</>
			)}

			<DisconnectSummaryDialog
				open={summaryOpen}
				onOpenChange={setSummaryOpen}
				summary={disconnectSummary}
				title={t("disconnectReportTitle")}
				onReconnect={() => {
					if (userEntered) setCredentialsOpen(true);
					else onReconnect();
				}}
			/>
			{userEntered && (
				<PersonalCredentialsDialog
					server={
						credentialsOpen
							? { id: serverId, name: serverName, authType, personalHeaderNames }
							: null
					}
					onOpenChange={setCredentialsOpen}
					onSaved={() => {
						setCredentialsOpen(false);
						setPersonalConnected(true);
						setPersonalError(null);
						if (isAdmin) void fetchConnections();
					}}
				/>
			)}
		</div>
	);
}
