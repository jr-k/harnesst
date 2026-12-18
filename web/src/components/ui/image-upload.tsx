"use client";

import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import {
	useEffect,
	useId,
	useMemo,
	useState,
	type DragEvent as ReactDragEvent,
	type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export function ImageFilePreview({
	file,
	className,
}: {
	file: File;
	className?: string;
}) {
	const url = useMemo(() => URL.createObjectURL(file), [file]);
	useEffect(
		() => () => {
			URL.revokeObjectURL(url);
		},
		[url],
	);
	// Browser-direct request keeps the session cookie; Next's optimizer does not.
	// eslint-disable-next-line @next/next/no-img-element
	return <img src={url} alt="" className={cn("size-full object-cover", className)} />;
}

function hasFiles(event: DragEvent | ReactDragEvent) {
	return Boolean(event.dataTransfer?.types.includes("Files"));
}

function matchesAccept(file: File, accept: string) {
	const patterns = accept
		.split(",")
		.map((pattern) => pattern.trim().toLowerCase())
		.filter(Boolean);
	if (patterns.length === 0) return true;
	const name = file.name.toLowerCase();
	const type = file.type.toLowerCase();
	return patterns.some((pattern) => {
		if (pattern.startsWith(".")) return name.endsWith(pattern);
		if (pattern.endsWith("/*")) return type.startsWith(pattern.slice(0, -1));
		return type === pattern;
	});
}

function useFileDragActive(enabled: boolean) {
	const [active, setActive] = useState(false);

	useEffect(() => {
		if (!enabled) return;
		// dragenter/dragleave fire for every element crossed; count the depth
		// so the drop zone doesn't flicker while the pointer moves.
		let depth = 0;
		const reset = () => {
			depth = 0;
			setActive(false);
		};
		const onDragEnter = (event: DragEvent) => {
			if (!hasFiles(event)) return;
			depth += 1;
			setActive(true);
		};
		const onDragLeave = (event: DragEvent) => {
			if (!hasFiles(event)) return;
			depth = Math.max(0, depth - 1);
			if (depth === 0) setActive(false);
		};
		// Runs after every other handler: a drop no zone claimed must not make
		// the browser navigate to the file and discard the form.
		const onDragOver = (event: DragEvent) => {
			if (!hasFiles(event) || event.defaultPrevented) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
		};
		const onDrop = (event: DragEvent) => {
			if (hasFiles(event) && !event.defaultPrevented) event.preventDefault();
			reset();
		};

		window.addEventListener("dragenter", onDragEnter);
		window.addEventListener("dragleave", onDragLeave);
		window.addEventListener("dragover", onDragOver);
		window.addEventListener("drop", onDrop);
		window.addEventListener("dragend", reset);
		return () => {
			window.removeEventListener("dragenter", onDragEnter);
			window.removeEventListener("dragleave", onDragLeave);
			window.removeEventListener("dragover", onDragOver);
			window.removeEventListener("drop", onDrop);
			window.removeEventListener("dragend", reset);
		};
	}, [enabled]);

	return enabled && active;
}

interface ImageUploadProps {
	currentUrl?: string | null;
	file: File | null;
	removed?: boolean;
	onFileChange: (file: File | null) => void;
	onRemove: () => void;
	label?: string;
	disabled?: boolean;
	removable?: boolean;
	previewShape?: "circle" | "rounded";
	accept?: string;
	hint?: ReactNode;
	previewContainerClassName?: string;
	previewImageClassName?: string;
	className?: string;
}

export function ImageUpload({
	currentUrl,
	file,
	removed = false,
	onFileChange,
	onRemove,
	label,
	disabled = false,
	removable = true,
	previewShape = "rounded",
	accept = "image/jpeg,image/png,image/webp",
	hint,
	previewContainerClassName,
	previewImageClassName,
	className,
}: ImageUploadProps) {
	const t = useTranslations("ui.imageUpload");
	const tc = useTranslations("common");
	const inputId = useId();
	const source = !removed ? currentUrl : null;
	const isDragging = useFileDragActive(!disabled);
	const [isOver, setIsOver] = useState(false);

	return (
		<div className={cn("relative flex items-center gap-3 rounded-[10px]", className)}>
			{isDragging && (
				<div
					onDragOver={(event) => {
						if (!hasFiles(event)) return;
						event.preventDefault();
						event.dataTransfer.dropEffect = "copy";
						setIsOver(true);
					}}
					onDragLeave={() => {
						setIsOver(false);
					}}
					onDrop={(event) => {
						if (!hasFiles(event)) return;
						event.preventDefault();
						setIsOver(false);
						const dropped = Array.from(event.dataTransfer.files).find((candidate) =>
							matchesAccept(candidate, accept),
						);
						if (dropped) onFileChange(dropped);
					}}
					className={cn(
						"absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[inherit] border-[1.5px] border-dashed bg-card/95 text-[12.5px] font-semibold transition-colors",
						isOver
							? "border-solid border-primary text-primary"
							: "border-input text-meta dark:border-white/20 dark:text-panel-dim",
					)}
				>
					<Upload className="pointer-events-none size-4" />
					<span className="pointer-events-none">{t("dropHere")}</span>
				</div>
			)}
			<div
				className={cn(
					"flex size-16 shrink-0 items-center justify-center overflow-hidden border border-input bg-hover dark:bg-white/5",
					previewShape === "circle" ? "rounded-full" : "rounded-[14px]",
					previewContainerClassName,
				)}
			>
				{file ? (
					<ImageFilePreview
						file={file}
						className={cn(
							previewShape === "circle" && "rounded-full",
							previewImageClassName,
						)}
					/>
				) : source ? (
					// Browser-direct request keeps the session cookie; Next's optimizer does not.
					// eslint-disable-next-line @next/next/no-img-element
					<img
						key={source}
						src={source}
						alt=""
						className={cn(
							"size-full object-cover",
							previewShape === "circle" && "rounded-full",
							previewImageClassName,
						)}
					/>
				) : (
					<ImagePlus className="size-5 text-meta dark:text-panel-dim" />
				)}
			</div>
			<div className="flex min-w-0 flex-col gap-1.5">
				<span className="text-[13px] font-semibold text-foreground">
					{label ?? t("label")}
				</span>
				<span className="text-[11.5px] text-meta dark:text-panel-dim">
					{hint === undefined ? t("hint") : hint}
				</span>
				<div className="flex items-center gap-2">
					<label
						htmlFor={inputId}
						className={cn(
							"cursor-pointer rounded-[7px] border border-input bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-border-hover dark:border-white/10 dark:bg-white/[0.03] dark:text-foreground dark:hover:border-white/20",
							disabled && "pointer-events-none opacity-50",
						)}
					>
						{file || source ? t("replace") : tc("upload")}
					</label>
					<input
						id={inputId}
						type="file"
						accept={accept}
						disabled={disabled}
						className="sr-only"
						onChange={(event) => {
							onFileChange(event.target.files?.[0] ?? null);
							event.target.value = "";
						}}
					/>
					{(file || (source && removable)) && (
						<button
							type="button"
							disabled={disabled}
							onClick={onRemove}
							className="flex cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1.5 text-[12px] font-semibold text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50"
						>
							<Trash2 className="size-3" />
							{tc("remove")}
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
