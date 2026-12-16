"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon, Palette, SmilePlus, X } from "lucide-react";
import { toast } from "sonner";

import { ColorSwatches } from "@/components/ui/color-swatches";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { EmojiPickerPopover } from "@/components/ui/emoji-picker-popover";
import { GroupPicker } from "@/components/ui/group-picker";
import { ImageFilePreview, ImageUpload } from "@/components/ui/image-upload";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { VisibilityPicker } from "@/components/ui/visibility-picker";
import { getApiErrorMessage } from "@/lib/api/errors";
import { projectImageUrl } from "@/lib/api/resources/projects";
import { AGENT_COLORS } from "@/lib/colors";
import { groupOptions } from "@/lib/groups";
import { useProjectsStore } from "@/stores/projects-store";
import type { Project } from "@/types/projects";
import type { ResourceVisibility } from "@/types/visibility";

type IconMode = "emoji" | "color" | "image";

function initialIconMode(project: Project | null): IconMode {
	if (project?.imageRevision) return "image";
	if (project?.color && !project.emoji) return "color";
	return "emoji";
}

export function ProjectDialog({
	open,
	onOpenChange,
	project,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	project: Project | null;
}) {
	const t = useTranslations("layout.projectDialog");
	const tc = useTranslations("common");
	const createProject = useProjectsStore((state) => state.createProject);
	const updateProject = useProjectsStore((state) => state.updateProject);
	const setProjectImage = useProjectsStore((state) => state.setProjectImage);
	const projects = useProjectsStore((state) => state.tree);
	const availableGroups = useMemo(() => groupOptions(projects), [projects]);
	const [name, setName] = useState("");
	const [iconMode, setIconMode] = useState<IconMode>("emoji");
	const [emoji, setEmoji] = useState<string | null>(null);
	const [color, setColor] = useState<string | null>(null);
	const [imageFile, setImageFile] = useState<File | null>(null);
	const [removeImage, setRemoveImage] = useState(false);
	const [group, setGroup] = useState("");
	const [description, setDescription] = useState("");
	const [visibility, setVisibility] =
		useState<ResourceVisibility>("personal");
	const [teamIds, setTeamIds] = useState<string[]>([]);
	const [saving, setSaving] = useState(false);
	const [pickerOpen, setPickerOpen] = useState(false);

	useEffect(() => {
		if (!open) return;
		setName(project?.name ?? "");
		setIconMode(initialIconMode(project));
		setEmoji(project?.emoji ?? null);
		setColor(project?.color ?? null);
		setImageFile(null);
		setRemoveImage(false);
		setGroup(project?.group ?? "");
		setDescription(project?.description ?? "");
		setVisibility(project?.visibility ?? "personal");
		setTeamIds(project?.teamIds ?? []);
		setPickerOpen(false);
	}, [open, project]);

	const canSave =
		name.trim().length > 0 && (visibility !== "teams" || teamIds.length > 0);

	const save = async () => {
		if (!canSave || saving) return;
		setSaving(true);
		try {
			const payload = {
				name: name.trim(),
				emoji: iconMode === "emoji" ? emoji : null,
				color: iconMode === "color" ? color : null,
				group: group || null,
				description: description.trim(),
				visibility,
				teamIds,
			};
			const saved = project
				? await updateProject(project.id, payload)
				: await createProject(payload);
			if (iconMode === "image" && imageFile) {
				await setProjectImage(saved.id, imageFile);
			} else if (
				project?.imageRevision &&
				(iconMode !== "image" || removeImage)
			) {
				await setProjectImage(saved.id, null);
			}
			onOpenChange(false);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveError")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{project ? t("editTitle") : t("createTitle")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>
				<div>
					<label
						htmlFor="project-name"
						className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground"
					>
						{t("nameAndIcon")}
					</label>
					<div className="flex items-center gap-2">
						<span
							aria-hidden
							className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-input bg-card"
						>
							{iconMode === "image" && imageFile ? (
								<ImageFilePreview file={imageFile} />
							) : (
								<ProjectGlyph
									project={{
										id: project?.id ?? "",
										emoji: iconMode === "emoji" ? emoji : null,
										color: iconMode === "color" ? color : null,
										imageRevision:
											iconMode === "image" && !removeImage
												? (project?.imageRevision ?? null)
												: null,
									}}
									className={
										iconMode === "image" ? "size-full rounded-none" : "size-5 text-lg"
									}
									folderClassName="size-4 text-brand"
								/>
							)}
						</span>
						<input
							id="project-name"
							autoFocus
							maxLength={255}
							value={name}
							onChange={(event) => {
								setName(event.target.value);
							}}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									void save();
								}
							}}
							placeholder={t("namePlaceholder")}
							className="h-10 min-w-0 flex-1 rounded-[9px] border border-input bg-card px-3 text-[13.5px] font-medium text-foreground outline-none focus:border-brand"
						/>
					</div>
				</div>
				<div>
					<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
						{t("icon")}
					</span>
					<SegmentedTabs
						tabs={[
							{ key: "emoji", label: t("modes.emoji"), icon: SmilePlus },
							{ key: "color", label: t("modes.color"), icon: Palette },
							{ key: "image", label: t("modes.image"), icon: ImageIcon },
						]}
						value={iconMode}
						onChange={setIconMode}
						className="h-9 w-full"
						tabClassName="flex-1 px-3 text-[12.5px]"
					/>
					<div className="mt-3">
						{iconMode === "emoji" && (
							<div className="flex items-center gap-2">
								<EmojiPickerPopover
									open={pickerOpen}
									onOpenChange={setPickerOpen}
									onSelect={setEmoji}
									label={t("chooseEmoji")}
								>
									<button
										type="button"
										aria-label={t("chooseEmoji")}
										onKeyDown={(event) => {
											if (
												event.key !== "ArrowDown" &&
												event.key !== "ArrowUp"
											) {
												return;
											}
											event.preventDefault();
											setPickerOpen(true);
										}}
										className="flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[8px] border border-input bg-card px-3 text-[12.5px] font-medium text-foreground outline-none transition-colors hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/30"
									>
										{emoji ? (
											<span className="text-base leading-none">{emoji}</span>
										) : (
											<SmilePlus className="size-4 text-meta" />
										)}
										{t("chooseEmoji")}
									</button>
								</EmojiPickerPopover>
								{emoji && (
									<button
										type="button"
										aria-label={t("clearEmoji")}
										title={t("useFolderIcon")}
										onClick={() => {
											setEmoji(null);
										}}
										className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta outline-none transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 dark:hover:bg-white/10 dark:hover:text-white"
									>
										<X className="size-3.5" />
									</button>
								)}
							</div>
						)}
						{iconMode === "color" && (
							<ColorSwatches
								colors={AGENT_COLORS}
								value={color ?? ""}
								onChange={setColor}
								label={t("customColor")}
								shape="square"
								className="justify-start"
							/>
						)}
						{iconMode === "image" && (
							<ImageUpload
								currentUrl={
									project?.imageRevision
										? projectImageUrl(project.id, project.imageRevision)
										: null
								}
								file={imageFile}
								removed={removeImage}
								disabled={saving}
								onFileChange={(file) => {
									setImageFile(file);
									if (file) setRemoveImage(false);
								}}
								onRemove={() => {
									setImageFile(null);
									setRemoveImage(Boolean(project?.imageRevision));
								}}
								label={t("image")}
							/>
						)}
					</div>
				</div>
				<GroupPicker value={group} groups={availableGroups} onChange={setGroup} />
				<label className="block">
					<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
						{tc("description")}
					</span>
					<textarea
						maxLength={4_000}
						value={description}
						onChange={(event) => {
							setDescription(event.target.value);
						}}
						placeholder={t("descriptionPlaceholder")}
						className="min-h-24 w-full resize-y rounded-[9px] border border-input bg-card px-3 py-2.5 text-[13px] leading-5 text-foreground outline-none placeholder:text-meta focus:border-brand"
					/>
				</label>
				<VisibilityPicker
					visibility={visibility}
					teamIds={teamIds}
					onChange={(nextVisibility, nextTeamIds) => {
						setVisibility(nextVisibility);
						setTeamIds(nextTeamIds);
					}}
				/>
				<DialogFooter>
					<DialogButton
						variant="outline"
						onClick={() => {
							onOpenChange(false);
						}}
					>
						{tc("cancel")}
					</DialogButton>
					<DialogButton
						disabled={!canSave || saving}
						onClick={() => {
							void save();
						}}
					>
						{saving
							? tc("saving")
							: project
								? tc("saveChanges")
								: t("create")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
