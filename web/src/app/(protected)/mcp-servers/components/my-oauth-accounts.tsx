"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderIcon, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { CurrentUser } from "@/types/auth";
import type {
	MCPConnectionDisconnectSummary,
	MCPServerAccount,
} from "@/types/mcp-servers";
import { useAccountAuthorization } from "../lib/use-account-authorization";

const ACCOUNT_LABEL_MAX_LENGTH = 40;

const INPUT_CLASS =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]";
const OUTLINE_BUTTON =
	"inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-3 py-[6px] text-[12px] font-semibold text-foreground transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-50 dark:hover:bg-white/5";
const PRIMARY_BUTTON =
	"inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-foreground px-3 py-[6px] text-[12px] font-semibold text-background transition-colors hover:bg-foreground/90 disabled:cursor-default disabled:opacity-50";
const DESTRUCTIVE_BUTTON =
	"shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] border border-border px-3 py-[6px] text-[12px] font-semibold text-[#B04A3A] transition-colors hover:bg-[#FBEFED] disabled:cursor-default disabled:opacity-50 dark:hover:bg-rose-950";

interface MyOAuthAccountsProps {
	serverId: string;
	serverName: string;
	user: CurrentUser | null;
	/** Changes whenever the first account may have been (re)connected. */
	connectionRevision: string;
	/** Runs the saved-server test, which authorizes the first account. */
	onConnectFirst: () => void;
	onSummary: (summary: MCPConnectionDisconnectSummary) => void;
	onChanged: () => void;
}

type LabelDialogState =
	| { mode: "add" }
	| { mode: "rename"; account: MCPServerAccount }
	| null;

/**
 * The caller's row in an OAuth server's connections list, with their first
 * account and any other account they connected on the same server nested
 * under it. Each account reaches the agent as its own set of tools.
 */
