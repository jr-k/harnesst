import { Search } from "lucide-react";
import { useTranslations } from "next-intl";

interface SearchBarProps {
	placeholder?: string;
	value: string;
	onChange: (value: string) => void;
	className?: string;
}

export function SearchBar({
	placeholder,
	value,
	onChange,
	className = "",
}: SearchBarProps) {
	const t = useTranslations("ui");

	return (
		<div className={`relative ${className}`}>
			<Search className="absolute left-3 top-1/2 size-[14px] -translate-y-1/2 text-meta dark:text-panel-dim" />
			<input
				type="text"
				placeholder={placeholder ?? t("searchPlaceholder")}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
				}}
				className="h-9 w-full rounded-md border border-input bg-card pl-9 pr-3 text-[13px] text-foreground shadow-raised outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:bg-white/[0.03] dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.15)]"
			/>
		</div>
	);
}
