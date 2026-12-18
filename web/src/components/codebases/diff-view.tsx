"use client";

import { useMemo } from "react";

import { cn } from "@/lib/utils";

/** One file's section of a unified diff, keyed by its path. */
export function splitDiff(diff: string): Map<string, string> {
	const sections = new Map<string, string>();
	const parts = diff.split(/^(?=diff --git )/m);
	for (const part of parts) {
		const header = /^diff --git a\/(.+?) b\/(.+)$/m.exec(part);
		if (!header) continue;
		sections.set(header[2], part);
	}
	return sections;
}

function lineClass(line: string): string {
	if (line.startsWith("+++") || line.startsWith("---")) return "text-meta";
	if (line.startsWith("+")) return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
	if (line.startsWith("-")) return "bg-red-500/10 text-red-700 dark:text-red-300";
	if (line.startsWith("@@")) return "bg-sky-500/[0.07] text-sky-700 dark:text-sky-300";
	if (/^(diff --git|index |new file|deleted file|similarity|rename |old mode|new mode|Binary files)/.test(line)) {
		return "text-meta";
	}
	return "text-subtle";
}

export function DiffView({ diff, className }: { diff: string; className?: string }) {
	const lines = useMemo(() => diff.replace(/\n$/, "").split("\n"), [diff]);
	return (
		<pre className={cn("min-w-max py-1 font-mono text-[12px] leading-[19px]", className)}>
			{lines.map((line, index) => (
				<div key={index} className={cn("px-3 whitespace-pre", lineClass(line))}>
					{line || " "}
				</div>
			))}
		</pre>
	);
}
