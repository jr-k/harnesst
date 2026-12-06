"use client";

import {
	Check,
	Copy,
	Download,
	Loader2,
	Pencil,
	Unlink,
	Unplug,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DisconnectSummaryDialog } from "@/app/(protected)/mcp-servers/components/disconnect-summary-dialog";
import { CopyLinkButton } from "@/app/(protected)/settings/copy-link-button";
import { ModelSubscriptions } from "@/app/(protected)/settings/model-subscriptions";
import { useModelAccess } from "@/hooks/use-model-access";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { SlackLogo } from "@/components/slack-logo";
import { TelegramLogo } from "@/components/telegram-logo";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import { ImageUpload } from "@/components/ui/image-upload";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { isDesktop } from "@/lib/desktop";
import * as notificationsApi from "@/lib/api/resources/notifications";
import * as usersApi from "@/lib/api/resources/users";
import { useAgentsStore } from "@/stores/agents-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useUserStore } from "@/stores/user-store";
import type { CurrentUser } from "@/types/auth";
import { ProfileOverview } from "./profile-overview";
import {
	SettingsGroup,
	SettingsIconTile,
	SettingsPageHeader,
	SettingsRow,
	SettingsSection,
	settingsButtonClass,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsLabelClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";
import type { MCPConnectionDisconnectSummary } from "@/types/mcp-servers";
import type {
	SlackIdentity,
	SlackLinkCode,
	TelegramIdentity,
	TelegramLinkCode,
	WhatsAppIdentity,
	WhatsAppLinkCode,
} from "@/types/notifications";

const inputClass = settingsInputClass;
const labelClass = settingsLabelClass;

function Feedback({
	error,
	success,
}: {
	error: string | null;
	success: string | null;
}) {
	if (!error && !success) return null;
	return (
		<p
			className={`mt-3 text-[12px] font-medium ${
				error ? "text-destructive" : "text-success"
			}`}
		>
			{error ?? success}
		</p>
	);
}

/** A titled settings block whose card holds a free-form form. */
function Panel({
	id,
	title,
	description,
	children,
}: {
	id?: string;
	title: string;
	description: string;
	children: React.ReactNode;
}) {
	return (
		<div id={id} className="mb-8 scroll-mt-6 last:mb-0">
			<SettingsSection title={title} description={description} bare className="mb-0">
				<SettingsGroup>
					<div className="p-4 sm:p-5">{children}</div>
				</SettingsGroup>
			</SettingsSection>
		</div>
	);
}

function BackupCodes({
	codes,
	onDone,
}: {
	codes: string[];
	onDone: () => void;
}) {
	const [copied, setCopied] = useState(false);
	const appName = useAppearanceStore((state) => state.appearance.appName);

	const copyCodes = async () => {
		await navigator.clipboard.writeText(codes.join("\n"));
		setCopied(true);
		setTimeout(() => {
			setCopied(false);
		}, 2000);
	};

	const downloadCodes = () => {
		const fileAppName =
			appName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
			"app";
		const content = [
			`${appName} backup codes`,
			"Each code can be used once.",
			"",
			...codes,
			"",
		].join("\n");
		const url = URL.createObjectURL(
			new Blob([content], { type: "text/plain;charset=utf-8" }),
		);
		const link = document.createElement("a");
		link.href = url;
		link.download = `backup-codes-${fileAppName}.txt`;
		link.click();
		URL.revokeObjectURL(url);
	};

	return (
		<div className="rounded-[10px] border border-border bg-hover p-4 dark:bg-white/[0.06]">
			<div className="flex items-start justify-between gap-4">
				<div>
					<p className="text-[13px] font-semibold text-foreground">
						Save your backup codes
					</p>
					<p className="mt-1 text-[12px] leading-5 text-subtle dark:text-panel-body">
						Each code works once. Store them somewhere safe before closing this panel.
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<button
						type="button"
						onClick={downloadCodes}
						className={settingsButtonClass}
					>
						<Download className="size-3.5" />
						Download
					</button>
					<button
						type="button"
						onClick={() => {
							void copyCodes();
						}}
						className={settingsButtonClass}
					>
						{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
						{copied ? "Copied" : "Copy all"}
					</button>
				</div>
			</div>
			<div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 rounded-[8px] border border-border bg-hover/50 px-4 py-3 dark:bg-white/[0.03]">
				{codes.map((code) => (
					<code key={code} className="font-mono text-[12.5px] text-foreground">
						{code}
					</code>
				))}
			</div>
			<button
				type="button"
				onClick={onDone}
				className={`mt-4 ${settingsPrimaryButtonClass}`}
			>
				I have saved these codes
			</button>
		</div>
	);
}

function IdentityCard({ user }: { user: CurrentUser }) {
	const setUser = useUserStore((state) => state.setUser);
	const [firstName, setFirstName] = useState(user.firstName ?? user.name ?? "");
	const [lastName, setLastName] = useState(user.lastName ?? "");
	const [imageFile, setImageFile] = useState<File | null>(null);
	const [imageRemoved, setImageRemoved] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);
	const currentImageUrl = user.imageRevision
		? usersApi.userImageUrl(user.id, user.imageRevision)
		: user.pictureUrl;

	const save = async () => {
		setSaving(true);
		setError(null);
		setSuccess(null);
		try {
			const updated = await usersApi.updateProfile({ firstName, lastName });
			let imageRevision = updated.imageRevision;
			if (imageFile) {
				imageRevision = await usersApi.uploadProfileImage(imageFile);
			} else if (imageRemoved && user.imageRevision) {
				await usersApi.deleteProfileImage();
				imageRevision = null;
			}
			const nextUser = {
				...updated,
				supervision: user.supervision,
				twoFactorEnforced: user.twoFactorEnforced,
				twoFactorRequired: user.twoFactorRequired,
				imageRevision,
			};
			setUser(nextUser);
			useAgentsStore.getState().updateOwnerSnapshot(nextUser.id, {
				id: nextUser.id,
				name: nextUser.name,
				email: nextUser.email,
				pictureUrl: nextUser.pictureUrl,
				imageRevision: nextUser.imageRevision,
			});
			setImageFile(null);
			setImageRemoved(false);
			setSuccess("Profile updated.");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not update your profile."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Panel
			id="personal-details"
			title="Personal details"
			description="Your name and avatar are visible to other workspace members."
		>
			<ImageUpload
				currentUrl={currentImageUrl}
				file={imageFile}
				removed={imageRemoved}
				onFileChange={(file) => {
					setImageFile(file);
					setImageRemoved(false);
				}}
				onRemove={() => {
					setImageFile(null);
					setImageRemoved(true);
				}}
				label="Profile photo"
				previewShape="circle"
				removable={Boolean(user.imageRevision)}
				disabled={saving}
				className="mb-5"
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<label>
					<span className={labelClass}>First name</span>
					<input
						id="profile-first-name"
						value={firstName}
						onChange={(event) => {
							setFirstName(event.target.value);
						}}
						maxLength={100}
						className={inputClass}
					/>
				</label>
				<label>
					<span className={labelClass}>Last name</span>
					<input
						value={lastName}
						onChange={(event) => {
							setLastName(event.target.value);
						}}
						maxLength={100}
						className={inputClass}
					/>
				</label>
			</div>
			<label className="mt-4 block">
				<span className={labelClass}>Email</span>
				<input value={user.email ?? ""} disabled className={`${inputClass} opacity-60`} />
			</label>
			<div className="mt-5 flex items-center justify-between">
				<Feedback error={error} success={success} />
				<button
					type="button"
					disabled={saving}
					onClick={() => {
						void save();
					}}
					className={`ml-auto ${settingsPrimaryButtonClass}`}
				>
					{saving ? "Saving…" : "Save profile"}
				</button>
			</div>
		</Panel>
	);
}

function ProfileHeader({ user }: { user: CurrentUser }) {
	const editProfile = () => {
		document
			.getElementById("personal-details")
			?.scrollIntoView({ behavior: "smooth", block: "start" });
		document.getElementById("profile-first-name")?.focus({ preventScroll: true });
	};
	const roleLabel = { admin: "Admin", editor: "Editor", member: "Member" }[user.role];

	return (
		<div className="mb-7 flex flex-wrap items-center gap-4">
			<UserAvatar
				name={user.name}
				pictureUrl={user.pictureUrl}
				userId={user.id}
				imageRevision={user.imageRevision}
				className="size-14"
				fallbackClassName="bg-primary text-[19px] text-primary-foreground dark:bg-primary"
			/>
			<div className="min-w-0 flex-1">
				<h1 className="truncate font-display text-[24px] font-semibold tracking-[-0.02em] text-foreground">
					{user.name || user.email || "Profile"}
				</h1>
				<p className="mt-0.5 truncate text-[13px] text-subtle dark:text-panel-body">
					{[user.email, isDesktop ? null : roleLabel].filter(Boolean).join(" / ")}
				</p>
			</div>
			<button type="button" onClick={editProfile} className={settingsButtonClass}>
				<Pencil />
				Edit profile
			</button>
		</div>
	);
}

function ConnectedAccountsCard() {
	const [slackIdentity, setSlackIdentity] = useState<SlackIdentity | null>(null);
	const [slackLink, setSlackLink] = useState<SlackLinkCode | null>(null);
	const [telegramIdentity, setTelegramIdentity] =
		useState<TelegramIdentity | null>(null);
	const [telegramLink, setTelegramLink] = useState<TelegramLinkCode | null>(
		null,
	);
	const [whatsAppIdentity, setWhatsAppIdentity] =
		useState<WhatsAppIdentity | null>(null);
	const [whatsAppLink, setWhatsAppLink] = useState<WhatsAppLinkCode | null>(
		null,
	);
	type Channel = "slack" | "telegram" | "whatsapp";
	const [busy, setBusy] = useState<Channel | null>(null);
	const [checking, setChecking] = useState<Channel | null>(null);
	const [error, setError] = useState<string | null>(null);

	const load = useCallback(async () => {
		setError(null);
		const results = await Promise.allSettled([
			notificationsApi.getSlackIdentity(),
			notificationsApi.getTelegramIdentity(),
			notificationsApi.getWhatsAppIdentity(),
		]);
		const [slackResult, telegramResult, whatsAppResult] = results;
		if (slackResult.status === "fulfilled") setSlackIdentity(slackResult.value);
		if (telegramResult.status === "fulfilled") {
			setTelegramIdentity(telegramResult.value);
		}
		if (whatsAppResult.status === "fulfilled") {
			setWhatsAppIdentity(whatsAppResult.value);
		}
		const failed = results.find((result) => result.status === "rejected");
		if (failed?.status === "rejected") {
			setError(
				getApiErrorMessage(failed.reason, "Some connected accounts could not be loaded."),
			);
		}
	}, []);

	useEffect(() => {
		const timeout = window.setTimeout(() => {
			void load();
		}, 0);
		return () => {
			window.clearTimeout(timeout);
		};
	}, [load]);

	const generateSlackCode = async () => {
		setBusy("slack");
		setError(null);
		try {
			setSlackLink(await notificationsApi.createSlackLinkCode());
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, "Could not create a Slack link code."),
			);
		} finally {
			setBusy(null);
		}
	};

	const unlinkSlack = async () => {
		setBusy("slack");
		setError(null);
		try {
			await notificationsApi.unlinkSlackIdentity();
			setSlackIdentity({ linked: false, workspaceCount: 0 });
			setSlackLink(null);
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not unlink Slack."));
		} finally {
			setBusy(null);
		}
	};

	const generateTelegramCode = async () => {
		setBusy("telegram");
		setError(null);
		try {
			setTelegramLink(await notificationsApi.createTelegramLinkCode());
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, "Could not create a Telegram link code."),
			);
		} finally {
			setBusy(null);
		}
	};

	const unlinkTelegram = async () => {
		setBusy("telegram");
		setError(null);
		try {
			await notificationsApi.unlinkTelegramIdentity();
			setTelegramIdentity({
				linked: false,
				username: null,
				displayName: null,
			});
			setTelegramLink(null);
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not unlink Telegram."));
		} finally {
			setBusy(null);
		}
	};

	const generateWhatsAppCode = async () => {
		setBusy("whatsapp");
		setError(null);
		try {
			setWhatsAppLink(await notificationsApi.createWhatsAppLinkCode());
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, "Could not create a WhatsApp link code."),
			);
		} finally {
			setBusy(null);
		}
	};

	const unlinkWhatsApp = async () => {
		setBusy("whatsapp");
		setError(null);
		try {
			await notificationsApi.unlinkWhatsAppIdentity();
			setWhatsAppIdentity({
				linked: false,
				phoneNumber: null,
				displayName: null,
			});
			setWhatsAppLink(null);
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not unlink WhatsApp."));
		} finally {
			setBusy(null);
		}
	};

	const checkConnection = async (channel: Channel) => {
		setChecking(channel);
		try {
			await load();
		} finally {
			setChecking(null);
		}
	};

	const linkedName = telegramIdentity?.username
		? `@${telegramIdentity.username}`
		: (telegramIdentity?.displayName ?? "Telegram user");
	const whatsAppLinkedName =
		whatsAppIdentity?.displayName ??
		whatsAppIdentity?.phoneNumber ??
		"WhatsApp user";

	const linkButton = (channel: Channel, label: string, onClick: () => void) => (
		<button
			type="button"
			disabled={busy !== null}
			onClick={onClick}
			className={settingsButtonClass}
		>
			{busy === channel ? "Generating…" : label}
		</button>
	);
	const unlinkButton = (onClick: () => void) => (
		<button
			type="button"
			disabled={busy !== null}
			onClick={onClick}
			className={settingsDangerButtonClass}
		>
			<Unlink />
			Unlink
		</button>
	);
	const checkButton = (channel: Channel) => (
		<button
			type="button"
			disabled={checking !== null}
			onClick={() => {
				void checkConnection(channel);
			}}
			className={settingsButtonClass}
		>
			{checking === channel && <Loader2 className="animate-spin" aria-hidden="true" />}
			{checking === channel ? "Checking…" : "Check connection"}
		</button>
	);
	const codeClass =
		"rounded-[4px] border border-border bg-background px-1 py-px font-mono text-[11.5px] text-foreground dark:border-white/10";
	const instructionsClass =
		"mt-3 rounded-[9px] bg-hover/70 p-3 sm:ml-11 dark:bg-white/[0.04]";

	return (
		<SettingsSection
			title="Messaging identities"
			description="See how messaging providers identify you when you message an agent."
		>
			<SettingsRow
				icon={
					<SlackLogo className="size-8 shadow-none dark:bg-white/[0.04]" />
				}
				title="Slack"
				description={
					slackIdentity?.linked
						? `Linked in ${slackIdentity.workspaceCount} Slack ${slackIdentity.workspaceCount === 1 ? "workspace" : "workspaces"}`
						: "Not linked"
				}
				control={
					slackIdentity?.linked
						? unlinkButton(() => {
								void unlinkSlack();
							})
						: linkButton("slack", "Link Slack", () => {
								void generateSlackCode();
							})
				}
			>
				{slackLink && !slackIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							Send <code className={codeClass}>link {slackLink.code}</code> in a
							direct message to any Slack bot connected to this workspace. The
							code expires in 10 minutes and can only be used once.
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							<CopyLinkButton command={`link ${slackLink.code}`} />
							{checkButton("slack")}
						</div>
					</div>
				)}
			</SettingsRow>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<TelegramLogo className="size-[62%]" />
					</SettingsIconTile>
				}
				title="Telegram"
				description={telegramIdentity?.linked ? `Linked as ${linkedName}` : "Not linked"}
				control={
					telegramIdentity?.linked
						? unlinkButton(() => {
								void unlinkTelegram();
							})
						: linkButton("telegram", "Link Telegram", () => {
								void generateTelegramCode();
							})
				}
			>
				{telegramLink && !telegramIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							Send <code className={codeClass}>/link {telegramLink.code}</code> in a
							private chat with the bot. The code expires in 10 minutes and can
							only be used once.
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							{telegramLink.deepLinkUrl && (
								<a
									href={telegramLink.deepLinkUrl}
									target="_blank"
									rel="noreferrer"
									className={settingsPrimaryButtonClass}
								>
									Open Telegram
								</a>
							)}
							<CopyLinkButton command={`/link ${telegramLink.code}`} />
							{checkButton("telegram")}
						</div>
					</div>
				)}
			</SettingsRow>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<WhatsAppLogo className="size-[62%]" />
					</SettingsIconTile>
				}
				title="WhatsApp"
				description={
					whatsAppIdentity?.linked ? `Linked as ${whatsAppLinkedName}` : "Not linked"
				}
				control={
					whatsAppIdentity?.linked
						? unlinkButton(() => {
								void unlinkWhatsApp();
							})
						: linkButton("whatsapp", "Link WhatsApp", () => {
								void generateWhatsAppCode();
							})
				}
			>
				{whatsAppLink && !whatsAppIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							Send <code className={codeClass}>/link {whatsAppLink.code}</code> to
							the agent&apos;s WhatsApp number. The code expires in 10 minutes and
							can only be used once.
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							{whatsAppLink.deepLinkUrl && (
								<a
									href={whatsAppLink.deepLinkUrl}
									target="_blank"
									rel="noreferrer"
									className={settingsPrimaryButtonClass}
								>
									Open WhatsApp
								</a>
							)}
							<CopyLinkButton command={`/link ${whatsAppLink.code}`} />
							{checkButton("whatsapp")}
						</div>
					</div>
				)}
			</SettingsRow>
			{error && (
				<p className="px-4 py-3 text-[12.5px] text-destructive">{error}</p>
			)}
		</SettingsSection>
	);
}

