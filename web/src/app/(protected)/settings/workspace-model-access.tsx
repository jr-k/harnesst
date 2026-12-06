"use client";

import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useModelAccess } from "@/hooks/use-model-access";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useModelsStore } from "@/stores/models-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { WorkspacePatch } from "@/types/workspaces";
import { SettingsRow, SettingsSection } from "./settings-ui";

/** Instance owner only: which ways of paying for models this workspace allows. */
export default function WorkspaceModelAccess() {
	const { workspace, apiKeysEnabled, subscriptionsEnabled } = useModelAccess();
	const updateWorkspace = useWorkspacesStore((state) => state.updateWorkspace);
	const refreshModels = useModelsStore((state) => state.refreshModels);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const save = async (patch: WorkspacePatch) => {
		if (!workspace) return;
		setSaving(true);
		setError(null);
		try {
			await updateWorkspace(workspace.id, patch);
			await refreshModels().catch(() => undefined);
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, "Could not update the billing methods."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection
			title="Billing methods"
			description="How models can be paid for in this workspace. Turning a method off keeps its keys and connected plans, they are just not used."
		>
			<SettingsRow
				title="Workspace API keys"
				description="Provider API keys and Ollama, paid by the workspace."
				control={
					<Switch
						aria-label="Allow workspace API keys"
						checked={apiKeysEnabled}
						disabled={!workspace || saving || (apiKeysEnabled && !subscriptionsEnabled)}
						onCheckedChange={(checked) => {
							void save({ apiKeysEnabled: checked });
						}}
					/>
				}
			/>
			<SettingsRow
				title="Member subscriptions"
				description="Each member runs models on their own Claude or ChatGPT plan."
				control={
					<Switch
						aria-label="Allow member subscriptions"
						checked={subscriptionsEnabled}
						disabled={!workspace || saving || (subscriptionsEnabled && !apiKeysEnabled)}
						onCheckedChange={(checked) => {
							void save({ subscriptionsEnabled: checked });
						}}
					/>
				}
			/>
			{error && <p className="px-4 py-3 text-[12.5px] text-destructive">{error}</p>}
		</SettingsSection>
	);
}
