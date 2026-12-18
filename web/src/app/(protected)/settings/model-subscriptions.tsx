"use client";

import { ExternalLink, Loader2, LockKeyhole, Unlink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CopyLinkButton } from "@/app/(protected)/settings/copy-link-button";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { AdminLockedTooltip } from "@/components/ui/admin-locked-tooltip";
import { useModelAccess } from "@/hooks/use-model-access";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import * as modelsApi from "@/lib/api/resources/models";
import { useModelsStore } from "@/stores/models-store";
import type { DeviceLogin, ModelSubscription, PkceLogin } from "@/types/models";
import {
	SettingsGroup,
	SettingsIconTile,
	SettingsRow,
	settingsButtonClass,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

type T = ReturnType<typeof useTranslations<"settings.subscriptions">>;

function subscriptionStatus(subscription: ModelSubscription | null, t: T): string {
	if (!subscription?.isConnected) return t("notConnected");
	const plan = subscription.planType
		? t("plan", {
				plan: `${subscription.planType.charAt(0).toUpperCase()}${subscription.planType.slice(1)}`,
			})
		: null;
	return [
		subscription.email
			? t("connectedAs", { email: subscription.email })
			: t("connected"),
		plan,
	]
		.filter(Boolean)
		.join(" / ");
}

export function ModelSubscriptions({
	onConnected,
}: {
	/** Called once a subscription finishes connecting. */
	onConnected?: (subscription: ModelSubscription) => void;
}) {
	const t = useTranslations("settings.subscriptions");
	const tc = useTranslations("common");
	const locale = useLocale();
	const confirmDialog = useConfirmDialog();
	const refreshModels = useModelsStore((state) => state.refreshModels);
	// Turned off for this user or workspace: connected plans can still be
	// disconnected, new ones can't be signed in.
	const { canUseSubscriptions, subscriptionsLockedByAdmin } = useModelAccess();
	const [subscription, setSubscription] = useState<ModelSubscription | null>(
		null,
	);
	const [claudeSubscription, setClaudeSubscription] =
		useState<ModelSubscription | null>(null);
	const [login, setLogin] = useState<DeviceLogin | null>(null);
	const [claudeLogin, setClaudeLogin] = useState<PkceLogin | null>(null);
	const [claudeCode, setClaudeCode] = useState("");
	const [busy, setBusy] = useState<"chatgpt" | "claude" | null>(null);
	const [error, setError] = useState<string | null>(null);
	// The poll effect must not restart when the parent re-renders.
	const onConnectedRef = useRef(onConnected);
	useEffect(() => {
		onConnectedRef.current = onConnected;
	}, [onConnected]);

	useEffect(() => {
		let cancelled = false;
		modelsApi
			.listSubscriptions()
			.then((subscriptions) => {
				if (cancelled) return;
				setSubscription(
					subscriptions.find((item) => item.provider === "chatgpt") ?? null,
				);
				setClaudeSubscription(
					subscriptions.find((item) => item.provider === "claude") ?? null,
				);
			})
			.catch((caught: unknown) => {
				if (cancelled) return;
				setError(
					getApiErrorMessage(caught, getTranslator("settings.subscriptions")("errors.load")),
				);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		if (!login) return;
		let cancelled = false;
		let timeout = 0;
		const poll = async () => {
			try {
				const result = await modelsApi.pollSubscriptionLogin("chatgpt");
				if (cancelled) return;
				if (result.status === "connected") {
					setSubscription(result.subscription);
					setLogin(null);
					void refreshModels().catch(() => undefined);
					if (result.subscription) {
						onConnectedRef.current?.(result.subscription);
					}
					return;
				}
				if (result.status === "expired") {
					setLogin(null);
					setError(getTranslator("settings.subscriptions")("errors.codeExpired"));
					return;
				}
			} catch (caught: unknown) {
				if (cancelled) return;
				setLogin(null);
				setError(
					getApiErrorMessage(
						caught,
						getTranslator("settings.subscriptions")("errors.chatgptFailed"),
					),
				);
				return;
			}
			timeout = window.setTimeout(() => {
				void poll();
			}, login.interval * 1000);
		};
		timeout = window.setTimeout(() => {
			void poll();
		}, login.interval * 1000);
		return () => {
			cancelled = true;
			window.clearTimeout(timeout);
		};
	}, [login, refreshModels]);

	const connect = async () => {
		setBusy("chatgpt");
		setError(null);
		try {
			setLogin(await modelsApi.startSubscriptionLogin("chatgpt"));
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, t("errors.chatgptStart")),
			);
		} finally {
			setBusy(null);
		}
	};

	const disconnect = async () => {
		if (
			!(await confirmDialog({
				title: t("disconnectChatgpt.title"),
				description: t("disconnectChatgpt.description"),
				confirmLabel: t("disconnect"),
				destructive: true,
			}))
		)
			return;
		setBusy("chatgpt");
		setError(null);
		try {
			setSubscription(await modelsApi.disconnectSubscription("chatgpt"));
			void refreshModels().catch(() => undefined);
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, t("errors.disconnect")),
			);
		} finally {
			setBusy(null);
		}
	};

	const connectClaude = async () => {
		setBusy("claude");
		setError(null);
		try {
			const started = await modelsApi.startSubscriptionPkce("claude");
			setClaudeLogin(started);
			setClaudeCode("");
			window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, t("errors.claudeStart")),
			);
		} finally {
			setBusy(null);
		}
	};

	const completeClaude = async () => {
		const code = claudeCode.trim();
		if (!code) return;
		setBusy("claude");
		setError(null);
		try {
			const result = await modelsApi.completeSubscriptionPkce("claude", code);
			setClaudeSubscription(result.subscription);
			setClaudeLogin(null);
			setClaudeCode("");
			void refreshModels().catch(() => undefined);
			onConnected?.(result.subscription);
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, t("errors.claudeFinish")),
			);
		} finally {
			setBusy(null);
		}
	};

	const disconnectClaude = async () => {
		if (
			!(await confirmDialog({
				title: t("disconnectClaude.title"),
				description: t("disconnectClaude.description"),
				confirmLabel: t("disconnect"),
				destructive: true,
			}))
		)
			return;
		setBusy("claude");
		setError(null);
		try {
			setClaudeSubscription(await modelsApi.disconnectSubscription("claude"));
			void refreshModels().catch(() => undefined);
		} catch (caught: unknown) {
			setError(
				getApiErrorMessage(caught, t("errors.disconnect")),
			);
		} finally {
			setBusy(null);
		}
	};

	const claudeConnected = claudeSubscription?.isConnected ?? false;
	const formatTime = (value: string) =>
		new Date(value).toLocaleTimeString(locale, {
			hour: "2-digit",
			minute: "2-digit",
		});
	const instructionsClass =
		"mt-3 rounded-[9px] bg-hover/70 p-3 sm:ml-11 dark:bg-white/[0.04]";
	const lockedConnectButton = (
		<AdminLockedTooltip feature={t("lockedFeature")}>
			<button
				type="button"
				disabled
				className={`${settingsButtonClass} pointer-events-none`}
			>
				<LockKeyhole aria-hidden="true" />
				{t("connect")}
			</button>
		</AdminLockedTooltip>
	);

	return (
		<SettingsGroup>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<ModelSelectorLogo provider="openai" className="size-4" />
					</SettingsIconTile>
				}
				title="ChatGPT"
				description={subscriptionStatus(subscription, t)}
				control={
					subscription?.isConnected ? (
						<button
							type="button"
							disabled={busy !== null}
							onClick={() => {
								void disconnect();
							}}
							className={settingsDangerButtonClass}
						>
							<Unlink />
							{t("disconnect")}
						</button>
					) : canUseSubscriptions ? (
						<button
							type="button"
							disabled={busy !== null || login !== null}
							onClick={() => {
								void connect();
							}}
							className={settingsButtonClass}
						>
							{busy === "chatgpt" ? t("starting") : t("connect")}
						</button>
					) : subscriptionsLockedByAdmin ? (
						lockedConnectButton
					) : null
				}
			>
				{login && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							{t.rich("chatgptInstructions", {
								code: (chunks) => (
									<code className="rounded-[4px] border border-border bg-background px-1 py-px font-mono text-[11.5px] text-foreground dark:border-white/10">
										{chunks}
									</code>
								),
								userCode: login.userCode,
								time: formatTime(login.expiresAt),
							})}
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							<CopyLinkButton command={login.userCode} />
							<a
								href={login.verificationUrl}
								target="_blank"
								rel="noreferrer"
								className={settingsButtonClass}
							>
								<ExternalLink aria-hidden="true" />
								{t("openSignIn")}
							</a>
							<span className="flex items-center gap-1.5 text-[12px] text-subtle dark:text-panel-body">
								<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
								{t("waiting")}
							</span>
							<button
								type="button"
								onClick={() => {
									setLogin(null);
								}}
								className="ml-auto shrink-0 cursor-pointer text-[12px] font-medium text-subtle hover:text-foreground"
							>
								{tc("cancel")}
							</button>
						</div>
					</div>
				)}
			</SettingsRow>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<ModelSelectorLogo provider="anthropic" className="size-4" />
					</SettingsIconTile>
				}
				title="Claude"
				description={subscriptionStatus(claudeSubscription, t)}
				control={
					claudeConnected ? (
						<button
							type="button"
							disabled={busy !== null}
							onClick={() => {
								void disconnectClaude();
							}}
							className={settingsDangerButtonClass}
						>
							<Unlink />
							{t("disconnect")}
						</button>
					) : canUseSubscriptions ? (
						<button
							type="button"
							disabled={busy !== null || claudeLogin !== null}
							onClick={() => {
								void connectClaude();
							}}
							className={settingsButtonClass}
						>
							{busy === "claude" && claudeLogin === null ? t("starting") : t("connect")}
						</button>
					) : subscriptionsLockedByAdmin ? (
						lockedConnectButton
					) : null
				}
			>
				{claudeLogin && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							{t("claudeInstructions", { time: formatTime(claudeLogin.expiresAt) })}
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							<a
								href={claudeLogin.authorizeUrl}
								target="_blank"
								rel="noreferrer"
								className={settingsButtonClass}
							>
								<ExternalLink aria-hidden="true" />
								{t("openAnthropic")}
							</a>
							<input
								value={claudeCode}
								onChange={(event) => {
									setClaudeCode(event.target.value);
								}}
								placeholder={t("pasteCode")}
								autoComplete="off"
								spellCheck={false}
								className={`h-8 min-w-[200px] flex-1 font-mono text-[12px] placeholder:font-sans ${settingsInputClass}`}
							/>
							<button
								type="button"
								disabled={busy !== null || claudeCode.trim() === ""}
								onClick={() => {
									void completeClaude();
								}}
								className={settingsPrimaryButtonClass}
							>
								{busy === "claude" ? t("connecting") : t("finish")}
							</button>
							<button
								type="button"
								onClick={() => {
									setClaudeLogin(null);
									setClaudeCode("");
								}}
								className="shrink-0 cursor-pointer text-[12px] font-medium text-subtle hover:text-foreground"
							>
								{tc("cancel")}
							</button>
						</div>
					</div>
				)}
			</SettingsRow>
			{error && (
				<p className="px-4 py-3 text-[12.5px] text-destructive">{error}</p>
			)}
		</SettingsGroup>
	);
}
