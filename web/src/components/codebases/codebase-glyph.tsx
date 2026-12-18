"use client";

import { useState } from "react";
import { FolderCode, GitBranch } from "lucide-react";

import { codebaseImageUrl } from "@/lib/api/resources/codebases";
import { cn } from "@/lib/utils";
import type { Codebase } from "@/types/codebases";

/** Where the code comes from: the repository without its scheme, or the folder. */
export function codebaseLocation(
	codebase: Pick<Codebase, "source" | "gitUrl" | "localPath">,
): string | null {
	if (codebase.source === "local") return codebase.localPath;
	if (!codebase.gitUrl) return null;
	return codebase.gitUrl
		.replace(/^[a-z]+:\/\//i, "")
		.replace(/^[^@/]+@/, "")
		.replace(/\.git$/, "");
}

/** The repository's web page, from an HTTP(S) or SSH Git URL, without credentials. */
export function codebaseWebUrl(
	codebase: Pick<Codebase, "source" | "gitUrl">,
): string | null {
	if (codebase.source !== "git" || !codebase.gitUrl) return null;
	const url = codebase.gitUrl.trim().replace(/\/$/, "").replace(/\.git$/, "");
	if (/^https?:\/\//i.test(url)) return url.replace(/\/\/[^@/]+@/, "//");
	const ssh = /^(?:ssh:\/\/)?[^@/]+@([^:/]+)[:/](?:\d+\/)?(.+)$/.exec(url);
	return ssh ? `https://${ssh[1]}/${ssh[2]}` : null;
}

export function isGitHubUrl(url: string): boolean {
	try {
		return new URL(url).hostname.replace(/^www\./, "") === "github.com";
	} catch {
		return false;
	}
}

/** A codebase's mark: its image, else its emoji, else its color squircle,
 *  else the icon of its source. `className` sizes it. */
export function CodebaseGlyph({
	codebase,
	className,
	iconClassName,
}: {
	codebase: Pick<Codebase, "id" | "emoji" | "color" | "imageRevision" | "source">;
	className?: string;
	iconClassName?: string;
}) {
	const imageUrl = codebase.imageRevision
		? codebaseImageUrl(codebase.id, codebase.imageRevision)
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
	const Icon = codebase.source === "local" ? FolderCode : GitBranch;
	return (
		<span
			aria-hidden
			className={cn("flex shrink-0 items-center justify-center", className)}
		>
			{codebase.emoji ? (
				<span className="text-[1.15em] leading-none">{codebase.emoji}</span>
			) : codebase.color ? (
				<svg viewBox="0 0 24 24" className="size-[70%]" fill={codebase.color}>
					<path d="M12 0C3 0 0 3 0 12s3 12 12 12 12-3 12-12S21 0 12 0Z" />
				</svg>
			) : (
				<Icon className={cn("size-[18px] text-meta", iconClassName)} />
			)}
		</span>
	);
}
