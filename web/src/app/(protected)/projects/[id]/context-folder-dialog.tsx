"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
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
import { getApiErrorMessage } from "@/lib/api/errors";
import { useProjectsStore } from "@/stores/projects-store";

export type ContextFolderDialogState =
	| { mode: "create"; parent: string }
	| { mode: "move"; path: string }
	| null;

const normalize = (path: string) =>
	path
		.split("/")
		.map((part) => part.trim())
		.filter(Boolean)
		.join("/");

export function ContextFolderDialog({
	projectId,
	state,
	onClose,
	onSaved,
}: {
	projectId: string;
	state: ContextFolderDialogState;
	onClose: () => void;
	onSaved: (path: string) => void;
}) {
	const t = useTranslations("projects.folderDialog");
	const tc = useTranslations("common");
	const createFolder = useProjectsStore((store) => store.createContextFolder);
	const moveFolder = useProjectsStore((store) => store.moveContextFolder);
	const [path, setPath] = useState("");
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!state) return;
		setPath(state.mode === "create" ? (state.parent ? `${state.parent}/` : "") : state.path);
	}, [state]);

	const next = normalize(path);
	const unchanged = state?.mode === "move" && next === state.path;

	const save = async () => {
		if (!state || !next || unchanged || saving) return;
		setSaving(true);
		try {
			if (state.mode === "create") {
				await createFolder(projectId, next);
			} else {
				await moveFolder(projectId, state.path, next);
			}
			onSaved(next);
			onClose();
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog
			open={state !== null}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{state?.mode === "move" ? t("moveTitle") : t("createTitle")}
					</DialogTitle>
					<DialogDescription>
						{state?.mode === "move"
							? t("moveDescription")
							: t("createDescription")}
					</DialogDescription>
				</DialogHeader>
				<label className="block">
					<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
						{t("pathLabel")}
					</span>
					<input
						autoFocus
						maxLength={500}
						value={path}
						placeholder="specs/backend"
						onChange={(event) => {
							setPath(event.target.value);
						}}
						onKeyDown={(event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								void save();
							}
						}}
						className="h-10 w-full rounded-[9px] border border-input bg-card px-3 font-mono text-[13px] text-foreground outline-none focus:border-brand"
					/>
				</label>
				<DialogFooter>
					<DialogButton variant="outline" onClick={onClose}>
						{tc("cancel")}
					</DialogButton>
					<DialogButton
						disabled={!next || unchanged || saving}
						onClick={() => {
							void save();
						}}
					>
						{saving
							? tc("saving")
							: state?.mode === "move"
								? t("moveSubmit")
								: t("createSubmit")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
