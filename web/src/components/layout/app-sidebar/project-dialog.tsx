"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Folder, X } from "lucide-react";
import { toast } from "sonner";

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
import { VisibilityPicker } from "@/components/ui/visibility-picker";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useProjectsStore } from "@/stores/projects-store";
import type { Project } from "@/types/projects";
import type { ResourceVisibility } from "@/types/visibility";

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
	const [name, setName] = useState("");
	const [emoji, setEmoji] = useState<string | null>(null);
	const [description, setDescription] = useState("");
	const [visibility, setVisibility] =
		useState<ResourceVisibility>("personal");
	const [teamIds, setTeamIds] = useState<string[]>([]);
	const [saving, setSaving] = useState(false);
	const [pickerOpen, setPickerOpen] = useState(false);

	useEffect(() => {
		if (!open) return;
		setName(project?.name ?? "");
		setEmoji(project?.emoji ?? null);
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
				emoji,
				description: description.trim(),
				visibility,
				teamIds,
			};
			if (project) {
				await updateProject(project.id, payload);
			} else {
				await createProject(payload);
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
								className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-input bg-card text-lg outline-none transition-colors hover:border-border-hover focus-visible:ring-2 focus-visible:ring-ring/30"
							>
								{emoji ?? <Folder className="size-4 text-brand" />}
							</button>
						</EmojiPickerPopover>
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
				</div>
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
