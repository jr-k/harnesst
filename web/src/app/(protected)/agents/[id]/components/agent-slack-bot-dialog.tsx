"use client";

import { type ReactNode, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
	ArrowLeft,
	ArrowUpRight,
	Check,
	Copy,
	PackageOpen,
	Unplug,
} from "lucide-react";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { CodeBlock } from "@/components/ai-elements/code-block";
import { SlackLogo } from "@/components/slack-logo";
import { AgentIconDownloadTile } from "@/components/ui/agent-icon-download";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { AgentIconSource } from "@/lib/agent-icon";
import { useAppearanceStore } from "@/stores/appearance-store";
import { HARNESST_CODE_THEME } from "@/lib/shiki-harnesst";
import type {
	AgentSlackBotSettings,
	AgentSlackBotSettingsUpdate,
	SlackToolDiscoveryMode,
} from "@/types/agents";

const SLACK_TOOL_DISCOVERY_OPTIONS = [
	{ value: "disabled", labelKey: "eager", descriptionKey: "eager" },
	{ value: "lazy", labelKey: "lazy", descriptionKey: "lazy" },
	{ value: "local", labelKey: "precision", descriptionKey: "precision" },
	{
		value: "all_capabilities",
		labelKey: "allCapabilities",
		descriptionKey: "forceAll",
	},
] as const satisfies ReadonlyArray<{
	value: SlackToolDiscoveryMode;
	labelKey: string;
	descriptionKey: string;
}>;

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: AgentSlackBotSettings;
	agentIcon: AgentIconSource;
	saving: boolean;
	error: string | null;
	onSave: (update: AgentSlackBotSettingsUpdate) => Promise<void>;
	onDisconnect?: () => Promise<void>;
}

function slackBotScopes(manifest: Record<string, unknown>): string[] {
	const oauthConfig = manifest.oauth_config;
	if (!oauthConfig || typeof oauthConfig !== "object") return [];
	const manifestScopes = (oauthConfig as Record<string, unknown>).scopes;
	if (!manifestScopes || typeof manifestScopes !== "object") return [];
	const botScopes = (manifestScopes as Record<string, unknown>).bot;
	return Array.isArray(botScopes)
		? botScopes.filter((scope): scope is string => typeof scope === "string")
		: [];
}

function CopyValue({
	label,
	value,
	multiline = false,
}: {
	label: string;
	value: string;
	multiline?: boolean;
}) {
	const tc = useTranslations("common");
	const [copied, setCopied] = useState(false);

	const copy = () => {
		void navigator.clipboard.writeText(value).then(() => {
			setCopied(true);
			window.setTimeout(() => {
				setCopied(false);
			}, 1600);
		});
	};

	return (
		<div className="overflow-hidden rounded-[8px] border border-border bg-background dark:border-white/10">
			<div className="flex items-center justify-between border-b border-border px-3 py-1.5 dark:border-white/10">
				<span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-meta">
					{label}
				</span>
				<button
					type="button"
					onClick={copy}
					className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2 py-1 text-[12px] font-semibold text-foreground transition-colors hover:bg-hover"
				>
					{copied ? <Check className="size-3" /> : <Copy className="size-3" />}
					{copied ? tc("copied") : tc("copy")}
				</button>
			</div>
			{multiline ? (
				<div className="max-h-40 overflow-auto bg-panel">
					<CodeBlock
						code={value}
						language="json"
						theme={HARNESST_CODE_THEME}
						className="rounded-none"
					/>
				</div>
			) : (
				<code className="block truncate px-3 py-2.5 text-[12px] text-foreground">
					{value}
				</code>
			)}
		</div>
	);
}

