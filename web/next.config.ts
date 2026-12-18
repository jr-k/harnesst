import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
	reactCompiler: true,
	output: "standalone",
	// The demo recording builds into its own dist dir (npm run demo:web) so
	// `next build` never clobbers the `.next` of a running `next dev`.
	distDir: process.env.NEXT_DIST_DIR ?? ".next",
	images: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "cdn.harnesst.run",
			},
			// Former CDN hosts, still found in stored MCP server icon URLs.
			{
				protocol: "https",
				hostname: "pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev",
			},
			{
				protocol: "https",
				hostname: "pub-fee562950db945e0af49322d187f2a02.r2.dev",
			},
			{
				protocol: "https",
				hostname: "models.dev",
			},
		],
	},
	async rewrites() {
		return [
			{ source: "/docs", destination: "/api/backend/docs" },
			{
				source: "/docs/oauth2-redirect",
				destination: "/api/backend/docs/oauth2-redirect",
			},
			{ source: "/openapi.json", destination: "/api/backend/openapi.json" },
			{ source: "/mcp", destination: "/api/backend/mcp" },
			{ source: "/register", destination: "/api/backend/register" },
			{ source: "/authorize", destination: "/api/backend/authorize" },
			{ source: "/token", destination: "/api/backend/token" },
			{ source: "/revoke", destination: "/api/backend/revoke" },
			{
				source: "/.well-known/:path*",
				destination: "/api/backend/.well-known/:path*",
			},
		];
	},
	async headers() {
		return [
			{
				// Never framed: an HTML artifact's links would otherwise load the
				// signed-in app inside its viewer. The MCP app host and its blank
				// same-origin child are the only framing exceptions.
				source: "/((?!(?:sandbox|mcp-app-frame)\\.html$).*)",
				// A codebase preview (`p--{token}.<host>`, see proxy.ts) is its own
				// origin, framed by the app's Preview tab.
				missing: [{ type: "host" as const, value: "p--[a-f0-9]{24}\\..*" }],
				headers: [
					{ key: "X-Frame-Options", value: "DENY" },
					{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
				],
			},
			...["/sandbox.html", "/mcp-app-frame.html"].map((source) => ({
				source,
				headers: [
					{ key: "X-Frame-Options", value: "SAMEORIGIN" },
					{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
				],
			})),
		];
	},
};

export default withNextIntl(nextConfig);
