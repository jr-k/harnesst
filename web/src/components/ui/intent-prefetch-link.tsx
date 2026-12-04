"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import type { ComponentProps } from "react";

/**
 * Prefetches its full route only once the user shows intent, for long lists
 * where prefetching every visible link would flood the server. Toggling
 * `prefetch` on hover is not enough: it waits for the viewport observer.
 */
export function IntentPrefetchLink({
	href,
	onMouseEnter,
	onFocus,
	onTouchStart,
	...props
}: Omit<ComponentProps<typeof Link>, "prefetch" | "href"> & { href: string }) {
	const router = useRouter();
	const prefetch = () => {
		router.prefetch(href, { kind: PrefetchKind.FULL });
	};

	return (
		<Link
			{...props}
			href={href}
			prefetch={false}
			onMouseEnter={(event) => {
				prefetch();
				onMouseEnter?.(event);
			}}
			onFocus={(event) => {
				prefetch();
				onFocus?.(event);
			}}
			onTouchStart={(event) => {
				prefetch();
				onTouchStart?.(event);
			}}
		/>
	);
}
