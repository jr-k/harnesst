"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Folder, ImageIcon, Palette, SmilePlus } from "lucide-react";

import { ColorSwatches } from "@/components/ui/color-swatches";
import { EmojiPickerPanel } from "@/components/ui/emoji-picker-popover";
import { ImageUpload } from "@/components/ui/image-upload";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { projectImageUrl } from "@/lib/api/resources/projects";
import { AGENT_COLORS } from "@/lib/colors";
import type { Project } from "@/types/projects";

type IconMode = "emoji" | "color" | "image";

export type ProjectIconChoice =
	| { kind: "emoji"; emoji: string }
	| { kind: "color"; color: string }
	| { kind: "image"; file: File }
	| { kind: "folder" };

/** Picks how a project is shown (emoji, color dot or uploaded image); each
 *  choice is applied at once through `onChoose`. */
export function ProjectIconPopover({
	project,
	open,
	onOpenChange,
	onChoose,
	children,
}: {
	project: Pick<Project, "id" | "emoji" | "color" | "imageRevision">;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onChoose: (choice: ProjectIconChoice) => void;
	/** The trigger. */
	children: ReactNode;
}) {
	const t = useTranslations("layout.projectDialog");
	const currentMode: IconMode = project.imageRevision
		? "image"
		: project.color && !project.emoji
			? "color"
			: "emoji";
	const [mode, setMode] = useState<IconMode>(currentMode);
	const hasIcon = Boolean(project.emoji || project.color || project.imageRevision);

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				if (next) setMode(currentMode);
				onOpenChange(next);
			}}
		>
			<PopoverTrigger asChild>{children}</PopoverTrigger>
			<PopoverContent
				align="start"
				sideOffset={8}
				aria-label={t("icon")}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
				}}
				className="z-[80] w-[352px] overflow-hidden p-0 shadow-xl"
			>
				<div className="border-b border-border p-2">
					<SegmentedTabs
						tabs={[
							{ key: "emoji", label: t("modes.emoji"), icon: SmilePlus },
							{ key: "color", label: t("modes.color"), icon: Palette },
							{ key: "image", label: t("modes.image"), icon: ImageIcon },
						]}
						value={mode}
						onChange={setMode}
						className="h-9 w-full"
						tabClassName="flex-1 px-3 text-[12.5px]"
					/>
				</div>
				{mode === "emoji" && (
					<EmojiPickerPanel
						onSelect={(emoji) => {
							onChoose({ kind: "emoji", emoji });
							onOpenChange(false);
						}}
					/>
				)}
				{mode === "color" && (
					<div className="p-4">
						<ColorSwatches
							colors={AGENT_COLORS}
							value={project.imageRevision || project.emoji ? "" : (project.color ?? "")}
							onChange={(color) => {
								onChoose({ kind: "color", color });
							}}
							label={t("customColor")}
							shape="square"
							className="justify-start"
						/>
					</div>
				)}
				{mode === "image" && (
					<div className="p-4">
						<ImageUpload
							currentUrl={
								project.imageRevision
									? projectImageUrl(project.id, project.imageRevision)
									: null
							}
							file={null}
							removable={false}
							onFileChange={(file) => {
								if (!file) return;
								onChoose({ kind: "image", file });
								onOpenChange(false);
							}}
							onRemove={() => {}}
							label={t("image")}
						/>
					</div>
				)}
				{hasIcon && (
					<button
						type="button"
						onClick={() => {
							onChoose({ kind: "folder" });
							onOpenChange(false);
						}}
						className="flex h-9 w-full cursor-pointer items-center gap-2 border-t border-border bg-card px-3 text-left text-[11.5px] font-semibold text-label transition-colors hover:bg-hover dark:hover:bg-white/10"
					>
						<Folder className="size-3.5 text-brand" />
						{t("useFolderIcon")}
					</button>
				)}
			</PopoverContent>
		</Popover>
	);
}
