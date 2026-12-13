"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type ToggleState = "always_allow" | "needs_approval" | "disabled";
export const THREE_STATE_TOGGLE_TOOLTIP_ID = "three-state-toggle-tooltip";

const states: {
	id: ToggleState;
	icon: "check" | "hand" | "block";
	labelKey: "alwaysAllow" | "needsApproval" | "disabled";
}[] = [
	{ id: "always_allow", icon: "check", labelKey: "alwaysAllow" },
	{ id: "needs_approval", icon: "hand", labelKey: "needsApproval" },
	{ id: "disabled", icon: "block", labelKey: "disabled" },
];

function CheckIcon() {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M20 6 9 17l-5-5" />
		</svg>
	);
}

function HandIcon() {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
			<path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
			<path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
			<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
		</svg>
	);
}

function BlockIcon() {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<circle cx="12" cy="12" r="10" />
			<path d="m4.9 4.9 14.2 14.2" />
		</svg>
	);
}

const iconMap = {
	check: CheckIcon,
	hand: HandIcon,
	block: BlockIcon,
};

interface ThreeStateToggleProps {
	value: ToggleState | null;
	onChange: (value: ToggleState) => void;
	className?: string;
}

export function ThreeStateToggle({
	value,
	onChange,
	className,
}: ThreeStateToggleProps) {
	const t = useTranslations("ui.toolState");
	const selectedIndex = states.findIndex((s) => s.id === value);

	return (
		<div
			className={cn(
				"relative inline-flex items-center rounded-full bg-hover p-[3px] dark:bg-white/10",
				className,
			)}
		>
			{selectedIndex >= 0 && (
				<div
					className="absolute h-6 w-8 rounded-full bg-card shadow-raised transition-all duration-300 ease-out"
					style={{
						left: `${3 + selectedIndex * 32}px`,
					}}
				/>
			)}

			{states.map((state) => {
				const Icon = iconMap[state.icon];
				const isSelected = value === state.id;

				return (
					<button
						key={state.id}
						type="button"
						onClick={() => {
							onChange(state.id);
						}}
						className={cn(
							"relative z-10 flex h-6 w-8 items-center justify-center rounded-full",
							"transition-colors duration-200 cursor-pointer",
							isSelected
								? "text-foreground"
								: "text-faint hover:text-label dark:text-panel-dim",
						)}
						aria-label={t(state.labelKey)}
						aria-pressed={isSelected}
						data-tooltip-id={THREE_STATE_TOGGLE_TOOLTIP_ID}
						data-tooltip-content={t(state.labelKey)}
					>
						<span className="scale-[0.6]">
							<Icon />
						</span>
					</button>
				);
			})}
		</div>
	);
}
