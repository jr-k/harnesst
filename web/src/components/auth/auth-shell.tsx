"use client";

import { BrandLogo, BrandSymbol, usesDefaultBranding } from "@/components/brand-logo";
import { appearanceLogoUrl } from "@/lib/api/resources/appearance";
import { useAppearanceStore } from "@/stores/appearance-store";
import { AuthArt } from "./auth-art";

/**
 * Shared auth layout: branded form column on the left, abstract art panel on
 * the right. Used by /auth and /setup.
 */
export function AuthShell({
	title,
	description,
	footer,
	wide = false,
	children,
}: {
	title: string;
	description: string;
	footer?: React.ReactNode;
	wide?: boolean;
	children: React.ReactNode;
}) {
	const appearance = useAppearanceStore((state) => state.appearance);

	return (
		<div
			className={`flex bg-marketing dark:bg-background ${
				wide ? "h-svh overflow-hidden" : "min-h-full"
			}`}
		>
			{/* Left: form */}
			<div
				className={`flex min-w-0 flex-1 flex-col ${
					wide
						? "h-svh overflow-y-auto [&>:first-child]:mt-8 [&>:last-child]:mb-8 sm:[&>:first-child]:mt-10 sm:[&>:last-child]:mb-10"
						: "py-8 sm:py-10"
				}`}
			>
				<div className="flex items-center gap-2.5 px-6 sm:px-8 lg:px-14">
					{usesDefaultBranding(appearance) ? (
						<BrandLogo className="h-[26px]" />
					) : (
						<>
							{appearance.logoRevision ? (
								// Browser-direct request avoids routing the custom logo through Next's optimizer.
								// eslint-disable-next-line @next/next/no-img-element
								<img
									src={appearanceLogoUrl(appearance.logoRevision)}
									alt=""
									className="size-[25px] rounded-[6px] object-cover"
								/>
							) : (
								<BrandSymbol className="size-[25px] shrink-0" />
							)}
							<span className="font-display text-xl font-semibold tracking-[-0.02em]">
								{appearance.appName}
							</span>
						</>
					)}
				</div>
				<div
					className={`mx-auto flex w-full flex-1 flex-col px-6 sm:px-8 ${
						wide ? "max-w-[760px]" : "max-w-[420px]"
					} ${wide ? "justify-start py-10" : "justify-center py-12 sm:py-10"}`}
				>
					<h1 className="font-display text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] sm:text-[40px] sm:leading-[1.05] sm:tracking-[-0.025em]">
						{title}
					</h1>
					<p className="mt-3 text-[14.5px] leading-[1.6] text-body sm:mt-3.5 sm:text-[15px]">
						{description}
					</p>

					<div className="mt-8 flex flex-col gap-4 sm:mt-9">{children}</div>

					{footer && <p className="mt-7 text-[13.5px] text-label">{footer}</p>}
				</div>
				<div className="flex items-center justify-end px-6 text-[11px] text-meta sm:px-8 lg:px-14">
					<span>AGPL-3.0</span>
				</div>
			</div>

			{/* Right: abstract art panel */}
			<div
				className={`relative hidden w-[46%] flex-none overflow-hidden border-l border-border bg-hover lg:block ${
					wide ? "h-svh" : ""
				}`}
			>
				<AuthArt />
			</div>
		</div>
	);
}
