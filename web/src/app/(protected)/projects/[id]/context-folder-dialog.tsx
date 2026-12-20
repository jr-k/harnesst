"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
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
import type { ProjectContextFileSummary } from "@/types/projects";
import { dirname } from "./context-tree";

export type ContextFolderDialogState =
	| { mode: "create"; parent: string }
	| { mode: "move"; path: string }
	| { mode: "file"; file: ProjectContextFileSummary }
	| null;

const normalize = (path: string) =>
	path
		.split("/")
		.map((part) => part.trim())
		.filter(Boolean)
		.join("/");

/** Creates or moves a folder, or renames and moves a file. */
export function ContextFolderDialog({
	projectId,
	state,
	onClose,
	onSaved,
}: {
	projectId: string;
	state: ContextFolderDialogState;
	onClose: () => void;
	/** The folder to reveal. */
	onSaved: (path: string) => void;
}) {
	const t = useTranslations("projects.folderDialog");
	const tc = useTranslations("common");
	const createFolder = useProjectsStore((store) => store.createContextFolder);
	const moveFolder = useProjectsStore((store) => store.moveContextFolder);
	const updateFile = useProjectsStore((store) => store.updateContextFile);
	const [path, setPath] = useState("");
	const [saving, setSaving] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	// Set while rendering, so the field already shows it when the dialog
	// mounts and takes focus.
	const [shown, setShown] = useState(state);
	if (state !== shown) {
		setShown(state);
		if (state) {
			setPath(
				state.mode === "create"
					? state.parent
						? `${state.parent}/`
						: ""
					: state.mode === "move"
						? state.path
						: state.file.path,
			);
		}
	}

	const next = normalize(path);
	const unchanged =
		(state?.mode === "move" && next === state.path) ||
		(state?.mode === "file" && next === state.file.path);

	const save = async () => {
		if (!state || !next || unchanged || saving) return;
		setSaving(true);
		try {
			if (state.mode === "create") {
				await createFolder(projectId, next);
				onSaved(next);
			} else if (state.mode === "move") {
				await moveFolder(projectId, state.path, next);
				onSaved(next);
			} else {
				await updateFile(state.file.id, { path: next, revision: state.file.revision });
				onSaved(dirname(next));
			}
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
			<DialogContent
				onOpenAutoFocus={(event) => {
					const field = input.current;
					if (state?.mode !== "file" || !field) return;
					// The file name without its extension, ready to be retyped,
					// instead of the whole path.
					event.preventDefault();
					const start = field.value.lastIndexOf("/") + 1;
					const dot = field.value.lastIndexOf(".");
					field.focus();
					field.setSelectionRange(start, dot > start ? dot : field.value.length);
				}}
			>
				<DialogHeader>
					<DialogTitle>
						{state?.mode === "file"
							? t("fileTitle")
							: state?.mode === "move"
								? t("moveTitle")
								: t("createTitle")}
					</DialogTitle>
					<DialogDescription>
						{state?.mode === "file"
							? t("fileDescription")
							: state?.mode === "move"
								? t("moveDescription")
								: t("createDescription")}
					</DialogDescription>
				</DialogHeader>
				<label className="block">
					<span className="mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground">
						{state?.mode === "file" ? t("filePathLabel") : t("pathLabel")}
					</span>
					<input
						ref={input}
						// A focused field would skip `onOpenAutoFocus`.
						autoFocus={state?.mode !== "file"}
						maxLength={500}
						value={path}
						placeholder={state?.mode === "file" ? "specs/context.md" : "specs/backend"}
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
							: state?.mode === "file"
								? tc("save")
								: state?.mode === "move"
									? t("moveSubmit")
									: t("createSubmit")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
