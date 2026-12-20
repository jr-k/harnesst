"use client";

import {
	ArrowUpRight,
	Download,
	Eye,
	FileCode,
	Loader2,
	TextQuote,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	projectContextOriginalUrl,
	readProjectContextOriginal,
} from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import type { ProjectContextFile } from "@/types/projects";
import { documentFormat } from "./context-document-format";
import { basename } from "./context-tree";
import { MarkdownPreview } from "./markdown-view";

// Lazy: the viewers pull in shiki and the slide renderer, and sit in the
// artifact workspace's import graph, which reaches back to this file.
const ArtifactViewer = lazy(() =>
	import("@/components/artifacts/viewers").then((module) => ({
		default: module.ArtifactViewer,
	})),
);

// Text files a browser renders as something other than their source.
const RENDERED_TEXT = new Set(["text/csv", "text/html"]);

type View = "preview" | "text";

function views(file: ProjectContextFile): View[] {
	const format = documentFormat(file.mediaType);
	const hasText = file.content.trim() !== "";
	switch (format) {
		case "pdf":
		case "powerpoint":
			return hasText ? ["preview", "text"] : ["preview"];
		case "text":
			return RENDERED_TEXT.has(file.mediaType ?? "") ? ["preview", "text"] : ["preview"];
		case "image":
			return ["preview"];
		default:
			return ["text"];
	}
}

/** An uploaded file, read only: shown as the browser or the artifact viewers
 *  render it, beside the text the agent reads. */
export function DocumentView({
	file,
	className,
}: {
	file: ProjectContextFile;
	className?: string;
}) {
	const t = useTranslations("projects.document");
	const format = documentFormat(file.mediaType);
	const url = projectContextOriginalUrl(file.id, file.revision);
	const available = views(file);
	const [chosen, setChosen] = useState<View>(available[0]);
	const view = available.includes(chosen) ? chosen : available[0];
	// Browsers show PDFs, images and text; Office files download.
	const downloads = format === "word" || format === "powerpoint" || format === "excel";
	const hint =
		format === "image"
			? t("imageHint")
			: format === "text"
				? t("textHint")
				: format === "powerpoint"
					? t("presentationHint")
					: format !== "pdf"
						? t("convertedHint")
						: file.content.trim()
							? t("pdfHint")
							: t("noTextHint");

	return (
		<div className={cn("flex min-h-0 flex-1 flex-col", className)}>
			<div className="flex shrink-0 items-center gap-3 border-b border-hairline px-3 py-2 dark:border-white/[0.06]">
				{available.length > 1 && (
					<ViewToggle value={view} source={format === "text"} onChange={setChosen} />
				)}
				<p className="min-w-0 flex-1 text-[11.5px] leading-4 text-meta dark:text-panel-dim">
					{hint}
				</p>
				<a
					href={url}
					target={downloads ? undefined : "_blank"}
					rel="noopener noreferrer"
					download={downloads ? basename(file.path) : undefined}
					className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-input bg-card px-2.5 text-[12px] font-medium text-foreground transition-colors hover:border-border-hover dark:border-white/10 dark:bg-white/[0.05]"
				>
					{downloads ? (
						<Download className="size-3.5" />
					) : (
						<ArrowUpRight className="size-3.5" />
					)}
					{downloads ? t("download") : t("openOriginal")}
				</a>
			</div>
			<div className="flex min-h-[420px] flex-1 flex-col overflow-auto">
				<Suspense fallback={<Loading />}>
					{view === "text" ? (
						format === "text" ? (
							<TextPreview file={file} asSource />
						) : (
							<MarkdownPreview
								content={file.content}
								emptyLabel={t("noText")}
								className="rounded-none border-0 bg-transparent px-5 py-4"
							/>
						)
					) : format === "image" ? (
						<ImagePreview key={url} url={url} name={basename(file.path)} />
					) : format === "text" ? (
						<TextPreview file={file} />
					) : (
						<OriginalPreview key={url} file={file} />
					)}
				</Suspense>
			</div>
		</div>
	);
}

function ViewToggle({
	value,
	source,
	onChange,
}: {
	value: View;
	// The text view of a text file is its source, not extracted text.
	source: boolean;
	onChange: (value: View) => void;
}) {
	const t = useTranslations("projects.document");
	return (
		<div className="inline-flex h-7 shrink-0 rounded-[8px] border border-input bg-hover/60 p-0.5 dark:border-white/10 dark:bg-white/[0.04]">
			{[
				{ value: "preview" as const, label: t("views.preview"), icon: Eye },
				{
					value: "text" as const,
					label: source ? t("views.source") : t("views.text"),
					icon: source ? FileCode : TextQuote,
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
						"flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[12px] font-medium whitespace-nowrap transition-colors",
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

function ImagePreview({ url, name }: { url: string; name: string }) {
	const t = useTranslations("projects.document");
	const [failed, setFailed] = useState(false);
	return (
		<div className="flex flex-1 items-center justify-center bg-[repeating-conic-gradient(var(--color-hover)_0%_25%,transparent_0%_50%)] [background-size:20px_20px] p-6">
			{failed ? (
				<p className="max-w-sm rounded-[8px] border border-border bg-card px-5 py-4 text-center text-[12.5px] text-meta">
					{t("imageFailed")}
				</p>
			) : (
				// eslint-disable-next-line @next/next/no-img-element
				<img
					src={url}
					alt={name}
					onError={() => {
						setFailed(true);
					}}
					className="max-h-full max-w-full object-contain"
				/>
			)}
		</div>
	);
}

function Loading() {
	const t = useTranslations("projects.document");
	return (
		<div
			role="status"
			className="flex flex-1 flex-col items-center justify-center gap-2.5 text-[12.5px] text-meta"
		>
			<Loader2 className="size-5 animate-spin text-brand" />
			<span>{t("loading")}</span>
		</div>
	);
}

/** A text file is its own text: no request needed. */
function TextPreview({
	file,
	asSource = false,
}: {
	file: ProjectContextFile;
	asSource?: boolean;
}) {
	const bytes = useMemo(
		() => new TextEncoder().encode(file.content).buffer as ArrayBuffer,
		[file.content],
	);
	return (
		<ArtifactViewer
			artifact={{
				filename: basename(file.path),
				mime_type: asSource ? "text/plain" : (file.mediaType ?? "text/plain"),
			}}
			bytes={bytes}
		/>
	);
}

/** A PDF in the browser's own viewer, a presentation slide by slide. */
function OriginalPreview({ file }: { file: ProjectContextFile }) {
	const t = useTranslations("projects.document");
	const tc = useTranslations("common");
	const [bytes, setBytes] = useState<ArrayBuffer>();
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		const controller = new AbortController();
		void readProjectContextOriginal(file.id, file.revision, controller.signal)
			.then(setBytes)
			.catch(() => {
				if (!controller.signal.aborted) setFailed(true);
			});
		return () => {
			controller.abort();
		};
	}, [file.id, file.revision, attempt]);
	if (failed)
		return (
			<div
				role="alert"
				className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[12.5px] text-meta"
			>
				<p>{t("previewFailed")}</p>
				<Button
					variant="outline"
					size="sm"
					onClick={() => {
						setFailed(false);
						setAttempt((value) => value + 1);
					}}
				>
					{tc("retry")}
				</Button>
			</div>
		);
	if (!bytes) return <Loading />;
	return (
		<ArtifactViewer
			artifact={{ filename: basename(file.path), mime_type: file.mediaType ?? "" }}
			bytes={bytes}
		/>
	);
}
