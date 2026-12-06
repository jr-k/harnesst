"use client";

import { Suspense, useState } from "react";
import { Check, CreditCard, KeyRound, Loader2, type LucideIcon } from "lucide-react";
import { ModelSubscriptions } from "@/app/(protected)/settings/model-subscriptions";
import {
	SettingsGroup,
	SettingsIconTile,
	SettingsSection,
} from "@/app/(protected)/settings/settings-ui";
import WorkspaceModels from "@/app/(protected)/settings/workspace-models";
import { AuthShell } from "@/components/auth/auth-shell";
import { SupervisionPageFrame } from "@/components/layout/supervision-page-frame";
import { useModelAccess } from "@/hooks/use-model-access";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import * as modelsApi from "@/lib/api/resources/models";
import { isDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useModelsStore } from "@/stores/models-store";
import type { ModelSubscription } from "@/types/models";

type Billing = "key" | "subscription";

const BILLING_OPTIONS: {
	key: Billing;
	label: string;
	description: string;
	icon: LucideIcon;
}[] = [
	{
		key: "key",
		label: "API key",
		description: "Pay a provider per token, or point to an Ollama endpoint.",
		icon: KeyRound,
	},
	{
		key: "subscription",
		label: "Subscription",
		description: "Sign in with your own Claude or ChatGPT plan.",
		icon: CreditCard,
	},
];

/**
 * Enable the models a freshly connected subscription serves, unless the admin
 * already enabled some for that provider: a subscription alone must leave the
 * workspace with something to run.
 */
async function enableSubscriptionModels(subscription: ModelSubscription) {
	const served = (await modelsApi.listManagedModels()).filter(
		(model) => model.provider === subscription.serves,
	);
	if (served.some((model) => model.isEnabled)) return;
	const runnable = served.filter(
		(model) => model.isAvailable && model.supportsTools && !model.deprecated,
	);
	const included = subscription.modelIds
		? runnable.filter((model) => subscription.modelIds?.includes(model.modelId))
		: runnable;
	for (const model of included.length > 0 ? included : runnable) {
		await modelsApi.setModelEnabled(model.provider, model.modelId, true);
	}
}

function ModelSetup({
	billing,
	billingOptions,
	onBillingChange,
	onForbidden,
}: {
	billing: Billing;
	billingOptions: typeof BILLING_OPTIONS;
	onBillingChange: (billing: Billing) => void;
	onForbidden: () => void;
}) {
	const refreshModels = useModelsStore((state) => state.refreshModels);
	const [, setProvider] = useQueryParamState("provider");
	const [reloadKey, setReloadKey] = useState(0);
	const [enabling, setEnabling] = useState(false);

	const handleConnected = async (subscription: ModelSubscription) => {
		setProvider(subscription.serves);
		setEnabling(true);
		try {
			await enableSubscriptionModels(subscription);
		} catch {
			// The list below still lets the admin enable models by hand.
		} finally {
			setEnabling(false);
			setReloadKey((key) => key + 1);
			void refreshModels().catch(() => undefined);
		}
	};

	return (
		<>
			{billingOptions.length > 1 && (
				<SettingsSection title="How you pay" bare className="mb-6">
					<SettingsGroup>
						<div role="radiogroup" aria-label="How models are paid">
							{billingOptions.map((option) => {
								const Icon = option.icon;
								const active = billing === option.key;
								return (
									<button
										key={option.key}
										type="button"
										role="radio"
										aria-checked={active}
										onClick={() => {
											onBillingChange(option.key);
										}}
										className={cn(
											"flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors [&+&]:border-t [&+&]:border-hairline dark:[&+&]:border-white/[0.06]",
											active
												? "bg-hover/70 dark:bg-white/[0.05]"
												: "hover:bg-hover/40 dark:hover:bg-white/[0.025]",
										)}
									>
										<SettingsIconTile>
											<Icon className="size-4" />
										</SettingsIconTile>
										<span className="min-w-0 flex-1">
											<span className="block text-[13.5px] font-medium text-foreground">
												{option.label}
											</span>
											<span className="mt-0.5 block text-[12.5px] leading-[1.45] text-subtle dark:text-panel-body">
												{option.description}
											</span>
										</span>
										<span
											aria-hidden
											className={cn(
												"flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors",
												active
													? "border-foreground bg-foreground text-background"
													: "border-input dark:border-white/20",
											)}
										>
											{active && <Check className="size-3" strokeWidth={3} />}
										</span>
									</button>
								);
							})}
						</div>
					</SettingsGroup>
				</SettingsSection>
			)}

			{billing === "subscription" && (
				<SettingsSection
					title="Your plan"
					description={
						isDesktop
							? "Its models are enabled for you right away, and you can fine-tune them below."
							: "It runs your own conversations and triggers, and its models are enabled right away. Other members use the workspace API key or connect their own plan from their profile."
					}
					bare
					className="mb-6"
				>
					<ModelSubscriptions
						onConnected={(subscription) => {
							void handleConnected(subscription);
						}}
					/>
					{enabling && (
						<p className="mt-3 flex items-center gap-2 text-[12px] text-subtle dark:text-panel-body">
							<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
							Enabling the models of your plan…
						</p>
					)}
				</SettingsSection>
			)}

			<WorkspaceModels
				syncOnMount
				showSyncControl={false}
				onForbidden={onForbidden}
				reloadKey={reloadKey}
				showQuickModel={false}
				providersFirst
			/>
		</>
	);
}

export default function ModelOnboardingPage() {
	const [isContinuing, setIsContinuing] = useState(false);
	const [chosenBilling, setBilling] = useState<Billing>("key");
	const { apiKeysEnabled, subscriptionsEnabled } = useModelAccess();
	const billingOptions = BILLING_OPTIONS.filter(({ key }) =>
		key === "key" ? apiKeysEnabled : subscriptionsEnabled,
	);
	const billing = billingOptions.some(({ key }) => key === chosenBilling)
		? chosenBilling
		: (billingOptions[0]?.key ?? chosenBilling);

	const continueToAgents = () => {
		if (isContinuing) return;
		setIsContinuing(true);
		window.location.assign("/agents");
	};

	return (
		<SupervisionPageFrame>
			<AuthShell
				wide
				title="Connect an LLM"
				description="Choose how you pay, connect a provider, then pick the models your workspace can use. Credentials are encrypted before they are stored."
				footer={
					billing === "key" ? (
						<>
							You can add or replace keys later in{" "}
							<span className="font-semibold text-foreground">Settings → Models</span>
						</>
					) : (
						<>
							You can manage your subscriptions later in{" "}
							<span className="font-semibold text-foreground">
								Profile → Connected accounts
							</span>
						</>
					)
				}
			>
				<Suspense
					fallback={
						<div className="flex items-center justify-center gap-2 px-4 py-12 text-[14px] font-medium text-faint dark:text-muted-foreground">
							<Loader2 className="size-4 animate-spin" aria-hidden="true" />
							<span>Loading…</span>
						</div>
					}
				>
					<ModelSetup
						billing={billing}
						billingOptions={billingOptions}
						onBillingChange={setBilling}
						onForbidden={continueToAgents}
					/>
				</Suspense>

				<button
					type="button"
					disabled={isContinuing}
					aria-busy={isContinuing}
					onClick={continueToAgents}
					className="mt-2 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-foreground text-center text-[14px] font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-60"
				>
					{isContinuing && (
						<Loader2 className="size-4 animate-spin" aria-hidden="true" />
					)}
					{isContinuing ? "Opening agents…" : "Continue to agents"}
				</button>
			</AuthShell>
		</SupervisionPageFrame>
	);
}
