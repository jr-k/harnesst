"use client";

import { type ReactNode, useState } from "react";
import { useTranslations } from "next-intl";
import {
	ArrowLeft,
	ArrowUpRight,
	Check,
	Copy,
	PackageOpen,
	Unplug,
} from "lucide-react";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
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
import type {
	AgentWhatsAppSettings,
	AgentWhatsAppSettingsUpdate,
	WhatsAppToolDiscoveryMode,
} from "@/types/agents";

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: AgentWhatsAppSettings;
	saving: boolean;
	error: string | null;
	onSave: (update: AgentWhatsAppSettingsUpdate) => Promise<void>;
	onDisconnect?: () => Promise<void>;
}

const discoveryOptions = [
	{ value: "disabled", key: "eager" },
	{ value: "lazy", key: "lazy" },
	{ value: "local", key: "precision" },
	{ value: "all_capabilities", key: "allCapabilities" },
] as const satisfies ReadonlyArray<{
	value: WhatsAppToolDiscoveryMode;
	key: string;
}>;

function CopyValue({ label, value }: { label: string; value: string }) {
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
			<div className="flex items-center justify-between gap-3 border-b border-border px-3 py-1.5 dark:border-white/10">
				<span className="text-[10.5px] font-semibold text-meta">{label}</span>
				<button
					type="button"
					onClick={copy}
					className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2 py-1 text-[12px] font-semibold text-foreground transition-colors hover:bg-hover"
				>
					{copied ? <Check className="size-3" /> : <Copy className="size-3" />}
					{copied ? tc("copied") : tc("copy")}
				</button>
			</div>
			<code className="block break-all px-3 py-2.5 text-[12px] text-foreground">
				{value}
			</code>
		</div>
	);
}