export function MyOAuthAccounts({
	serverId,
	serverName,
	user,
	connectionRevision,
	onConnectFirst,
	onSummary,
	onChanged,
}: MyOAuthAccountsProps) {
	const t = useTranslations("mcpServers.accounts");
	const tc = useTranslations("common");
	const confirmDialog = useConfirmDialog();
	const { authorize, pendingKey } = useAccountAuthorization();
	const [accounts, setAccounts] = useState<MCPServerAccount[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busyKey, setBusyKey] = useState<string | null>(null);
	const [labelDialog, setLabelDialog] = useState<LabelDialogState>(null);

	const load = useCallback(async () => {
		try {
			setAccounts(await mcpServersApi.listMyMcpAccounts(serverId));
			setError(null);
		} catch (err: unknown) {
			setError(
				getApiErrorMessage(err, getTranslator("mcpServers.accounts")("loadError")),
			);
		}
	}, [serverId]);

	useEffect(() => {
		let active = true;
		void mcpServersApi
			.listMyMcpAccounts(serverId)
			.then((next) => {
				if (!active) return;
				setAccounts(next);
				setError(null);
			})
			.catch((err: unknown) => {
				if (!active) return;
				setError(
					getApiErrorMessage(
						err,
						getTranslator("mcpServers.accounts")("loadError"),
					),
				);
			});
		return () => {
			active = false;
		};
	}, [serverId, connectionRevision]);

	const accountName = (account: MCPServerAccount) =>
		account.label ?? t("firstAccount");
	const accountKey = (account: MCPServerAccount) => account.id ?? "first";
	const multiple = (accounts?.length ?? 0) > 1;

	const handleConnected = (account: MCPServerAccount) => {
		toast.success(t("connected", { name: account.toolPrefix }));
		void load();
		onChanged();
	};

	const connectAdditional = (account: MCPServerAccount) => {
		const accountId = account.id;
		if (!accountId) return;
		void authorize({
			key: accountId,
			serverId,
			accountName: account.toolPrefix,
			start: () => mcpServersApi.authorizeMcpAccount(serverId, accountId),
			onConnected: handleConnected,
		});
	};

	const addAccount = (label: string) => {
		setLabelDialog(null);
		void authorize({
			key: "new",
			serverId,
			accountName: label ? `${serverName} ${label}` : serverName,
			start: async () => {
				const result = await mcpServersApi.addMcpAccount(serverId, label);
				setAccounts((current) =>
					current ? [...current, result.account] : [result.account],
				);
				return result;
			},
			onConnected: handleConnected,
		});
	};

	const renameAccount = async (account: MCPServerAccount, label: string) => {
		if (!account.id) return;
		const renamed = await mcpServersApi.renameMcpAccount(
			serverId,
			account.id,
			label,
		);
		setAccounts((current) =>
			current?.map((item) => (item.id === renamed.id ? renamed : item)) ??
			null,
		);
		setLabelDialog(null);
	};

	const disconnect = async (account: MCPServerAccount) => {
		const additional = account.id !== null;
		if (
			!(await confirmDialog({
				title: additional
					? t("removeTitle", { name: account.toolPrefix })
					: t("disconnectTitle"),
				description: additional
					? t("removeDescription")
					: t("disconnectDescription"),
				confirmLabel: additional ? tc("remove") : t("disconnect"),
				destructive: true,
			}))
		)
			return;
		setBusyKey(accountKey(account));
		setError(null);
		try {
			const summary = account.id
				? await mcpServersApi.removeMcpAccount(serverId, account.id)
				: await mcpServersApi.disconnectMyMcpConnection(serverId);
			onSummary(summary);
			await load();
			onChanged();
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("disconnectError")));
		} finally {
			setBusyKey(null);
		}
	};

	return (
		<div>
			<div className="flex items-center gap-3 px-4 py-[11px]">
				<UserAvatar
					name={user?.name}
					pictureUrl={user?.pictureUrl}
					userId={user?.id}
					imageRevision={user?.imageRevision}
					className="shrink-0"
				/>
				<span className="min-w-0 flex-1">
					<span className="flex min-w-0 items-baseline gap-1.5">
						<span className="truncate text-[13.5px] font-semibold text-foreground">
							{user?.name || user?.email || t("you")}
						</span>
						{(user?.name || user?.email) && (
							<span className="shrink-0 text-[12px] text-meta dark:text-panel-dim">
								{t("youSuffix")}
							</span>
						)}
					</span>
					{user?.email && (
						<span className="mt-px block truncate font-mono text-[10.5px] text-meta dark:text-panel-dim">
							{user.email}
						</span>
					)}
				</span>
				<button
					type="button"
					title={t("description")}
					disabled={accounts === null || pendingKey !== null}
					onClick={() => {
						setLabelDialog({ mode: "add" });
					}}
					className={OUTLINE_BUTTON}
				>
					{pendingKey === "new" ? (
						<LoaderIcon className="size-3.5 animate-spin" />
					) : (
						<Plus className="size-3.5" />
					)}
					{pendingKey === "new" ? t("waiting") : t("add")}
				</button>
			</div>

			{accounts === null && !error && (
				<div className="pl-[60px]">
					<p className="border-t border-hairline py-2.5 pr-4 text-[12px] text-meta dark:border-white/5 dark:text-panel-dim">
						{t("loading")}
					</p>
				</div>
			)}

			{accounts?.map((account) => {
				const key = accountKey(account);
				const pending = pendingKey === key;
				const busy = busyKey === key;
				return (
					<div key={key} className="pl-[60px]">
						<div className="flex items-center gap-3 border-t border-hairline py-[9px] pr-4 dark:border-white/5">
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[13px] font-semibold text-foreground">
									{accountName(account)}
								</span>
								<span className="mt-px block truncate text-[12px] text-meta dark:text-panel-dim">
									{account.connected
										? (account.identity ?? t("statusConnected"))
										: t("statusDisconnected")}
									{multiple && (
										<>
											{" / "}
											<span
												title={t("toolPrefixHint")}
												className="font-mono text-[11px]"
											>
												{account.toolPrefix}
											</span>
										</>
									)}
								</span>
							</span>
							{!account.connected && (
								<button
									type="button"
									disabled={pendingKey !== null}
									onClick={() => {
										if (account.id) connectAdditional(account);
										else onConnectFirst();
									}}
									className={PRIMARY_BUTTON}
								>
									{pending && <LoaderIcon className="size-3.5 animate-spin" />}
									{pending ? t("waiting") : t("connect")}
								</button>
							)}
							{account.id === null ? (
								<>
									{account.connected && (
										<button
											type="button"
											disabled={busy}
											onClick={() => {
												void disconnect(account);
											}}
											className={DESTRUCTIVE_BUTTON}
										>
											{busy ? t("disconnecting") : t("disconnect")}
										</button>
									)}
									{multiple && (
										<span aria-hidden className="size-7 shrink-0" />
									)}
								</>
							) : (
								<DropdownMenu
									items={[
										{
											label: t("rename"),
											onClick: () => {
												setLabelDialog({ mode: "rename", account });
											},
										},
										{
											label: tc("remove"),
											destructive: true,
											onClick: () => {
												void disconnect(account);
											},
										},
									]}
								/>
							)}
						</div>
					</div>
				);
			})}

			{error && (
				<p className="mb-3 ml-[60px] mr-4 rounded-[8px] bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
					{error}
				</p>
			)}

			<AccountLabelDialog
				state={labelDialog}
				serverName={serverName}
				onOpenChange={(open) => {
					if (!open) setLabelDialog(null);
				}}
				onAdd={addAccount}
				onRename={renameAccount}
			/>
		</div>
	);
}

