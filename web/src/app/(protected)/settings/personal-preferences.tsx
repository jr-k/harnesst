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
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { navItems } from "@/components/layout/app-navigation";
import { usePreferencesOnboarding } from "@/components/providers/preferences-onboarding-provider";
import { Switch } from "@/components/ui/switch";
import { useAccountNotifications } from "@/hooks/use-account-notifications";
import { getApiErrorMessage } from "@/lib/api/errors";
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
				getApiErrorMessage(caught, "Could not reset the preferences onboarding."),
			);
		} finally {
			setResetting(false);
		}
	};

	return (
		<>
			<SettingsSection title="Conversations">
				<SettingsRow
					title="Agent for new conversations"
					description={
						agentError ??
						"The agent a new conversation opens with. Without a previous conversation, the default agent is used."
					}
					descriptionTone={agentError ? "error" : "default"}
					control={
						<SettingsSelect<NewConversationAgent>
							aria-label="Agent for new conversations"
							value={user?.newConversationAgent ?? "default"}
							disabled={user === null}
							onChange={(value) => {
								setAgentError(null);
								setNewConversationAgent(value).catch((caught: unknown) => {
									setAgentError(
										getApiErrorMessage(caught, "Could not save this choice."),
									);
								});
							}}
							options={[
								{ value: "default", label: "Default agent" },
								{ value: "last_used", label: "Last used agent" },
							]}
						/>
					}
				/>
				<SettingsRow
					title="Send shortcut"
					description="Choose the keys that send a message in this browser. Shift+Enter always adds a new line."
					control={
						<SettingsSelect<SendShortcut>
							aria-label="Send shortcut"
							value={sendShortcut}
							onChange={setSendShortcut}
							options={[
								{ value: "enter", label: "Enter to send" },
								{ value: "mod-enter", label: `${mod}Enter to send` },
							]}
						/>
					}
				/>
				<SettingsRow
					title="Expand agent steps"
					description="Open the reasoning and tool steps of every answer by default in this browser. Steps stay visible while the agent works."
					control={
						<Switch
							checked={agentStepsExpanded}
							onCheckedChange={setAgentStepsExpanded}
							aria-label="Expand agent steps"
						/>
					}
				/>
				<SettingsRow
					title="Confirm before opening external links"
					description={`Regular clicks on links in answers show a safety confirmation. ${mod}click opens them directly in a new tab.`}
					control={
						<Switch
							checked={confirmExternalLinks}
							onCheckedChange={setConfirmExternalLinks}
							aria-label="Confirm before opening external links"
						/>
					}
				/>
			</SettingsSection>

			<SettingsSection title="Onboarding">
				<SettingsRow
					title="Preferences tour"
					description={
						error ??
						"Walk through the preference choices again. Your current choices stay unchanged."
					}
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
							{resetting ? "Opening…" : "View again"}
						</button>
					}
				/>
			</SettingsSection>
		</>
	);
}

type ThemeChoice = "light" | "system" | "dark";

export function AppearanceSettings({
	onOpenBranding,
}: {
	/** Shown to admins: opens the workspace branding settings. */
	onOpenBranding?: () => void;
}) {
	const { theme, setTheme } = useTheme();
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const value: ThemeChoice =
		theme === "light" || theme === "dark" ? theme : "system";

	return (
		<>
			<SettingsSection title="Colors">
				<SettingsRow
					title="Theme"
					description="Light or dark colors. System follows the setting of your device."
					control={
						<SettingsSegmented<ThemeChoice>
							aria-label="Theme"
							value={value}
							onChange={setTheme}
							options={[
								{ value: "light", label: "Light", icon: <Sun /> },
								{ value: "system", label: "System", icon: <Monitor /> },
								{ value: "dark", label: "Dark", icon: <Moon /> },
							]}
						/>
					}
				/>
			</SettingsSection>
			{onOpenBranding && (
				<SettingsSection title="Workspace">
					<SettingsRow
						title="Branding"
						description={`The name and logo every member sees, currently ${appName}.`}
						control={
							<button
								type="button"
								onClick={onOpenBranding}
								className={settingsButtonClass}
							>
								Edit branding
							</button>
						}
					/>
				</SettingsSection>
			)}
		</>
	);
}

