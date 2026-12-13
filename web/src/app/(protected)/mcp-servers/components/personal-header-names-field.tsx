"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

interface PersonalHeaderNamesFieldProps {
	names: string[];
	onChange: (names: string[]) => void;
	error?: string;
	inputClassName: string;
	label?: string;
}

/** The header names of a personal custom HTTP server. Only the names live on
 * the server; each user fills in their own values when they connect. */
export function PersonalHeaderNamesField({
	names,
	onChange,
	error,
	inputClassName,
	label,
}: PersonalHeaderNamesFieldProps) {
	const t = useTranslations("mcpServers.personalHeaders");
	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center justify-between gap-3">
				<span className="text-[13px] font-semibold text-foreground">
					{label ?? t("label")}
				</span>
				<button
					type="button"
					onClick={() => {
						onChange([...names, ""]);
					}}
					className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-brand hover:underline dark:text-panel-terminal"
				>
					<Plus className="size-3.5" />
					{t("add")}
				</button>
			</div>
			{names.map((name, index) => (
				<div key={index} className="grid grid-cols-[minmax(0,1fr)_32px] gap-2">
					<input
						aria-label={t("nameLabel", { index: index + 1 })}
						placeholder="Authorization"
						value={name}
						onChange={(event) => {
							const next = event.target.value;
							onChange(
								names.map((current, position) =>
									position === index ? next : current,
								),
							);
						}}
						className={inputClassName}
					/>
					<button
						type="button"
						aria-label={t("remove", { index: index + 1 })}
						onClick={() => {
							onChange(names.filter((_, position) => position !== index));
						}}
						className="flex cursor-pointer items-center justify-center rounded-lg text-meta transition-colors hover:bg-destructive/10 hover:text-destructive"
					>
						<Trash2 className="size-4" />
					</button>
				</div>
			))}
			{error && <span className="text-[12.5px] text-destructive">{error}</span>}
		</div>
	);
}
