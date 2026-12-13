import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

interface SearchBarProps {
	placeholder?: string;
	value: string;
	onChange: (value: string) => void;
	className?: string;
	hint?: string;
	focusOnModK?: boolean;
}

export function SearchBar({
	placeholder,
	value,
	onChange,
	className = "",
	hint,
	focusOnModK = false,
}: SearchBarProps) {
	const t = useTranslations("ui");
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (!focusOnModK) return;

		const handleKeyDown = (event: KeyboardEvent) => {
			if (
				(event.metaKey || event.ctrlKey) &&
				event.key.toLowerCase() === "k"
			) {
				const input = inputRef.current;
				if (!input || input.offsetParent === null) return;
				event.preventDefault();
				input.focus();
				input.select();
			}
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [focusOnModK]);

	return (
		<div className={`relative ${className}`}>
			<Search className="absolute left-3 top-1/2 size-[14px] -translate-y-1/2 text-meta dark:text-panel-dim" />
			<input
				ref={inputRef}
				type="text"
				placeholder={placeholder ?? t("searchPlaceholder")}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
				}}
				className={`h-9 w-full rounded-md border border-input bg-card pl-9 ${hint ? "pr-3 lg:pr-12" : "pr-3"} text-[13px] text-foreground shadow-raised outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:bg-white/[0.03] dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.15)]`}
			/>
			{hint && (
				<kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-[5px] border border-border bg-muted px-1.5 py-px font-sans text-[10.5px] font-medium text-label lg:block dark:border-white/10 dark:bg-white/[0.06] dark:text-panel-dim">
					{hint}
				</kbd>
			)}
		</div>
	);
}
