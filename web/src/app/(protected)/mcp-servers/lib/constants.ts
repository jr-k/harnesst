export const DEFAULT_ICON = "https://cdn.harnesst.run/assets/icons/mcp.png";

// Servers added before the move to cdn.harnesst.run keep their stored icon URL.
const CDN_HOSTS = [
	"cdn.harnesst.run",
	"pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev",
	"pub-fee562950db945e0af49322d187f2a02.r2.dev",
];

/** Servers whose icon is hosted on our CDN come from the official catalog. */
export function isOfficialIcon(url?: string | null): boolean {
	return url ? CDN_HOSTS.some((host) => url.includes(host)) : false;
}

export const slugify = (name: string) =>
	name.trim().toLowerCase().replace(/\s+/g, "-") || "…";
