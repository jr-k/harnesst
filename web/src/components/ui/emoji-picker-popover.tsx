"use client";

import type { ReactNode } from "react";
import EmojiPicker, { Categories, Theme } from "emoji-picker-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";

import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";

/** The bare picker, for surfaces that bring their own popover. */
export function EmojiPickerPanel({
	onSelect,
	height,
}: {
	onSelect: (emoji: string) => void;
	height?: number | string;
}) {
	const { resolvedTheme } = useTheme();
	const t = useTranslations("ui.emojiPicker");
	const categories = [
		{ category: Categories.SUGGESTED, name: t("categories.suggested") },
		{ category: Categories.CUSTOM, name: t("categories.custom") },
		{ category: Categories.SMILEYS_PEOPLE, name: t("categories.smileysPeople") },
		{ category: Categories.ANIMALS_NATURE, name: t("categories.animalsNature") },
		{ category: Categories.FOOD_DRINK, name: t("categories.foodDrink") },
		{ category: Categories.TRAVEL_PLACES, name: t("categories.travelPlaces") },
		{ category: Categories.ACTIVITIES, name: t("categories.activities") },
		{ category: Categories.OBJECTS, name: t("categories.objects") },
		{ category: Categories.SYMBOLS, name: t("categories.symbols") },
		{ category: Categories.FLAGS, name: t("categories.flags") },
	];

	return (
		<EmojiPicker
			autoFocusSearch
			onEmojiClick={(data) => {
				onSelect(data.emoji);
			}}
			theme={resolvedTheme === "dark" ? Theme.DARK : Theme.LIGHT}
			skinTonesDisabled
			searchPlaceholder={t("search")}
			searchClearButtonLabel={t("clear")}
			categories={categories}
			previewConfig={{ showPreview: false }}
			height={height}
			style={{ border: "none", borderRadius: 0 }}
		/>
	);
}

/**
 * Portaled to the body so a dialog or a scroll container never clips it.
 * Selecting an emoji closes the popover and focus returns to the trigger.
 */
export function EmojiPickerPopover({
	open,
	onOpenChange,
	onSelect,
	label,
	header,
	footer,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSelect: (emoji: string) => void;
	label: string;
	header?: ReactNode;
	footer?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>{children}</PopoverTrigger>
			<PopoverContent
				align="start"
				sideOffset={8}
				collisionPadding={8}
				aria-label={label}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
				}}
				className="z-[80] w-auto overflow-hidden p-0 shadow-xl"
			>
				{header}
				<EmojiPickerPanel
					// Shrinks to the room on the side Radix picked, so a trigger low in a
					// tall dialog never pushes the search field off screen.
					height={
						header || footer
							? undefined
							: "min(450px, var(--radix-popover-content-available-height))"
					}
					onSelect={(emoji) => {
						onSelect(emoji);
						onOpenChange(false);
					}}
				/>
				{footer}
			</PopoverContent>
		</Popover>
	);
}
