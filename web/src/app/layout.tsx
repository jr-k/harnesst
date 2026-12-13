import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { ThemeProvider } from "next-themes";
import { AppearanceInitializer } from "@/components/providers/appearance-initializer";
import { DialogProvider } from "@/components/providers/dialog-provider";
import { Toaster } from "@/components/ui/sonner";
import { localeDirection } from "@/i18n/config";
import { IntlBridge } from "@/i18n/intl-bridge";
import "./globals.css";

// Harnesst brand fonts (see harnesst-brand-kit/06-typographie):
// - Inter Tight: display (page titles, headings)
// - Inter: all UI and body text
// - JetBrains Mono: eyebrows, field labels, agent names, metadata, code
// next/font only accepts literal options, so each loader spells out its
// subsets. Arabic, Devanagari, Thai and CJK text falls back to system fonts.
const interTight = Inter_Tight({
	variable: "--font-inter-tight",
	subsets: ["latin", "latin-ext", "cyrillic", "greek", "vietnamese"],
	weight: ["500", "600", "700"],
});

const inter = Inter({
	variable: "--font-inter",
	subsets: ["latin", "latin-ext", "cyrillic", "greek", "vietnamese"],
});

const jetbrainsMono = JetBrains_Mono({
	variable: "--font-jetbrains-mono",
	subsets: ["latin", "latin-ext", "cyrillic", "greek", "vietnamese"],
	weight: ["400", "500", "600"],
});

export async function generateMetadata(): Promise<Metadata> {
	const t = await getTranslations("misc");
	return {
		...baseMetadata,
		description: t("appDescription"),
	};
}

const baseMetadata: Metadata = {
	title: "Harnesst",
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

export default async function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	const locale = await getLocale();
	return (
		<html
			lang={locale}
			dir={localeDirection(locale)}
			className="h-full"
			suppressHydrationWarning
		>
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
				<NextIntlClientProvider>
					<IntlBridge />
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
				</NextIntlClientProvider>
			</body>
		</html>
	);
}
