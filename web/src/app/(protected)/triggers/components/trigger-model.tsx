"use client";

import { Building2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { getDefaultModel } from "@/lib/utils/get-default-model";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useModelsStore } from "@/stores/models-store";
import type { Trigger } from "@/types/triggers";

/** The model a trigger runs on: its own, else the agent's default while that
 * model is available, else the workspace default, marked with the workspace
 * icon. Renders nothing until the stores can tell which one applies. */
export function TriggerModel({
	trigger,
	className,
}: {
	trigger: Trigger;
	className?: string;
}) {
	const t = useTranslations("triggers.defaultModel");
	const models = useModelsStore((state) => state.models);
	const agent = useAgentsStore((state) =>
		state.agents.find((candidate) => candidate.id === trigger.agentId),
	);

	const agentModel = agent?.defaultModelId
		? models.find((model) => model.id === agent.defaultModelId)
		: undefined;
	const followsWorkspace =
		!trigger.modelId && agent !== undefined && !agentModel;
	const defaultId = followsWorkspace ? getDefaultModel(models) : agentModel?.id;
	const modelId = trigger.modelId ?? defaultId;
	if (!modelId) return null;

	const model = models.find((candidate) => candidate.id === modelId);
	const name = model?.name ?? trigger.modelDisplayName ?? modelId;
	const origin = trigger.modelId
		? null
		: followsWorkspace
			? t("workspace")
			: t("agent");

	return (
		<span
			title={origin ? `${name} (${origin})` : name}
			className={cn("flex min-w-0 items-center gap-1.5", className)}
		>
			{model && (
				<ModelSelectorLogo
					provider={model.chefSlug}
					className="size-3 shrink-0"
				/>
			)}
			<span className="truncate">{name}</span>
			{followsWorkspace && (
				<Building2
					role="img"
					aria-label={t("workspace")}
					className="size-3 shrink-0 text-meta dark:text-panel-dim"
				/>
			)}
		</span>
	);
}
