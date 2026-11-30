"use client";

import { Eye, Pencil } from "lucide-react";

import { MessageResponse } from "@/components/ai-elements/message";
import { cn } from "@/lib/utils";

export type ViewMode = "preview" | "edit";

function OmittedImage() {
	return <span className="text-meta">[Image omitted]</span>;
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
	return (
		<div className="inline-flex h-9 shrink-0 rounded-[8px] border border-border bg-card p-0.5">
			{[
				{ value: "preview" as const, label: "Preview", icon: Eye },
				{
					value: "edit" as const,
					label: canManage ? "Edit" : "Source",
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
						"flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-semibold transition-colors",
						value === option.value
							? "bg-hover text-foreground dark:bg-white/10"
							: "text-meta hover:text-foreground",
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
					{emptyLabel}
					{canManage && " Double-click to edit it."}
				</p>
			)}
		</div>
	);
}
