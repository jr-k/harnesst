import { useEffect } from "react";
import { useWorkspacesStore } from "@/stores/workspaces-store";

/** How models may be paid for in the active workspace, as set by the instance owner. */
export function useModelAccess() {
	const hydrate = useWorkspacesStore((state) => state.hydrate);
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);

	useEffect(() => {
		void hydrate();
	}, [hydrate]);

	return {
		workspace,
		apiKeysEnabled: workspace?.apiKeysEnabled ?? true,
		subscriptionsEnabled: workspace?.subscriptionsEnabled ?? true,
	};
}
