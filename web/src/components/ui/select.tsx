"use client";

import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SelectOption<T extends string = string> {
	value: T;
	label: string;
	icon?: ReactNode;
	description?: string;
	disabled?: boolean;
	/** Consecutive options sharing a group render under one heading. */
	group?: string;
}

function groupOptions<T extends string>(options: SelectOption<T>[]) {
	const groups: { label: string | undefined; options: SelectOption<T>[] }[] = [];
	for (const option of options) {
		const last = groups.at(-1);
		if (last && last.label === option.group) last.options.push(option);
		else groups.push({ label: option.group, options: [option] });
	}
	return groups;
}

const TRIGGER_BASE =
	"flex w-full min-w-0 cursor-pointer items-center border font-medium text-foreground outline-none transition-[border-color,box-shadow,background-color] focus-visible:border-brand focus-visible:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] data-[state=open]:border-brand data-[state=open]:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] disabled:cursor-not-allowed disabled:opacity-50";

const TRIGGER_SIZES = {
	sm: "h-8 gap-2 rounded-[8px] border-input bg-card pr-2 pl-3 text-[12.5px] shadow-raised hover:border-border-hover dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/20",
	md: "h-10 gap-2.5 rounded-lg border-input bg-card pr-2.5 pl-3 text-[13.5px] hover:border-border-hover",
} as const;

/** Popup list button replacing the native select, whose OS popup ignores the dark theme. */
export function Select<T extends string>({
	value,
	options,
	onChange,
	disabled,
	placeholder,
	size = "md",
	className,
	contentClassName,
	id,
	"aria-label": ariaLabel,
}: {
	value: T;
	options: SelectOption<T>[];
	onChange: (value: T) => void;
	disabled?: boolean;
	placeholder?: string;
	size?: keyof typeof TRIGGER_SIZES;
	className?: string;
	contentClassName?: string;
	id?: string;
	"aria-label"?: string;
}) {
	const t = useTranslations("ui.select");
	const tc = useTranslations("common");
	const contentRef = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const selected = options.find((option) => option.value === value);

	const handleOpenChange = (nextOpen: boolean) => {
		setOpen(nextOpen);
		if (!nextOpen) return;
		requestAnimationFrame(() => {
			const checked = contentRef.current?.querySelector<HTMLElement>(
				'[data-state="checked"]',
			);
			if (!checked) return;
			checked.focus({ preventScroll: true });
			checked.scrollIntoView({ block: "nearest" });
		});
	};

	return (
		<DropdownMenuPrimitive.Root open={open} onOpenChange={handleOpenChange}>
			<DropdownMenuPrimitive.Trigger asChild disabled={disabled}>
				<button
					type="button"
					id={id}
					aria-label={ariaLabel}
					className={cn(TRIGGER_BASE, TRIGGER_SIZES[size], className)}
				>
					{selected?.icon && (
						<span className="flex shrink-0 items-center text-meta dark:text-panel-dim [&_svg]:size-3.5">
							{selected.icon}
						</span>
					)}
					<span
						className={cn(
							"min-w-0 flex-1 truncate text-left",
							!selected && "font-normal text-meta dark:text-panel-dim",
						)}
					>
						{selected?.label ?? placeholder ?? tc("select")}
					</span>
					<ChevronDown
						aria-hidden
						className={cn(
							"size-3.5 shrink-0 text-meta transition-transform duration-200 dark:text-panel-dim",
							open && "rotate-180",
						)}
					/>
				</button>
			</DropdownMenuPrimitive.Trigger>

			<DropdownMenuPrimitive.Portal>
				<DropdownMenuPrimitive.Content
					ref={contentRef}
					align="start"
					sideOffset={6}
					collisionPadding={12}
					loop
					className={cn(
						"z-[70] max-h-[min(340px,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[min(360px,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-[10px] border border-border bg-popover p-1 text-popover-foreground shadow-[0_16px_40px_-12px_rgba(0,0,0,0.25)] outline-none dark:border-white/10 dark:shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] [scrollbar-width:thin]",
						"data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1",
						"data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
						contentClassName,
					)}
				>
					{options.length === 0 ? (
						<p className="px-2.5 py-2 text-[12.5px] text-meta dark:text-panel-dim">
							{t("noOptions")}
						</p>
					) : (
						<DropdownMenuPrimitive.RadioGroup
							value={value}
							onValueChange={(next) => {
								if (next !== value) onChange(next as T);
							}}
						>
							{groupOptions(options).map((group, index) => (
								<Fragment key={`${index}-${group.label ?? ""}`}>
									{index > 0 && (
										<DropdownMenuPrimitive.Separator className="mx-1 my-1 h-px bg-hairline dark:bg-white/10" />
									)}
									{group.label && (
										<DropdownMenuPrimitive.Label className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-medium text-meta dark:text-panel-dim">
											{group.label}
										</DropdownMenuPrimitive.Label>
									)}
									{group.options.map((option) => (
										<DropdownMenuPrimitive.RadioItem
											key={option.value}
											value={option.value}
											disabled={option.disabled}
											textValue={option.label}
											className="relative flex cursor-pointer select-none items-center gap-2.5 whitespace-nowrap rounded-[7px] py-1.5 pr-8 pl-2.5 text-[13px] text-ink outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-hover data-[state=checked]:font-medium dark:text-panel-button dark:data-[highlighted]:bg-white/[0.06]"
										>
											{option.icon && (
												<span className="flex shrink-0 items-center text-label dark:text-panel-body [&_svg]:size-[15px]">
													{option.icon}
												</span>
											)}
											<span className="min-w-0 flex-1">
												<span className="block truncate">{option.label}</span>
												{option.description && (
													<span className="mt-0.5 block truncate text-[11.5px] font-normal text-meta dark:text-panel-dim">
														{option.description}
													</span>
												)}
											</span>
											<DropdownMenuPrimitive.ItemIndicator className="absolute right-2.5 flex items-center">
												<Check
													className="size-3.5 text-brand dark:text-panel-terminal"
													strokeWidth={3}
												/>
											</DropdownMenuPrimitive.ItemIndicator>
										</DropdownMenuPrimitive.RadioItem>
									))}
								</Fragment>
							))}
						</DropdownMenuPrimitive.RadioGroup>
					)}
				</DropdownMenuPrimitive.Content>
			</DropdownMenuPrimitive.Portal>
		</DropdownMenuPrimitive.Root>
	);
}
