"use client";

import Link from "next/link";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";

export default function ProjectError({
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const t = useTranslations("projects.error");
	const tc = useTranslations("common");
	return (
		<div className="flex h-full flex-1 items-center justify-center bg-background px-6">
			<div className="max-w-sm text-center">
				<h1 className="mt-4 font-display text-[20px] font-semibold text-foreground">
					{t("title")}
				</h1>
				<p className="mt-2 text-[12.5px] leading-5 text-meta">
					{t("description")}
				</p>
				<div className="mt-5 flex items-center justify-center gap-2">
					<Link
						href="/"
						className="inline-flex items-center whitespace-nowrap rounded-[7px] border border-input bg-card px-4 py-2 text-[12.5px] font-semibold text-foreground"
					>
						{t("returnToWorkspace")}
					</Link>
					<button
						type="button"
						onClick={reset}
						className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-foreground px-4 py-2 text-[12.5px] font-semibold text-background"
					>
						<RotateCw className="size-3.5" />
						{tc("retry")}
					</button>
				</div>
			</div>
		</div>
	);
}