function AgentWhatsAppSetupGuide({
	settings,
	onDone,
}: {
	settings: AgentWhatsAppSettings;
	onDone: () => void;
}) {
	const t = useTranslations("agents.whatsApp.guide");
	const tc = useTranslations("common");
	const [activeStep, setActiveStep] = useState(0);
	const badgeClass =
		"rounded-[4px] border border-border bg-background px-1.5 py-0.5 font-mono text-[11.5px] text-foreground dark:border-white/10";
	const rich = {
		strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
		code: (chunks: ReactNode) => <code className={badgeClass}>{chunks}</code>,
		link: (chunks: ReactNode) => (
			<a
				href="https://developers.facebook.com/apps/"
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
			title: t("app.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("app.p1", rich)}</p>
					<p>{t("app.p2")}</p>
				</div>
			),
		},
		{
			title: t("phone.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("phone.p1", rich)}</p>
					<p>{t.rich("phone.p2", rich)}</p>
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
			title: t("webhook.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("webhook.p1", rich)}</p>
					<CopyValue
						label={t("webhook.callbackUrl")}
						value={settings.webhookUrl}
					/>
					{settings.verifyToken ? (
						<CopyValue
							label={t("webhook.verifyToken")}
							value={settings.verifyToken}
						/>
					) : (
						<p className="rounded-[8px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
							{t("webhook.saveFirst")}
						</p>
					)}
					<p>{t.rich("webhook.p2", rich)}</p>
				</div>
			),
		},
		{
			title: t("secret.title"),
			body: (
				<div className="space-y-3">
					<p>{t.rich("secret.p1", rich)}</p>
					<p>{t("secret.p2")}</p>
				</div>
			),
		},
		{
			title: t("test.title"),
			body: (
				<div className="space-y-3">
					<p>{t("test.p1")}</p>
					<p>{t("test.p2")}</p>
				</div>
			),
		},
	];
	const step = steps[activeStep];
	const isLastStep = activeStep === steps.length - 1;

	return (
		<div className="grid min-h-[410px] grid-cols-[158px_minmax(0,1fr)] sm:grid-cols-[220px_minmax(0,1fr)]">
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
									className={`flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[10.5px] font-semibold ${
										activeStep === index
											? "border-primary bg-primary text-primary-foreground"
											: "border-border bg-card text-meta dark:border-white/10"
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

export default function AgentWhatsAppDialog({
	open,
	onOpenChange,
	settings,
	saving,
	error,
	onSave,
	onDisconnect,
}: Props) {
	const t = useTranslations("agents.whatsApp.dialog");
	const tch = useTranslations("agents.channelDialog");
	const td = useTranslations("agents.channelDiscovery");
	const tc = useTranslations("common");
	const [view, setView] = useState<"configuration" | "guide">("configuration");
	const [accessToken, setAccessToken] = useState("");
	const [appSecret, setAppSecret] = useState("");
	const [businessAccountId, setBusinessAccountId] = useState(
		settings.businessAccountId ?? "",
	);
	const [phoneNumberId, setPhoneNumberId] = useState(
		settings.phoneNumberId ?? "",
	);
	const [enabled, setEnabled] = useState(settings.enabled);
	const [showTypingIndicator, setShowTypingIndicator] = useState(
		settings.showTypingIndicator,
	);
	const [showToolCallouts, setShowToolCallouts] = useState(
		settings.showToolCallouts,
	);
	const [showHarnesstLink, setShowHarnesstLink] = useState(
		settings.showHarnesstLink,
	);
	const [toolDiscoveryMode, setToolDiscoveryMode] =
		useState<WhatsAppToolDiscoveryMode>(settings.toolDiscoveryMode);

	const discoveryOption = discoveryOptions.find(
		(option) => option.value === toolDiscoveryMode,
	);
	const discoveryLabel = discoveryOption
		? td(`labels.${discoveryOption.key}`)
		: toolDiscoveryMode;

	const hasNewSecrets = Boolean(accessToken.trim() || appSecret.trim());
	const secretsComplete = Boolean(accessToken.trim() && appSecret.trim());
	const identifiersComplete = Boolean(
		businessAccountId.trim() && phoneNumberId.trim(),
	);
	const canSave =
		!saving &&
		identifiersComplete &&
		(settings.isConfigured || secretsComplete) &&
		(!hasNewSecrets || secretsComplete);

	const submit = () => {
		if (!canSave) return;
		void onSave({
			enabled,
			showTypingIndicator,
			showToolCallouts,
			showHarnesstLink,
			toolDiscoveryMode,
			businessAccountId: businessAccountId.trim(),
			phoneNumberId: phoneNumberId.trim(),
			...(secretsComplete
				? {
						accessToken: accessToken.trim(),
						appSecret: appSecret.trim(),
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
					view === "guide" ? "sm:max-w-[700px]" : "sm:max-w-[580px]"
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
								<WhatsAppLogo className="size-[62%]" />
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
													settings.displayPhoneNumber ??
													settings.verifiedName ??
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
									{tch("workspaceDisabled", { provider: "WhatsApp" })}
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
											{t("credentials.businessAccountId")}
										</span>
										<Input
											value={businessAccountId}
											onChange={(event) => {
												setBusinessAccountId(event.target.value);
											}}
											placeholder="1234567890"
										/>
									</label>
									<label className="block">
										<span className="mb-1.5 block text-[11px] font-semibold text-label">
											{t("credentials.phoneNumberId")}
										</span>
										<Input
											value={phoneNumberId}
											onChange={(event) => {
												setPhoneNumberId(event.target.value);
											}}
											placeholder="1234567890"
										/>
									</label>
									<label className="block">
										<span className="mb-1.5 block text-[11px] font-semibold text-label">
											{t("credentials.accessToken")}
										</span>
										<Input
											type="password"
											autoComplete="new-password"
											value={accessToken}
											onChange={(event) => {
												setAccessToken(event.target.value);
											}}
											placeholder={
												settings.isConfigured
													? settings.accessTokenLast4
														? `****${settings.accessTokenLast4}`
														: tch("tokenConfigured")
													: t("credentials.accessTokenPlaceholder")
											}
										/>
									</label>
									<label className="block">
										<span className="mb-1.5 block text-[11px] font-semibold text-label">
											{t("credentials.appSecret")}
										</span>
										<Input
											type="password"
											autoComplete="new-password"
											value={appSecret}
											onChange={(event) => {
												setAppSecret(event.target.value);
											}}
											placeholder={
												settings.hasAppSecret
													? tch("keepCurrent")
													: t("credentials.appSecretPlaceholder")
											}
										/>
									</label>
								</div>
								{settings.verifiedName && (
									<p className="text-[11px] text-meta">
										{t.rich("credentials.verifiedIdentity", {
											identity: settings.displayPhoneNumber
												? `${settings.verifiedName} / ${settings.displayPhoneNumber}`
												: settings.verifiedName,
											value: (chunks) => (
												<span className="font-semibold text-foreground">
													{chunks}
												</span>
											),
										})}
									</p>
								)}
							</div>

							<div className="overflow-hidden rounded-[9px] border border-border bg-sidebar dark:border-white/10">
								<div className="flex items-center justify-between gap-4 px-3.5 py-3">
									<div className="min-w-0">
										<p className="text-[12.5px] font-semibold text-foreground">
											{t("discoveryTitle")}
										</p>
										<p className="mt-0.5 text-[10.5px] text-meta">
											{tch("discovery")}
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
								{[
									{
										id: "accept",
										label: t("accept"),
										description: tch("acceptDescription"),
										checked: enabled,
										onChange: setEnabled,
										disabled: !settings.workspaceEnabled,
									},
									{
										id: "typing",
										label: t("typing.title"),
										description: t("typing.description"),
										checked: showTypingIndicator,
										onChange: setShowTypingIndicator,
									},
									{
										id: "callouts",
										label: tch("callouts.title"),
										description: t("calloutsDescription"),
										checked: showToolCallouts,
										onChange: setShowToolCallouts,
									},
									{
										id: "harnesstLink",
										label: tch("harnesstLink.title"),
										description: tch("harnesstLink.description"),
										checked: showHarnesstLink,
										onChange: setShowHarnesstLink,
									},
								].map((option) => (
									<div
										key={option.id}
										className="flex items-center justify-between gap-4 border-t border-hairline px-3.5 py-3"
									>
										<div>
											<p className="text-[12.5px] font-semibold text-foreground">
												{option.label}
											</p>
											<p className="mt-0.5 text-[10.5px] text-meta">
												{option.description}
											</p>
										</div>
										<Switch
											checked={option.checked}
											onCheckedChange={option.onChange}
											disabled={option.disabled}
											className="cursor-pointer data-[state=checked]:bg-foreground"
										/>
									</div>
								))}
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
								onClick={submit}
							>
								{saving ? tc("saving") : tch("saveConnection")}
							</DialogButton>
						</DialogFooter>
					</>
				) : (
					<AgentWhatsAppSetupGuide
						settings={settings}
						onDone={() => {
							setView("configuration");
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}