function ModelSubscriptionsCard() {
	const { subscriptionsEnabled } = useModelAccess();
	return (
		<SettingsSection
			title="Model subscriptions"
			description={
				subscriptionsEnabled
					? "Run models on your own ChatGPT or Claude plan instead of the workspace API key. Only your conversations and triggers use it."
					: "Subscriptions are turned off in this workspace. A connected plan stays linked to your account but is not used here."
			}
			bare
		>
			<ModelSubscriptions />
		</SettingsSection>
	);
}

function MCPAccountsCard() {
	const confirmDialog = useConfirmDialog();
	const [isDisconnecting, setIsDisconnecting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [summary, setSummary] =
		useState<MCPConnectionDisconnectSummary | null>(null);
	const [summaryOpen, setSummaryOpen] = useState(false);

	const disconnectAll = async () => {
		if (
			!(await confirmDialog({
				title: "Disconnect all your MCP accounts?",
				description:
					"Only your personal OAuth accounts in this workspace will be disconnected. Other users, API keys, service accounts, and shared integrations will be preserved.",
				confirmLabel: "Disconnect all my accounts",
				destructive: true,
			}))
		)
			return;

		setError(null);
		setIsDisconnecting(true);
		try {
			const result = await mcpServersApi.disconnectAllMyMcpConnections();
			setSummary(result);
			setSummaryOpen(true);
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, "Failed to disconnect your MCP accounts."),
			);
		} finally {
			setIsDisconnecting(false);
		}
	};

	return (
		<SettingsSection
			title="Tools"
			description="Manage your personal connections to tools in this workspace."
		>
			<SettingsRow
				title="Personal MCP connections"
				description={
					error ??
					"Disconnect your accounts without affecting other users or shared workspace credentials."
				}
				descriptionTone={error ? "error" : "default"}
				control={
					<button
						type="button"
						disabled={isDisconnecting}
						onClick={() => {
							void disconnectAll();
						}}
						className={settingsDangerButtonClass}
					>
						<Unplug />
						{isDisconnecting ? "Disconnecting…" : "Disconnect all"}
					</button>
				}
			/>
			<DisconnectSummaryDialog
				open={summaryOpen}
				onOpenChange={setSummaryOpen}
				summary={summary}
			/>
		</SettingsSection>
	);
}

