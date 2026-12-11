"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
	BookOpenText,
	Building2,
	UserRound,
	Check,
	Copy,
	Info,
	Plus,
	Trash2,
	X,
} from "lucide-react";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import CreateTokenDialog, { type PersonalAccessToken } from "./create-token-dialog";
import WorkspaceModels from "./workspace-models";
import WorkspaceModelAccess from "./workspace-model-access";
import WorkspaceSandboxes from "./workspace-sandboxes";
import WorkspaceComputerAccess from "./workspace-computer-access";
import InstanceAppearanceSettings from "./workspace-appearance";
import WorkspaceAuthentication from "./workspace-authentication";
import WorkspaceMessaging from "./workspace-notifications";
import WorkspaceObservability from "./workspace-observability";
import ProfileSettings, { type ProfileSection } from "./profile-settings";
import ProfileMemories from "./profile-memories";
import ProfileThreads from "./profile-threads";
import DesktopAdvancedSettings from "./desktop-advanced";
import {
	AboutSettings,
	AppearanceSettings,
	ComputerSettings,
	GeneralSettings,
	KeyboardSettings,
	NotificationSettings,
} from "./personal-preferences";
import { SettingsNav } from "./settings-nav";
import {
	ADMIN_TABS,
	isSettingsTabAvailable,
	PROFILE_TABS,
	SettingsTabBar,
	settingsTabBarItems,
} from "./settings-tab-bar";
import {
	SettingsPageHeader,
	SettingsSegmented,
	settingsButtonClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";
import { SubpageHeader } from "@/components/layout/subpage-header";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import * as authApi from "@/lib/api/resources/auth";
import { isDesktop } from "@/lib/desktop";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { useUserStore } from "@/stores/user-store";

function formatDate(dateStr: string): string {
	return new Date(dateStr)
		.toLocaleDateString("en-US", {
			year: "numeric",
			month: "short",
			day: "numeric",
		})
		.toLowerCase();
}

/** One-time reveal of a freshly created token (design 18a banner). */
function TokenRevealBanner({ plaintext }: { plaintext: string }) {
	const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
		"idle",
	);
	const copied = copyState === "copied";

	const handleCopy = () => {
		// navigator.clipboard is absent on insecure origins (self-hosted over
		// plain HTTP) even though the DOM types claim otherwise — widen the
		// type so the guard survives type-aware lint, and the click can't
		// throw before the fallback.
		const clipboard = navigator.clipboard as Clipboard | undefined;
		if (!clipboard) {
			setCopyState("failed");
			return;
		}
		clipboard
			.writeText(plaintext)
			.then(() => {
				setCopyState("copied");
				setTimeout(() => {
					setCopyState("idle");
				}, 2000);
			})
			.catch(() => {
				// Clipboard permission denied — the token is visible in the
				// banner, so point the user at manual selection.
				setCopyState("failed");
			});
	};

	return (
		<div className="mb-3 flex items-center gap-3 rounded-[10px] border border-border bg-hover px-4 py-[13px] dark:border-white/10 dark:bg-white/[0.06]">
			<span className="min-w-0 flex-1">
				<span className="block text-[13px] font-semibold text-foreground">
					Copy your new token now, you won&apos;t be able to see it again.
				</span>
				<span className="mt-[3px] block truncate font-mono text-[12px] text-foreground dark:text-foreground">
					{plaintext}
				</span>
				{copyState === "failed" && (
					<span className="mt-1 block text-[11.5px] font-medium text-destructive">
						Copying failed, select the token above and copy it manually.
					</span>
				)}
			</span>
			<button
				type="button"
				onClick={handleCopy}
				className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] bg-foreground px-3.5 py-[7px] text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
			>
				{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
				{copied ? "Copied!" : "Copy"}
			</button>
		</div>
	);
}

type WorkspaceTab =
	| "appearance"
	| "authentication"
	| "messaging"
	| "observability"
	| "models"
	| "sandboxes";

