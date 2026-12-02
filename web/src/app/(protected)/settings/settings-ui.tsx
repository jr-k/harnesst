"use client";

import { ChevronsUpDown } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

/** Page title of a settings section, as in a native preferences window. */
export function SettingsPageHeader({
	title,
	description,
	actions,
}: {
	title: string;
	description?: React.ReactNode;
	actions?: React.ReactNode;
}) {
	return (
		<div className="mb-7 flex flex-wrap items-start gap-x-4 gap-y-3">
			<div className="min-w-0 flex-1">
				<h1 className="font-display text-[24px] font-semibold text-foreground">
					{title}
				</h1>
				{description && (
					<p className="mt-1 max-w-[620px] text-[13px] leading-[1.55] text-subtle text-pretty dark:text-panel-body">
						{description}
					</p>
				)}
			</div>
			{actions && (
				<div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
			)}
		</div>
	);
}

/** A titled block of settings: heading, optional description and its card. */
export function SettingsSection({
	title,
	description,
	actions,
	children,
	className,
	bare = false,
}: {
	title?: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
	/** Render the children without the grouped card around them. */
	bare?: boolean;
}) {
	return (
		<section className={cn("mb-8 last:mb-0", className)}>
			{(title || actions) && (
				<div className="mb-2.5 flex items-end gap-3 px-0.5">
					<div className="min-w-0 flex-1">
						{title && (
							<h2 className="text-[14px] font-semibold text-foreground">{title}</h2>
						)}
						{description && (
							<p className="mt-0.5 text-[12.5px] leading-5 text-subtle text-pretty dark:text-panel-body">
								{description}
							</p>
						)}
					</div>
					{actions && (
						<div className="flex shrink-0 items-center gap-2">{actions}</div>
					)}
				</div>
			)}
			{bare ? children : <SettingsGroup>{children}</SettingsGroup>}
		</section>
	);
}

/** Rounded card whose direct children are separated by hairlines. */
export function SettingsGroup({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"overflow-clip rounded-[12px] border border-border bg-card dark:border-white/[0.07] dark:bg-white/[0.025] [&>*+*]:border-t [&>*+*]:border-hairline dark:[&>*+*]:border-white/[0.06]",
				className,
			)}
		>
			{children}
		</div>
	);
}

/** One line of a settings group: label and description, control on the right. */
export function SettingsRow({
	title,
	description,
	descriptionTone = "default",
	icon,
	control,
	children,
	className,
	htmlFor,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	descriptionTone?: "default" | "error";
	icon?: React.ReactNode;
	control?: React.ReactNode;
	/** Extra content shown under the row, inside the same divider block. */
	children?: React.ReactNode;
	className?: string;
	htmlFor?: string;
}) {
	const Title = htmlFor ? "label" : "p";
	return (
		<div className={cn("px-4 py-3.5", className)}>
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
				<div className="flex min-w-0 flex-1 items-center gap-3">
					{icon && <span className="flex shrink-0 items-center">{icon}</span>}
					<div className="min-w-0 flex-1">
						<Title
							htmlFor={htmlFor}
							className="block text-[13.5px] font-medium text-foreground"
						>
							{title}
						</Title>
						{description && (
							<p
								className={cn(
									"mt-0.5 text-[12.5px] leading-[1.45] text-pretty",
									descriptionTone === "error"
										? "text-destructive"
										: "text-subtle dark:text-panel-body",
								)}
							>
								{description}
							</p>
						)}
					</div>
				</div>
				{control && (
					<div className="flex shrink-0 items-center gap-2 max-sm:self-start">
						{control}
					</div>
				)}
			</div>
			{children}
		</div>
	);
}

/** Small square tile holding a row's icon or logo. */
export function SettingsIconTile({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-border bg-background text-subtle dark:border-white/10 dark:bg-white/[0.04] dark:text-panel-body",
				className,
			)}
		>
			{children}
		</span>
	);
}

export interface SettingsSelectOption<T extends string> {
	value: T;
	label: string;
	disabled?: boolean;
	/** Consecutive options sharing a group render under one heading. */
	group?: string;
}

