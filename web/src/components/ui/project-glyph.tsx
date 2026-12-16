"use client";

import { useState } from "react";
import { Folder } from "lucide-react";

import { projectImageUrl } from "@/lib/api/resources/projects";
import { cn } from "@/lib/utils";
import type { Project } from "@/types/projects";

export type ProjectGlyphSource = Pick<
	Project,
	"id" | "emoji" | "color" | "imageRevision"
>;

/** A project's mark: its image, else its emoji, else its color dot, else a
 *  folder. `className` sizes it (and sets the emoji's font size). */
export function ProjectGlyph({
	project,
	className,
	folderClassName,
}: {
	project: ProjectGlyphSource;
	className?: string;
	folderClassName?: string;
}) {
	const imageUrl = project.imageRevision
		? projectImageUrl(project.id, project.imageRevision)
		: null;
	const [failedUrl, setFailedUrl] = useState<string | null>(null);

	if (imageUrl && failedUrl !== imageUrl) {
		return (
			// Browser-direct request keeps the session cookie; Next's optimizer does not.
			// eslint-disable-next-line @next/next/no-img-element
			<img
				src={imageUrl}
				alt=""
				aria-hidden
				onError={() => {
					setFailedUrl(imageUrl);
				}}
				className={cn("shrink-0 rounded-[4px] object-cover", className)}
			/>
		);
	}
	if (project.emoji) {
		return (
			<span
				aria-hidden
				className={cn(
					"flex shrink-0 items-center justify-center leading-none",
					className,
				)}
			>
				{project.emoji}
			</span>
		);
	}
	if (project.color) {
		return (
			<span
				aria-hidden
				className={cn("flex shrink-0 items-center justify-center", className)}
			>
				<svg viewBox="0 0 24 24" className="size-[70%]" fill={project.color}>
					<path d="M12 0C3 0 0 3 0 12s3 12 12 12 12-3 12-12S21 0 12 0Z" />
				</svg>
			</span>
		);
	}
	return <Folder aria-hidden className={cn("shrink-0", className, folderClassName)} />;
}
