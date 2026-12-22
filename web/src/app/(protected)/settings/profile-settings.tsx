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
import { useTranslations } from "next-intl";
import { DisconnectSummaryDialog } from "@/app/(protected)/mcp-servers/components/disconnect-summary-dialog";
import { CopyLinkButton } from "@/app/(protected)/settings/copy-link-button";
import { ModelSubscriptions } from "@/app/(protected)/settings/model-subscriptions";
import { useModelAccess } from "@/hooks/use-model-access";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { SlackLogo } from "@/components/slack-logo";
import { TelegramLogo } from "@/components/telegram-logo";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import { ImageUpload } from "@/components/ui/image-upload";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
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
	SettingsSelect,
	settingsButtonClass,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsLabelClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";
import type { MCPConnectionDisconnectSummary } from "@/types/mcp-servers";
import type { ModelCredentialSource } from "@/types/models";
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
	const t = useTranslations("settings.profile.backupCodes");
	const tc = useTranslations("common");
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
			t("fileTitle", { appName }),
			t("fileNote"),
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
						{t("title")}
					</p>
					<p className="mt-1 text-[12px] leading-5 text-subtle dark:text-panel-body">
						{t("description")}
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<button
						type="button"
						onClick={downloadCodes}
						className={settingsButtonClass}
					>
						<Download className="size-3.5" />
						{tc("download")}
					</button>
					<button
						type="button"
						onClick={() => {
							void copyCodes();
						}}
						className={settingsButtonClass}
					>
						{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
						{copied ? tc("copied") : t("copyAll")}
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
				{t("done")}
			</button>
		</div>
	);
}

function IdentityCard({ user }: { user: CurrentUser }) {
	const t = useTranslations("settings.profile.identity");
	const tc = useTranslations("common");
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
			setSuccess(t("updated"));
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, t("updateError")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Panel
			id="personal-details"
			title={t("title")}
			description={t("description")}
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
				label={t("photo")}
				previewShape="circle"
				removable={Boolean(user.imageRevision)}
				disabled={saving}
				className="mb-5"
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<label>
					<span className={labelClass}>{t("firstName")}</span>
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
					<span className={labelClass}>{t("lastName")}</span>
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
				<span className={labelClass}>{t("email")}</span>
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
					{saving ? tc("saving") : t("save")}
				</button>
			</div>
		</Panel>
	);
}

function ProfileHeader({ user }: { user: CurrentUser }) {
	const t = useTranslations("settings.profile.header");
	const editProfile = () => {
		document
			.getElementById("personal-details")
			?.scrollIntoView({ behavior: "smooth", block: "start" });
		document.getElementById("profile-first-name")?.focus({ preventScroll: true });
	};
	const roleLabel = {
		admin: t("roles.admin"),
		editor: t("roles.editor"),
		member: t("roles.member"),
	}[user.role];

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
					{user.name || user.email || t("fallbackName")}
				</h1>
				<p className="mt-0.5 truncate text-[13px] text-subtle dark:text-panel-body">
					{[user.email, isDesktop ? null : roleLabel].filter(Boolean).join(" / ")}
				</p>
			</div>
			<button type="button" onClick={editProfile} className={settingsButtonClass}>
				<Pencil />
				{t("edit")}
			</button>
		</div>
	);
}

