"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { Check, ChevronRight, EllipsisVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEnglishLabel } from "@/i18n/english-labels";
import {
	assignMenuShortcuts,
	handleMenuShortcutKeyDown,
	menuShortcutProps,
} from "@/lib/menu-shortcuts";
import { cn } from "@/lib/utils";

export function MenuShortcut({ letter }: { letter: string | null | undefined }) {
	if (!letter) return null;
	return (
		<span
			aria-hidden
			className="ml-auto shrink-0 pl-3 text-[11.5px] font-normal text-meta/60 max-md:hidden dark:text-panel-dim/60"
		>
			{letter.toUpperCase()}
		</span>
	);
}

export type DropdownItem =
	| {
			label: React.ReactNode;
			description?: string;
			icon?: React.ReactNode;
			destructive?: boolean;
			disabled?: boolean;
			/** Native tooltip, e.g. why the item is disabled. */
			title?: string;
			separator?: false;
			onClick?: () => void;
			/** Renders the item as a link, so it can be opened in a new tab. */
			href?: string;
			active?: boolean;
	  }
	| {
			label: string;
			icon?: React.ReactNode;
			/** Shown on the trigger, e.g. the current choice. */
			description?: string;
			submenu: DropdownItem[];
	  }
	| { separator: true }
	| { sectionLabel: string }
	| { segmented: DropdownSegmented };

/** Never past the viewport: Radix flips or shifts the menu, and what still
 * does not fit scrolls inside it. */
const COLLISION_PADDING = 8;
const contentClass =
	"z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[200px] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.2)] [scrollbar-width:thin] dark:border-white/10";

/** A full-width segmented control; picking a segment keeps the menu open. */
type DropdownSegmented = {
	label: string;
	value: string;
	options: { value: string; label: string; icon?: React.ReactNode }[];
	onValueChange: (value: string) => void;
};

function SegmentedItem({ segmented }: { segmented: DropdownSegmented }) {
	const { label, value, options, onValueChange } = segmented;
	const selectedIndex = Math.max(
		0,
		options.findIndex((option) => option.value === value),
	);
	return (
		<DropdownMenuPrimitive.RadioGroup
			aria-label={label}
			value={value}
			onValueChange={onValueChange}
			className="relative my-1 grid h-9 auto-cols-fr grid-flow-col rounded-full bg-black/[0.045] p-0.5 dark:bg-white/[0.06]"
		>
			<span
				aria-hidden
				className="pointer-events-none absolute inset-y-0.5 left-0.5 rounded-full bg-card shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-transform duration-200 ease-out dark:bg-white/[0.12] dark:shadow-none"
				style={{
					width: `calc((100% - 4px) / ${options.length})`,
					transform: `translateX(${selectedIndex * 100}%)`,
				}}
			/>
			{options.map((option) => (
				<DropdownMenuPrimitive.RadioItem
					key={option.value}
					value={option.value}
					onSelect={(event) => {
						event.preventDefault();
					}}
					className="relative z-[1] flex min-w-0 cursor-pointer select-none items-center justify-center gap-1.5 rounded-full px-2 text-[12.5px] font-medium text-meta outline-none transition-colors hover:text-ink data-[highlighted]:text-ink data-[state=checked]:text-ink focus-visible:ring-2 focus-visible:ring-ring dark:text-panel-dim dark:hover:text-panel-button dark:data-[highlighted]:text-panel-button dark:data-[state=checked]:text-panel-button [&_svg]:size-[14px] [&_svg]:shrink-0"
				>
					{option.icon}
					<span className="truncate">{option.label}</span>
				</DropdownMenuPrimitive.RadioItem>
			))}
		</DropdownMenuPrimitive.RadioGroup>
	);
}

