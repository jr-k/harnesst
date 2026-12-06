"use client";

import { ExternalLink, Loader2, Unlink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CopyLinkButton } from "@/app/(protected)/settings/copy-link-button";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { useModelAccess } from "@/hooks/use-model-access";
import { getApiErrorMessage } from "@/lib/api/errors";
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

function subscriptionStatus(subscription: ModelSubscription | null): string {
	if (!subscription?.isConnected) return "Not connected";
	const plan = subscription.planType
		? `${subscription.planType.charAt(0).toUpperCase()}${subscription.planType.slice(1)} plan`
		: null;
	return [
		subscription.email ? `Connected as ${subscription.email}` : "Connected",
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
	const confirmDialog = useConfirmDialog();
	const refreshModels = useModelsStore((state) => state.refreshModels);
	// Turned off by the instance owner: connected plans can still be
	// disconnected, new ones can't be signed in.
	const { subscriptionsEnabled } = useModelAccess();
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
					getApiErrorMessage(caught, "Could not load your subscriptions."),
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
					setError("The sign-in code expired. Start again to get a new one.");
					return;
				}
			} catch (caught: unknown) {
				if (cancelled) return;
				setLogin(null);
				setError(getApiErrorMessage(caught, "ChatGPT sign-in failed."));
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
				getApiErrorMessage(caught, "Could not start the ChatGPT sign-in."),
			);
		} finally {
			setBusy(null);
		}
	};

	const disconnect = async () => {
		if (
			!(await confirmDialog({
				title: "Disconnect your ChatGPT subscription?",
				description:
					"Your conversations and triggers will use the workspace OpenAI API key again. OpenAI models become unavailable to you if the workspace has none.",
				confirmLabel: "Disconnect",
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
				getApiErrorMessage(caught, "Could not disconnect your subscription."),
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
				getApiErrorMessage(caught, "Could not start the Claude sign-in."),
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
				getApiErrorMessage(caught, "Could not finish the Claude sign-in."),
			);
		} finally {
			setBusy(null);
		}
	};

	const disconnectClaude = async () => {
		if (
			!(await confirmDialog({
				title: "Disconnect your Claude subscription?",
				description:
					"Your conversations and triggers will use the workspace Anthropic API key again. Claude models become unavailable to you if the workspace has none.",
				confirmLabel: "Disconnect",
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
				getApiErrorMessage(caught, "Could not disconnect your subscription."),
			);
		} finally {
			setBusy(null);
		}
	};

	const claudeConnected = claudeSubscription?.isConnected ?? false;
	const instructionsClass =
		"mt-3 rounded-[9px] bg-hover/70 p-3 sm:ml-11 dark:bg-white/[0.04]";

	return (
		<SettingsGroup>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<ModelSelectorLogo provider="openai" className="size-4" />
					</SettingsIconTile>
				}
				title="ChatGPT"
				description={subscriptionStatus(subscription)}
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
							Disconnect
						</button>
					) : subscriptionsEnabled ? (
						<button
							type="button"
							disabled={busy !== null || login !== null}
							onClick={() => {
								void connect();
							}}
							className={settingsButtonClass}
						>
							{busy === "chatgpt" ? "Starting…" : "Connect"}
						</button>
					) : null
				}
			>
				{login && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							Open the OpenAI sign-in page, log in with your ChatGPT account and
							enter{" "}
							<code className="rounded-[4px] border border-border bg-background px-1 py-px font-mono text-[11.5px] text-foreground dark:border-white/10">
								{login.userCode}
							</code>
							. The code expires at{" "}
							{new Date(login.expiresAt).toLocaleTimeString([], {
								hour: "2-digit",
								minute: "2-digit",
							})}
							.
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
								Open sign-in page
							</a>
							<span className="flex items-center gap-1.5 text-[12px] text-subtle dark:text-panel-body">
								<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
								Waiting for approval
							</span>
							<button
								type="button"
								onClick={() => {
									setLogin(null);
								}}
								className="ml-auto shrink-0 cursor-pointer text-[12px] font-medium text-subtle hover:text-foreground"
							>
								Cancel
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
				description={subscriptionStatus(claudeSubscription)}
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
							Disconnect
						</button>
					) : subscriptionsEnabled ? (
						<button
							type="button"
							disabled={busy !== null || claudeLogin !== null}
							onClick={() => {
								void connectClaude();
							}}
							className={settingsButtonClass}
						>
							{busy === "claude" && claudeLogin === null ? "Starting…" : "Connect"}
						</button>
					) : null
				}
			>
				{claudeLogin && (
					<div className={instructionsClass}>
						<p className="text-[12.5px] leading-5 text-subtle dark:text-panel-body">
							Sign in with your Claude account. After you approve access,
							Anthropic shows a code. Paste it here. The sign-in expires at{" "}
							{new Date(claudeLogin.expiresAt).toLocaleTimeString([], {
								hour: "2-digit",
								minute: "2-digit",
							})}
							.
						</p>
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							<a
								href={claudeLogin.authorizeUrl}
								target="_blank"
								rel="noreferrer"
								className={settingsButtonClass}
							>
								<ExternalLink aria-hidden="true" />
								Open Anthropic
							</a>
							<input
								value={claudeCode}
								onChange={(event) => {
									setClaudeCode(event.target.value);
								}}
								placeholder="Paste the code"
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
								{busy === "claude" ? "Connecting…" : "Finish connection"}
							</button>
							<button
								type="button"
								onClick={() => {
									setClaudeLogin(null);
									setClaudeCode("");
								}}
								className="shrink-0 cursor-pointer text-[12px] font-medium text-subtle hover:text-foreground"
							>
								Cancel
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
