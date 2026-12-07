"use client";

import { useLayoutEffect, useState } from "react";

const SPLIT_REM = 56;

/**
 * Whether an editor is wide enough for its two columns. The returned ref goes
 * on the `@container/editor` element, whose `@4xl/editor:` variants (56rem)
 * must agree with `SPLIT_REM`.
 */
export function useEditorSplit() {
	const [element, setElement] = useState<HTMLDivElement | null>(null);
	const [split, setSplit] = useState(true);

	useLayoutEffect(() => {
		if (!element) return;
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			const rootSize = Number.parseFloat(
				getComputedStyle(document.documentElement).fontSize,
			);
			setSplit(entry.contentRect.width >= SPLIT_REM * rootSize);
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, [element]);

	return [setElement, split] as const;
}
