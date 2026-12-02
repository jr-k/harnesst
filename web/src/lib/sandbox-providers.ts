import type { SandboxProviderType } from "@/types/sandboxes";

export const SANDBOX_PROVIDER_LABELS: Record<SandboxProviderType, string> = {
	opensandbox: "OpenSandbox",
	cloudrun: "Cloud Run",
	daytona: "Daytona",
};

const ICON_BASE = "https://cdn.harnesst.run/assets/icons";

export const SANDBOX_PROVIDER_ICONS: Record<SandboxProviderType, string> = {
	opensandbox: `${ICON_BASE}/opensandbox.png`,
	cloudrun: `${ICON_BASE}/cloudrun.png`,
	daytona: `${ICON_BASE}/daytona.png`,
};
