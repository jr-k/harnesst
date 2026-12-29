"use client";

import { useState, type SyntheticEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { TagDot } from "@/components/threads/thread-tag";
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
import { getApiErrorMessage } from "@/lib/api/errors";
import { AGENT_COLORS } from "@/lib/colors";
import {
	type ThreadTagsDialogState,
	useThreadTagsStore,
} from "@/stores/thread-tags-store";
import type { ThreadTag } from "@/types/threads";

const TAG_NAME_MAX_LENGTH = 40;

function TagForm({
	tag,
	onSaved,
	onCancel,
}: {
	/** Null creates a tag. */
	tag: ThreadTag | null;
	onSaved: (tag: ThreadTag) => void;
	onCancel: () => void;
}) {
	const t = useTranslations("layout.threadTags");
	const tc = useTranslations("common");
	const tags = useThreadTagsStore((state) => state.tags);
	const createTag = useThreadTagsStore((state) => state.createTag);
	const updateTag = useThreadTagsStore((state) => state.updateTag);
	const [name, setName] = useState(tag?.name ?? "");
	const [color, setColor] = useState(
		() =>
			tag?.color ??
			AGENT_COLORS.find((preset) => tags.every((item) => item.color !== preset)) ??
			AGENT_COLORS[0],
	);
	const [saving, setSaving] = useState(false);
	const trimmed = name.trim();

	const submit = async (event: SyntheticEvent) => {
		event.preventDefault();
		if (!trimmed || saving) return;
		setSaving(true);
		try {
			const payload = { name: trimmed, color };
			onSaved(tag ? await updateTag(tag.id, payload) : await createTag(payload));
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveError")));
			setSaving(false);
		}
	};

	return (
		<form
			onSubmit={(event) => {
				void submit(event);
			}}
			className="flex flex-col gap-5"
		>
			<div className="flex flex-col gap-[7px]">
				<label
					htmlFor="thread-tag-name"
					className="text-[13px] font-semibold text-ink dark:text-panel-button"
				>
					{t("name")}
				</label>
				<div className="relative">
					<TagDot
						color={color}
						className="pointer-events-none absolute top-1/2 left-3 size-2.5 -translate-y-1/2"
					/>
					<input
						id="thread-tag-name"
						type="text"
						autoFocus
						maxLength={TAG_NAME_MAX_LENGTH}
						placeholder={t("namePlaceholder")}
						value={name}
						onChange={(event) => {
							setName(event.target.value);
						}}
						className="w-full rounded-lg border border-input bg-card py-[9px] pr-3 pl-8 text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] dark:placeholder:text-panel-dim"
					/>
				</div>
			</div>
			<div className="flex flex-col gap-2.5">
				<span className="text-[13px] font-semibold text-ink dark:text-panel-button">
					{t("color")}
				</span>
				<ColorSwatches
					colors={AGENT_COLORS}
					value={color}
					onChange={setColor}
					label={t("customColor")}
					className="justify-start"
				/>
			</div>
			<DialogFooter>
				<DialogButton variant="outline" onClick={onCancel}>
					{tc("cancel")}
				</DialogButton>
				<DialogButton type="submit" disabled={saving || !trimmed}>
					{saving ? tc("saving") : tc("save")}
				</DialogButton>
			</DialogFooter>
		</form>
	);
}

const ROW_BUTTON =
	"flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-foreground";

function TagsDialogBody({
	state,
	onClose,
}: {
	state: ThreadTagsDialogState;
	onClose: () => void;
}) {
	const t = useTranslations("layout.threadTags");
	const confirm = useConfirmDialog();
	const tags = useThreadTagsStore((store) => store.tags);
	const deleteTag = useThreadTagsStore((store) => store.deleteTag);
	/** In "manage": the tag being edited, "new", or null for the list. */
	const [editing, setEditing] = useState<ThreadTag | "new" | null>(null);

	const remove = async (tag: ThreadTag) => {
		const accepted = await confirm({
			title: t("delete.title", { name: tag.name }),
			description: t("delete.description"),
			confirmLabel: t("delete.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteTag(tag.id);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("delete.error")));
		}
	};

	if (state.mode === "create" || editing !== null) {
		const tag = editing === "new" ? null : editing;
		const back = () => {
			if (state.mode === "create") onClose();
			else setEditing(null);
		};
		return (
			<>
				<DialogHeader>
					<DialogTitle>{tag ? t("editTitle") : t("createTitle")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>
				<TagForm
					tag={tag}
					onCancel={back}
					onSaved={(saved) => {
						if (state.mode === "create") state.onCreated?.(saved);
						back();
					}}
				/>
			</>
		);
	}

	return (
		<>
			<DialogHeader>
				<DialogTitle>{t("manageTitle")}</DialogTitle>
				<DialogDescription>{t("description")}</DialogDescription>
			</DialogHeader>
			{tags.length === 0 ? (
				<p className="py-4 text-center text-[13px] text-meta">{t("empty")}</p>
			) : (
				<ul className="-mx-2 flex max-h-[320px] flex-col overflow-y-auto">
					{tags.map((tag) => (
						<li
							key={tag.id}
							className="flex items-center gap-2.5 rounded-lg py-0.5 pr-1 pl-2 hover:bg-hover/60"
						>
							<TagDot color={tag.color} className="size-2.5" />
							<span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground">
								{tag.name}
							</span>
							<button
								type="button"
								aria-label={t("edit", { name: tag.name })}
								title={t("edit", { name: tag.name })}
								onClick={() => {
									setEditing(tag);
								}}
								className={ROW_BUTTON}
							>
								<Pencil className="size-3.5" />
							</button>
							<button
								type="button"
								aria-label={t("delete.title", { name: tag.name })}
								title={t("delete.confirm")}
								onClick={() => {
									void remove(tag);
								}}
								className={`${ROW_BUTTON} hover:text-destructive`}
							>
								<Trash2 className="size-3.5" />
							</button>
						</li>
					))}
				</ul>
			)}
			<DialogFooter>
				<DialogButton
					onClick={() => {
						setEditing("new");
					}}
				>
					<Plus className="size-3.5" />
					{t("createTitle")}
				</DialogButton>
			</DialogFooter>
		</>
	);
}

/** Mounted once: any tag menu opens it through the store. */
export function ThreadTagsDialog() {
	const dialog = useThreadTagsStore((state) => state.dialog);
	const setDialog = useThreadTagsStore((state) => state.setDialog);
	const close = () => {
		setDialog(null);
	};
	return (
		<Dialog
			open={dialog !== null}
			onOpenChange={(open) => {
				if (!open) close();
			}}
		>
			<DialogContent className="sm:max-w-[440px]">
				{dialog && <TagsDialogBody state={dialog} onClose={close} />}
			</DialogContent>
		</Dialog>
	);
}
