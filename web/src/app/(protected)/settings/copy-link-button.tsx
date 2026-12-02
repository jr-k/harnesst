"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { settingsButtonClass } from "./settings-ui";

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
			className={settingsButtonClass}
			aria-label={`Copy ${command}`}
		>
			{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
			{copied ? "Copied" : "Copy"}
		</button>
	);
}