export function NotificationSettings() {
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const responseSoundEnabled = useResponseSoundEnabled();
	const webPushState = useWebPushStore((state) => state.state);
	const webPushError = useWebPushStore((state) => state.error);
	const enableWebPush = useWebPushStore((state) => state.enable);
	const disableWebPush = useWebPushStore((state) => state.disable);
	const accountNotifications = useAccountNotifications();
	const desktopShell = useDesktopShell();
	const webPushDescription = {
		loading: "Checking notification status…",
		unsupported: "This browser does not support Web Push notifications.",
		"not-configured":
			"Browser notifications are not configured on this deployment.",
		denied:
			"Permission is blocked. Allow notifications in your browser site settings, then try again.",
		disabled:
			"Get a system notification when a response is ready, even when this tab is in the background.",
		enabled: "System notifications are enabled on this browser.",
		error: webPushError ?? "Could not check notification status.",
	}[webPushState];
	const webPushCanToggle = !["loading", "unsupported", "not-configured"].includes(
		webPushState,
	);

	return (
		<>
			<SettingsSection
				title="What you are notified about"
				description={
					desktopShell
						? `Choose when ${appName} notifies you while you are in another app.`
						: `Choose when ${appName} reaches you outside the active tab.`
				}
			>
					<SettingsRow
						title="Notify new conversations by default"
						description="Each conversation starts with this setting, then has its own switch in the conversation header. Conversations already started keep theirs."
						control={
							<Switch
								checked={accountNotifications.enabled}
								disabled={accountNotifications.saving}
								onCheckedChange={(checked) => {
									void accountNotifications.setEnabled(checked);
								}}
								aria-label="Notify new conversations by default"
							/>
						}
					/>
			</SettingsSection>
			{/* Electron has no push service: the app shows them itself. */}
			{desktopShell ? (
				<SettingsSection title="This app">
					<SettingsRow
						title="System notifications"
						description={`${appName} shows them while the app is open, even in the background. If none appear, allow notifications for ${appName} in your system settings.`}
					/>
				</SettingsSection>
			) : (
				<SettingsSection title="This browser">
					<SettingsRow
						title="System notifications"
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
								aria-label="System notifications"
							/>
						}
					/>
				</SettingsSection>
			)}
			<SettingsSection title="Sounds">
				<SettingsRow
					title="Play a sound when a response is ready"
					description="A short sound when an agent finishes answering. Saved on this browser."
					control={
						<Switch
							checked={responseSoundEnabled}
							onCheckedChange={setResponseSoundEnabled}
							aria-label="Play a sound when a response is ready"
						/>
					}
				/>
			</SettingsSection>
		</>
	);
}

