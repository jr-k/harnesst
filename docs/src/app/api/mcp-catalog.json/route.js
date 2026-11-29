import { parse } from "yaml";

// The canonical catalog file — the same one every harnesst deployment reads
// (backend/app/mcp/servers/settings.py). Fetched at build time because the CDN
// bucket sends no CORS headers; the static site is rebuilt daily to refresh it.
const CATALOG_URL =
	"https://pub-fee562950db945e0af49322d187f2a02.r2.dev/mcp/catalog.yaml";

export const dynamic = "force-static";

export async function GET() {
	try {
		const res = await fetch(CATALOG_URL);
		if (!res.ok) {
			throw new Error(`catalog fetch failed: ${res.status}`);
		}
		const doc = parse(await res.text());
		// Normalize every field to the type the component renders and filters
		// on — a hand-edited catalog entry must never crash the page.
		const servers = (Array.isArray(doc?.servers) ? doc.servers : [])
			.filter((s) => s && typeof s.name === "string" && typeof s.url === "string")
			.map((s) => ({
				name: s.name,
				url: s.url,
				// Absent means the backend's default ("none"); a present but
				// malformed value becomes null so the badge renders UNKNOWN
				// rather than presenting the server as openly accessible.
				authType:
					s.auth_type == null
						? "none"
						: typeof s.auth_type === "string"
							? s.auth_type
							: null,
				iconUrl: typeof s.icon_url === "string" ? s.icon_url : null,
				description: typeof s.description === "string" ? s.description : null,
			}));
		if (servers.length === 0) {
			throw new Error("catalog is empty");
		}
		return Response.json({ servers });
	} catch (error) {
		console.error("MCP catalog unavailable at build time:", error);
		// A static export cannot serve an error status; the page shows its
		// fallback when `servers` is null.
		return Response.json({ servers: null });
	}
}