function PasswordCard() {
	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);

	const save = async () => {
		setError(null);
		setSuccess(null);
		if (newPassword.length < 8) {
			setError("The new password must contain at least 8 characters.");
			return;
		}
		if (newPassword !== confirmPassword) {
			setError("The new passwords do not match.");
			return;
		}
		setSaving(true);
		try {
			await usersApi.changePassword({
				currentPassword: currentPassword || null,
				newPassword,
			});
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
			setSuccess("Password updated.");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not update your password."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Panel
			title="Password"
			description="Use at least 8 characters. Google-only accounts can set a password here."
		>
			<div className="grid gap-4 sm:grid-cols-2">
				<label className="sm:col-span-2">
					<span className={labelClass}>Current password</span>
					<input
						type="password"
						autoComplete="current-password"
						value={currentPassword}
						onChange={(event) => {
							setCurrentPassword(event.target.value);
						}}
						placeholder="Leave empty if you do not have one"
						className={inputClass}
					/>
				</label>
				<label>
					<span className={labelClass}>New password</span>
					<input
						type="password"
						autoComplete="new-password"
						value={newPassword}
						onChange={(event) => {
							setNewPassword(event.target.value);
						}}
						className={inputClass}
					/>
				</label>
				<label>
					<span className={labelClass}>Confirm password</span>
					<input
						type="password"
						autoComplete="new-password"
						value={confirmPassword}
						onChange={(event) => {
							setConfirmPassword(event.target.value);
						}}
						className={inputClass}
					/>
				</label>
			</div>
			<div className="mt-5 flex items-center justify-between">
				<Feedback error={error} success={success} />
				<button
					type="button"
					disabled={saving || !newPassword}
					onClick={() => {
						void save();
					}}
					className={`ml-auto ${settingsButtonClass}`}
				>
					{saving ? "Updating…" : "Update password"}
				</button>
			</div>
		</Panel>
	);
}