function groupOptions<T extends string>(options: SettingsSelectOption<T>[]) {
	const groups: { label: string | undefined; options: SettingsSelectOption<T>[] }[] = [];
	for (const option of options) {
		const last = groups.at(-1);
		if (last && last.label === option.group) last.options.push(option);
		else groups.push({ label: option.group, options: [option] });
	}
	return groups;
}

/** Native select styled as a compact popup button. */
export function SettingsSelect<T extends string>({
	value,
	options,
	onChange,
	disabled,
	className,
	"aria-label": ariaLabel,
	id,
}: {
	value: T;
	options: SettingsSelectOption<T>[];
	onChange: (value: T) => void;
	disabled?: boolean;
	className?: string;
	"aria-label"?: string;
	id?: string;
}) {
	return (
		<span className={cn("relative inline-flex min-w-[168px]", className)}>
			<select
				id={id}
				value={value}
				disabled={disabled}
				aria-label={ariaLabel}
				onChange={(event) => {
					onChange(event.target.value as T);
				}}
				className="h-8 w-full cursor-pointer appearance-none truncate rounded-[8px] border border-input bg-card pr-8 pl-3 text-[12.5px] font-medium text-foreground shadow-raised outline-none transition-colors hover:border-border-hover focus-visible:border-brand disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/20"
			>
				{groupOptions(options).map((group, index) => {
					const items = group.options.map((option) => (
						<option key={option.value} value={option.value} disabled={option.disabled}>
							{option.label}
						</option>
					));
					return group.label ? (
						<optgroup key={group.label} label={group.label}>
							{items}
						</optgroup>
					) : (
						<Fragment key={`ungrouped-${index}`}>{items}</Fragment>
					);
				})}
			</select>
			<ChevronsUpDown
				aria-hidden
				className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-meta dark:text-panel-dim"
			/>
		</span>
	);
}

/** Segmented choice between a few short options. */
export function SettingsSegmented<T extends string>({
	value,
	options,
	onChange,
	"aria-label": ariaLabel,
}: {
	value: T;
	options: { value: T; label: string; icon?: React.ReactNode }[];
	onChange: (value: T) => void;
	"aria-label": string;
}) {
	return (
		<div
			role="radiogroup"
			aria-label={ariaLabel}
			className="inline-flex shrink-0 rounded-[9px] border border-input bg-hover/60 p-0.5 dark:border-white/10 dark:bg-white/[0.04]"
		>
			{options.map((option) => {
				const active = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={active}
						onClick={() => {
							onChange(option.value);
						}}
						className={cn(
							"flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-[12.5px] font-medium transition-colors [&_svg]:size-3.5",
							active
								? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
								: "text-subtle hover:text-foreground dark:text-panel-body",
						)}
					>
						{option.icon}
						{option.label}
					</button>
				);
			})}
		</div>
	);
}

/** Keyboard key chip. */
export function Kbd({ children }: { children: React.ReactNode }) {
	return (
		<kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-border bg-background px-1.5 font-sans text-[11.5px] font-medium text-foreground shadow-[0_1px_0_rgba(0,0,0,0.06)] dark:border-white/10 dark:bg-white/[0.06]">
			{children}
		</kbd>
	);
}

export const settingsButtonClass =
	"inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground shadow-raised transition-colors hover:border-border-hover hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/20 dark:hover:bg-white/[0.08] [&_svg]:size-3.5";

export const settingsPrimaryButtonClass =
	"inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-foreground px-3.5 text-[12.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5";

export const settingsDangerButtonClass =
	"inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-destructive shadow-raised transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.05] [&_svg]:size-3.5";

export const settingsInputClass =
	"h-9 w-full rounded-[8px] border border-input bg-card px-3 text-[13px] text-foreground outline-none transition-colors placeholder:text-meta focus:border-brand disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:placeholder:text-panel-dim";

export const settingsLabelClass =
	"mb-1.5 block text-[12px] font-medium text-subtle dark:text-panel-body";
