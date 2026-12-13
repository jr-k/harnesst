import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Spinner for a region of the page still waiting on its data. */
export function ContentLoader({
	label,
	className,
}: {
	label?: string;
	className?: string;
}) {
	const t = useTranslations("ui");
	return (
		<div
			role="status"
			aria-live="polite"
			aria-label={label ?? t("loading")}
			className={cn("flex min-h-48 flex-1 items-center justify-center", className)}
		>
			<span className="size-7 animate-spin rounded-full border-2 border-brand/15 border-t-brand motion-reduce:animate-none dark:border-white/10 dark:border-t-panel-terminal" />
		</div>
	);
}
