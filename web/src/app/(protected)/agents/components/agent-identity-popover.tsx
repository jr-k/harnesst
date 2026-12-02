"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import EmojiPicker, { Theme } from "emoji-picker-react";
import { useTheme } from "next-themes";

import { AgentIconDownload } from "@/components/ui/agent-icon-download";
import { Botmoji } from "@/components/ui/botmoji";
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

const TABS: { key: IdentityTab; label: string }[] = [
	{ key: "botmoji", label: "Botmoji" },
	{ key: "emoji", label: "Emoji" },
	{ key: "image", label: "Image" },
];

export interface AgentIdentityImage {
	currentUrl: string | null;
	file: File | null;
	removed: boolean;
	onFileChange: (file: File | null) => void;
	onRemove: () => void;
}

/** The native picker fires on every drag step, and each new color re-renders
 * the fur of every Botmoji on screen. */
const CUSTOM_COLOR_DEBOUNCE_MS = 150;

function ColorSwatches({
	colors,
	value,
	onChange,
	label,
}: {
	colors: string[];
	value: string;
	onChange: (color: string) => void;
	label: string;
}) {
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
	const custom = !colors.includes(shown);
	return (
		<div className="flex flex-wrap justify-center gap-2">
			{colors.map((color) => (
				<button
					key={color}
					type="button"
					aria-label={`Color ${color}`}
					aria-pressed={shown === color}
					onClick={() => {
						if (pending.current) clearTimeout(pending.current.timer);
						pending.current = null;
						setDraft(null);
						onChange(color);
					}}
					style={{ backgroundColor: color }}
					className={cn(
						"size-7 cursor-pointer rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						shown === color &&
							"ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover",
					)}
				/>
			))}
			<label
				title="Custom color"
				className={cn(
					"relative size-7 cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(#e84393,#e17055,#fdcb6e,#00b894,#0984e3,#6c5ce7,#e84393)] transition-transform hover:scale-110",
					custom && "ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover",
				)}
			>
				<span className="absolute inset-[5px] rounded-full border border-white/80 bg-popover" />
				<input
					type="color"
					value={shown}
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
				aria-label="Change agent identity"
				onOpenAutoFocus={(event) => {
					event.preventDefault();
				}}
				className="z-[80] w-[352px] overflow-hidden p-0 shadow-xl"
			>
				<div className="border-b border-border p-2">
					<div
						role="tablist"
						aria-label="Identity type"
						className="grid grid-cols-3 rounded-[9px] bg-hover p-0.5"
					>
						{TABS.map((item) => (
							<button
								key={item.key}
								type="button"
								role="tab"
								aria-selected={tab === item.key}
								onClick={() => {
									setTab(item.key);
								}}
								className={cn(
									"h-7 cursor-pointer rounded-[7px] text-[12.5px] font-semibold transition-colors",
									tab === item.key
										? "bg-popover text-foreground shadow-raised dark:bg-white/10"
										: "text-meta hover:text-foreground",
								)}
							>
								{item.label}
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
							label="Custom fur color"
							onChange={(next) => {
								onGlyphChange({ emoji: botmojiCode(shape), color: next });
							}}
						/>
						<div className="grid grid-cols-6 gap-1.5">
							{BOTMOJI_SHAPES.map((candidate) => (
								<button
									key={candidate}
									type="button"
									aria-label={`Shape ${candidate}`}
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
								label="Custom agent color"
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
							label="Agent image"
							previewShape="circle"
						/>
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}