export function ComputerSettings() {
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
			setError(getApiErrorMessage(caught, "Could not save this choice."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			{!isDesktop && <ConnectedComputers />}
			<SettingsSection title="Approvals">
				<SettingsRow
					title="Allow all Computer actions"
					description={
						error ??
						`Agents run shell commands and change files on ${isDesktop ? "this computer" : "your computers"} without asking first. Reading files and folders never asks.`
					}
					descriptionTone={error ? "error" : "default"}
					control={
						<Switch
							checked={user?.autoApproveComputerTools ?? false}
							disabled={user === null || saving}
							onCheckedChange={(checked) => {
								void toggle(checked);
							}}
							aria-label="Allow all Computer actions"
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
			setError(getApiErrorMessage(caught, "Could not load your computers."));
		});
	}, [refreshComputers]);

	const remove = async (computerId: string) => {
		setRemoving(computerId);
		setError(null);
		try {
			await removeComputer(computerId);
		} catch (caught) {
			setError(getApiErrorMessage(caught, "Could not remove this computer."));
		} finally {
			setRemoving(null);
		}
	};

	const turnedOff = workspace?.computersEnabled === false;

	return (
		<>
			<SettingsSection
				title="Computers"
				description={
					turnedOff
						? "An admin turned connected computers off in this workspace, so its agents cannot use them."
						: "Open this server in the Harnesst desktop app and your agents can run commands and work with files on that computer, while the app is open."
				}
			>
				{!initialized ? (
					<SettingsRow
						title="Loading your computers…"
						control={<Loader2 className="size-4 animate-spin text-meta" />}
					/>
				) : computers.length === 0 ? (
					<SettingsRow
						title="No computer connected yet"
						description="Install the Harnesst desktop app, choose Connect to a server and enter this server's address."
						control={
							<a
								href={`${GITHUB_URL}/releases/latest`}
								target="_blank"
								rel="noreferrer"
								className={settingsButtonClass}
							>
								Get the app
							</a>
						}
					/>
				) : (
					computers.map((computer) => {
						const platform = PLATFORM_LABELS[computer.platform] ?? computer.platform;
						const presence = computer.online
							? "Online"
							: computer.lastSeenAt
								? `Last seen ${new Date(computer.lastSeenAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
								: "Offline";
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
										Remove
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
						title={`Administrator access on ${computer.name}`}
						computerLabel={computer.name}
						initialStatus={computer.sudo}
					/>
				))}
		</>
	);
}

function SudoPasswordSettings({
	api,
	title = "Administrator access",
	computerLabel = "this computer",
	initialStatus = null,
}: {
	api: SudoApi;
	title?: string;
	/** Where the password is kept, as read in a sentence. */
	computerLabel?: string;
	initialStatus?: SudoStatus | null;
}) {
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
				setError(getApiErrorMessage(caught, "Could not load this setting."));
			});
	}, [api, initialStatus]);

	const toggleAutoApprove = async (checked: boolean) => {
		setBusy(true);
		setAutoApproveError(null);
		try {
			setStatus(await api.setAutoApprove(checked));
		} catch (caught) {
			setAutoApproveError(
				getApiErrorMessage(caught, "Could not save this choice."),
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
			setError(getApiErrorMessage(caught, "Could not save the password."));
		} finally {
			setBusy(false);
		}
	};

	const unsupported = status !== null && !status.supported;
	const description = unsupported
		? "Not available on this system. Windows asks for administrator approval in its own dialog."
		: status?.saved
			? `Saved, so approving a sudo command no longer asks for it. It is stored encrypted on ${computerLabel} and hidden from command output.`
			: `Without it, each sudo command asks for the password when you approve it. Checked with sudo before it is saved, then stored encrypted on ${computerLabel}.`;

	return (
		<SettingsSection title={title}>
			<SettingsRow
				title="Session password for sudo"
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
							Cancel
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
								Change
							</button>
							<button
								type="button"
								className={settingsDangerButtonClass}
								disabled={busy}
								onClick={() => {
									void run(() => api.forgetPassword());
								}}
							>
								Remove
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
							Add password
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
							placeholder="Session password of the computer"
							className={`sm:max-w-[320px] ${settingsInputClass}`}
						/>
						<button
							type="submit"
							className={settingsPrimaryButtonClass}
							disabled={busy || password.length === 0}
						>
							{busy && <Loader2 className="animate-spin" />}
							{busy ? "Checking…" : "Save"}
						</button>
					</form>
				)}
			</SettingsRow>
			{status !== null && !unsupported && (
				<SettingsRow
					title="Use sudo without asking"
					description={
						autoApproveError ??
						(status.saved
							? "Commands run as administrator with the saved password, without asking you to approve them."
							: "Save the session password first. Until then, each sudo command asks you to approve it.")
					}
					descriptionTone={autoApproveError ? "error" : "default"}
					control={
						<Switch
							checked={status.autoApprove && status.saved}
							disabled={busy || !status.saved}
							onCheckedChange={(checked) => {
								void toggleAutoApprove(checked);
							}}
							aria-label="Use sudo without asking"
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
	const destinations = ["Conversations", ...navItems.map((item) => item.title)];

	return (
		<>
			<SettingsSection
				title="Go to"
				description={`Hold ${mod} for a moment to see these numbers on the left rail.`}
			>
				{destinations.slice(0, 9).map((title, index) => (
					<SettingsRow
						key={title}
						title={title}
						control={<Keys keys={[mod, String(index + 1)]} />}
					/>
				))}
			</SettingsSection>
			<SettingsSection title="Window">
				<SettingsRow
					title="Show or hide the sidebar"
					control={<Keys keys={[mod, "B"]} />}
				/>
			</SettingsSection>
			<SettingsSection title="Composer">
				<SettingsRow
					title="Send the message"
					description="Change it in General."
					control={
						<Keys keys={sendShortcut === "mod-enter" ? [mod, "Enter"] : ["Enter"]} />
					}
				/>
				<SettingsRow
					title="Add a new line"
					control={<Keys keys={["Shift", "Enter"]} />}
				/>
			</SettingsSection>
			<SettingsSection title="Lists and editors">
				<SettingsRow
					title="Search the current list"
					control={<Keys keys={[mod, "K"]} />}
				/>
				<SettingsRow
					title="Save a project file"
					control={<Keys keys={[mod, "S"]} />}
				/>
			</SettingsSection>
		</>
	);
}

export function AboutSettings() {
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
			<SettingsSection title={`${appName} versions`}>
				<SettingsRow
					title="Web app"
					description="The interface you are using now."
					control={
						<span className="font-mono text-[12px] text-subtle dark:text-panel-body">
							v{packageJson.version}
						</span>
					}
				/>
				<SettingsRow
					title="Server"
					description="The backend this app is connected to."
					control={
						<span className="font-mono text-[12px] text-subtle dark:text-panel-body">
							{backendVersion === undefined
								? "…"
								: backendVersion === null
									? "Unavailable"
									: `v${backendVersion}`}
						</span>
					}
				/>
			</SettingsSection>
			<SettingsSection title="Open source">
				<SettingsRow
					title="Source code"
					description="Harnesst is an open-source web client for MCP-powered AI assistants."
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
					title="License"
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
