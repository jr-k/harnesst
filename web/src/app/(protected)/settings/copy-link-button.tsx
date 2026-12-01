"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyLinkButton({ command }: { command: string }) {
	const [copied, setCopied] = useState(false);

	const copy = async () => {
		await navigator.clipboard.writeText(command);
		setCopied(true);
		window.setTimeout(() => {
			setCopied(false);
		}, 2000);
	};

	return (
		<button
			type="button"
			onClick={() => {
				void copy();
			}}
			className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[6px] bg-foreground px-3 py-1.5 text-[11.5px] font-semibold text-background transition-opacity hover:opacity-90"
			aria-label={`Copy ${command}`}
		>
			{copied ? (
				<Check className="size-3.5" aria-hidden="true" />
			) : (
				<Copy className="size-3.5" aria-hidden="true" />
			)}
			{copied ? "Copied" : "Copy"}
		</button>
	);
}
