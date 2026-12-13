import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { SkillSourceStatus } from "@/types/skills";

/**
 * The last sync's outcome as a mono-caps chip. "Not configured" (auth),
 * "permanently broken" (not found / invalid), "nothing pushed yet" (empty)
 * and "temporarily unavailable" never share a label — the API tells them
 * apart by type, the badge by copy. An empty repository used to read as
 * UNREACHABLE, which pointed at the network instead of at the repository.
 */
type BadgeLabel =
	| "synced"
	| "needsToken"
	| "empty"
	| "unreachable"
	| "notFound"
	| "invalid"
	| "neverSynced";

function badgeFor(status: SkillSourceStatus | null): { labelKey: BadgeLabel; className: string } {
	switch (status) {
		case "ok":
			return { labelKey: "synced", className: "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300" };
		case "auth":
			return { labelKey: "needsToken", className: "bg-warning-bg text-warning" };
		case "empty":
			return { labelKey: "empty", className: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body" };
		case "unavailable":
			return { labelKey: "unreachable", className: "bg-warning-bg text-warning" };
		case "not_found":
			return { labelKey: "notFound", className: "bg-[#FBEFED] text-[#B04A3A] dark:bg-[#B04A3A]/15" };
		case "invalid":
			return { labelKey: "invalid", className: "bg-[#FBEFED] text-[#B04A3A] dark:bg-[#B04A3A]/15" };
		case null:
			return { labelKey: "neverSynced", className: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body" };
	}
}

export function SourceStatusBadge({
	status,
	title,
	className,
}: {
	status: SkillSourceStatus | null;
	title?: string | null;
	className?: string;
}) {
	const t = useTranslations("skills.sourceStatus");
	const badge = badgeFor(status);
	return (
		<span
			title={title ?? undefined}
			className={cn(
				"inline-flex shrink-0 items-center whitespace-nowrap rounded-[4px] px-2 py-[3px] text-[9.5px] font-semibold ",
				badge.className,
				className,
			)}
		>
			{t(badge.labelKey)}
		</span>
	);
}
