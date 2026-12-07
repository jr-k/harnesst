"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import { SettingsRow, SettingsSection } from "./settings-ui";

/** Admins: whether members' computers, connected from the desktop app, join their runs here. */
export default function WorkspaceComputerAccess() {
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
			setError(getApiErrorMessage(caught, "Could not update this setting."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection title="Members' computers" className="mt-8">
			<SettingsRow
				title="Allow connected computers"
				description={
					error ??
					"Members who open this server in the Harnesst desktop app can let agents run commands and work with files on their own computer. Each member only reaches their own."
				}
				descriptionTone={error ? "error" : "default"}
				control={
					<Switch
						aria-label="Allow connected computers"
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