function isWorkspaceTab(tab: string): tab is WorkspaceTab {
	return ADMIN_TABS.some(({ key }) => key === tab) && isSettingsTabAvailable(tab);
}

type PersonalSection =
	| ProfileSection
	| "general"
	| "appearance"
	| "notifications"
	| "keyboard"
	| "computer"
	| "memories"
	| "threads"
	| "tokens"
	| "advanced"
	| "about";

/** Sections renamed since, still reachable from older links. */
const PERSONAL_SECTION_ALIASES: Partial<Record<string, PersonalSection>> = {
	preferences: "general",
};

function isPersonalSection(value: string): value is PersonalSection {
	return PROFILE_TABS.some(({ key }) => key === value) && isSettingsTabAvailable(value);
}

const PAGE_COPY: Record<string, { title: string; description?: string }> = {
	general: { title: "General" },
	appearance: { title: "Appearance" },
	notifications: { title: "Notifications" },
	keyboard: {
		title: "Keyboard",
		description: "Shortcuts available everywhere in the app.",
	},
	computer: {
		title: "Computer",
		description: isDesktop
			? "What agents can do on this computer through the built-in Computer server: shell commands and files."
			: "What agents can do on your own computers, connected through the Harnesst desktop app: shell commands and files.",
	},
	memories: {
		title: "Memories",
		description:
			"Personal information your assistants can recall across conversations.",
	},
	threads: {
		title: "Threads",
		description: "Find and manage the conversations you started in this workspace.",
	},
	tokens: {
		title: "Access tokens",
		description:
			"Authenticate external services against the API: n8n, the invoke endpoint, scripts. Tokens act as you.",
	},
	advanced: {
		title: "Advanced",
		description:
			"Environment variables the local server starts with. Changes apply when it restarts.",
	},
	about: { title: "About" },
	"workspace:models": {
		title: "Models",
		description:
			"Choose which providers and models this workspace can use, and which one answers by default.",
	},
	"workspace:sandboxes": {
		title: "Sandboxes",
		description: "Execution backends where agents run code.",
	},
	"workspace:authentication": {
		title: "Authentication",
		description: "Sign-in methods and security requirements for this workspace.",
	},
	"workspace:messaging": {
		title: "Messaging",
		description: "Let agents answer from Slack, Telegram and WhatsApp.",
	},
	"workspace:observability": {
		title: "Observability",
		description: "Send agent traces, costs and generations to Langfuse.",
	},
	"workspace:appearance": {
		title: "Branding",
		description: "The name, logo and Android notification badge every member sees.",
	},
};

const NOTICE_PROVIDER_NAMES: Partial<Record<string, string>> = {
	openai: "OpenAI",
	anthropic: "Anthropic",
	chatgpt: "ChatGPT",
	claude: "Claude",
};

/** Only same-origin paths: the param comes from the URL. */
function safeReturnPath(value: string): string | null {
	return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")
		? value
		: null;
}

/** Why the user was sent here from a conversation, with the way back. */
function ConfigurationNotice({
	notice,
	visible,
}: {
	notice: "add-api-key" | "connect-subscription";
	visible: boolean;
}) {
	const [noticeParam, setNotice] = useQueryParamState("notice");
	const [returnToParam, setReturnTo] = useQueryParamState("returnTo");
	const [providerParam] = useQueryParamState(
		notice === "add-api-key" ? "provider" : "subscription",
	);
	// The models page rewrites `provider` as the admin browses providers.
	const [target] = useState(() => NOTICE_PROVIDER_NAMES[providerParam] ?? null);
	if (!visible || noticeParam !== notice || !target) return null;
	const returnTo = safeReturnPath(returnToParam);
	const text =
		notice === "add-api-key"
			? `Add an ${target} API key below so conversations can be billed to the workspace.`
			: `Connect your ${target} subscription below so your conversations can be billed to your own plan.`;
	return (
		<div
			role="status"
			className="mb-5 flex items-start gap-2.5 rounded-[10px] bg-hover px-3.5 py-2.5 text-[12.5px] font-medium text-subtle dark:bg-white/[0.05] dark:text-panel-body"
		>
			<Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
			<p className="min-w-0 flex-1 text-pretty">
				{text}
				{returnTo && (
					<>
						{" "}
						<Link
							href={returnTo}
							className="whitespace-nowrap text-foreground underline underline-offset-2"
						>
							Back to the conversation
						</Link>
					</>
				)}
			</p>
			<button
				type="button"
				aria-label="Dismiss"
				onClick={() => {
					setNotice("");
					setReturnTo("");
				}}
				className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-meta transition-colors hover:text-foreground dark:text-panel-dim"
			>
				<X className="size-3.5" />
			</button>
		</div>
	);
}

