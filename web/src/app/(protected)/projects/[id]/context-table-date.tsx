"use client";

import { type KeyboardEvent, type MouseEvent, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { parseDate } from "./context-table-ops";

type Move = { dr: number; dc: number };
type Day = { year: number; month: number; day: number };

/** Month is zero-based, as in `Date`. */
function toIso({ year, month, day }: Day): string {
	return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function fromIso(iso: string): Day {
	const [year, month, day] = iso.split("-").map(Number);
	return { year, month: month - 1, day };
}

/** The day `days` after `from`, or `months` months later, kept in that month. */
function shift(from: Day, { days = 0, months = 0 }: { days?: number; months?: number }): Day {
	if (months !== 0) {
		const last = new Date(from.year, from.month + months + 1, 0);
		return {
			year: last.getFullYear(),
			month: last.getMonth(),
			day: Math.min(from.day, last.getDate()),
		};
	}
	const date = new Date(from.year, from.month, from.day + days);
	return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate() };
}

function today(): Day {
	const now = new Date();
	return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

function tryParse(text: string): string | null | undefined {
	try {
		return parseDate(text);
	} catch {
		return undefined;
	}
}

// 2024-01-01 is a Monday; weeks start on Monday.
const weekdays = (locale: string) =>
	Array.from({ length: 7 }, (_, index) =>
		new Date(2024, 0, 1 + index).toLocaleDateString(locale, { weekday: "narrow" }),
	);

const stop = (event: MouseEvent) => {
	event.stopPropagation();
};

/**
 * The date cell's editor: a calendar under the cell, plus a field to type a
 * date. Arrows move the highlighted day, Page Up / Page Down the month (with
 * Shift, the year), Enter or a click picks it, Escape leaves the cell as it was.
 */
export function DateCellEditor({
	initial,
	label,
	onCommit,
	onCancel,
}: {
	/** The cell's date, or the character the user started typing. */
	initial: string;
	label: string;
	onCommit: (value: string, move: Move | null) => void;
	onCancel: () => void;
}) {
	const t = useTranslations("projects.dateEditor");
	const tc = useTranslations("common");
	const locale = useLocale();
	const initialDate = tryParse(initial) ?? null;
	const typed = initialDate === null && initial !== "";
	const [cursor, setCursor] = useState<Day>(() =>
		initialDate ? fromIso(initialDate) : today(),
	);
	const [view, setView] = useState(() => ({ year: cursor.year, month: cursor.month }));
	const [text, setText] = useState(typed ? initial : (initialDate ?? ""));
	const [invalid, setInvalid] = useState(false);
	const gridRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	// The first of commit, cancel or dismiss wins; the others find it settled.
	const settled = useRef(false);

	const settle = (value: string | null, move: Move | null = null) => {
		if (settled.current) return;
		settled.current = true;
		if (value === null) onCancel();
		else onCommit(value, move);
	};

	const moveCursor = (next: Day) => {
		setCursor(next);
		setView({ year: next.year, month: next.month });
		setText(toIso(next));
		setInvalid(false);
	};

	/** What the field holds: a date, "" to clear, or undefined when unreadable. */
	const typedValue = () => {
		const parsed = tryParse(text);
		return parsed === undefined ? undefined : (parsed ?? "");
	};

	const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// Only Enter or a click picks the highlighted day; leaving the cell any
		// other way keeps what the field holds.
		if (isSave(event)) {
			event.preventDefault();
			settle(typedValue() ?? null);
			return;
		}
		event.stopPropagation();
		const steps: Record<string, { days?: number; months?: number }> = {
			ArrowLeft: { days: -1 },
			ArrowRight: { days: 1 },
			ArrowUp: { days: -7 },
			ArrowDown: { days: 7 },
			PageUp: { months: event.shiftKey ? -12 : -1 },
			PageDown: { months: event.shiftKey ? 12 : 1 },
		};
		const step = steps[event.key] as { days?: number; months?: number } | undefined;
		if (step) {
			event.preventDefault();
			moveCursor(shift(cursor, step));
		} else if (event.key === "Home" || event.key === "End") {
			event.preventDefault();
			const weekday = (new Date(cursor.year, cursor.month, cursor.day).getDay() + 6) % 7;
			moveCursor(shift(cursor, { days: event.key === "Home" ? -weekday : 6 - weekday }));
		} else if (event.key === "Enter") {
			event.preventDefault();
			settle(toIso(cursor), { dr: 1, dc: 0 });
		} else if (event.key === "Tab") {
			event.preventDefault();
			settle(typedValue() ?? null, { dr: 0, dc: event.shiftKey ? -1 : 1 });
		} else if (event.key === "Escape") {
			event.preventDefault();
			settle(null);
		} else if (event.key === "Backspace" || event.key === "Delete") {
			event.preventDefault();
			settle("");
		} else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
			event.preventDefault();
			setText(event.key);
			setInvalid(false);
			inputRef.current?.focus();
		}
	};

	const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const value = typedValue();
		if (isSave(event)) {
			event.preventDefault();
			if (value !== undefined) settle(value);
			return;
		}
		event.stopPropagation();
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Enter" || event.key === "Tab") {
			event.preventDefault();
			if (value === undefined) {
				setInvalid(true);
				return;
			}
			settle(
				value,
				event.key === "Enter" ? { dr: 1, dc: 0 } : { dr: 0, dc: event.shiftKey ? -1 : 1 },
			);
		} else if (event.key === "Escape") {
			event.preventDefault();
			settle(null);
		} else if (event.key === "ArrowDown") {
			event.preventDefault();
			gridRef.current?.focus();
		}
	};

	const first = new Date(view.year, view.month, 1);
	const offset = (first.getDay() + 6) % 7;
	const length = new Date(view.year, view.month + 1, 0).getDate();
	const cursorIso = toIso(cursor);
	const todayIso = toIso(today());

	return (
		<Popover
			open
			onOpenChange={(open) => {
				if (open) return;
				// Only a click elsewhere gets here (`onEscapeKeyDown` cancels); it
				// keeps a date typed in the field, as a blur does.
				const value = typedValue();
				settle(value !== undefined && value !== (initialDate ?? "") ? value : null);
			}}
		>
			<PopoverAnchor asChild>
				<span className="pointer-events-none absolute inset-0" />
			</PopoverAnchor>
			<PopoverContent
				align="start"
				sideOffset={4}
				aria-label={t("pickLabel", { label })}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					if (typed) {
						const field = inputRef.current;
						field?.focus();
						field?.setSelectionRange(field.value.length, field.value.length);
					} else {
						gridRef.current?.focus();
					}
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
				}}
				onEscapeKeyDown={(event) => {
					event.preventDefault();
					settle(null);
				}}
				onMouseDown={stop}
				onDoubleClick={stop}
				className="w-[256px] overflow-hidden rounded-[10px] p-0 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_16px_40px_-12px_rgba(0,0,0,0.28)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_16px_40px_-12px_rgba(0,0,0,0.7)]"
			>
				<div className="border-b border-border bg-sidebar px-3 py-2 dark:border-white/[0.07] dark:bg-black/20">
					<input
						ref={inputRef}
						value={text}
						aria-label={t("typeLabel", { label })}
						aria-invalid={invalid}
						placeholder={t("placeholder")}
						onChange={(event) => {
							const next = event.target.value;
							setText(next);
							setInvalid(false);
							const parsed = tryParse(next);
							if (parsed) {
								const day = fromIso(parsed);
								setCursor(day);
								setView({ year: day.year, month: day.month });
							}
						}}
						onKeyDown={onInputKeyDown}
						className={cn(
							"h-7 w-full rounded-[6px] border bg-card px-2 text-[12.5px] tabular-nums text-foreground outline-none transition-colors placeholder:text-meta focus:border-brand",
							invalid ? "border-destructive focus:border-destructive" : "border-input",
						)}
					/>
					{invalid && (
						<p className="mt-1 text-[11px] text-destructive">{t("invalid")}</p>
					)}
				</div>
				<div
					ref={gridRef}
					tabIndex={-1}
					role="grid"
					aria-label={first.toLocaleDateString(locale, { month: "long", year: "numeric" })}
					onKeyDown={onGridKeyDown}
					className="group/cal px-3 pt-2 pb-3 outline-none"
				>
					<div className="flex items-center justify-between">
						<button
							type="button"
							tabIndex={-1}
							aria-label={t("previousMonth")}
							onClick={() => {
								setView((current) => {
									const next = shift({ ...current, day: 1 }, { months: -1 });
									return { year: next.year, month: next.month };
								});
							}}
							className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/10"
						>
							<ChevronLeft className="size-4" />
						</button>
						<span className="text-[13px] font-semibold text-foreground">
							{first.toLocaleDateString(locale, { month: "long", year: "numeric" })}
						</span>
						<button
							type="button"
							tabIndex={-1}
							aria-label={t("nextMonth")}
							onClick={() => {
								setView((current) => {
									const next = shift({ ...current, day: 1 }, { months: 1 });
									return { year: next.year, month: next.month };
								});
							}}
							className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/10"
						>
							<ChevronRight className="size-4" />
						</button>
					</div>
					<div className="mt-1.5 grid grid-cols-7 text-center text-[11px] font-medium text-meta dark:text-panel-dim">
						{weekdays(locale).map((weekday, index) => (
							<span key={index} className="py-1">
								{weekday}
							</span>
						))}
					</div>
					<div className="grid grid-cols-7 gap-y-0.5">
						{Array.from({ length: Math.ceil((offset + length) / 7) * 7 }, (_, index) => {
							const dayOfMonth = index - offset + 1;
							if (dayOfMonth < 1 || dayOfMonth > length) {
								return <div key={index} className="h-8" />;
							}
							const day = { year: view.year, month: view.month, day: dayOfMonth };
							const iso = toIso(day);
							const selected = iso === initialDate;
							const highlighted = iso === cursorIso;
							return (
								<button
									key={index}
									type="button"
									tabIndex={-1}
									aria-pressed={selected}
									aria-label={new Date(view.year, view.month, dayOfMonth).toLocaleDateString(
										locale,
										{ dateStyle: "full" },
									)}
									onClick={() => {
										settle(iso);
									}}
									className={cn(
										"mx-auto size-8 cursor-pointer rounded-[8px] text-[12.5px] tabular-nums transition-colors",
										selected
											? "bg-foreground font-semibold text-background"
											: highlighted
												? "bg-hover text-foreground dark:bg-white/10"
												: "text-foreground hover:bg-hover dark:hover:bg-white/10",
										highlighted &&
											!selected &&
											"group-focus/cal:shadow-[inset_0_0_0_1.5px_var(--color-brand)]",
										iso === todayIso && !selected && "font-bold underline underline-offset-4",
									)}
								>
									{dayOfMonth}
								</button>
							);
						})}
					</div>
				</div>
				<div className="flex items-center justify-between border-t border-border px-3 py-2 dark:border-white/[0.07]">
					<button
						type="button"
						tabIndex={-1}
						onClick={() => {
							settle(todayIso);
						}}
						className="cursor-pointer whitespace-nowrap rounded-[6px] px-2 py-1 text-[12px] font-medium text-foreground transition-colors hover:bg-hover dark:hover:bg-white/[0.06]"
					>
						{t("today")}
					</button>
					{initialDate !== null && (
						<button
							type="button"
							tabIndex={-1}
							onClick={() => {
								settle("");
							}}
							className="cursor-pointer whitespace-nowrap rounded-[6px] px-2 py-1 text-[12px] text-meta transition-colors hover:bg-hover hover:text-foreground dark:hover:bg-white/[0.06]"
						>
							{tc("clear")}
						</button>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}

/** Cmd or Ctrl + S: left to bubble, so the page saves once the cell has committed. */
const isSave = (event: KeyboardEvent) =>
	event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey);