function MenuItems({
	items,
	itemClassName,
}: {
	items: DropdownItem[];
	itemClassName?: string;
}) {
	const toEnglish = useEnglishLabel();
	const shortcuts = assignMenuShortcuts(
		items.map((item) => ("label" in item ? item : null)),
		toEnglish,
	);
	return items.map((item, i) => {
		if ("segmented" in item) {
			return <SegmentedItem key={i} segmented={item.segmented} />;
		}
		if ("sectionLabel" in item) {
			return (
				<DropdownMenuPrimitive.Label
					key={i}
					className="px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-meta dark:text-panel-dim"
				>
					{item.sectionLabel}
				</DropdownMenuPrimitive.Label>
			);
		}
		if ("submenu" in item) {
			return (
				<DropdownMenuPrimitive.Sub key={i}>
					<DropdownMenuPrimitive.SubTrigger
						className={cn(
							"my-px flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] whitespace-nowrap text-ink outline-none transition-colors focus:bg-hover data-[state=open]:bg-hover dark:text-panel-button dark:focus:bg-white/5 dark:data-[state=open]:bg-white/5",
							itemClassName,
						)}
						{...menuShortcutProps(shortcuts[i])}
					>
						{item.icon && (
							<span className="shrink-0 text-label [&_svg]:size-[15px]">
								{item.icon}
							</span>
						)}
						<span className="min-w-0 flex-1 truncate">{item.label}</span>
						{item.description && (
							<span className="max-w-[140px] shrink truncate text-right text-[12px] font-normal text-meta/70 dark:text-panel-dim/70">
								{item.description}
							</span>
						)}
						<MenuShortcut letter={shortcuts[i]} />
						<ChevronRight className="size-3.5 shrink-0 text-meta" />
					</DropdownMenuPrimitive.SubTrigger>
					<DropdownMenuPrimitive.Portal>
						<DropdownMenuPrimitive.SubContent
							sideOffset={4}
							alignOffset={-5}
							collisionPadding={COLLISION_PADDING}
							className={cn(
								contentClass,
								"data-[state=open]:animate-in data-[state=open]:fade-in-0",
								"data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
							)}
						>
							<MenuItems items={item.submenu} itemClassName={itemClassName} />
						</DropdownMenuPrimitive.SubContent>
					</DropdownMenuPrimitive.Portal>
				</DropdownMenuPrimitive.Sub>
			);
		}
		if (item.separator) {
			return (
				<DropdownMenuPrimitive.Separator
					key={i}
					className="mx-1 my-1 h-px bg-hairline dark:bg-white/10"
				/>
			);
		}

		const itemClass = cn(
			"my-px flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] whitespace-nowrap outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45",
			item.destructive
				? "text-[#B04A3A] focus:bg-[#FBEFED] dark:focus:bg-[#B04A3A]/10"
				: "text-ink focus:bg-hover dark:text-panel-button dark:focus:bg-white/5",
			item.active &&
				!item.destructive &&
				"bg-hover dark:bg-white/[0.06]",
			itemClassName,
		);
		const content = (
			<>
				{item.icon && (
					<span
						className={cn(
							"shrink-0 [&_svg]:size-[15px]",
							item.destructive ? "text-[#B04A3A]" : "text-label",
						)}
					>
						{item.icon}
					</span>
				)}
				<span className="min-w-0 flex-1 truncate">{item.label}</span>
				{item.description && (
					<span className="shrink-0 text-right text-[12px] font-normal text-meta/70 dark:text-panel-dim/70">
						{item.description}
					</span>
				)}
				{item.active && (
					<Check
						className={cn(
							"size-3.5 shrink-0 text-brand dark:text-panel-terminal",
							!item.description && "ml-auto",
						)}
						strokeWidth={3}
					/>
				)}
				<MenuShortcut letter={shortcuts[i]} />
			</>
		);
		if (item.href) {
			return (
				<DropdownMenuPrimitive.Item
					key={i}
					asChild
					onSelect={item.onClick}
					className={itemClass}
					{...menuShortcutProps(shortcuts[i])}
				>
					<Link href={item.href}>{content}</Link>
				</DropdownMenuPrimitive.Item>
			);
		}
		return (
			<DropdownMenuPrimitive.Item
				key={i}
				disabled={item.disabled}
				title={item.title}
				onSelect={item.onClick}
				className={itemClass}
				{...menuShortcutProps(shortcuts[i])}
			>
				{content}
			</DropdownMenuPrimitive.Item>
		);
	});
}

interface DropdownMenuProps {
	items: DropdownItem[];
	trigger?: React.ReactNode;
	modal?: boolean;
	align?: "start" | "end";
	side?: "bottom" | "right" | "left" | "top";
	sideOffset?: number;
	className?: string;
	itemClassName?: string;
	onOpenChange?: (open: boolean) => void;
	/** Call `event.preventDefault()` to keep focus where an item put it. */
	onCloseAutoFocus?: (event: Event) => void;
}

export function DropdownMenu({
	items,
	trigger,
	modal = true,
	align = "end",
	side = "bottom",
	sideOffset = 6,
	className,
	itemClassName,
	onOpenChange,
	onCloseAutoFocus,
}: DropdownMenuProps) {
	const t = useTranslations("ui.dropdown");
	return (
		<DropdownMenuPrimitive.Root modal={modal} onOpenChange={onOpenChange}>
			<DropdownMenuPrimitive.Trigger asChild>
				{trigger || (
					<button
						aria-label={t("moreActions")}
						className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink dark:hover:bg-white/10 dark:hover:text-panel-button dark:data-[state=open]:bg-white/10 dark:data-[state=open]:text-panel-button"
					>
						<EllipsisVertical className="size-[15px]" />
					</button>
				)}
			</DropdownMenuPrimitive.Trigger>

			<DropdownMenuPrimitive.Portal>
				<DropdownMenuPrimitive.Content
					side={side}
					align={align}
					sideOffset={sideOffset}
					collisionPadding={COLLISION_PADDING}
					onCloseAutoFocus={onCloseAutoFocus}
					className={cn(
						contentClass,
						"data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1",
						"data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
						className,
					)}
					onKeyDown={handleMenuShortcutKeyDown}
				>
					<MenuItems items={items} itemClassName={itemClassName} />
				</DropdownMenuPrimitive.Content>
			</DropdownMenuPrimitive.Portal>
		</DropdownMenuPrimitive.Root>
	);
}
