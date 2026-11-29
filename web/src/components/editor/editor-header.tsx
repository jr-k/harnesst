import { cn } from "@/lib/utils";

interface EditorHeaderProps {
	title: string;
	/** When set, the title renders as a borderless inline input. */
	onTitleChange?: (title: string) => void;
	titlePlaceholder?: string;
	subtitle?: React.ReactNode;
	actions?: React.ReactNode;
	className?: string;
}

/**
 * Top bar of an explicit-save editor page: page title (optionally
 * editable inline), a subtitle row (status pill, next-run line…), and a
 * right-aligned actions slot.
 */
export function EditorHeader({
	title,
	onTitleChange,
	titlePlaceholder,
	subtitle,
	actions,
	className,
}: EditorHeaderProps) {
	const titleClassName =
		"font-display text-[26px] font-semibold text-foreground leading-tight tracking-[-0.025em] truncate w-full";

	return (
		<div
			className={cn(
				"flex flex-col md:flex-row md:items-center gap-3 md:gap-4",
				className,
			)}
		>
			<div className="flex items-center gap-4 flex-1 min-w-0">
				<div className="flex flex-col overflow-hidden flex-1">
					{onTitleChange ? (
						<input
							type="text"
							value={title}
							onChange={(e) => {
								onTitleChange(e.target.value);
							}}
							placeholder={titlePlaceholder}
							className={cn(
								titleClassName,
								"bg-transparent border-none focus:outline-none focus:ring-0 p-0 placeholder:text-faint dark:placeholder:text-white/30",
							)}
						/>
					) : (
						<h1 className={titleClassName}>
							{title || titlePlaceholder}
						</h1>
					)}
					{subtitle && (
						<div className="flex items-center gap-2.5 mt-1">{subtitle}</div>
					)}
				</div>
			</div>
			{actions && (
				<div className="flex items-center gap-2.5 shrink-0">{actions}</div>
			)}
		</div>
	);
}