function TwoFactorCard({ user }: { user: CurrentUser }) {
	const setUser = useUserStore((state) => state.setUser);
	const [status, setStatus] = useState<usersApi.TwoFactorStatus>({
		enabled: user.twoFactorEnabled,
		backupCodesRemaining: 0,
	});
	const [setup, setSetup] = useState<usersApi.TwoFactorSetup | null>(null);
	const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
	const [currentPassword, setCurrentPassword] = useState("");
	const [code, setCode] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		void usersApi
			.getTwoFactorStatus()
			.then(setStatus)
			.catch(() => {
				// The account data still provides a safe enabled/disabled fallback.
			});
	}, []);

	const beginSetup = async () => {
		setBusy(true);
		setError(null);
		try {
			setSetup(await usersApi.beginTwoFactorSetup(currentPassword || null));
			setCode("");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not start two-factor setup."));
		} finally {
			setBusy(false);
		}
	};

	const confirmSetup = async () => {
		if (!setup) return;
		setBusy(true);
		setError(null);
		try {
			const codes = await usersApi.confirmTwoFactorSetup(setup.setupToken, code);
			setBackupCodes(codes);
			setSetup(null);
			setStatus({ enabled: true, backupCodesRemaining: codes.length });
			setUser({ ...user, twoFactorEnabled: true });
			setCurrentPassword("");
			setCode("");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "The authentication code is invalid."));
		} finally {
			setBusy(false);
		}
	};

	const disable = async () => {
		setBusy(true);
		setError(null);
		try {
			await usersApi.disableTwoFactor({
				currentPassword: currentPassword || null,
				code,
			});
			setStatus({ enabled: false, backupCodesRemaining: 0 });
			setUser({ ...user, twoFactorEnabled: false });
			setCurrentPassword("");
			setCode("");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not disable two-factor authentication."));
		} finally {
			setBusy(false);
		}
	};

	const regenerate = async () => {
		setBusy(true);
		setError(null);
		try {
			const codes = await usersApi.regenerateBackupCodes({
				currentPassword: currentPassword || null,
				code,
			});
			setBackupCodes(codes);
			setStatus({ enabled: true, backupCodesRemaining: codes.length });
			setCurrentPassword("");
			setCode("");
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not regenerate backup codes."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Panel
			title="Two-factor authentication"
			description="Require a code from an authenticator app whenever you sign in."
		>

			{backupCodes ? (
				<BackupCodes
					codes={backupCodes}
					onDone={() => {
						setBackupCodes(null);
					}}
				/>
			) : setup ? (
				<div className="grid gap-5 md:grid-cols-[180px_1fr]">
					<div className="flex items-center justify-center rounded-[10px] border border-input bg-white p-3">
						{/* The data URL is generated by the authenticated backend setup flow. */}
						{/* eslint-disable-next-line @next/next/no-img-element */}
						<img
							src={setup.qrCodeDataUrl}
							alt="QR code for your authenticator app"
							className="size-[156px]"
						/>
					</div>
					<div>
						<p className="text-[13px] font-semibold text-foreground">
							Scan this QR code
						</p>
						<p className="mt-1 text-[12px] leading-5 text-subtle dark:text-panel-body">
							Open your authenticator app, add an account, then enter the 6-digit
							code it shows.
						</p>
						<div className="mt-3 rounded-[7px] bg-hover px-3 py-2 dark:bg-white/5">
							<span className="block text-[9.5px] text-meta">
								Manual setup key
							</span>
							<code className="mt-1 block break-all font-mono text-[11.5px] text-foreground">
								{setup.secret}
							</code>
						</div>
						<label className="mt-3 block">
							<span className={labelClass}>Authentication code</span>
							<input
								inputMode="numeric"
								autoComplete="one-time-code"
								value={code}
								onChange={(event) => {
									setCode(event.target.value);
								}}
								maxLength={6}
								placeholder="000000"
								className={inputClass}
							/>
						</label>
						<div className="mt-3 flex gap-2">
							<button
								type="button"
								onClick={() => {
									setSetup(null);
									setCode("");
								}}
								className={settingsButtonClass}
							>
								Cancel
							</button>
							<button
								type="button"
								disabled={busy || code.length !== 6}
								onClick={() => {
									void confirmSetup();
								}}
								className={settingsPrimaryButtonClass}
							>
								Verify and enable
							</button>
						</div>
					</div>
				</div>
			) : status.enabled ? (
				<div>
					<div className="mb-4 flex items-center justify-between rounded-[9px] border border-border bg-hover px-4 py-3 dark:bg-white/[0.06]">
						<div className="flex items-center gap-2.5">
							<span className="size-2 rounded-full bg-emerald-500" />
							<span className="text-[13px] font-semibold text-foreground">
								Two-factor authentication is enabled
							</span>
						</div>
						<span className="text-[10.5px] text-subtle">
							<span className="font-mono">{status.backupCodesRemaining}</span> backup codes
						</span>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<label>
							<span className={labelClass}>Current password</span>
							<input
								type="password"
								value={currentPassword}
								onChange={(event) => {
									setCurrentPassword(event.target.value);
								}}
								placeholder="If your account has one"
								className={inputClass}
							/>
						</label>
						<label>
							<span className={labelClass}>TOTP or backup code</span>
							<input
								value={code}
								onChange={(event) => {
									setCode(event.target.value);
								}}
								autoComplete="one-time-code"
								className={inputClass}
							/>
						</label>
					</div>
					<div className="mt-4 flex flex-wrap gap-2">
						<button
							type="button"
							disabled={busy || !code}
							onClick={() => {
								void regenerate();
							}}
							className={settingsButtonClass}
						>
							Regenerate backup codes
						</button>
						{user.twoFactorEnforced ? (
							<span className="self-center text-[11.5px] font-medium text-meta">
								Required by your workspace
							</span>
						) : (
							<button
								type="button"
								disabled={busy || !code}
								onClick={() => {
									void disable();
								}}
								className={settingsDangerButtonClass}
							>
								Disable 2FA
							</button>
						)}
					</div>
				</div>
			) : (
				<div className="flex flex-col gap-4">
					<div className="rounded-[9px] border border-dashed border-input px-4 py-3 text-[12.5px] leading-5 text-subtle dark:text-panel-body">
						Use any TOTP-compatible app, such as 1Password, Google Authenticator,
						Authy, or Microsoft Authenticator.
					</div>
					<label className="max-w-sm">
						<span className={labelClass}>Current password</span>
						<input
							type="password"
							value={currentPassword}
							onChange={(event) => {
								setCurrentPassword(event.target.value);
							}}
							placeholder="If your account has one"
							className={inputClass}
						/>
					</label>
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							void beginSetup();
						}}
						className={`w-fit ${settingsPrimaryButtonClass}`}
					>
						Set up authenticator app
					</button>
				</div>
			)}
			<Feedback error={error} success={null} />
		</Panel>
	);
}

