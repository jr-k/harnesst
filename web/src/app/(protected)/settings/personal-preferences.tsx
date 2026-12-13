"use client";

import {
	ExternalLink,
	Github,
	Loader2,
	Monitor,
	Moon,
	RotateCcw,
	Sun,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { navItems } from "@/components/layout/app-navigation";
import { usePreferencesOnboarding } from "@/components/providers/preferences-onboarding-provider";
import { Switch } from "@/components/ui/switch";
import { useAccountNotifications } from "@/hooks/use-account-notifications";
import {
	type Locale,
	localeNames,
	locales,
	writeLocaleCookie,
} from "@/i18n/config";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import { computerSudoApi } from "@/lib/api/resources/computers";
import {
	type SudoApi,
	type SudoStatus,
	desktopSudoApi,
} from "@/lib/api/resources/desktop";
import { isDesktop } from "@/lib/desktop";
import { useComputersStore } from "@/stores/computers-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import { getBackendVersion } from "@/lib/api/resources/system";
import * as usersApi from "@/lib/api/resources/users";
import { useDesktopShell } from "@/hooks/use-desktop-shell";
import {
	type SendShortcut,
	setAgentStepsExpanded,
	setConfirmExternalLinks,
	setResponseSoundEnabled,
	setSendShortcut,
	useAgentStepsExpanded,
	useConfirmExternalLinks,
	useResponseSoundEnabled,
	useSendShortcut,
} from "@/lib/user-preferences";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useUserStore } from "@/stores/user-store";
import { useWebPushStore } from "@/stores/web-push-store";
import type { NewConversationAgent } from "@/types/auth";
import packageJson from "../../../../package.json";
import {
	Kbd,
	SettingsRow,
	SettingsSection,
	SettingsSegmented,
	SettingsSelect,
	settingsButtonClass,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

const GITHUB_URL = "https://github.com/jr-k/harnesst";

function subscribeNever() {
	return () => undefined;
}

/** True on Apple platforms, where shortcuts use ⌘ rather than Ctrl. */
function useIsMac(): boolean {
	return useSyncExternalStore(
		subscribeNever,
		() => /Mac|iPhone|iPad/.test(navigator.userAgent),
		() => true,
	);
}

export function GeneralSettings() {
	const t = useTranslations("settings.general");
	const user = useUserStore((state) => state.user);
	const setUser = useUserStore((state) => state.setUser);
	const setNewConversationAgent = useUserStore(
		(state) => state.setNewConversationAgent,
	);
	const [agentError, setAgentError] = useState<string | null>(null);
	const { openOnboarding } = usePreferencesOnboarding();
	const isMac = useIsMac();
	const sendShortcut = useSendShortcut();
	const agentStepsExpanded = useAgentStepsExpanded();
	const confirmExternalLinks = useConfirmExternalLinks();
	const [resetting, setResetting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const mod = isMac ? "⌘" : "Ctrl+";

	const restartOnboarding = async () => {
		if (user === null || resetting) return;
		setResetting(true);
		setError(null);
		try {
			const version = await usersApi.updatePreferencesOnboarding(0);
			const currentUser = useUserStore.getState().user;
			if (currentUser?.id === user.id) {
				setUser({ ...currentUser, preferencesOnboardingVersion: version });
			}
			openOnboarding();
		} catch (caught) {
			setError(
				getApiErrorMessage(caught, t("onboarding.resetError")),
			);
		} finally {
			setResetting(false);
		}
	};

	return (
		<>
			<LanguageSettings />
			<SettingsSection title={t("conversations.section")}>
				<SettingsRow
					title={t("conversations.agent.title")}
					description={agentError ?? t("conversations.agent.description")}
					descriptionTone={agentError ? "error" : "default"}
					control={
						<SettingsSelect<NewConversationAgent>
							aria-label={t("conversations.agent.title")}
							value={user?.newConversationAgent ?? "default"}
							disabled={user === null}
							onChange={(value) => {
								setAgentError(null);
								setNewConversationAgent(value).catch((caught: unknown) => {
									setAgentError(
										getApiErrorMessage(caught, t("saveChoiceError")),
									);
								});
							}}
							options={[
								{ value: "default", label: t("conversations.agent.default") },
								{ value: "last_used", label: t("conversations.agent.lastUsed") },
							]}
						/>
					}
				/>
				<SettingsRow
					title={t("conversations.sendShortcut.title")}
					description={t("conversations.sendShortcut.description")}
					control={
						<SettingsSelect<SendShortcut>
							aria-label={t("conversations.sendShortcut.title")}
							value={sendShortcut}
							onChange={setSendShortcut}
							options={[
								{ value: "enter", label: t("conversations.sendShortcut.enter") },
								{
									value: "mod-enter",
									label: t("conversations.sendShortcut.modEnter", { mod }),
								},
							]}
						/>
					}
				/>
				<SettingsRow
					title={t("conversations.expandSteps.title")}
					description={t("conversations.expandSteps.description")}
					control={
						<Switch
							checked={agentStepsExpanded}
							onCheckedChange={setAgentStepsExpanded}
							aria-label={t("conversations.expandSteps.title")}
						/>
					}
				/>
				<SettingsRow
					title={t("conversations.externalLinks.title")}
					description={t("conversations.externalLinks.description", { mod })}
					control={
						<Switch
							checked={confirmExternalLinks}
							onCheckedChange={setConfirmExternalLinks}
							aria-label={t("conversations.externalLinks.title")}
						/>
					}
				/>
			</SettingsSection>

			<SettingsSection title={t("onboarding.section")}>
				<SettingsRow
					title={t("onboarding.title")}
					description={error ?? t("onboarding.description")}
					descriptionTone={error ? "error" : "default"}
					control={
						<button
							type="button"
							disabled={resetting || user === null}
							onClick={() => {
								void restartOnboarding();
							}}
							className={settingsButtonClass}
						>
							{resetting ? (
								<Loader2 className="animate-spin" />
							) : (
								<RotateCcw />
							)}
							{resetting ? t("onboarding.opening") : t("onboarding.viewAgain")}
						</button>
					}
				/>
			</SettingsSection>
		</>
	);
}

function LanguageSettings() {
	const t = useTranslations("settings.language");
	const locale = useLocale();
	const user = useUserStore((state) => state.user);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const change = async (language: Locale) => {
		if (language === locale) return;
		setSaving(true);
		setError(null);
		try {
			await usersApi.setLanguage(language);
			writeLocaleCookie(language);
			// Every message, including those already held by stores, is
			// re-read in the new language.
			window.location.reload();
		} catch (caught) {
			setError(getApiErrorMessage(caught, t("error")));
			setSaving(false);
		}
	};

	return (
		<SettingsSection title={t("section")}>
			<SettingsRow
				title={t("title")}
				description={error ?? t("description")}
				descriptionTone={error ? "error" : "default"}
				control={
					<SettingsSelect<Locale>
						aria-label={t("title")}
						value={locale}
						disabled={user === null || saving}
						onChange={(value) => {
							void change(value);
						}}
						options={locales.map((value) => ({
							value,
							label: localeNames[value],
						}))}
					/>
				}
			/>
		</SettingsSection>
	);
}

type ThemeChoice = "light" | "system" | "dark";

export function AppearanceSettings({
	onOpenBranding,
}: {
	/** Shown to admins: opens the workspace branding settings. */
	onOpenBranding?: () => void;
}) {
	const t = useTranslations("settings.appearance");
	const { theme, setTheme } = useTheme();
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const value: ThemeChoice =
		theme === "light" || theme === "dark" ? theme : "system";

	return (
		<>
			<SettingsSection title={t("colors")}>
				<SettingsRow
					title={t("theme.title")}
					description={t("theme.description")}
					control={
						<SettingsSegmented<ThemeChoice>
							aria-label={t("theme.title")}
							value={value}
							onChange={setTheme}
							options={[
								{ value: "light", label: t("theme.light"), icon: <Sun /> },
								{ value: "system", label: t("theme.system"), icon: <Monitor /> },
								{ value: "dark", label: t("theme.dark"), icon: <Moon /> },
							]}
						/>
					}
				/>
			</SettingsSection>
			{onOpenBranding && (
				<SettingsSection title={t("workspace")}>
					<SettingsRow
						title={t("branding.title")}
						description={t("branding.description", { appName })}
						control={
							<button
								type="button"
								onClick={onOpenBranding}
								className={settingsButtonClass}
							>
								{t("branding.edit")}
							</button>
						}
					/>
				</SettingsSection>
			)}
		</>
	);
}

export function NotificationSettings() {
	const t = useTranslations("settings.notifications");
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const responseSoundEnabled = useResponseSoundEnabled();
	const webPushState = useWebPushStore((state) => state.state);
	const webPushError = useWebPushStore((state) => state.error);
	const enableWebPush = useWebPushStore((state) => state.enable);
	const disableWebPush = useWebPushStore((state) => state.disable);
	const accountNotifications = useAccountNotifications();
	const desktopShell = useDesktopShell();
	const webPushDescription = {
		loading: t("webPush.loading"),
		unsupported: t("webPush.unsupported"),
		"not-configured": t("webPush.notConfigured"),
		denied: t("webPush.denied"),
		disabled: t("webPush.disabled"),
		enabled: t("webPush.enabled"),
		error: webPushError ?? t("webPush.error"),
	}[webPushState];
	const webPushCanToggle = !["loading", "unsupported", "not-configured"].includes(
		webPushState,
	);

	return (
		<>
			<SettingsSection
				title={t("about.title")}
				description={
					desktopShell
						? t("about.descriptionDesktop", { appName })
						: t("about.descriptionWeb", { appName })
				}
			>
					<SettingsRow
						title={t("newConversations.title")}
						description={t("newConversations.description")}
						control={
							<Switch
								checked={accountNotifications.enabled}
								disabled={accountNotifications.saving}
								onCheckedChange={(checked) => {
									void accountNotifications.setEnabled(checked);
								}}
								aria-label={t("newConversations.title")}
							/>
						}
					/>
			</SettingsSection>
			{/* Electron has no push service: the app shows them itself. */}
			{desktopShell ? (
				<SettingsSection title={t("thisApp")}>
					<SettingsRow
						title={t("system")}
						description={t("desktopDescription", { appName })}
					/>
				</SettingsSection>
			) : (
				<SettingsSection title={t("thisBrowser")}>
					<SettingsRow
						title={t("system")}
						description={webPushDescription}
						descriptionTone={
							webPushState === "error" || webPushState === "denied"
								? "error"
								: "default"
						}
						control={
							<Switch
								checked={webPushState === "enabled"}
								disabled={!webPushCanToggle}
								onCheckedChange={(checked) => {
									if (checked) {
										void enableWebPush();
									} else {
										void disableWebPush();
									}
								}}
								aria-label={t("system")}
							/>
						}
					/>
				</SettingsSection>
			)}
			<SettingsSection title={t("sounds.section")}>
				<SettingsRow
					title={t("sounds.title")}
					description={t("sounds.description")}
					control={
						<Switch
							checked={responseSoundEnabled}
							onCheckedChange={setResponseSoundEnabled}
							aria-label={t("sounds.title")}
						/>
					}
				/>
			</SettingsSection>
		</>
	);
}

export function ComputerSettings() {
	const t = useTranslations("settings.computer");
	const user = useUserStore((state) => state.user);
	const setAutoApprove = useUserStore(
		(state) => state.setAutoApproveComputerTools,
	);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const toggle = async (checked: boolean) => {
		setSaving(true);
		setError(null);
		try {
			await setAutoApprove(checked);
		} catch (caught) {
			setError(getApiErrorMessage(caught, t("saveChoiceError")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			{!isDesktop && <ConnectedComputers />}
			<SettingsSection title={t("approvals.section")}>
				<SettingsRow
					title={t("approvals.title")}
					description={
						error ??
						(isDesktop
							? t("approvals.descriptionDesktop")
							: t("approvals.descriptionWeb"))
					}
					descriptionTone={error ? "error" : "default"}
					control={
						<Switch
							checked={user?.autoApproveComputerTools ?? false}
							disabled={user === null || saving}
							onCheckedChange={(checked) => {
								void toggle(checked);
							}}
							aria-label={t("approvals.title")}
						/>
					}
				/>
			</SettingsSection>
			{isDesktop && <SudoPasswordSettings api={desktopSudoApi} />}
		</>
	);
}

const PLATFORM_LABELS: Record<string, string> = {
	darwin: "macOS",
	win32: "Windows",
	linux: "Linux",
};

function ConnectedComputers() {
	const t = useTranslations("settings.computer.computers");
	const tc = useTranslations("common");
	const locale = useLocale();
	const computers = useComputersStore((state) => state.computers);
	const initialized = useComputersStore((state) => state.isInitialized);
	const refreshComputers = useComputersStore((state) => state.refreshComputers);
	const removeComputer = useComputersStore((state) => state.removeComputer);
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);
	const [removing, setRemoving] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		refreshComputers().catch((caught: unknown) => {
			setError(
				getApiErrorMessage(
					caught,
					getTranslator("settings.computer.computers")("loadError"),
				),
			);
		});
	}, [refreshComputers]);

	const remove = async (computerId: string) => {
		setRemoving(computerId);
		setError(null);
		try {
			await removeComputer(computerId);
		} catch (caught) {
			setError(getApiErrorMessage(caught, t("removeError")));
		} finally {
			setRemoving(null);
		}
	};

	const turnedOff = workspace?.computersEnabled === false;

	return (
		<>
			<SettingsSection
				title={t("section")}
				description={turnedOff ? t("turnedOff") : t("description")}
			>
				{!initialized ? (
					<SettingsRow
						title={t("loading")}
						control={<Loader2 className="size-4 animate-spin text-meta" />}
					/>
				) : computers.length === 0 ? (
					<SettingsRow
						title={t("emptyTitle")}
						description={t("emptyDescription")}
						control={
							<a
								href={`${GITHUB_URL}/releases/latest`}
								target="_blank"
								rel="noreferrer"
								className={settingsButtonClass}
							>
								{t("getApp")}
							</a>
						}
					/>
				) : (
					computers.map((computer) => {
						const platform = PLATFORM_LABELS[computer.platform] ?? computer.platform;
						const presence = computer.online
							? t("online")
							: computer.lastSeenAt
								? t("lastSeen", {
										date: new Date(computer.lastSeenAt).toLocaleString(locale, {
											dateStyle: "medium",
											timeStyle: "short",
										}),
									})
								: t("offline");
						return (
							<SettingsRow
								key={computer.id}
								title={computer.name}
								description={`${platform} / ${presence}`}
								control={
									<button
										type="button"
										className={settingsDangerButtonClass}
										disabled={removing !== null}
										onClick={() => {
											void remove(computer.id);
										}}
									>
										{removing === computer.id && <Loader2 className="animate-spin" />}
										{tc("remove")}
									</button>
								}
							/>
						);
					})
				)}
				{error && <p className="px-4 py-3 text-[12.5px] text-destructive">{error}</p>}
			</SettingsSection>
			{computers
				.filter((computer) => computer.online && computer.sudo?.supported)
				.map((computer) => (
					<SudoPasswordSettings
						key={computer.id}
						api={computerSudoApi(computer.id)}
						title={t("sudoTitle", { name: computer.name })}
						computerLabel={computer.name}
						initialStatus={computer.sudo}
					/>
				))}
		</>
	);
}

function SudoPasswordSettings({
	api,
	title,
	computerLabel,
	initialStatus = null,
}: {
	api: SudoApi;
	title?: string;
	/** Name of the computer the password is kept on; this computer when omitted. */
	computerLabel?: string;
	initialStatus?: SudoStatus | null;
}) {
	const t = useTranslations("settings.computer.sudo");
	const tc = useTranslations("common");
	const [status, setStatus] = useState<SudoStatus | null>(initialStatus);
	const [editing, setEditing] = useState(false);
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [autoApproveError, setAutoApproveError] = useState<string | null>(
		null,
	);

	useEffect(() => {
		if (initialStatus) return;
		api
			.getStatus()
			.then(setStatus)
			.catch((caught: unknown) => {
				setError(
					getApiErrorMessage(
						caught,
						getTranslator("settings.computer.sudo")("loadError"),
					),
				);
			});
	}, [api, initialStatus]);

	const toggleAutoApprove = async (checked: boolean) => {
		setBusy(true);
		setAutoApproveError(null);
		try {
			setStatus(await api.setAutoApprove(checked));
		} catch (caught) {
			setAutoApproveError(
				getApiErrorMessage(caught, t("saveChoiceError")),
			);
		} finally {
			setBusy(false);
		}
	};

	const run = async (action: () => Promise<SudoStatus>) => {
		setBusy(true);
		setError(null);
		try {
			setStatus(await action());
			setEditing(false);
			setPassword("");
		} catch (caught) {
			setError(getApiErrorMessage(caught, t("saveError")));
		} finally {
			setBusy(false);
		}
	};

	const unsupported = status !== null && !status.supported;
	const description = unsupported
		? t("unsupported")
		: status?.saved
			? computerLabel
				? t("savedOn", { computer: computerLabel })
				: t("savedHere")
			: computerLabel
				? t("notSavedOn", { computer: computerLabel })
				: t("notSavedHere");

	return (
		<SettingsSection title={title ?? t("title")}>
			<SettingsRow
				title={t("password")}
				htmlFor={editing ? "sudo-password" : undefined}
				description={error ?? description}
				descriptionTone={error ? "error" : "default"}
				control={
					status === null || unsupported ? null : editing ? (
						<button
							type="button"
							className={settingsButtonClass}
							disabled={busy}
							onClick={() => {
								setEditing(false);
								setPassword("");
								setError(null);
							}}
						>
							{tc("cancel")}
						</button>
					) : status.saved ? (
						<>
							<button
								type="button"
								className={settingsButtonClass}
								onClick={() => {
									setEditing(true);
								}}
							>
								{tc("change")}
							</button>
							<button
								type="button"
								className={settingsDangerButtonClass}
								disabled={busy}
								onClick={() => {
									void run(() => api.forgetPassword());
								}}
							>
								{tc("remove")}
							</button>
						</>
					) : (
						<button
							type="button"
							className={settingsButtonClass}
							onClick={() => {
								setEditing(true);
							}}
						>
							{t("addPassword")}
						</button>
					)
				}
			>
				{editing && (
					<form
						className="mt-3 flex flex-col gap-2 sm:flex-row"
						onSubmit={(event) => {
							event.preventDefault();
							void run(() => api.savePassword(password));
						}}
					>
						<input
							id="sudo-password"
							type="password"
							autoComplete="current-password"
							autoFocus
							value={password}
							disabled={busy}
							onChange={(event) => {
								setPassword(event.target.value);
							}}
							placeholder={t("placeholder")}
							className={`sm:max-w-[320px] ${settingsInputClass}`}
						/>
						<button
							type="submit"
							className={settingsPrimaryButtonClass}
							disabled={busy || password.length === 0}
						>
							{busy && <Loader2 className="animate-spin" />}
							{busy ? t("checking") : tc("save")}
						</button>
					</form>
				)}
			</SettingsRow>
			{status !== null && !unsupported && (
				<SettingsRow
					title={t("autoApprove.title")}
					description={
						autoApproveError ??
						(status.saved
							? t("autoApprove.descriptionSaved")
							: t("autoApprove.descriptionNotSaved"))
					}
					descriptionTone={autoApproveError ? "error" : "default"}
					control={
						<Switch
							checked={status.autoApprove && status.saved}
							disabled={busy || !status.saved}
							onCheckedChange={(checked) => {
								void toggleAutoApprove(checked);
							}}
							aria-label={t("autoApprove.title")}
						/>
					}
				/>
			)}
		</SettingsSection>
	);
}

function Keys({ keys }: { keys: string[] }) {
	return (
		<span className="flex items-center gap-1">
			{keys.map((key) => (
				<Kbd key={key}>{key}</Kbd>
			))}
		</span>
	);
}

export function KeyboardSettings() {
	const isMac = useIsMac();
	const sendShortcut = useSendShortcut();
	const mod = isMac ? "⌘" : "Ctrl";
	const tNav = useTranslations("layout.nav");
	const t = useTranslations("settings.keyboard");
	const destinations = [
		tNav("conversations"),
		...navItems.map((item) => tNav(item.titleKey)),
	];

	return (
		<>
			<SettingsSection
				title={t("goTo.title")}
				description={t("goTo.description", { mod })}
			>
				{destinations.slice(0, 9).map((title, index) => (
					<SettingsRow
						key={title}
						title={title}
						control={<Keys keys={[mod, String(index + 1)]} />}
					/>
				))}
			</SettingsSection>
			<SettingsSection title={t("window.section")}>
				<SettingsRow
					title={t("window.toggleSidebar")}
					control={<Keys keys={[mod, "B"]} />}
				/>
			</SettingsSection>
			<SettingsSection title={t("composer.section")}>
				<SettingsRow
					title={t("composer.send")}
					description={t("composer.sendDescription")}
					control={
						<Keys keys={sendShortcut === "mod-enter" ? [mod, "Enter"] : ["Enter"]} />
					}
				/>
				<SettingsRow
					title={t("composer.newLine")}
					control={<Keys keys={["Shift", "Enter"]} />}
				/>
			</SettingsSection>
			<SettingsSection title={t("lists.section")}>
				<SettingsRow
					title={t("lists.search")}
					control={<Keys keys={[mod, "K"]} />}
				/>
				<SettingsRow
					title={t("lists.saveFile")}
					control={<Keys keys={[mod, "S"]} />}
				/>
			</SettingsSection>
		</>
	);
}

export function AboutSettings() {
	const t = useTranslations("settings.about");
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const [backendVersion, setBackendVersion] = useState<string | null>();

	useEffect(() => {
		const controller = new AbortController();
		getBackendVersion(controller.signal)
			.then((version) => {
				setBackendVersion(version);
			})
			.catch(() => {
				if (!controller.signal.aborted) setBackendVersion(null);
			});
		return () => {
			controller.abort();
		};
	}, []);

	return (
		<>
			<SettingsSection title={t("versions", { appName })}>
				<SettingsRow
					title={t("webApp.title")}
					description={t("webApp.description")}
					control={
						<span className="font-mono text-[12px] text-subtle dark:text-panel-body">
							v{packageJson.version}
						</span>
					}
				/>
				<SettingsRow
					title={t("server.title")}
					description={t("server.description")}
					control={
						<span className="font-mono text-[12px] text-subtle dark:text-panel-body">
							{backendVersion === undefined
								? "…"
								: backendVersion === null
									? t("server.unavailable")
									: `v${backendVersion}`}
						</span>
					}
				/>
			</SettingsSection>
			<SettingsSection title={t("openSource.section")}>
				<SettingsRow
					title={t("openSource.sourceCode")}
					description={t("openSource.description")}
					control={
						<a
							href={GITHUB_URL}
							target="_blank"
							rel="noreferrer"
							className={settingsButtonClass}
						>
							<Github />
							GitHub
							<ExternalLink className="text-meta" />
						</a>
					}
				/>
				<SettingsRow
					title={t("openSource.license")}
					control={
						<span className="text-[12.5px] text-subtle dark:text-panel-body">
							AGPL-3.0-or-later
						</span>
					}
				/>
			</SettingsSection>
		</>
	);
}
