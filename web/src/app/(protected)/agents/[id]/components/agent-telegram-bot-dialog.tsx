"use client";

import { type ReactNode, useState } from "react";
import { useTranslations } from "next-intl";
import {
	ArrowLeft,
	ArrowUpRight,
	Loader2,
	PackageOpen,
	Unplug,
} from "lucide-react";
import { toast } from "sonner";
import { TelegramLogo } from "@/components/telegram-logo";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { AgentIconDownloadTile } from "@/components/ui/agent-icon-download";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { type AgentIconSource, agentIconFile } from "@/lib/agent-icon";
import { getApiErrorMessage } from "@/lib/api/errors";
import { setAgentTelegramBotPhoto } from "@/lib/api/resources/agents";
import type {
	AgentTelegramBotSettings,
	AgentTelegramBotSettingsUpdate,
	TelegramToolDiscoveryMode,
} from "@/types/agents";

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: AgentTelegramBotSettings;
	agentIcon: AgentIconSource;
	saving: boolean;
	error: string | null;
	onSave: (
		update: AgentTelegramBotSettingsUpdate,
		options: { applyIcon: boolean },
	) => Promise<void>;
	onDisconnect?: () => Promise<void>;
}

const discoveryOptions = [
	{ value: "disabled", key: "eager" },
	{ value: "lazy", key: "lazy" },
	{ value: "local", key: "precision" },
	{ value: "all_capabilities", key: "allCapabilities" },
] as const satisfies ReadonlyArray<{
	value: TelegramToolDiscoveryMode;
	key: string;
}>;

