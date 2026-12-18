import { useEffect } from "react";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";

/** How models may be paid for in the active workspace, as set by the instance
 * owner, and what the current user may use once an admin's per-user choice
 * (which wins over the workspace's) is applied. */
export function useModelAccess() {
	const hydrate = useWorkspacesStore((state) => state.hydrate);
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);
	const userAccess = useUserStore((state) => state.user?.modelAccess ?? null);

	useEffect(() => {
		void hydrate();
	}, [hydrate]);

	const apiKeysEnabled = workspace?.apiKeysEnabled ?? true;
	const subscriptionsEnabled = workspace?.subscriptionsEnabled ?? true;
	return {
		workspace,
		apiKeysEnabled,
		subscriptionsEnabled,
		canUseApiKeys: userAccess ? userAccess !== "account" : apiKeysEnabled,
		canUseSubscriptions: userAccess ? userAccess !== "api_key" : subscriptionsEnabled,
		apiKeysLockedByAdmin: userAccess === "account",
		subscriptionsLockedByAdmin: userAccess === "api_key",
	};
}
