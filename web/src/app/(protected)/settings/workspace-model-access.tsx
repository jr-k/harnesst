"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { useModelAccess } from "@/hooks/use-model-access";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useModelsStore } from "@/stores/models-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { WorkspacePatch } from "@/types/workspaces";
import { SettingsRow, SettingsSection } from "./settings-ui";

/** Instance owner only: which ways of paying for models this workspace allows. */
export default function WorkspaceModelAccess() {
	const t = useTranslations("settings.workspaceModelAccess");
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
			setError(getApiErrorMessage(caught, t("error")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection
			title={t("title")}
			description={t("description")}
		>
			<SettingsRow
				title={t("apiKeys.title")}
				description={t("apiKeys.description")}
				control={
					<Switch
						aria-label={t("apiKeys.label")}
						checked={apiKeysEnabled}
						disabled={!workspace || saving || (apiKeysEnabled && !subscriptionsEnabled)}
						onCheckedChange={(checked) => {
							void save({ apiKeysEnabled: checked });
						}}
					/>
				}
			/>
			<SettingsRow
				title={t("subscriptions.title")}
				description={t("subscriptions.description")}
				control={
					<Switch
						aria-label={t("subscriptions.label")}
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
