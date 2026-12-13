"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ColorSwatches } from "@/components/ui/color-swatches";
import {
	AsyncSearchSelect,
	type AsyncSearchOption,
} from "@/components/ui/async-search-select";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { FolderIcon } from "@/components/ui/folder-color";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as projectsApi from "@/lib/api/resources/projects";
import { AGENT_COLORS } from "@/lib/colors";
import { getProjectFolderPath } from "@/lib/project-folders";
import { useProjectsStore } from "@/stores/projects-store";
import type { ProjectFolder, ProjectTree } from "@/types/projects";

const descendantIds = (
	folderId: string,
	folders: ProjectFolder[],
): Set<string> => {
	const result = new Set<string>([folderId]);
	let changed = true;
	while (changed) {
		changed = false;
		for (const folder of folders) {
			if (folder.parentId && result.has(folder.parentId) && !result.has(folder.id)) {
				result.add(folder.id);
				changed = true;
			}
		}
	}
	return result;
};

export function FolderDialog({
	open,
	onOpenChange,
	project,
	folder,
	initialParentId,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	project: ProjectTree | null;
	folder: ProjectFolder | null;
	initialParentId: string | null;
}) {
	const t = useTranslations("layout.folderDialog");
	const tPlacement = useTranslations("layout.placement");
	const tc = useTranslations("common");
	const createFolder = useProjectsStore((state) => state.createFolder);
	const updateFolder = useProjectsStore((state) => state.updateFolder);
	const [name, setName] = useState("");
	const [parentId, setParentId] = useState<string | null>(null);
	const [color, setColor] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!open) return;
		setName(folder?.name ?? "");
		setParentId(folder?.parentId ?? initialParentId);
		setColor(folder?.color ?? null);
	}, [folder, initialParentId, open]);

	const unavailable = useMemo(
		() =>
			folder && project
				? descendantIds(folder.id, project.folders)
				: new Set<string>(),
		[folder, project],
	);
	const selectedParent = project?.folders.find(
		(candidate) => candidate.id === parentId,
	);
	const selectedParentOption: AsyncSearchOption | null =
		selectedParent && project
			? {
					value: selectedParent.id,
					label: getProjectFolderPath(selectedParent, project.folders),
				}
			: null;
	const projectId = project?.id ?? null;
	const loadParentOptions = useCallback(
		async (query: string, signal: AbortSignal) => {
			if (!projectId) return [];
			return (await projectsApi.searchProjectFolders(projectId, query, signal))
				.filter((candidate) => !unavailable.has(candidate.id))
				.map((candidate) => ({ value: candidate.id, label: candidate.path }));
		},
		[projectId, unavailable],
	);

	const save = async () => {
		if (!project || !name.trim() || saving) return;
		setSaving(true);
		try {
			if (folder) {
				await updateFolder(folder.id, { name: name.trim(), parentId, color });
			} else {
				await createFolder(project.id, { name: name.trim(), parentId, color });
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
					<DialogTitle>{folder ? t("editTitle") : t("createTitle")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>
				<label className="block">
					<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
						{tc("name")}
					</span>
					<span className="relative block">
						<FolderIcon
							color={color}
							className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-brand dark:text-panel-terminal"
						/>
						<input
							autoFocus
							maxLength={255}
							value={name}
							onChange={(event) => {
								setName(event.target.value);
							}}
							className="h-10 w-full rounded-[9px] border border-input bg-card pr-3 pl-9 text-[13.5px] font-medium text-foreground outline-none focus:border-brand"
						/>
					</span>
				</label>
				<div>
					<div className="mb-1.5 flex items-center justify-between">
						<span className="text-[11px] font-semibold text-label dark:text-muted-foreground">
							{t("color")}
						</span>
						<button
							type="button"
							disabled={!color}
							onClick={() => {
								setColor(null);
							}}
							className="cursor-pointer whitespace-nowrap text-[11.5px] font-medium text-meta transition-colors hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:text-meta"
						>
							{t("defaultColor")}
						</button>
					</div>
					<ColorSwatches
						colors={AGENT_COLORS}
						value={color ?? ""}
						onChange={setColor}
						label={t("customColor")}
						shape="square"
						className="justify-start"
					/>
				</div>
				<AsyncSearchSelect
					label={t("parent")}
					value={parentId}
					selectedOption={selectedParentOption}
					placeholder={tPlacement("searchFolders")}
					emptyValueLabel={tPlacement("projectRoot")}
					disabled={!project}
					loadOptions={loadParentOptions}
					onChange={(nextParentId) => {
						setParentId(nextParentId);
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
						disabled={!name.trim() || saving}
						onClick={() => {
							void save();
						}}
					>
						{saving
							? tc("saving")
							: folder
								? tc("saveChanges")
								: t("create")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