export type ProfileSection = "information" | "security" | "connected-accounts";

const sectionCopy: Record<
	Exclude<ProfileSection, "information">,
	{ title: string; description: string }
> = {
	security: {
		title: "Security",
		description: "Manage your password and two-factor authentication.",
	},
	"connected-accounts": {
		title: "Connected accounts",
		description: isDesktop
			? "Manage model subscriptions and personal MCP connections."
			: "Manage messaging identities, model subscriptions and personal MCP connections.",
	},
};

export default function ProfileSettings({
	user,
	section,
}: {
	user: CurrentUser;
	section: ProfileSection;
}) {
	return (
		<div>
			{section === "information" ? (
				<>
					<ProfileHeader user={user} />
					<ProfileOverview />
				</>
			) : (
				<SettingsPageHeader
					title={sectionCopy[section].title}
					description={sectionCopy[section].description}
				/>
			)}
			<div className={section === "information" ? "" : "hidden"}>
				<IdentityCard user={user} />
			</div>
			{!isDesktop && (
				<div className={section === "security" ? "" : "hidden"}>
					<PasswordCard />
					<TwoFactorCard user={user} />
				</div>
			)}
			<div className={section === "connected-accounts" ? "" : "hidden"}>
				{!isDesktop && <ConnectedAccountsCard />}
				<ModelSubscriptionsCard />
				<MCPAccountsCard />
			</div>
		</div>
	);
}
