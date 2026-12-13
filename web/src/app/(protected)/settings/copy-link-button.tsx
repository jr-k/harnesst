"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { settingsButtonClass } from "./settings-ui";

export function CopyLinkButton({ command }: { command: string }) {
	const t = useTranslations("settings.copyLink");
	const tc = useTranslations("common");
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
			aria-label={t("label", { command })}
		>
			{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
			{copied ? tc("copied") : tc("copy")}
		</button>
	);
}
