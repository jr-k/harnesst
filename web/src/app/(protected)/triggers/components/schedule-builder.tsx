"use client";

import { useRef } from "react";
import { ChevronDown, Clock, Repeat } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
	describeSchedule,
	MONTHLY_DAY_MAX,
	MONTHLY_DAY_MIN,
	ordinal,
	Schedule,
	Weekday,
	WEEKDAY_CHIP_ORDER,
	weekdayName,
} from "@/lib/triggers/schedule";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import TimezonePicker from "@/app/(protected)/triggers/components/timezone-picker";

interface ScheduleBuilderProps {
	value: Schedule;
	onChange: (schedule: Schedule) => void;
	timezone: string;
	onTimezoneChange: (timezone: string) => void;
	/** Render the rows without the card chrome (for embedding in a card). */
	bare?: boolean;
}

type BuilderT = ReturnType<typeof useTranslations<"triggers.builder">>;

const PRESETS = [
	"daily",
	"weekdays",
	"weekly",
	"biweekly",
	"monthly",
	"custom",
] as const satisfies readonly Exclude<Schedule["kind"], "raw">[];

function presetLabel(schedule: Schedule, t: BuilderT): string {
	return t(`presets.${schedule.kind}`);
}

function withKind(
	value: Schedule,
	kind: Exclude<Schedule["kind"], "raw">,
): Schedule {
	const time = value.kind === "raw" ? "09:00" : value.time;
	const day: Weekday =
		value.kind === "weekly" || value.kind === "biweekly" ? value.day : 1;
	const monthDay = value.kind === "monthly" ? value.day : 1;
	switch (kind) {
		case "daily":
		case "weekdays":
			return { kind, time };
		case "monthly":
			return { kind, day: monthDay, time };
		case "weekly":
		case "biweekly":
			return { kind, day, time };
		case "custom":
			return { kind, interval: 1, unit: "week", days: [day], time };
	}
}

function DayChips({
	selected,
	onToggle,
}: {
	selected: Weekday[];
	onToggle: (day: Weekday) => void;
}) {
	return (
		<div className="flex gap-1.5">
			{WEEKDAY_CHIP_ORDER.map((day) => {
				const isSelected = selected.includes(day);
				return (
					<button
						key={day}
						type="button"
						aria-label={weekdayName(day)}
						aria-pressed={isSelected}
						onClick={() => {
							onToggle(day);
						}}
						className={cn(
							"flex-1 h-10 rounded-lg text-[14px] font-semibold cursor-pointer transition-colors",
							isSelected
								? "bg-ink text-white dark:bg-white dark:text-ink"
								: "bg-card text-subtle dark:bg-transparent dark:text-white/60 border border-input dark:border-white/10 hover:border-border-hover",
						)}
					>
						{weekdayName(day, "narrow")}
					</button>
				);
			})}
		</div>
	);
}

const fieldClassName =
	"flex items-center justify-between h-11 px-3.5 rounded-lg border border-input dark:border-white/10 bg-card dark:bg-transparent text-[14px] font-medium text-foreground cursor-pointer transition-colors hover:border-border-hover";

/**
 * Invisible clone of the "at · time" block from the preset row. Sized but
 * not rendered, so a lone dropdown on its own row (e.g. "On day") gets
 * squeezed by the same width and lines up under the preset dropdown above.
 */
function TimeBlockGhost({ time }: { time: string }) {
	const t = useTranslations("triggers.builder");
	return (
		<div aria-hidden className="invisible flex items-center gap-3">
			<span className="shrink-0 text-[14px] font-medium">{t("at")}</span>
			<div className="flex items-center shrink-0 h-11 rounded-lg border border-input text-[14px] font-medium">
				<span className="flex items-center gap-1.5 pl-3.5 pr-3">
					<Clock className="size-[15px] shrink-0" />
					<span className="font-semibold">{time}</span>
				</span>
				<span className="w-px self-stretch shrink-0" />
				<span className="flex items-center justify-center w-9.5 self-stretch shrink-0">
					<ChevronDown className="size-4 shrink-0" />
				</span>
			</div>
		</div>
	);
}

