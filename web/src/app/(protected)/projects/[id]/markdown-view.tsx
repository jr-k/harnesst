"use client";

import { Eye, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";

import { MessageResponse } from "@/components/ai-elements/message";
import { cn } from "@/lib/utils";

export type ViewMode = "preview" | "edit";

function OmittedImage() {
	const t = useTranslations("projects.markdown");
	return <span className="text-meta">{t("imageOmitted")}</span>;
}

export function ModeToggle({
	value,
	canManage,
	onChange,
}: {
	value: ViewMode;
	canManage: boolean;
	onChange: (value: ViewMode) => void;
}) {
	const t = useTranslations("projects.markdown");
	return (
		<div className="inline-flex h-8 shrink-0 rounded-[9px] border border-input bg-hover/60 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
			{[
				{ value: "preview" as const, label: t("preview"), icon: Eye },
				{
					value: "edit" as const,
					label: canManage ? t("edit") : t("source"),
					icon: Pencil,
				},
			].map((option) => (
				<button
					key={option.value}
					type="button"
					aria-pressed={value === option.value}
					onClick={() => {
						onChange(option.value);
					}}
					className={cn(
						"flex cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors",
						value === option.value
							? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
							: "text-subtle hover:text-foreground dark:text-panel-body",
					)}
				>
					<option.icon className="size-3.5" />
					{option.label}
				</button>
			))}
		</div>
	);
}

export function MarkdownPreview({
	content,
	canManage,
	emptyLabel,
	onEdit,
	className,
}: {
	content: string;
	canManage: boolean;
	emptyLabel: string;
	onEdit: () => void;
	className?: string;
}) {
	const t = useTranslations("projects.markdown");
	return (
		<div
			onDoubleClick={() => {
				if (canManage) onEdit();
			}}
			className={cn(
				"flex-1 overflow-y-auto rounded-[9px] border border-border bg-card px-4 py-3 text-[13px] leading-6 text-foreground",
				className,
			)}
		>
			{content.trim() ? (
				<MessageResponse mode="static" components={{ img: OmittedImage }}>
					{content}
				</MessageResponse>
			) : (
				<p className="py-8 text-center text-[11.5px] text-meta">
					{canManage ? t("emptyEditable", { label: emptyLabel }) : emptyLabel}
				</p>
			)}
		</div>
	);
}
