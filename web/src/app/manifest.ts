import type { MetadataRoute } from "next";
import { getTranslations } from "next-intl/server";

const DEFAULT_APP_NAME = "Harnesst";
const DEFAULT_ICONS: MetadataRoute.Manifest["icons"] = [
	{
		src: "/pwa-icon-192.png?v=2",
		sizes: "192x192",
		type: "image/png",
		purpose: "any",
	},
	{
		src: "/pwa-icon-512.png?v=2",
		sizes: "512x512",
		type: "image/png",
		purpose: "any",
	},
	{
		src: "/pwa-icon-maskable-512.png?v=2",
		sizes: "512x512",
		type: "image/png",
		purpose: "maskable",
	},
];

interface AppearanceResponse {
	app_name: string;
	logo_revision: string | null;
}

export const dynamic = "force-dynamic";

async function getAppearance(): Promise<AppearanceResponse> {
	const backendUrl = process.env.BACKEND_URL || "http://localhost:8000";
	try {
		const response = await fetch(`${backendUrl}/appearance/`, {
			cache: "no-store",
		});
		if (!response.ok) throw new Error(`Appearance request failed: ${response.status}`);
		return (await response.json()) as AppearanceResponse;
	} catch {
		return {
			app_name: DEFAULT_APP_NAME,
			logo_revision: null,
		};
	}
}

export default async function manifest(): Promise<MetadataRoute.Manifest> {
	const [appearance, t] = await Promise.all([
		getAppearance(),
		getTranslations("misc"),
	]);
	const name = appearance.app_name.trim() || DEFAULT_APP_NAME;
	const icons = appearance.logo_revision
		? [
				{
					src: `/api/backend/appearance/logo?revision=${encodeURIComponent(appearance.logo_revision)}`,
					sizes: "512x512",
					type: "image/webp",
					purpose: "any" as const,
				},
				{
					src: `/api/backend/appearance/logo?revision=${encodeURIComponent(appearance.logo_revision)}`,
					sizes: "512x512",
					type: "image/webp",
					purpose: "maskable" as const,
				},
			]
		: DEFAULT_ICONS;

	return {
		name,
		short_name: name,
		description: t("manifestDescription"),
		start_url: "/",
		scope: "/",
		display: "standalone",
		launch_handler: { client_mode: ["navigate-existing", "auto"] },
		background_color: "#111111",
		theme_color: "#111111",
		orientation: "any",
		categories: ["productivity", "utilities"],
		icons,
	};
}
