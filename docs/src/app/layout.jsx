import { Footer, Layout, Navbar, ThemeSwitch } from "nextra-theme-docs";
import { Head } from "nextra/components";
import { getPageMap } from "nextra/page-map";
import "nextra-theme-docs/style.css";
import "./globals.css";
import { withBasePath } from "../lib/base-path";

export const metadata = {
	metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
	title: {
		template: "%s – Harnesst",
		default: "Harnesst – Open-Source Web MCP Client",
	},
	description:
		"Host and share MCP-powered AI assistants for your team. Open-source, self-hosted.",
	applicationName: "Harnesst",
	icons: {
		icon: [
			{ url: withBasePath("/favicon.ico"), sizes: "48x48" },
			{ url: withBasePath("/favicon.svg"), type: "image/svg+xml" },
		],
		apple: withBasePath("/apple-touch-icon.png"),
	},
	openGraph: {
		images: [
			{
				url: withBasePath("/og-image.png"),
				width: 1200,
				height: 630,
				alt: "Harnesst",
			},
		],
	},
	twitter: {
		card: "summary_large_image",
		images: [withBasePath("/og-image.png")],
	},
};

export default async function RootLayout({ children }) {
	const navbar = (
		<Navbar
			logo={
				<span
					style={{
						display: "inline-flex",
						alignItems: "center",
						gap: "0.75rem",
					}}
				>
					<img
						src={withBasePath("/logo-horizontal.svg")}
						alt="Harnesst"
						className="logo-light"
						style={{ height: "1.375rem" }}
					/>
					<img
						src={withBasePath("/logo-horizontal-dark.svg")}
						alt="Harnesst"
						className="logo-dark"
						style={{ height: "1.375rem" }}
					/>
					<span className="hn-version-chip">v2026.x</span>
				</span>
			}
			projectLink="https://github.com/jr-k/harnesst"
		>
			<ThemeSwitch lite />
		</Navbar>
	);
	const pageMap = await getPageMap();
	return (
		<html lang="en" dir="ltr" suppressHydrationWarning>
			<Head
				backgroundColor={{
					light: "#ffffff",
					dark: "#000000",
				}}
				color={{
					hue: { light: 32, dark: 33 },
					saturation: { light: 69, dark: 76 },
					lightness: { light: 38, dark: 62 },
				}}
			/>
			<body>
				<Layout
					navbar={navbar}
					footer={
						<Footer
							style={{
								backgroundColor: "transparent",
								borderTop: "1px solid var(--harnesst-sidebar-border)",
								color: "var(--harnesst-muted)",
								fontFamily: "'JetBrains Mono', monospace",
								fontSize: "13px",
								display: "flex",
								justifyContent: "space-between",
								flexWrap: "wrap",
								gap: "0.5rem",
							}}
						>
							<span>
								AGPL-3.0 {new Date().getFullYear()} © Harnesst, built with
								LangGraph + MCP
							</span>
							<span>github.com/jr-k/harnesst</span>
						</Footer>
					}
					editLink="Edit this page on GitHub"
					docsRepositoryBase="https://github.com/jr-k/harnesst/tree/main/docs"
					sidebar={{ defaultMenuCollapseLevel: 1, toggleButton: false }}
					pageMap={pageMap}
				>
					{children}
				</Layout>
			</body>
		</html>
	);
}
