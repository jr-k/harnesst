import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { AppearanceInitializer } from "@/components/providers/appearance-initializer";
import { DialogProvider } from "@/components/providers/dialog-provider";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Harnesst brand fonts (see harnesst-brand-kit/06-typographie):
// - Inter Tight: display (page titles, headings)
// - Inter: all UI and body text
// - JetBrains Mono: eyebrows, field labels, agent names, metadata, code
const interTight = Inter_Tight({
	variable: "--font-inter-tight",
	subsets: ["latin"],
	weight: ["500", "600", "700"],
});

const inter = Inter({
	variable: "--font-inter",
	subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
	variable: "--font-jetbrains-mono",
	subsets: ["latin"],
	weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
	title: "Harnesst",
	description: "Platform for building AI-powered assistants",
	applicationName: "Harnesst",
	icons: {
		apple: [
			{
				url: "/apple-touch-icon.png?v=2",
				sizes: "180x180",
				type: "image/png",
			},
		],
	},
	appleWebApp: {
		capable: true,
		title: "Harnesst",
		statusBarStyle: "default",
	},
	formatDetection: {
		telephone: false,
	},
};

export const viewport: Viewport = {
	colorScheme: "light dark",
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#ffffff" },
		{ media: "(prefers-color-scheme: dark)", color: "#000000" },
	],
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" className="h-full" suppressHydrationWarning>
			<head>
				<link
					rel="icon"
					href="/favicon.svg"
					type="image/svg+xml"
					data-workspace-favicon="true"
				/>
			</head>
			<body
				className={`${interTight.variable} ${inter.variable} ${jetbrainsMono.variable} antialiased h-full`}
			>
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange
				>
					<AppearanceInitializer />
					<DialogProvider>{children}</DialogProvider>
					<Toaster />
				</ThemeProvider>
			</body>
		</html>
	);
}