function AgentTelegramSetupGuide({
	agentIcon,
	onDone,
}: {
	agentIcon: AgentIconSource;
	onDone: () => void;
}) {
	const t = useTranslations("agents.telegram.guide");
	const tc = useTranslations("common");
	const [activeStep, setActiveStep] = useState(0);
	const badgeClass =
		"rounded-[4px] border border-border bg-background px-1.5 py-0.5 font-mono text-[11.5px] text-foreground dark:border-white/10";
	const rich = {
		strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
		code: (chunks: ReactNode) => <code className={badgeClass}>{chunks}</code>,
		link: (chunks: ReactNode) => (
			<a
				href="https://t.me/BotFather"
				target="_blank"
				rel="noreferrer"
				className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
			>
				{chunks}
				<ArrowUpRight className="size-3" />
			</a>
		),
	};
	const steps = [
		{
			title: t("open.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("open.p1", rich)}</p>
					<p>{t.rich("open.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("newBot.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("newBot.p1", rich)}</p>
					<p>{t("newBot.p2")}</p>
				</div>
			),
		},
		{
			title: t("identity.title"),
			body: (
				<div className="space-y-3">
					<p>{t("identity.p1")}</p>
					<p>{t.rich("identity.p2", rich)}</p>
					<p>{t.rich("identity.p3", rich)}</p>
					<AgentIconDownloadTile agent={agentIcon} format="jpeg" />
				</div>
			),
		},
		{
			title: t("token.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("token.p1", rich)}</p>
					<p>{t("token.p2")}</p>
				</div>
			),
		},
		{
			title: t("groups.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("groups.p1", rich)}</p>
					<p>{t("groups.p2")}</p>
				</div>
			),
		},
		{
			title: t("save.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("save.p1", rich)}</p>
					<p>{t("save.p2")}</p>
				</div>
			),
		},
	];
	const step = steps[activeStep];
	const isLastStep = activeStep === steps.length - 1;

	return (
		<div className="grid min-h-[380px] grid-cols-[158px_minmax(0,1fr)] sm:grid-cols-[220px_minmax(0,1fr)]">
			<nav
				aria-label={t("navLabel")}
				className="border-r border-border bg-card/45 py-4 dark:border-white/10 dark:bg-white/[0.025]"
			>
				<p className="mb-2 px-4 text-[10.5px] font-semibold text-meta sm:px-5">
					{t("heading")}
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
										activeStep === index ? "text-foreground" : "text-subtle"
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
					<p className="max-w-[260px] text-[11px] leading-[1.45] text-meta">
						{t("footer")}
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

export default function AgentTelegramBotDialog({
	open,
	onOpenChange,
	settings,
	agentIcon,
	saving,
	error,
	onSave,
	onDisconnect,
}: Props) {
	const t = useTranslations("agents.telegram.dialog");
	const tch = useTranslations("agents.channelDialog");
	const td = useTranslations("agents.channelDiscovery");
	const tc = useTranslations("common");
	const [view, setView] = useState<"configuration" | "guide">("configuration");
	const [token, setToken] = useState("");
	const [applyIcon, setApplyIcon] = useState(true);
	const [applyingIcon, setApplyingIcon] = useState(false);
	const [enabled, setEnabled] = useState(settings.enabled);
	const [requireMention, setRequireMention] = useState(
		settings.requireMentionInGroups,
	);
	const [showToolCallouts, setShowToolCallouts] = useState(
		settings.showToolCallouts,
	);
	const [showHarnesstLink, setShowHarnesstLink] = useState(
		settings.showHarnesstLink,
	);
	const [toolDiscoveryMode, setToolDiscoveryMode] =
		useState<TelegramToolDiscoveryMode>(settings.toolDiscoveryMode);

	const discoveryOption = discoveryOptions.find(
		(option) => option.value === toolDiscoveryMode,
	);
	const discoveryLabel = discoveryOption
		? td(`labels.${discoveryOption.key}`)
		: toolDiscoveryMode;

	const submit = () => {
		void onSave(
			{
				enabled,
				requireMentionInGroups: requireMention,
				showToolCallouts,
				showHarnesstLink,
				toolDiscoveryMode,
				...(token.trim() ? { botToken: token.trim() } : {}),
			},
			{ applyIcon: !settings.isConfigured && applyIcon },
		);
	};

	const applyIconNow = async (botId: string) => {
		setApplyingIcon(true);
		try {
			await setAgentTelegramBotPhoto(
				agentIcon.id,
				botId,
				await agentIconFile(agentIcon, "jpeg"),
			);
			toast.success(t("photo.updated"));
		} catch (error: unknown) {
			toast.error(getApiErrorMessage(error, t("photo.failed")));
		} finally {
			setApplyingIcon(false);
		}
	};

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) setView("configuration");
		onOpenChange(nextOpen);
	};

	return (
		<Dialog
			open={open}
			onOpenChange={saving ? undefined : handleOpenChange}
		>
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
							<span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] border border-border bg-card shadow-sm dark:border-white/10">
								<TelegramLogo className="size-[62%]" />
							</span>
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
													settings.botUsername ??
													settings.botName ??
													t("descriptions.fallback"),
											})
										: t("descriptions.new")}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				{view === "configuration" ? (
					<>
						<div className="max-h-[68vh] space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
							{!settings.workspaceEnabled && (
								<p className="rounded-[8px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
									{tch("workspaceDisabled", { provider: "Telegram" })}
								</p>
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
												? t("setup.review")
												: t("setup.start")}
										</span>
										{!settings.isConfigured && (
											<span className="whitespace-nowrap rounded-full bg-hover px-1.5 py-0.5 text-[9px] font-bold text-foreground dark:bg-white/[0.06] dark:text-foreground">
												{tch("required")}
											</span>
										)}
									</span>
									<span className="mt-0.5 block text-[10.5px] text-subtle dark:text-panel-body">
										{t("setup.description")}
									</span>
								</span>
								<PackageOpen className="size-4 shrink-0 text-brand dark:text-panel-terminal" />
							</button>

							<div className="space-y-3">
								<div className="flex items-start justify-between gap-4">
									<div>
										<p className="text-[12px] font-semibold text-foreground">
											{t("credentials.title")}
										</p>
										<p className="text-[10.5px] text-meta">
											{t("credentials.description")}
										</p>
									</div>
									{settings.deepLinkUrl && (
										<a
											href={settings.deepLinkUrl}
											target="_blank"
											rel="noreferrer"
											className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-brand hover:underline"
										>
											{t("credentials.openBot")}
											<ArrowUpRight className="size-3" />
										</a>
									)}
								</div>
								<label className="block">
									<span className="mb-1.5 block text-[11px] font-semibold text-label">
										{t("credentials.botToken")}
									</span>
									<Input
										type="password"
										autoComplete="new-password"
										value={token}
										onChange={(event) => {
											setToken(event.target.value);
										}}
										placeholder={
											settings.isConfigured
												? settings.botTokenLast4
													? `****${settings.botTokenLast4}`
													: tch("tokenConfigured")
												: "123456:ABC-DEF1234..."
										}
									/>
								</label>
							</div>

							<div className="flex items-center gap-3 rounded-[9px] border border-border bg-sidebar px-3.5 py-3 dark:border-white/10">
								<AgentAvatar
									agentId={agentIcon.id}
									name={agentIcon.name}
									emoji={agentIcon.emoji}
									color={agentIcon.color}
									imageRevision={agentIcon.imageRevision}
									size="sm"
								/>
								<div className="min-w-0 flex-1">
									<p className="text-[12.5px] font-semibold text-foreground">
										{t("photo.title")}
									</p>
									<p className="mt-0.5 text-[10.5px] text-meta">
										{settings.isConfigured
											? t("photo.replace")
											: t("photo.useOnSave")}
									</p>
								</div>
								{settings.id ? (
									<DialogButton
										variant="outline"
										className="shrink-0 whitespace-nowrap"
										disabled={applyingIcon || saving}
										onClick={() => {
											if (settings.id) void applyIconNow(settings.id);
										}}
									>
										{applyingIcon ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : null}
										{t("photo.apply")}
									</DialogButton>
								) : (
									<Switch
										checked={applyIcon}
										onCheckedChange={setApplyIcon}
										aria-label={t("photo.switchAria")}
										className="cursor-pointer data-[state=checked]:bg-foreground"
									/>
								)}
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
										items={discoveryOptions.map((option) => ({
											label: td(`labels.${option.key}`),
											description: td(`descriptions.${option.key}`),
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
										disabled={!settings.workspaceEnabled}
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
										checked={requireMention}
										onCheckedChange={setRequireMention}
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
									onClick={() => {
										void onDisconnect();
									}}
									disabled={saving}
									className="mr-auto shrink-0 whitespace-nowrap"
								>
									<Unplug className="size-3.5" />
									{tch("disconnect")}
								</DialogButton>
							)}
							<DialogButton
								variant="outline"
								className="shrink-0 whitespace-nowrap"
								onClick={() => {
									handleOpenChange(false);
								}}
								disabled={saving}
							>
								{tc("cancel")}
							</DialogButton>
							<DialogButton
								className="shrink-0 whitespace-nowrap"
								onClick={submit}
								disabled={
									saving || (!settings.isConfigured && !token.trim())
								}
							>
								{saving ? tc("saving") : tch("saveConnection")}
							</DialogButton>
						</DialogFooter>
					</>
				) : (
					<AgentTelegramSetupGuide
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
