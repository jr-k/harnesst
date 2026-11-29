/* eslint-disable @next/next/no-img-element -- local SVGs, no optimizer needed */
import { cn } from "@/lib/utils";
import { DEFAULT_APP_NAME } from "@/stores/appearance-store";
import type { InstanceAppearance } from "@/types/appearance";

/** True when the workspace still uses the stock Harnesst name and logo. */
export function usesDefaultBranding(
	appearance: Pick<InstanceAppearance, "appName" | "logoRevision">,
): boolean {
	return (
		!appearance.logoRevision && appearance.appName.trim() === DEFAULT_APP_NAME
	);
}

/** The faceted H symbol. Reads on both light and dark backgrounds. */
export function BrandSymbol({ className }: { className?: string }) {
	return (
		<img
			src="/logo.svg"
			alt=""
			aria-hidden="true"
			className={cn("object-contain", className)}
		/>
	);
}

/**
 * The horizontal lockup (symbol + vector logotype), swapped for the dark
 * variant in dark mode. Size it by height; the width follows.
 */
export function BrandLogo({ className }: { className?: string }) {
	return (
		<>
			<img
				src="/logo-horizontal.svg"
				alt={DEFAULT_APP_NAME}
				className={cn("w-auto dark:hidden", className)}
			/>
			<img
				src="/logo-horizontal-dark.svg"
				alt={DEFAULT_APP_NAME}
				className={cn("hidden w-auto dark:block", className)}
			/>
		</>
	);
}
