"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** The native picker fires on every drag step, and each new color re-renders
 * whatever shows it. */
const CUSTOM_COLOR_DEBOUNCE_MS = 150;

/** Preset colors plus a custom one from the native picker. An empty `value`
 * selects nothing. */
export function ColorSwatches({
	colors,
	value,
	onChange,
	label,
	shape = "round",
	className,
}: {
	colors: string[];
	value: string;
	onChange: (color: string) => void;
	label: string;
	shape?: "round" | "square";
	className?: string;
}) {
	const t = useTranslations("ui.colors");
	const [draft, setDraft] = useState<string | null>(null);
	const pending = useRef<{
		color: string;
		timer: ReturnType<typeof setTimeout>;
	} | null>(null);
	const onChangeRef = useRef(onChange);
	useEffect(() => {
		onChangeRef.current = onChange;
	});
	useEffect(
		() => () => {
			const current = pending.current;
			if (!current) return;
			clearTimeout(current.timer);
			onChangeRef.current(current.color);
		},
		[],
	);

	const commit = () => {
		const current = pending.current;
		if (!current) return;
		pending.current = null;
		onChangeRef.current(current.color);
		setDraft(null);
	};

	const shown = draft ?? value;
	const custom = shown !== "" && !colors.includes(shown);
	const radius = shape === "round" ? "rounded-full" : "rounded-[6px]";
	const innerRadius = shape === "round" ? "rounded-full" : "rounded-[3px]";
	return (
		<div className={cn("flex flex-wrap justify-center gap-2", className)}>
			{colors.map((color) => (
				<button
					key={color}
					type="button"
					aria-label={t("color", { color })}
					aria-pressed={shown === color}
					onClick={() => {
						if (pending.current) clearTimeout(pending.current.timer);
						pending.current = null;
						setDraft(null);
						onChange(color);
					}}
					style={{ backgroundColor: color }}
					className={cn(
						"size-7 cursor-pointer transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						radius,
						shown === color &&
							"ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover",
					)}
				/>
			))}
			<label
				title={t("custom")}
				className={cn(
					"relative size-7 cursor-pointer overflow-hidden bg-[conic-gradient(#e84393,#e17055,#fdcb6e,#00b894,#0984e3,#6c5ce7,#e84393)] transition-transform hover:scale-110",
					radius,
					custom && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover",
				)}
			>
				<span
					className={cn(
						"absolute inset-[5px] border border-white/80",
						innerRadius,
						custom ? "" : "bg-popover",
					)}
					style={custom ? { backgroundColor: shown } : undefined}
				/>
				<input
					type="color"
					value={shown || "#000000"}
					aria-label={label}
					onChange={(event) => {
						const color = event.target.value.toUpperCase();
						setDraft(color);
						if (pending.current) clearTimeout(pending.current.timer);
						pending.current = {
							color,
							timer: setTimeout(commit, CUSTOM_COLOR_DEBOUNCE_MS),
						};
					}}
					className="absolute inset-0 size-full cursor-pointer opacity-0"
				/>
			</label>
		</div>
	);
}