export default function ScheduleBuilder({
	value,
	onChange,
	timezone,
	onTimezoneChange,
	bare,
}: ScheduleBuilderProps) {
	const t = useTranslations("triggers.builder");
	const time = value.kind === "raw" ? null : value.time;
	const timeInputRef = useRef<HTMLInputElement>(null);

	const singleDay =
		value.kind === "weekly" || value.kind === "biweekly" ? value.day : null;

	const handleIntervalChange = (interval: number) => {
		if (value.kind !== "custom") return;
		const max = value.unit === "week" ? 2 : 30;
		onChange({
			...value,
			interval: Math.min(Math.max(1, Math.round(interval) || 1), max),
		});
	};

	return (
		<div
			className={cn(
				"flex flex-col gap-4",
				!bare && "rounded-[10px] border border-border bg-card p-5",
			)}
		>
			{/* Preset · at · time */}
			<div className="flex items-center gap-3">
				<DropdownMenu
					align="start"
					className="min-w-[240px]"
					trigger={
						<button type="button" className={cn(fieldClassName, "flex-1")}>
							{presetLabel(value, t)}
							<ChevronDown className="size-[18px] shrink-0 text-faint" />
						</button>
					}
					items={PRESETS.map((kind) => ({
						label: t(`presets.${kind}`),
						active: value.kind === kind,
						onClick: () => {
							onChange(withKind(value, kind));
						},
					}))}
				/>
				{time !== null && (
					<>
						<span className="shrink-0 text-[14px] font-medium text-subtle dark:text-muted-foreground">
							{t("at")}
						</span>
						<div className="flex items-center shrink-0 h-11 rounded-lg overflow-hidden border border-input dark:border-white/10 bg-card dark:bg-transparent text-[14px] font-medium text-foreground transition-colors">
							<label className="flex items-center gap-1.5 pl-3.5 pr-3 cursor-pointer">
								<Clock className="size-[15px] shrink-0 text-faint" />
								<input
									ref={timeInputRef}
									type="time"
									value={time}
									onChange={(e) => {
										if (!e.target.value) return;
										onChange({ ...value, time: e.target.value } as Schedule);
									}}
									className="bg-transparent border-none outline-none font-semibold text-foreground cursor-pointer appearance-none [&::-webkit-calendar-picker-indicator]:hidden"
								/>
							</label>
							<span className="w-px self-stretch shrink-0 bg-input dark:bg-white/10" />
							<button
								type="button"
								aria-label={t("openTimePicker")}
								onClick={() => {
									timeInputRef.current?.showPicker();
								}}
								className="flex items-center justify-center w-9.5 self-stretch shrink-0 bg-transparent text-subtle dark:text-muted-foreground cursor-pointer hover:bg-hover dark:hover:bg-white/10 transition-colors"
							>
								<ChevronDown className="size-4 shrink-0" />
							</button>
						</div>
					</>
				)}
			</div>

			{/* Single-day pick for weekly / biweekly */}
			{singleDay !== null && (
				<div className="flex flex-col gap-2.5">
					<span className="text-[12.5px] font-semibold text-subtle dark:text-muted-foreground">
						{t("on")}
					</span>
					<DayChips
						selected={[singleDay]}
						onToggle={(day) => {
							onChange({ ...value, day } as Schedule);
						}}
					/>
				</div>
			)}

			{/* Day-of-month pick for monthly */}
			{value.kind === "monthly" && (
				<div className="flex flex-col gap-2.5">
					<span className="text-[12.5px] font-semibold text-subtle dark:text-muted-foreground">
						{t("onDay")}
					</span>
					<div className="flex items-center gap-3">
						<DropdownMenu
							align="start"
							className="max-h-64 overflow-y-auto"
							trigger={
								<button
									type="button"
									className={cn(fieldClassName, "flex-1")}
								>
									{ordinal(value.day)}
									<ChevronDown className="size-[18px] shrink-0 text-faint" />
								</button>
							}
							items={Array.from(
								{ length: MONTHLY_DAY_MAX - MONTHLY_DAY_MIN + 1 },
								(_, i) => i + MONTHLY_DAY_MIN,
							).map((day) => ({
								label: ordinal(day),
								active: value.day === day,
								onClick: () => {
									onChange({ ...value, day } as Schedule);
								},
							}))}
						/>
						{/* Same width as the "at" + time block above, invisibly, so
						    this dropdown ends up exactly as wide as the preset one. */}
						<TimeBlockGhost time={value.time} />
					</div>
				</div>
			)}

			{/* Custom: repeat every N unit (+ day chips for weeks) */}
			{value.kind === "custom" && (
				<>
					<div className="h-px shrink-0 bg-hairline dark:bg-white/5" />
					<div className="flex items-center gap-2.5">
						<span className="shrink-0 text-[14px] font-medium text-body dark:text-white/80">
							{t("repeatEvery")}
						</span>
						<input
							type="number"
							min={1}
							max={value.unit === "week" ? 2 : 30}
							value={value.interval}
							onChange={(e) => {
								handleIntervalChange(Number(e.target.value));
							}}
							className="w-16 h-[42px] px-3 rounded-lg border border-input dark:border-white/10 bg-card dark:bg-transparent text-[14px] font-semibold text-foreground outline-none focus:border-brand transition-colors"
						/>
						<DropdownMenu
							align="start"
							trigger={
								<button
									type="button"
									className={cn(fieldClassName, "flex-1 h-[42px]")}
								>
									{value.unit === "day"
										? t("units.day", { count: value.interval })
										: t("units.week", { count: value.interval })}
									<ChevronDown className="size-[16px] shrink-0 text-faint" />
								</button>
							}
							items={(["day", "week"] as const).map((unit) => ({
								label: unit === "day" ? t("units.days") : t("units.weeks"),
								active: value.unit === unit,
								onClick: () => {
									onChange({
										...value,
										unit,
										// week intervals are only expressible up to 2
										interval:
											unit === "week"
												? Math.min(value.interval, 2)
												: value.interval,
									});
								},
							}))}
						/>
					</div>
					{value.unit === "week" && (
						<div className="flex flex-col gap-2.5">
							<span className="text-[12.5px] font-semibold text-subtle dark:text-muted-foreground">
								{t("onDays")}
							</span>
							<DayChips
								selected={value.days}
								onToggle={(day) => {
									const days = value.days.includes(day)
										? value.days.filter((d) => d !== day)
										: [...value.days, day];
									onChange({ ...value, days });
								}}
							/>
						</div>
					)}
				</>
			)}

			{/* Raw cron fallback */}
			{value.kind === "raw" && (
				<div className="flex items-center justify-between gap-3 rounded-lg bg-hover dark:bg-white/5 px-3.5 py-3">
					<code className="font-mono text-[13px] text-foreground truncate">
						{value.cronExpression}
					</code>
					<button
						type="button"
						onClick={() => {
							onChange(withKind(value, "custom"));
						}}
						className="shrink-0 text-[13px] font-semibold text-brand dark:text-panel-terminal cursor-pointer hover:underline"
					>
						{t("editAsCustom")}
					</button>
				</div>
			)}

			<div className="flex flex-col gap-2.5">
				<span className="text-[12.5px] font-semibold text-subtle dark:text-muted-foreground">
					{t("timezone")}
				</span>
				<TimezonePicker value={timezone} onChange={onTimezoneChange} />
			</div>

			{/* Summary line — only when the schedule needs spelling out */}
			{value.kind === "custom" && (
				<div className="flex items-center gap-2.5 rounded-lg bg-hover dark:bg-white/5 px-3.5 py-3">
					<Repeat className="size-[15px] shrink-0 text-brand dark:text-panel-terminal" />
					<span className="text-[12px] text-body dark:text-white/70">
						{t.rich("summary", {
							schedule: describeSchedule(value),
							timezone,
							mono: (chunks) => <span className="font-mono">{chunks}</span>,
						})}
					</span>
				</div>
			)}
		</div>
	);
}
