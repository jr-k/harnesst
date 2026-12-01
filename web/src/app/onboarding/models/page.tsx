"use client";

import { Suspense, useState } from "react";
import { Loader2 } from "lucide-react";
import { ModelSubscriptions } from "@/app/(protected)/settings/model-subscriptions";
import WorkspaceModels from "@/app/(protected)/settings/workspace-models";
import { AuthShell } from "@/components/auth/auth-shell";
import { SupervisionPageFrame } from "@/components/layout/supervision-page-frame";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import * as modelsApi from "@/lib/api/resources/models";
import { isDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useModelsStore } from "@/stores/models-store";
import type { ModelSubscription } from "@/types/models";

type Billing = "key" | "subscription";

const BILLING_OPTIONS: { key: Billing; label: string }[] = [
	{ key: "key", label: "API key" },
	{ key: "subscription", label: "Subscription" },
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
	onBillingChange,
	onForbidden,
}: {
	billing: Billing;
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
			<div
				role="radiogroup"
				aria-label="How models are paid"
				className="relative grid h-9 w-full grid-cols-2 rounded-full bg-black/[0.045] p-0.5 dark:bg-white/[0.06]"
			>
				<span
					aria-hidden
					className={cn(
						"pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-card shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-transform duration-200 ease-out dark:bg-white/[0.12] dark:shadow-none",
						billing === "subscription" && "translate-x-full",
					)}
				/>
				{BILLING_OPTIONS.map((option) => (
					<button
						key={option.key}
						type="button"
						role="radio"
						aria-checked={billing === option.key}
						onClick={() => {
							onBillingChange(option.key);
						}}
						className={cn(
							"relative flex cursor-pointer items-center justify-center whitespace-nowrap rounded-full text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
							billing === option.key
								? "text-foreground"
								: "text-subtle hover:text-foreground dark:text-panel-body",
						)}
					>
						{option.label}
					</button>
				))}
			</div>

			{billing === "subscription" && (
				<div>
					<p className="mb-3 text-[12.5px] leading-5 text-subtle dark:text-panel-body">
						{isDesktop
							? "Sign in with your Claude or ChatGPT plan. Its models are enabled for you right away, and you can fine-tune them below."
							: "Sign in with your Claude or ChatGPT plan. It runs your own conversations and triggers, and its models are enabled right away. Other members use the workspace API key or connect their own plan from their profile."}
					</p>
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
				</div>
			)}

			<WorkspaceModels
				syncOnMount
				showSyncControl={false}
				onForbidden={onForbidden}
				reloadKey={reloadKey}
			/>
		</>
	);
}

export default function ModelOnboardingPage() {
	const [isContinuing, setIsContinuing] = useState(false);
	const [billing, setBilling] = useState<Billing>("key");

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
				description="Pay for tokens with a provider API key or an Ollama endpoint, or sign in with your own Claude or ChatGPT subscription. Then choose which models your workspace can use. Credentials are encrypted before they are stored."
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
						onBillingChange={setBilling}
						onForbidden={continueToAgents}
					/>
				</Suspense>

				<button
					type="button"
					disabled={isContinuing}
					aria-busy={isContinuing}
					onClick={continueToAgents}
					className="mt-1.5 flex cursor-pointer items-center justify-center gap-2 rounded-md bg-foreground p-3.5 text-center text-[15px] font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-60"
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