function ConnectedAccountsCard() {
	const t = useTranslations("settings.profile.messaging");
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
				getApiErrorMessage(
					failed.reason,
					getTranslator("settings.profile.messaging")("errors.load"),
				),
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
				getApiErrorMessage(caught, t("errors.code", { provider: "Slack" })),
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
			setError(getApiErrorMessage(caught, t("errors.unlink", { provider: "Slack" })));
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
				getApiErrorMessage(caught, t("errors.code", { provider: "Telegram" })),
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
			setError(getApiErrorMessage(caught, t("errors.unlink", { provider: "Telegram" })));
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
				getApiErrorMessage(caught, t("errors.code", { provider: "WhatsApp" })),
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
			setError(getApiErrorMessage(caught, t("errors.unlink", { provider: "WhatsApp" })));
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
		: (telegramIdentity?.displayName ?? t("telegramUser"));
	const whatsAppLinkedName =
		whatsAppIdentity?.displayName ??
		whatsAppIdentity?.phoneNumber ??
		t("whatsAppUser");

	const linkButton = (channel: Channel, label: string, onClick: () => void) => (
		<button
			type="button"
			disabled={busy !== null}
			onClick={onClick}
			className={settingsButtonClass}
		>
			{busy === channel ? t("generating") : label}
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
			{t("unlink")}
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
			{checking === channel ? t("checking") : t("check")}
		</button>
	);
	const codeClass =
		"rounded-[4px] border border-border bg-background px-1 py-px font-mono text-[11.5px] text-foreground dark:border-white/10";
	const instructionsClass =
		"mt-3 rounded-[9px] bg-hover/70 p-3 sm:ml-11 dark:bg-white/[0.04]";

	return (
		<SettingsSection
			title={t("title")}
			description={t("description")}
		>
			<SettingsRow
				icon={
					<SlackLogo className="size-8 shadow-none dark:bg-white/[0.04]" />
				}
				title="Slack"
				description={
					slackIdentity?.linked
						? t("slackLinked", { count: slackIdentity.workspaceCount })
						: t("notLinked")
				}
				control={
					slackIdentity?.linked
						? unlinkButton(() => {
								void unlinkSlack();
							})
						: linkButton("slack", t("link", { provider: "Slack" }), () => {
								void generateSlackCode();
							})
				}
			>
				{slackLink && !slackIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							{t.rich("slackInstructions", {
								code: (chunks) => <code className={codeClass}>{chunks}</code>,
								command: `link ${slackLink.code}`,
							})}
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
				description={
					telegramIdentity?.linked
						? t("linkedAs", { name: linkedName })
						: t("notLinked")
				}
				control={
					telegramIdentity?.linked
						? unlinkButton(() => {
								void unlinkTelegram();
							})
						: linkButton("telegram", t("link", { provider: "Telegram" }), () => {
								void generateTelegramCode();
							})
				}
			>
				{telegramLink && !telegramIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							{t.rich("telegramInstructions", {
								code: (chunks) => <code className={codeClass}>{chunks}</code>,
								command: `/link ${telegramLink.code}`,
							})}
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							{telegramLink.deepLinkUrl && (
								<a
									href={telegramLink.deepLinkUrl}
									target="_blank"
									rel="noreferrer"
									className={settingsPrimaryButtonClass}
								>
									{t("open", { provider: "Telegram" })}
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
					whatsAppIdentity?.linked
						? t("linkedAs", { name: whatsAppLinkedName })
						: t("notLinked")
				}
				control={
					whatsAppIdentity?.linked
						? unlinkButton(() => {
								void unlinkWhatsApp();
							})
						: linkButton("whatsapp", t("link", { provider: "WhatsApp" }), () => {
								void generateWhatsAppCode();
							})
				}
			>
				{whatsAppLink && !whatsAppIdentity?.linked && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							{t.rich("whatsAppInstructions", {
								code: (chunks) => <code className={codeClass}>{chunks}</code>,
								command: `/link ${whatsAppLink.code}`,
							})}
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							{whatsAppLink.deepLinkUrl && (
								<a
									href={whatsAppLink.deepLinkUrl}
									target="_blank"
									rel="noreferrer"
									className={settingsPrimaryButtonClass}
								>
									{t("open", { provider: "WhatsApp" })}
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
	const t = useTranslations("settings.profile.subscriptions");
	const {
		canUseApiKeys,
		canUseSubscriptions,
		apiKeysLockedByAdmin,
		subscriptionsLockedByAdmin,
	} = useModelAccess();
	const user = useUserStore((state) => state.user);
	const setFallback = useUserStore((state) => state.setModelCredentialFallback);
	const setSideChannelSource = useUserStore(
		(state) => state.setSideChannelCredentialSource,
	);
	const [sideChannelError, setSideChannelError] = useState<string | null>(
		null,
	);
	const setWebSource = useUserStore((state) => state.setWebCredentialSource);
	const [webError, setWebError] = useState<string | null>(null);
	const description = subscriptionsLockedByAdmin
		? t("lockedByAdmin")
		: canUseSubscriptions
			? apiKeysLockedByAdmin
				? t("apiKeysLockedByAdmin")
				: t("description")
			: t("turnedOff");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const toggleFallback = async (checked: boolean) => {
		setSaving(true);
		setError(null);
		try {
			await setFallback(checked);
		} catch (caught) {
			setError(getApiErrorMessage(caught, t("fallback.error")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection
			title={t("title")}
			description={description}
			bare
		>
			<ModelSubscriptions />
			{canUseApiKeys && canUseSubscriptions && (
				<SettingsGroup className="mt-3">
					<SettingsRow
						title={t("fallback.title")}
						description={error ?? t("fallback.description")}
						descriptionTone={error ? "error" : "default"}
						control={
							<Switch
								checked={user?.modelCredentialFallback ?? false}
								disabled={user === null || saving}
								onCheckedChange={(checked) => {
									void toggleFallback(checked);
								}}
								aria-label={t("fallback.title")}
							/>
						}
					/>
					<SettingsRow
						title={t("web.title")}
						description={webError ?? t("web.description")}
						descriptionTone={webError ? "error" : "default"}
						control={
							<SettingsSelect<ModelCredentialSource>
								aria-label={t("web.title")}
								value={user?.webCredentialSource ?? "account"}
								disabled={user === null}
								onChange={(value) => {
									setWebError(null);
									setWebSource(value === "account" ? null : value).catch(
										(caught: unknown) => {
											setWebError(getApiErrorMessage(caught, t("web.error")));
										},
									);
								}}
								options={[
									{ value: "account", label: t("sideChannels.account") },
									{ value: "api_key", label: t("sideChannels.apiKey") },
								]}
							/>
						}
					/>
					{!isDesktop && (
						<SettingsRow
							title={t("sideChannels.title")}
							description={sideChannelError ?? t("sideChannels.description")}
							descriptionTone={sideChannelError ? "error" : "default"}
							control={
								<SettingsSelect<ModelCredentialSource>
									aria-label={t("sideChannels.title")}
									value={user?.sideChannelCredentialSource ?? "account"}
									disabled={user === null}
									onChange={(value) => {
										setSideChannelError(null);
										setSideChannelSource(
											value === "account" ? null : value,
										).catch((caught: unknown) => {
											setSideChannelError(
												getApiErrorMessage(caught, t("sideChannels.error")),
											);
										});
									}}
									options={[
										{ value: "account", label: t("sideChannels.account") },
										{ value: "api_key", label: t("sideChannels.apiKey") },
									]}
								/>
							}
						/>
					)}
				</SettingsGroup>
			)}
		</SettingsSection>
	);
}

function MCPAccountsCard() {
	const t = useTranslations("settings.profile.mcp");
	const confirmDialog = useConfirmDialog();
	const [isDisconnecting, setIsDisconnecting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [summary, setSummary] =
		useState<MCPConnectionDisconnectSummary | null>(null);
	const [summaryOpen, setSummaryOpen] = useState(false);

	const disconnectAll = async () => {
		if (
			!(await confirmDialog({
				title: t("confirm.title"),
				description: t("confirm.description"),
				confirmLabel: t("confirm.confirm"),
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
				getApiErrorMessage(caught, t("error")),
			);
		} finally {
			setIsDisconnecting(false);
		}
	};

	return (
		<SettingsSection
			title={t("title")}
			description={t("description")}
		>
			<SettingsRow
				title={t("rowTitle")}
				description={error ?? t("rowDescription")}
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
						{isDisconnecting ? t("disconnecting") : t("disconnectAll")}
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
	const t = useTranslations("settings.profile.password");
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
			setError(t("errors.tooShort"));
			return;
		}
		if (newPassword !== confirmPassword) {
			setError(t("errors.mismatch"));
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
			setSuccess(t("updated"));
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, t("errors.update")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Panel
			title={t("title")}
			description={t("description")}
		>
			<div className="grid gap-4 sm:grid-cols-2">
				<label className="sm:col-span-2">
					<span className={labelClass}>{t("current")}</span>
					<input
						type="password"
						autoComplete="current-password"
						value={currentPassword}
						onChange={(event) => {
							setCurrentPassword(event.target.value);
						}}
						placeholder={t("currentPlaceholder")}
						className={inputClass}
					/>
				</label>
				<label>
					<span className={labelClass}>{t("new")}</span>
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
					<span className={labelClass}>{t("confirm")}</span>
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
					{saving ? t("updating") : t("update")}
				</button>
			</div>
		</Panel>
	);
}

function TwoFactorCard({ user }: { user: CurrentUser }) {
	const t = useTranslations("settings.profile.twoFactor");
	const tPassword = useTranslations("settings.profile.password");
	const tc = useTranslations("common");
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
			setError(getApiErrorMessage(caught, t("errors.start")));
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
			setError(getApiErrorMessage(caught, t("errors.invalidCode")));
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
			setError(getApiErrorMessage(caught, t("errors.disable")));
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
			setError(getApiErrorMessage(caught, t("errors.regenerate")));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Panel
			title={t("title")}
			description={t("description")}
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
							alt={t("qrAlt")}
							className="size-[156px]"
						/>
					</div>
					<div>
						<p className="text-[13px] font-semibold text-foreground">
							{t("scanTitle")}
						</p>
						<p className="mt-1 text-[12px] leading-5 text-subtle dark:text-panel-body">
							{t("scanDescription")}
						</p>
						<div className="mt-3 rounded-[7px] bg-hover px-3 py-2 dark:bg-white/5">
							<span className="block text-[9.5px] text-meta">
								{t("manualKey")}
							</span>
							<code className="mt-1 block break-all font-mono text-[11.5px] text-foreground">
								{setup.secret}
							</code>
						</div>
						<label className="mt-3 block">
							<span className={labelClass}>{t("code")}</span>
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
								{tc("cancel")}
							</button>
							<button
								type="button"
								disabled={busy || code.length !== 6}
								onClick={() => {
									void confirmSetup();
								}}
								className={settingsPrimaryButtonClass}
							>
								{t("verify")}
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
								{t("enabled")}
							</span>
						</div>
						<span className="text-[10.5px] text-subtle">
							{t.rich("backupCodesRemaining", {
								count: status.backupCodesRemaining,
								number: (chunks) => <span className="font-mono">{chunks}</span>,
							})}
						</span>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<label>
							<span className={labelClass}>{tPassword("current")}</span>
							<input
								type="password"
								value={currentPassword}
								onChange={(event) => {
									setCurrentPassword(event.target.value);
								}}
								placeholder={t("passwordPlaceholder")}
								className={inputClass}
							/>
						</label>
						<label>
							<span className={labelClass}>{t("totpOrBackup")}</span>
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
							{t("regenerate")}
						</button>
						{user.twoFactorEnforced ? (
							<span className="self-center text-[11.5px] font-medium text-meta">
								{t("required")}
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
								{t("disable")}
							</button>
						)}
					</div>
				</div>
			) : (
				<div className="flex flex-col gap-4">
					<div className="rounded-[9px] border border-dashed border-input px-4 py-3 text-[12.5px] leading-5 text-subtle dark:text-panel-body">
						{t("apps")}
					</div>
					<label className="max-w-sm">
						<span className={labelClass}>{tPassword("current")}</span>
						<input
							type="password"
							value={currentPassword}
							onChange={(event) => {
								setCurrentPassword(event.target.value);
							}}
							placeholder={t("passwordPlaceholder")}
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
						{t("setup")}
					</button>
				</div>
			)}
			<Feedback error={error} success={null} />
		</Panel>
	);
}

export type ProfileSection = "information" | "security" | "connected-accounts";

const sectionCopy = {
	security: { titleKey: "security", descriptionKey: "security" },
	"connected-accounts": {
		titleKey: "connectedAccounts",
		descriptionKey: isDesktop ? "connectedAccountsDesktop" : "connectedAccounts",
	},
} as const;

export default function ProfileSettings({
	user,
	section,
}: {
	user: CurrentUser;
	section: ProfileSection;
}) {
	const t = useTranslations("settings.profile.sections");
	const tTabs = useTranslations("settings.tabs");
	return (
		<div>
			{section === "information" ? (
				<>
					<ProfileHeader user={user} />
					<ProfileOverview />
				</>
			) : (
				<SettingsPageHeader
					title={tTabs(`labels.${sectionCopy[section].titleKey}`)}
					description={t(sectionCopy[section].descriptionKey)}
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
