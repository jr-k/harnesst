import {
	FileImage,
	FileSpreadsheet,
	FileText,
	type LucideIcon,
	Presentation,
} from "lucide-react";
import type { useTranslations } from "next-intl";

import { formatBytes } from "@/app/(protected)/skills/lib/skill-form";
import type { ProjectContextFileSummary } from "@/types/projects";

export type DocumentFormat = "pdf" | "word" | "powerpoint" | "excel" | "image" | "text";

const FORMATS: Record<string, DocumentFormat> = {
	"application/pdf": "pdf",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation":
		"powerpoint",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "excel",
};

export function documentFormat(mediaType: string | null | undefined): DocumentFormat {
	if (mediaType?.startsWith("image/")) return "image";
	return (mediaType && FORMATS[mediaType]) || "text";
}

const FORMAT_ICONS: Record<DocumentFormat, LucideIcon> = {
	pdf: FileText,
	word: FileText,
	powerpoint: Presentation,
	excel: FileSpreadsheet,
	image: FileImage,
	text: FileText,
};

export const DOCUMENT_TONE = "text-amber-600 dark:text-amber-500";

export function documentIcon(mediaType: string | null | undefined): LucideIcon {
	return FORMAT_ICONS[documentFormat(mediaType)];
}

type T = ReturnType<typeof useTranslations<"projects.document">>;

/** Format, size and page count, for a file header. */
export function documentMeta(
	file: Pick<ProjectContextFileSummary, "mediaType" | "pageCount" | "size">,
	t: T,
): string[] {
	const format = documentFormat(file.mediaType);
	const parts = [t(`formats.${format}`), formatBytes(file.size)];
	if (file.pageCount) {
		parts.push(
			format === "powerpoint"
				? t("slides", { count: file.pageCount })
				: format === "excel"
					? t("sheets", { count: file.pageCount })
					: t("pages", { count: file.pageCount }),
		);
	}
	return parts;
}
