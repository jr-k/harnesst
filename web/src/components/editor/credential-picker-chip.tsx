"use client";

import { ChevronDown, KeyRound, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useModelsStore } from "@/stores/models-store";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import type { ModelCredentialSource } from "@/types/models";

interface CredentialPickerChipProps {
	modelId: string | null;
	/** Stored choice; null = the subscription when it serves the model. */
	value: ModelCredentialSource | null;
	onChange: (source: ModelCredentialSource | null) => void;
}

/** Which credential pays for a model; hidden unless both serve it. */
export function CredentialPickerChip({
	modelId,
	value,
	onChange,
}: CredentialPickerChipProps) {
	const t = useTranslations("editor.credential");
	// The fallback stays out of the selector: a new array on every read makes
	// the store re-render forever when the model is no longer in the list.
	const sources =
		useModelsStore(
			(state) =>
				state.models.find((candidate) => candidate.id === modelId)
					?.credentialSources,
		) ?? [];

	if (!(sources.includes("api_key") && sources.includes("account"))) {
		return null;
	}

	const effective = value ?? "account";
	const Icon = effective === "api_key" ? KeyRound : UserRound;

	return (
		<DropdownMenu
			align="start"
			className="[&_[role=menuitem]+[role=menuitem]]:mt-0.5"
			items={[
				{ sectionLabel: t("label") },
				{
					label: t("account"),
					description: t("accountDescription"),
					active: effective === "account",
					onClick: () => {
						onChange(null);
					},
				},
				{
					label: t("apiKey"),
					description: t("apiKeyDescription"),
					active: effective === "api_key",
					onClick: () => {
						onChange("api_key");
					},
				},
			]}
			trigger={
				<button type="button" aria-label={t("label")}>
					<span className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-hover px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-hover dark:bg-white/5 dark:hover:bg-white/10">
						<Icon className="size-3.5 shrink-0 text-meta dark:text-panel-dim" />
						<span className="truncate">
							{effective === "api_key" ? t("apiKey") : t("account")}
						</span>
						<ChevronDown className="size-[15px] shrink-0 text-faint" />
					</span>
				</button>
			}
		/>
	);
}