function AccountLabelDialog({
	state,
	serverName,
	onOpenChange,
	onAdd,
	onRename,
}: {
	state: LabelDialogState;
	serverName: string;
	onOpenChange: (open: boolean) => void;
	onAdd: (label: string) => void;
	onRename: (account: MCPServerAccount, label: string) => Promise<void>;
}) {
	return (
		<Dialog open={state !== null} onOpenChange={onOpenChange}>
			<DialogContent>
				{state && (
					<AccountLabelForm
						key={state.mode === "rename" ? (state.account.id ?? "") : "add"}
						state={state}
						serverName={serverName}
						onCancel={() => {
							onOpenChange(false);
						}}
						onAdd={onAdd}
						onRename={onRename}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function AccountLabelForm({
	state,
	serverName,
	onCancel,
	onAdd,
	onRename,
}: {
	state: NonNullable<LabelDialogState>;
	serverName: string;
	onCancel: () => void;
	onAdd: (label: string) => void;
	onRename: (account: MCPServerAccount, label: string) => Promise<void>;
}) {
	const t = useTranslations("mcpServers.accounts");
	const tc = useTranslations("common");
	const renaming = state.mode === "rename";
	const [label, setLabel] = useState(
		renaming ? (state.account.label ?? "") : "",
	);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const normalized = label.split(/\s+/).filter(Boolean).join(" ");

	const submit = async () => {
		if (!renaming) {
			onAdd(normalized);
			return;
		}
		if (!normalized) return;
		setSaving(true);
		setError(null);
		try {
			await onRename(state.account, normalized);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("renameError")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<form
			className="contents"
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<DialogHeader>
				<DialogTitle>
					{renaming
						? t("renameTitle")
						: t("addTitle", { name: serverName })}
				</DialogTitle>
				<DialogDescription>
					{renaming ? t("renameDescription") : t("addDescription")}
				</DialogDescription>
			</DialogHeader>
			<label className="flex flex-col gap-[7px]">
				<span className="text-[13px] font-semibold text-foreground">
					{t("labelField")}
				</span>
				<input
					autoFocus
					autoComplete="off"
					maxLength={ACCOUNT_LABEL_MAX_LENGTH}
					placeholder={t("labelPlaceholder")}
					value={label}
					onChange={(event) => {
						setLabel(event.target.value);
						setError(null);
					}}
					className={INPUT_CLASS}
				/>
				<span className="text-[12px] text-meta dark:text-panel-dim">
					{t("labelHint", {
						prefix: `${serverName} ${normalized || t("labelPlaceholderShort")}`,
					})}
				</span>
			</label>
			{error && (
				<p className="rounded-[8px] bg-destructive/10 px-3 py-2.5 text-[12px] leading-[1.5] text-destructive">
					{error}
				</p>
			)}
			<DialogFooter className="flex-col-reverse sm:flex-row">
				<DialogButton
					type="button"
					variant="outline"
					className="w-full sm:w-auto"
					onClick={onCancel}
					disabled={saving}
				>
					{tc("cancel")}
				</DialogButton>
				<DialogButton
					type="submit"
					className="w-full sm:w-auto"
					disabled={saving || (renaming && !normalized)}
				>
					{renaming
						? saving
							? tc("saving")
							: tc("save")
						: t("addSubmit")}
				</DialogButton>
			</DialogFooter>
		</form>
	);
}
