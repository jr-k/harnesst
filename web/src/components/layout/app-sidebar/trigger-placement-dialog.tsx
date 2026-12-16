"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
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
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { Select } from "@/components/ui/select";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getProjectFolderPath } from "@/lib/project-folders";
import { useProjectsStore } from "@/stores/projects-store";
import { useTriggersStore } from "@/stores/triggers-store";

export interface TriggerPlacementTarget {
	id: string;
	name: string;
	projectId: string | null;
	folderId: string | null;
}

export function TriggerPlacementDialog({
	open,
	onOpenChange,
	trigger,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	trigger: TriggerPlacementTarget | null;
}) {
	const t = useTranslations("layout.placement");
	const tc = useTranslations("common");
	const projects = useProjectsStore((state) => state.tree);
	const refreshTree = useProjectsStore((state) => state.refreshTree);
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const [projectId, setProjectId] = useState<string | null>(null);
	const [folderId, setFolderId] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!open) return;
		setProjectId(trigger?.projectId ?? null);
		setFolderId(trigger?.folderId ?? null);
	}, [open, trigger]);

	const folders = useMemo(
		() => projects.find((project) => project.id === projectId)?.folders ?? [],
		[projectId, projects],
	);

	const save = async () => {
		if (!trigger || saving) return;
		setSaving(true);
		try {
			await updateTrigger(trigger.id, { projectId, folderId });
			await refreshTree();
			onOpenChange(false);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("trigger.error")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("trigger.title")}</DialogTitle>
					<DialogDescription className="truncate">
						{trigger?.name
							? t("trigger.description", { name: trigger.name })
							: t("trigger.descriptionFallback")}
					</DialogDescription>
				</DialogHeader>
				<div className="grid gap-3 sm:grid-cols-2">
					<label className="block">
						<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
							{t("project")}
						</span>
						<Select
							value={projectId ?? ""}
							options={[
								{ value: "", label: t("noProject") },
								...projects.map((project) => ({
									value: project.id,
									label: project.name,
									icon:
										project.emoji || project.color || project.imageRevision ? (
											<ProjectGlyph project={project} className="size-3.5 text-[13px]" />
										) : undefined,
								})),
							]}
							onChange={(nextProjectId) => {
								setProjectId(nextProjectId || null);
								setFolderId(null);
							}}
						/>
					</label>
					<label className="block">
						<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
							{t("folder")}
						</span>
						<Select
							value={folderId ?? ""}
							disabled={projectId === null}
							options={[
								{ value: "", label: t("projectRoot") },
								...folders.map((folder) => ({
									value: folder.id,
									label: getProjectFolderPath(folder, folders),
								})),
							]}
							onChange={(nextFolderId) => {
								setFolderId(nextFolderId || null);
							}}
						/>
					</label>
				</div>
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
						disabled={!trigger || saving}
						onClick={() => {
							void save();
						}}
					>
						{saving ? t("moving") : t("move")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