export default function SettingsPage() {
	const confirmDialog = useConfirmDialog();
	const [tokens, setTokens] = useState<PersonalAccessToken[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [revealedToken, setRevealedToken] = useState<string | null>(null);
	const [modelCount, setModelCount] = useState<number | null>(null);
	const [sandboxCount, setSandboxCount] = useState<number | null>(null);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [createDialogOpen, setCreateDialogOpen] = useState(false);
	const user = useUserStore((state) => state.user);
	const fetchUser = useUserStore((state) => state.fetchUser);
	const isAdmin = user?.role === "admin";
	const handleForbidden = useCallback(() => {
		setErrorDialogOpen(true);
	}, []);

	const [tabParam, setTab] = useQueryParamState("tab", "profile");
	const [sectionParam, setSection] = useQueryParamState("section", "general");
	const scope: "personal" | "workspace" =
		isAdmin && isWorkspaceTab(tabParam) ? "workspace" : "personal";
	const workspaceTab: WorkspaceTab = isWorkspaceTab(tabParam) ? tabParam : "models";
	const aliasedSection = PERSONAL_SECTION_ALIASES[sectionParam] ?? sectionParam;
	const personalSection: PersonalSection =
		tabParam === "tokens"
			? "tokens"
			: isPersonalSection(aliasedSection)
				? aliasedSection
				: "general";
	const activeKey = scope === "workspace" ? workspaceTab : personalSection;
	const isProfilePane =
		scope === "personal" &&
		(personalSection === "information" ||
			personalSection === "security" ||
			personalSection === "connected-accounts");
	const pageCopy = isProfilePane
		? null
		: PAGE_COPY[scope === "workspace" ? `workspace:${workspaceTab}` : personalSection];

	const selectPersonal = (key: string) => {
		setTab("profile");
		setSection(key);
	};
	const selectWorkspace = (key: string) => {
		setTab(key);
	};
	const showPersonal = scope === "personal";
	const showWorkspace = (key: WorkspaceTab) =>
		scope === "workspace" && workspaceTab === key;
	const showSection = (key: PersonalSection) => showPersonal && personalSection === key;

	useEffect(() => {
		void fetchUser();
	}, [fetchUser]);

	// The token routes are admin-only — fetching as a member would just 403.
	useEffect(() => {
		if (!isAdmin) return;
		const fetchTokens = async () => {
			try {
				setTokens(await authApi.listTokens());
			} catch (error: unknown) {
				if (
					error instanceof Object &&
					"status" in error &&
					error.status === 403
				) {
					setErrorDialogOpen(true);
				} else {
					console.error("Error fetching tokens:", error);
				}
			} finally {
				setIsLoading(false);
			}
		};
		void fetchTokens();
	}, [isAdmin]);

	const handleDelete = async (token: PersonalAccessToken) => {
		const confirmed = await confirmDialog({
			title: `Revoke “${token.name}”?`,
			description:
				"Any services using this token will immediately lose access.",
			confirmLabel: "Revoke token",
			destructive: true,
		});
		if (!confirmed) return;

		try {
			await authApi.deleteToken(token.id);
			setTokens((prev) => prev.filter((t) => t.id !== token.id));
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error deleting token:", error);
			}
		}
	};

	const tokenColumns: DataTableColumn<PersonalAccessToken>[] = [
		{
			key: "token",
			header: "Token",
			width: "minmax(0, 1fr)",
			sortValue: (token) => token.name,
			cell: (token) => (
				<div className="min-w-0">
					<span className="block truncate text-[13.5px] font-semibold text-foreground">
						{token.name}
					</span>
					<span className="mt-0.5 block truncate font-mono text-[10.5px] text-meta dark:text-panel-dim">
						{token.prefix}…
					</span>
				</div>
			),
		},
		{
			key: "created",
			header: "Created",
			width: "160px",
			mobileWidth: "auto",
			sortValue: (token) => new Date(token.createdAt),
			cell: (token) => (
				<span className="font-mono text-[11px] text-subtle dark:text-muted-foreground">
					{formatDate(token.createdAt)}
				</span>
			),
		},
		{
			key: "actions",
			header: "",
			width: "40px",
			cell: (token) => (
				<button
					type="button"
					title="Revoke token"
					aria-label={`Revoke ${token.name}`}
					onClick={() => {
						void handleDelete(token);
					}}
					className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-[#FBEFED] hover:text-[#B04A3A] dark:hover:bg-rose-950"
				>
					<Trash2 className="size-3.5" />
				</button>
			),
		},
	];

	const tabBarItems = settingsTabBarItems({
		tab: scope === "workspace" ? workspaceTab : "profile",
		profileSection: personalSection,
		isAdmin,
	});
	const navTabs = (scope === "workspace" ? ADMIN_TABS : PROFILE_TABS).filter(({ key }) =>
		isSettingsTabAvailable(key),
	);
	const activeLabel = navTabs.find(({ key }) => key === activeKey)?.label ?? activeKey;

	return (
		<div className="flex h-svh min-w-0 flex-1 flex-col bg-background animate-in fade-in duration-300">
			<SubpageHeader
				trail={
					scope === "workspace"
						? [
								{ label: "workspace" },
								{ label: "settings" },
								{ label: activeLabel.toLocaleLowerCase() },
							]
						: [{ label: "settings" }, { label: activeLabel.toLocaleLowerCase() }]
				}
			/>

			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			<CreateTokenDialog
				open={createDialogOpen}
				onOpenChange={setCreateDialogOpen}
				onTokenCreated={(token, plaintext) => {
					setTokens((prev) => [token, ...prev]);
					setRevealedToken(plaintext);
				}}
			/>

			<div className="flex min-h-0 flex-1">
				<SettingsNav
					scope={scope}
					tabs={navTabs}
					activeKey={activeKey}
					counts={
						scope === "workspace"
							? { models: modelCount, sandboxes: sandboxCount }
							: { tokens: isAdmin ? tokens.length : null }
					}
					onSelect={scope === "workspace" ? selectWorkspace : selectPersonal}
					canSwitchScope={isAdmin}
					onSwitchScope={() => {
						if (scope === "workspace") selectPersonal("general");
						else selectWorkspace("models");
					}}
				/>

				<div className="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-4 [scrollbar-width:none] sm:px-6 lg:px-10 [&::-webkit-scrollbar]:hidden">
					<div
						className={`py-6 lg:py-9 ${
							showSection("threads") ? "w-full" : "mx-auto max-w-[760px]"
						}`}
					>
						{isAdmin && (
							<div className="mb-5 lg:hidden">
								<SettingsSegmented<"personal" | "workspace">
									aria-label="Settings scope"
									value={scope}
									onChange={(next) => {
										if (next === "personal") selectPersonal("general");
										else selectWorkspace("models");
									}}
									options={[
										{ value: "personal", label: "Personal", icon: <UserRound /> },
										{ value: "workspace", label: "Workspace", icon: <Building2 /> },
									]}
								/>
							</div>
						)}

						<ConfigurationNotice
							notice="add-api-key"
							visible={showWorkspace("models")}
						/>
						<ConfigurationNotice
							notice="connect-subscription"
							visible={showSection("connected-accounts")}
						/>

						{pageCopy && (
							<SettingsPageHeader
								title={pageCopy.title}
								description={pageCopy.description}
								actions={
									showSection("tokens") ? (
										<>
											<a
												href="/docs"
												target="_blank"
												rel="noreferrer"
												className={settingsButtonClass}
											>
												<BookOpenText />
												API documentation
											</a>
											{isAdmin && (
												<button
													type="button"
													onClick={() => {
														setCreateDialogOpen(true);
													}}
													className={settingsPrimaryButtonClass}
												>
													<Plus />
													Generate token
												</button>
											)}
										</>
									) : undefined
								}
							/>
						)}

						{showSection("general") && <GeneralSettings />}
						{showSection("appearance") && (
							<AppearanceSettings
								onOpenBranding={
									isAdmin
										? () => {
												selectWorkspace("appearance");
											}
										: undefined
								}
							/>
						)}
						{showSection("notifications") && <NotificationSettings />}
						{showSection("keyboard") && <KeyboardSettings />}
						{showSection("computer") && <ComputerSettings />}
						{showSection("advanced") && <DesktopAdvancedSettings />}
						{showSection("about") && <AboutSettings />}

						<section className={isProfilePane ? "" : "hidden"}>
							{user ? (
								<ProfileSettings
									user={user}
									section={isProfilePane ? (personalSection as ProfileSection) : "information"}
								/>
							) : (
								<div className="h-40 animate-pulse rounded-[12px] border border-border bg-card" />
							)}
						</section>

						{showSection("memories") && <ProfileMemories />}
						{showSection("threads") && <ProfileThreads />}

						{/* Access tokens — kept mounted so the nav count stays live */}
						<section className={showSection("tokens") ? "" : "hidden"}>
							{revealedToken && <TokenRevealBanner plaintext={revealedToken} />}
							{isAdmin ? (
								<DataTable
									columns={tokenColumns}
									rows={tokens}
									rowKey={(token) => token.id}
									isLoading={isLoading}
									emptyMessage={
										<span>
											No personal access tokens yet.
											<br />
											<span className="text-[13px] font-normal">
												Generate a token to authenticate external services.
											</span>
										</span>
									}
								/>
							) : (
								<div className="rounded-[12px] border border-dashed border-input px-5 py-8 text-center text-[13px] font-medium text-meta dark:border-white/15 dark:text-panel-dim">
									Personal access tokens are managed by workspace admins.
								</div>
							)}
						</section>

						{isAdmin && (
							<section className={showWorkspace("appearance") ? "" : "hidden"}>
								<InstanceAppearanceSettings onForbidden={handleForbidden} />
							</section>
						)}
						{isAdmin && isSettingsTabAvailable("authentication") && (
							<section className={showWorkspace("authentication") ? "" : "hidden"}>
								<WorkspaceAuthentication onForbidden={handleForbidden} />
							</section>
						)}
						{isAdmin && isSettingsTabAvailable("messaging") && (
							<section className={showWorkspace("messaging") ? "" : "hidden"}>
								<WorkspaceMessaging onForbidden={handleForbidden} />
							</section>
						)}
						{isAdmin && (
							<section className={showWorkspace("observability") ? "" : "hidden"}>
								<WorkspaceObservability onForbidden={handleForbidden} />
							</section>
						)}
						{/* Kept mounted so the nav counts stay live */}
						{isAdmin && (
							<section className={showWorkspace("models") ? "" : "hidden"}>
								{user?.isInstanceOwner && <WorkspaceModelAccess />}
								<WorkspaceModels
									onForbidden={handleForbidden}
									onCountChange={setModelCount}
								/>
							</section>
						)}
						{isAdmin && (
							<section className={showWorkspace("sandboxes") ? "" : "hidden"}>
								<WorkspaceSandboxes
									onForbidden={handleForbidden}
									onCountChange={setSandboxCount}
								/>
								{!isDesktop && <WorkspaceComputerAccess />}
							</section>
						)}
					</div>
				</div>
			</div>

			<SettingsTabBar
				label={scope === "workspace" ? "Settings sections" : "Profile sections"}
				items={tabBarItems}
			/>
		</div>
	);
}
