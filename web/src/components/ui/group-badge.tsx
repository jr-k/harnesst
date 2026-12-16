"use client";

import { Folder } from "lucide-react";
import { useTranslations } from "next-intl";

export function GroupBadge({ group }: { group: string }) {
	const t = useTranslations("ui.groupPicker");
	return (
		<span
			title={t("label")}
			className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-[4px] bg-hover px-2.5 py-1 text-[10.5px] font-semibold text-subtle dark:bg-white/10 dark:text-panel-body"
		>
			<Folder className="size-3 shrink-0" />
			<span className="truncate">{group}</span>
		</span>
	);
}
