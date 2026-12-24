"use client";

import { KeyRound, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useModelsStore } from "@/stores/models-store";
import type { ModelCredentialSource } from "@/types/models";
import type { Thread } from "@/types/threads";

/** What the thread's settings resolve to today, for conversations whose calls
 * predate the recording of the credential that paid. */
function expectedSource(
	thread: Thread,
	available: ModelCredentialSource[],
): ModelCredentialSource | null {
	if (available.length === 1) return available[0];
	if (thread.credentialSource) return thread.credentialSource;
	return available.includes("account") ? "account" : null;
}

/** Which credentials paid for a conversation: the subscription, the API key,
 * or both when it switched. Faded when deduced rather than recorded. */
export function ThreadBillingIcon({ thread }: { thread: Thread }) {
	const t = useTranslations("settings.threads");
	const tBilling = useTranslations("chat.composer.billing");
	const tQuota = useTranslations("layout.chatHeader.quota");
	const available = useModelsStore(
		(state) =>
			state.models.find((model) => model.id === thread.modelId)
				?.credentialSources,
	);
	const used = thread.usedCredentialSources ?? [];
	const estimated = used.length === 0;
	const expected = expectedSource(thread, available ?? []);
	const sources = estimated ? (expected ? [expected] : []) : used;
	if (sources.length === 0) return null;

	return (
		<span className="inline-flex items-center gap-1.5 text-meta dark:text-muted-foreground">
			{sources.map((source) => {
				const Icon = source === "api_key" ? KeyRound : UserRound;
				const mode =
					source === "api_key" ? tBilling("apiKey") : tQuota("subscription");
				const label = estimated ? t("billingEstimated", { mode }) : mode;
				return (
					<span
						key={source}
						role="img"
						aria-label={label}
						title={label}
						className={estimated ? "opacity-40" : undefined}
					>
						<Icon className="size-3.5" />
					</span>
				);
			})}
		</span>
	);
}
