"use client";

import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export type CheckboxState = boolean | "indeterminate";

interface CheckboxProps {
	checked: CheckboxState;
	onCheckedChange: (
		checked: boolean,
		event: React.MouseEvent<HTMLButtonElement>,
	) => void;
	disabled?: boolean;
	"aria-disabled"?: boolean;
	"aria-label": string;
	className?: string;
}

export function Checkbox({
	checked,
	onCheckedChange,
	disabled = false,
	"aria-disabled": ariaDisabled,
	"aria-label": ariaLabel,
	className,
}: CheckboxProps) {
	const active = checked === true || checked === "indeterminate";

	return (
		<button
			type="button"
			role="checkbox"
			aria-label={ariaLabel}
			aria-checked={checked === "indeterminate" ? "mixed" : checked}
			aria-disabled={ariaDisabled}
			disabled={disabled}
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				if (disabled || ariaDisabled) return;
				onCheckedChange(checked !== true, event);
			}}
			className={cn(
				"flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] border transition-[background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25 focus-visible:ring-offset-2 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 aria-disabled:cursor-not-allowed aria-disabled:opacity-35 aria-disabled:active:scale-100",
				active
					? "border-foreground bg-foreground text-background shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
					: "border-border-hover bg-card text-transparent hover:border-brand/70 dark:border-white/25 dark:bg-card",
				className,
			)}
		>
			{checked === "indeterminate" ? (
				<Minus className="size-3" strokeWidth={2.5} />
			) : (
				<Check
					className={cn("size-3 transition-opacity", checked ? "opacity-100" : "opacity-0")}
					strokeWidth={2.5}
				/>
			)}
		</button>
	);
}
