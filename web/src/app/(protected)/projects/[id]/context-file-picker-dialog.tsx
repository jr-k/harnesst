"use client";

import { useMemo, useState } from "react";
import { Check, FileText, ListChecks, type LucideIcon, Sheet } from "lucide-react";
import { useTranslations } from "next-intl";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { SearchBar } from "@/components/ui/search-bar";
import { handleKeyboardListNavigation } from "@/lib/keyboard-list-navigation";
import { cn } from "@/lib/utils";
import type {
	ProjectContextFileKind,
	ProjectContextFileSummary,
} from "@/types/projects";
import { DOCUMENT_TONE, documentIcon } from "./context-document-format";
import { basename, dirname } from "./context-tree";

export const CONTEXT_KIND_ICONS: Record<
	ProjectContextFileKind,
	{ icon: LucideIcon; tone: string }
> = {
	markdown: { icon: FileText, tone: "text-brand dark:text-panel-terminal" },
	todo: { icon: ListChecks, tone: "text-emerald-600" },
	table: { icon: Sheet, tone: "text-sky-600" },
	document: { icon: FileText, tone: DOCUMENT_TONE },
};

/** A document's icon follows its format. */
export function contextFileIcon(file: {
	kind: ProjectContextFileKind;
	mediaType?: string | null;
}): { icon: LucideIcon; tone: string } {
	return file.kind === "document"
		? { icon: documentIcon(file.mediaType), tone: DOCUMENT_TONE }
		: CONTEXT_KIND_ICONS[file.kind];
}

export function ContextFilePickerDialog({
	open,
	onOpenChange,
	files,
	selectedId,
	onSelect,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	files: ProjectContextFileSummary[];
	selectedId: string | null;
	onSelect: (file: ProjectContextFileSummary) => void;
}) {
	const t = useTranslations("projects.home.picker");
	const tk = useTranslations("projects.kinds");
	const [query, setQuery] = useState("");
	const needle = query.trim().toLocaleLowerCase();
	const shown = useMemo(
		() =>
			files
				.filter((file) => file.path.toLocaleLowerCase().includes(needle))
				.sort((left, right) => left.path.localeCompare(right.path)),
		[files, needle],
	);

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setQuery("");
				onOpenChange(next);
			}}
		>
			<DialogContent
				className="gap-0 p-0 sm:max-w-[520px]"
				onKeyDown={handleKeyboardListNavigation}
			>
				<div className="px-6 pt-6">
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription className="mt-1.5">
						{t("description")}
					</DialogDescription>
				</div>
				<div className="px-6 pt-4 pb-1">
					<SearchBar
						placeholder={t("searchPlaceholder")}
						value={query}
						onChange={setQuery}
					/>
				</div>
				<div
					role="listbox"
					aria-label={t("title")}
					className="max-h-[360px] overflow-y-auto px-3 pt-2 pb-4"
				>
					{shown.map((file) => {
						const { icon: Icon, tone } = contextFileIcon(file);
						const folder = dirname(file.path);
						const selected = file.id === selectedId;
						return (
							<button
								key={file.id}
								type="button"
								role="option"
								aria-selected={selected}
								data-keyboard-option="true"
								title={file.path}
								onClick={() => {
									setQuery("");
									onSelect(file);
								}}
								className="flex w-full cursor-pointer items-center gap-3 rounded-[8px] px-3 py-2 text-left outline-none transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-brand/35 dark:hover:bg-white/5 dark:focus-visible:bg-white/5"
							>
								<Icon className={cn("size-4 shrink-0", tone)} />
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[13px] font-medium text-foreground">
										{basename(file.path)}
									</span>
									<span className="block truncate text-[11.5px] text-meta dark:text-panel-dim">
										{folder ? `${folder} / ${tk(file.kind)}` : tk(file.kind)}
									</span>
								</span>
								{selected && (
									<Check
										aria-label={t("current")}
										className="size-4 shrink-0 text-brand dark:text-panel-terminal"
									/>
								)}
							</button>
						);
					})}
					{shown.length === 0 && (
						<p className="py-8 text-center text-[13px] font-medium text-meta dark:text-panel-dim">
							{t("noMatch")}
						</p>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