function AgentSlackSetupGuide({
	manifest,
	settings,
	agentIcon,
	onDone,
}: {
	manifest: string;
	settings: AgentSlackBotSettings;
	agentIcon: AgentIconSource;
	onDone: () => void;
}) {
	const t = useTranslations("agents.slack.guide");
	const tc = useTranslations("common");
	const [activeStep, setActiveStep] = useState(0);
	const [setupMode, setSetupMode] = useState<"manifest" | "manual">("manifest");
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const scopes = useMemo(
		() => slackBotScopes(settings.manifest),
		[settings.manifest],
	);
	const badgeClass =
		"rounded-[4px] border border-border bg-background px-1.5 py-0.5 text-[11.5px] text-foreground dark:border-white/10";

	const rich = {
		strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
		code: (chunks: ReactNode) => <code className={badgeClass}>{chunks}</code>,
		link: (chunks: ReactNode) => (
			<a
				href="https://api.slack.com/apps"
				target="_blank"
				rel="noreferrer"
				className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
			>
				{chunks}
				<ArrowUpRight className="size-3" />
			</a>
		),
	};

	const iconStep = {
		title: t("icon.title"),
		body: (
			<div className="space-y-3">
				<p>{t.rich("icon.p1", rich)}</p>
				<AgentIconDownloadTile agent={agentIcon} />
				<p>{t("icon.p2")}</p>
			</div>
		),
	};

	const manifestSteps = [
		{
			title: t("manifest.apply.title"),
			body: (
				<div>
					<p>{t.rich("manifest.apply.p1", rich)}</p>
					<div className="mt-3">
						<CopyValue
							label={t("manifest.apply.copyLabel")}
							value={manifest}
							multiline
						/>
					</div>
					<p className="mt-3">{t.rich("manifest.apply.p2", rich)}</p>
					<p className="mt-3">{t.rich("manifest.apply.p3", rich)}</p>
				</div>
			),
		},
		{
			title: t("manifest.install.title"),
			body: <p>{t.rich("manifest.install.p1", rich)}</p>,
		},
		iconStep,
		{
			title: t("manifest.credentials.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manifest.credentials.p1", rich)}</p>
					<p>{t.rich("manifest.credentials.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("manifest.verify.title"),
			body: (
				<div className="space-y-3">
					<p>{t("manifest.verify.p1")}</p>
					<p>{t.rich("manifest.verify.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("manifest.pin.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manifest.pin.p1", rich)}</p>
					<p>{t("manifest.pin.p2", { appName })}</p>
				</div>
			),
		},
	];

	const manualSteps = [
		{
			title: t("manual.create.title"),
			body: <p>{t.rich("manual.create.p1", rich)}</p>,
		},
		iconStep,
		{
			title: t("manual.socket.title"),
			body: <p>{t.rich("manual.socket.p1", { ...rich, appName })}</p>,
		},
		{
			title: t("manual.agent.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manual.agent.p1", rich)}</p>
					<p>{t.rich("manual.agent.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("manual.scopes.title"),
			body: (
				<div>
					<p>{t.rich("manual.scopes.p1", rich)}</p>
					<p className="mt-2">{t.rich("manual.scopes.p2", rich)}</p>
					<div className="mt-2 flex flex-wrap gap-1.5">
						{scopes.map((scope) => (
							<code key={scope} className={badgeClass}>
								{scope}
							</code>
						))}
					</div>
					<p className="mt-3">{t.rich("manual.scopes.p3", rich)}</p>
				</div>
			),
		},
		{
			title: t("manual.install.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manual.install.p1", rich)}</p>
					<p>{t.rich("manual.install.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("manual.events.title"),
			body: (
				<div>
					<p>{t.rich("manual.events.p1", rich)}</p>
					<div className="mt-3">
						<CopyValue
							label={t("manual.events.copyLabel")}
							value={settings.eventsUrl}
						/>
					</div>
				</div>
			),
		},
		{
			title: t("manual.interactivity.title"),
			body: (
				<div>
					<p>{t.rich("manual.interactivity.p1", rich)}</p>
					<div className="mt-3">
						<CopyValue
							label={t("manual.interactivity.copyLabel")}
							value={settings.interactionsUrl}
						/>
					</div>
				</div>
			),
		},
		{
			title: t("manual.shortcut.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manual.shortcut.p1", rich)}</p>
					<p>{t.rich("manual.shortcut.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("manual.test.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("manual.test.p1", rich)}</p>
					<p>{t.rich("manual.test.p2", rich)}</p>
				</div>
			),
		},
	];

	const steps = setupMode === "manifest" ? manifestSteps : manualSteps;
	const step = steps[activeStep];
	const isLastStep = activeStep === steps.length - 1;

	return (
		<div className="grid min-h-[380px] grid-cols-[158px_minmax(0,1fr)] sm:grid-cols-[220px_minmax(0,1fr)]">
			<nav
				aria-label={t("navLabel")}
				className="border-r border-border bg-card/45 py-4 dark:border-white/10 dark:bg-white/[0.025]"
			>
				<div className="mx-3 mb-4 grid grid-cols-2 rounded-[7px] border border-border bg-background p-1 dark:border-white/10 dark:bg-white/5">
					{(["manifest", "manual"] as const).map((mode) => (
						<button
							key={mode}
							type="button"
							onClick={() => {
								setSetupMode(mode);
								setActiveStep(0);
							}}
							className={`cursor-pointer truncate whitespace-nowrap rounded-[5px] px-2 py-1.5 text-[11px] font-semibold transition-colors ${
								setupMode === mode
									? "bg-card text-foreground shadow-sm"
									: "text-meta hover:text-foreground"
							}`}
						>
							{t(`modes.${mode}`)}
						</button>
					))}
				</div>
				<p className="mb-2 px-4 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-meta sm:px-5">
					{t("setup")}
				</p>
				<ol>
					{steps.map((candidate, index) => (
						<li key={candidate.title}>
							<button
								type="button"
								aria-current={activeStep === index ? "step" : undefined}
								onClick={() => {
									setActiveStep(index);
								}}
								className={`group flex w-full cursor-pointer items-center gap-2.5 px-3 py-3 text-left transition-colors sm:px-4 ${
									activeStep === index ? "bg-hover" : "hover:bg-hover"
								}`}
							>
								<span
									className={`flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[10.5px] font-semibold transition-colors ${
										activeStep === index
											? "border-primary bg-primary text-primary-foreground"
											: "border-border bg-card text-meta group-hover:text-foreground dark:border-white/10"
									}`}
								>
									{index + 1}
								</span>
								<span
									className={`min-w-0 text-[12.5px] leading-[1.3] font-semibold ${
										activeStep === index
											? "text-foreground"
											: "text-subtle"
									}`}
								>
									{candidate.title}
								</span>
							</button>
						</li>
					))}
				</ol>
			</nav>

			<section
				aria-live="polite"
				className="flex min-w-0 flex-col px-4 py-5 sm:px-6"
			>
				<div className="flex-1">
					<h3 className="text-[18px] font-bold text-foreground">{step.title}</h3>
					<div className="mt-3 text-[13.5px] leading-[1.65] text-subtle dark:text-panel-body">
						{step.body}
					</div>
				</div>

				<div className="mt-6 flex items-end justify-between gap-3 border-t border-border pt-4 dark:border-white/10">
					<p className="max-w-[250px] text-[11px] leading-[1.45] text-meta">
						{t("sameEmail", { appName })}
					</p>
					<DialogButton
						className="shrink-0 whitespace-nowrap"
						onClick={() => {
							if (isLastStep) {
								onDone();
								return;
							}
							setActiveStep((current) => current + 1);
						}}
					>
						{isLastStep ? tc("done") : tc("next")}
					</DialogButton>
				</div>
			</section>
		</div>
	);
}

export default function AgentSlackBotDialog({
	open,
	onOpenChange,
	settings,
	agentIcon,
	saving,
	error,
	onSave,
	onDisconnect,
}: Props) {
	const t = useTranslations("agents.slack.dialog");
	const tch = useTranslations("agents.channelDialog");
	const td = useTranslations("agents.channelDiscovery");
	const tc = useTranslations("common");
	const [view, setView] = useState<"configuration" | "guide">("configuration");
	const [enabled, setEnabled] = useState(settings.enabled);
	const [requireMentionInThreads, setRequireMentionInThreads] = useState(
		settings.requireMentionInThreads,
	);
	const [showToolCallouts, setShowToolCallouts] = useState(
		settings.showToolCallouts,
	);
	const [showThinkingMessage, setShowThinkingMessage] = useState(
		settings.showThinkingMessage,
	);
	const [showHarnesstLink, setShowHarnesstLink] = useState(
		settings.showHarnesstLink,
	);
	const [toolDiscoveryMode, setToolDiscoveryMode] =
		useState<SlackToolDiscoveryMode>(settings.toolDiscoveryMode);
	const [botToken, setBotToken] = useState("");
	const [signingSecret, setSigningSecret] = useState("");
	const manifest = useMemo(
		() => JSON.stringify(settings.manifest, null, 2),
		[settings.manifest],
	);

	const discoveryOption = SLACK_TOOL_DISCOVERY_OPTIONS.find(
		(option) => option.value === toolDiscoveryMode,
	);
	const discoveryLabel = discoveryOption
		? td(`labels.${discoveryOption.labelKey}`)
		: toolDiscoveryMode;

	const hasNewCredentials = Boolean(botToken.trim() || signingSecret.trim());
	const credentialsComplete = Boolean(botToken.trim() && signingSecret.trim());
	const canSave =
		!saving &&
		(settings.isConfigured || credentialsComplete) &&
		(!hasNewCredentials || credentialsComplete);

	const submit = async () => {
		if (!canSave) return;
		await onSave({
			enabled,
			requireMentionInThreads,
			showToolCallouts,
			showThinkingMessage,
			showHarnesstLink,
			toolDiscoveryMode,
			...(credentialsComplete
				? {
						botToken: botToken.trim(),
						signingSecret: signingSecret.trim(),
					}
				: {}),
		});
	};

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) setView("configuration");
		onOpenChange(nextOpen);
	};

	return (
		<Dialog open={open} onOpenChange={saving ? undefined : handleOpenChange}>
			<DialogContent
				className={`gap-0 overflow-hidden p-0 ${
					view === "guide" ? "sm:max-w-[680px]" : "sm:max-w-[560px]"
				}`}
			>
				<DialogHeader className="border-b border-border px-5 py-4 pr-14 dark:border-white/10 sm:px-6">
					<div className="flex items-center gap-3">
						{view === "guide" ? (
							<button
								type="button"
								onClick={() => {
									setView("configuration");
								}}
								className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-border bg-card text-subtle transition-colors hover:text-foreground"
								aria-label={tch("backAria")}
							>
								<ArrowLeft className="size-4" />
							</button>
						) : (
							<SlackLogo className="rounded-[9px] bg-card" />
						)}
						<div className="min-w-0">
							<DialogTitle>
								{view === "guide"
									? t("titles.guide")
									: settings.isConfigured
										? t("titles.configured")
										: t("titles.new")}
							</DialogTitle>
							<DialogDescription className="mt-0.5">
								{view === "guide"
									? t("descriptions.guide")
									: settings.isConfigured
										? t("descriptions.configured", {
												name:
													settings.slackTeamName ??
													t("descriptions.fallback"),
											})
										: t("descriptions.new")}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				{view === "configuration" ? (
					<>
						<div className="max-h-[68vh] min-w-0 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
							{!settings.workspaceEnabled && (
								<div className="rounded-[8px] border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3 text-[11.5px] leading-5 text-amber-800 dark:text-amber-200">
									{t("workspaceDisabled")}
								</div>
							)}

							<button
								type="button"
								onClick={() => {
									setView("guide");
								}}
								className="group flex w-full cursor-pointer items-center gap-3 rounded-[10px] border border-border bg-hover p-4 text-left transition-all hover:border-border hover:bg-hover dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.06]"
							>
								<span className="min-w-0 flex-1">
									<span className="flex items-center gap-2">
										<span className="block text-[12.5px] font-semibold text-foreground">
											{settings.isConfigured
												? t("install.review")
												: t("install.title")}
										</span>
										{!settings.isConfigured && (
											<span className="whitespace-nowrap rounded-full bg-hover px-1.5 py-0.5 text-[9px] font-bold text-foreground dark:bg-white/[0.06] dark:text-foreground">
												{tch("required")}
											</span>
										)}
									</span>
									<span className="mt-0.5 block text-[10.5px] text-subtle dark:text-panel-body">
										{t("install.description")}
									</span>
								</span>
								<PackageOpen className="size-4 shrink-0 text-brand dark:text-panel-terminal" />
							</button>

							<div className="space-y-3">
								<div>
									<p className="text-[12px] font-semibold text-foreground">
										{t("credentials.title")}
									</p>
									<p className="text-[10.5px] text-meta">
										{t("credentials.description")}
									</p>
								</div>
								<div className="grid gap-4 sm:grid-cols-2">
									<label className="block">
										<span className="mb-1.5 block text-[11px] font-semibold text-label">
											{t("credentials.botToken")}
										</span>
										<Input
											type="password"
											autoComplete="new-password"
											value={botToken}
											onChange={(event) => {
												setBotToken(event.target.value);
											}}
											placeholder={
												settings.isConfigured
													? settings.botTokenLast4
														? `****${settings.botTokenLast4}`
														: tch("tokenConfigured")
													: "xoxb-…"
											}
										/>
									</label>
									<label className="block">
										<span className="mb-1.5 block text-[11px] font-semibold text-label">
											{t("credentials.signingSecret")}
										</span>
										<Input
											type="password"
											autoComplete="new-password"
											value={signingSecret}
											onChange={(event) => {
												setSigningSecret(event.target.value);
											}}
											placeholder={
												settings.hasSigningSecret
													? tch("keepCurrent")
													: t("credentials.signingSecretPlaceholder")
											}
										/>
									</label>
								</div>
							</div>

							<div className="overflow-hidden rounded-[9px] border border-border bg-sidebar dark:border-white/10">
								<div className="flex items-center justify-between gap-4 px-3.5 py-3">
									<div className="min-w-0">
										<p className="text-[12.5px] font-semibold text-foreground">
											{t("discoveryTitle")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{tch("discoveryOverride")}
										</p>
									</div>
									<DropdownMenu
										align="end"
										itemClassName="py-[9px]"
										items={SLACK_TOOL_DISCOVERY_OPTIONS.map((option) => ({
											label: td(`labels.${option.labelKey}`),
											description: td(`descriptions.${option.descriptionKey}`),
											active: toolDiscoveryMode === option.value,
											onClick: () => {
												setToolDiscoveryMode(option.value);
											},
										}))}
										trigger={
											<button
												type="button"
												className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full bg-hover px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-hover dark:bg-white/5 dark:hover:bg-white/10"
											>
												{discoveryLabel}
											</button>
										}
									/>
								</div>
								<div className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3">
									<div>
										<p className="text-[12.5px] font-semibold text-foreground">
											{t("accept")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{tch("acceptDescription")}
										</p>
									</div>
									<Switch
										checked={enabled}
										onCheckedChange={setEnabled}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								</div>
								<div className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3">
									<div>
										<p className="text-[12.5px] font-semibold text-foreground">
											{t("mention.title")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{t("mention.description")}
										</p>
									</div>
									<Switch
										checked={requireMentionInThreads}
										onCheckedChange={setRequireMentionInThreads}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								</div>
								<div className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3">
									<div>
										<p className="text-[12.5px] font-semibold text-foreground">
											{tch("callouts.title")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{tch("callouts.description")}
										</p>
									</div>
									<Switch
										checked={showToolCallouts}
										onCheckedChange={setShowToolCallouts}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								</div>
								<div className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3">
									<div>
										<p className="text-[12.5px] font-semibold text-foreground">
											{t("thinking.title")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{t("thinking.description")}
										</p>
									</div>
									<Switch
										checked={showThinkingMessage}
										onCheckedChange={setShowThinkingMessage}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								</div>
								<div className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3">
									<div>
										<p className="text-[12.5px] font-semibold text-foreground">
											{tch("harnesstLink.title")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{tch("harnesstLink.description")}
										</p>
									</div>
									<Switch
										checked={showHarnesstLink}
										onCheckedChange={setShowHarnesstLink}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								</div>
							</div>

							{error && (
								<p className="rounded-[7px] bg-destructive/10 px-3 py-2 text-[11.5px] text-destructive">
									{error}
								</p>
							)}
						</div>
						<DialogFooter className="border-t border-border px-5 py-3.5 dark:border-white/10 sm:px-6">
							{onDisconnect && (
								<DialogButton
									variant="destructive"
									className="mr-auto shrink-0 whitespace-nowrap"
									disabled={saving}
									onClick={() => {
										void onDisconnect();
									}}
								>
									<Unplug className="size-3.5" />
									{tch("disconnect")}
								</DialogButton>
							)}
							<DialogButton
								variant="outline"
								className="shrink-0 whitespace-nowrap"
								disabled={saving}
								onClick={() => {
									handleOpenChange(false);
								}}
							>
								{tc("cancel")}
							</DialogButton>
							<DialogButton
								className="shrink-0 whitespace-nowrap"
								disabled={!canSave}
								onClick={() => {
									void submit();
								}}
							>
								{saving ? tc("saving") : tch("saveConnection")}
							</DialogButton>
						</DialogFooter>
					</>
				) : (
					<AgentSlackSetupGuide
						manifest={manifest}
						settings={settings}
						agentIcon={agentIcon}
						onDone={() => {
							setView("configuration");
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}
