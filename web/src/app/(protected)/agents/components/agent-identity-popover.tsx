"use client";

import { useState, type ReactNode } from "react";
import EmojiPicker, { Theme } from "emoji-picker-react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";

import { AgentIconDownload } from "@/components/ui/agent-icon-download";
import { Botmoji } from "@/components/ui/botmoji";
import { ColorSwatches } from "@/components/ui/color-swatches";
import { ImageUpload } from "@/components/ui/image-upload";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	BOTMOJI_COLORS,
	BOTMOJI_SHAPES,
	botmojiCode,
	botmojiColor,
	botmojiShape,
	seededBotmojiShape,
} from "@/lib/botmoji";
import { AGENT_COLORS } from "@/lib/colors";
import { cn } from "@/lib/utils";

type IdentityTab = "botmoji" | "emoji" | "image";

const TABS = ["botmoji", "emoji", "image"] as const satisfies readonly IdentityTab[];

export interface AgentIdentityImage {
	currentUrl: string | null;
	file: File | null;
	removed: boolean;
	onFileChange: (file: File | null) => void;
	onRemove: () => void;
}

/**
 * The agent's identity: a furry Botmoji (the default), an emoji on a colored
 * tile, or an uploaded image.
 */
export function AgentIdentityPopover({
	open,
	onOpenChange,
	emoji,
	color,
	seed,
	name,
	onGlyphChange,
	onColorChange,
	image,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	emoji: string;
	color: string;
	/** Stable seed (agent id or name) for the default Botmoji. */
	seed: string;
	/** Names the downloaded icon file. */
	name?: string;
	/** A Botmoji or emoji was picked; it replaces any image. */
	onGlyphChange: (glyph: { emoji: string; color?: string }) => void;
	onColorChange: (color: string) => void;
	image: AgentIdentityImage;
	children: ReactNode;
}) {
	const t = useTranslations("agents.identity");
	const { resolvedTheme } = useTheme();
	const currentShape = botmojiShape(emoji);
	const shape = currentShape ?? seededBotmojiShape(seed);
	const furColor = botmojiColor(color, seed);
	const hasImage = image.file !== null || (image.currentUrl !== null && !image.removed);
	const [tab, setTab] = useState<IdentityTab>("botmoji");

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				if (next) {
					setTab(
						hasImage
							? "image"
							: emoji && !currentShape
								? "emoji"
								: "botmoji",
					);
				}
				onOpenChange(next);
			}}
		>
			<PopoverTrigger asChild>{children}</PopoverTrigger>
			<PopoverContent
				align="start"
				sideOffset={8}
				aria-label={t("change")}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
				}}
				className="z-[80] w-[352px] overflow-hidden p-0 shadow-xl"
			>
				<div className="border-b border-border p-2">
					<div
						role="tablist"
						aria-label={t("type")}
						className="grid grid-cols-3 rounded-[9px] bg-hover p-0.5"
					>
						{TABS.map((item) => (
							<button
								key={item}
								type="button"
								role="tab"
								aria-selected={tab === item}
								onClick={() => {
									setTab(item);
								}}
								className={cn(
									"h-7 cursor-pointer rounded-[7px] text-[12.5px] font-semibold transition-colors",
									tab === item
										? "bg-popover text-foreground shadow-raised dark:bg-white/10"
										: "text-meta hover:text-foreground",
								)}
							>
								{t(`tabs.${item}`)}
							</button>
						))}
					</div>
				</div>

				{tab === "botmoji" && (
					<div className="flex flex-col gap-4 p-4">
						<div className="flex h-[112px] items-center justify-center">
							<Botmoji
								key={`${shape}-${furColor}`}
								shape={shape}
								color={furColor}
								seed={seed}
								className="size-[100px]"
							/>
						</div>
						<ColorSwatches
							colors={BOTMOJI_COLORS}
							value={furColor}
							label={t("customFurColor")}
							onChange={(next) => {
								onGlyphChange({ emoji: botmojiCode(shape), color: next });
							}}
						/>
						<div className="grid grid-cols-6 gap-1.5">
							{BOTMOJI_SHAPES.map((candidate) => (
								<button
									key={candidate}
									type="button"
									aria-label={t("shape", { shape: candidate })}
									aria-pressed={currentShape === candidate}
									onClick={() => {
										onGlyphChange({
											emoji: botmojiCode(candidate),
											color: furColor,
										});
									}}
									className={cn(
										"flex aspect-square cursor-pointer items-center justify-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
										currentShape === candidate
											? "border-brand bg-brand-tint"
											: "border-transparent hover:bg-hover",
									)}
								>
									<Botmoji
										shape={candidate}
										color={furColor}
										seed={seed}
										className="size-9"
									/>
								</button>
							))}
						</div>
						<div className="flex justify-center border-t border-border pt-3">
							<AgentIconDownload
								agent={{
									id: seed,
									name,
									emoji: botmojiCode(shape),
									color: furColor,
								}}
								className="rounded-[7px] px-2 py-1 text-[12px] font-semibold text-meta transition-colors hover:bg-hover hover:text-foreground"
							/>
						</div>
					</div>
				)}

				{tab === "emoji" && (
					<>
						<EmojiPicker
							autoFocusSearch
							width="100%"
							onEmojiClick={(data) => {
								onGlyphChange({ emoji: data.emoji });
								onOpenChange(false);
							}}
							theme={resolvedTheme === "dark" ? Theme.DARK : Theme.LIGHT}
							skinTonesDisabled
							previewConfig={{ showPreview: false }}
							style={{ border: "none", borderRadius: 0 }}
						/>
						<div className="border-t border-border bg-card px-3 py-2.5">
							<ColorSwatches
								colors={AGENT_COLORS}
								value={color}
								label={t("customAgentColor")}
								onChange={onColorChange}
							/>
						</div>
					</>
				)}

				{tab === "image" && (
					<div className="p-4">
						<ImageUpload
							currentUrl={image.currentUrl}
							file={image.file}
							removed={image.removed}
							onFileChange={image.onFileChange}
							onRemove={image.onRemove}
							label={t("image")}
							previewShape="circle"
						/>
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}
