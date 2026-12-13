"use client";

import { useRef, useState, type ReactNode } from "react";
import { Folder } from "lucide-react";
import { useTranslations } from "next-intl";

import { ColorSwatches } from "@/components/ui/color-swatches";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { AGENT_COLORS } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** A filled folder. `className` carries the default color, which a chosen
 * `color` overrides. */
export function FolderIcon({
	color,
	className,
}: {
	color?: string | null;
	className?: string;
}) {
	return (
		<Folder
			aria-hidden
			fill="currentColor"
			className={cn("shrink-0", className)}
			style={color ? { color } : undefined}
		/>
	);
}

/** Which folder's picker is open. A menu item asks with `request`; the picker
 * opens once that menu has closed (`onMenuCloseAutoFocus` on the menu), since
 * a menu still unmounting would dismiss the drawer or dialog around it. */
export function useFolderColorPicker<Key>() {
	const [coloring, setColoring] = useState<Key | null>(null);
	const pending = useRef<Key | null>(null);
	return {
		coloring,
		setColoring,
		request: (key: Key) => {
			pending.current = key;
		},
		onMenuCloseAutoFocus: (event: Event) => {
			const key = pending.current;
			if (key === null) return;
			pending.current = null;
			event.preventDefault();
			setColoring(key);
		},
	};
}

/** The color picker of one folder, anchored to its row. */
export function FolderColorPopover({
	open,
	onOpenChange,
	color,
	onChange,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	color: string | null;
	onChange: (color: string | null) => void;
	/** The row the picker opens from. */
	children: ReactNode;
}) {
	const t = useTranslations("ui.folderColor");
	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverAnchor asChild>{children}</PopoverAnchor>
			<PopoverContent align="start" className="w-[232px] p-3">
				<p className="mb-3 text-[12px] font-semibold text-foreground">{t("title")}</p>
				<ColorSwatches
					colors={AGENT_COLORS}
					value={color ?? ""}
					onChange={onChange}
					label={t("custom")}
					shape="square"
				/>
				<button
					type="button"
					disabled={!color}
					onClick={() => {
						onChange(null);
					}}
					className="mt-3 w-full cursor-pointer rounded-[7px] border border-input px-2 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:border-border-hover disabled:cursor-default disabled:opacity-40"
				>
					{t("default")}
				</button>
			</PopoverContent>
		</Popover>
	);
}
