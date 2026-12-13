"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import { SettingsRow, SettingsSection } from "./settings-ui";

/** Admins: whether members' computers, connected from the desktop app, join their runs here. */
export default function WorkspaceComputerAccess() {
	const t = useTranslations("settings.workspaceComputers");
	const hydrate = useWorkspacesStore((state) => state.hydrate);
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);
	const updateWorkspace = useWorkspacesStore((state) => state.updateWorkspace);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		void hydrate();
	}, [hydrate]);

	const save = async (computersEnabled: boolean) => {
		if (!workspace) return;
		setSaving(true);
		setError(null);
		try {
			await updateWorkspace(workspace.id, { computersEnabled });
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, t("error")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection title={t("title")} className="mt-8">
			<SettingsRow
				title={t("allow")}
				description={
					error ??
					t("description")
				}
				descriptionTone={error ? "error" : "default"}
				control={
					<Switch
						aria-label={t("allow")}
						checked={workspace?.computersEnabled ?? true}
						disabled={!workspace || saving}
						onCheckedChange={(checked) => {
							void save(checked);
						}}
					/>
				}
			/>
		</SettingsSection>
	);
}
