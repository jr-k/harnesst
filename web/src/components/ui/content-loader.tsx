import { cn } from "@/lib/utils";

/** Spinner for a region of the page still waiting on its data. */
export function ContentLoader({
	label = "Loading",
	className,
}: {
	label?: string;
	className?: string;
}) {
	return (
		<div
			role="status"
			aria-live="polite"
			aria-label={label}
			className={cn("flex min-h-48 flex-1 items-center justify-center", className)}
		>
			<span className="size-7 animate-spin rounded-full border-2 border-brand/15 border-t-brand motion-reduce:animate-none dark:border-white/10 dark:border-t-panel-terminal" />
		</div>
	);
}
