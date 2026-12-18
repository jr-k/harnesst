"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import {
	ChevronRight,
	Copy,
	FilePlus,
	Folder,
	FolderOpen,
	FolderPlus,
	Loader2,
	MoreHorizontal,
	Pencil,
	Plus,
	Search,
	Trash2,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { FileTypeIcon } from "@/app/(protected)/skills/components/file-type-icon";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { CodebaseChangedFile } from "@/types/codebases";

interface TreeNode {
	name: string;
	path: string;
	folders: Map<string, TreeNode>;
	files: string[];
}

const MAX_FILTERED = 300;

export type NewEntryKind = "file" | "folder";

type PendingOp = ({ op: "create" } | { op: "delete" } | { op: "rename"; to: string }) & {
	path: string;
	kind: NewEntryKind;
	written?: boolean;
	/** The list shown once the write went through: a newer one settles the
	 * entry even without it, since an ignored path is never listed. */
	writtenOver?: string[];
};

function ancestors(path: string, includeSelf = false): string[] {
	const parts = path.split("/");
	const end = includeSelf ? parts.length : parts.length - 1;
	return parts.slice(0, end).map((_, index) => parts.slice(0, index + 1).join("/"));
}

const isListed = (files: string[], path: string, kind: NewEntryKind) =>
	kind === "file" ? files.includes(path) : files.some((file) => file.startsWith(`${path}/`));

const isUnder = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

function isSettled(op: PendingOp, files: string[]): boolean {
	if (op.writtenOver !== undefined && op.writtenOver !== files) return true;
	if (op.op === "create") return isListed(files, op.path, op.kind);
	if (op.op === "delete") return !isListed(files, op.path, op.kind);
	return isListed(files, op.to, op.kind) && !isListed(files, op.path, op.kind);
}

function buildTree(files: string[], folders: string[] = []): TreeNode {
	const root: TreeNode = { name: "", path: "", folders: new Map(), files: [] };
	const walk = (parts: string[]) => {
		let node = root;
		for (const part of parts) {
			let next = node.folders.get(part);
			if (!next) {
				next = {
					name: part,
					path: node.path ? `${node.path}/${part}` : part,
					folders: new Map(),
					files: [],
				};
				node.folders.set(part, next);
			}
			node = next;
		}
		return node;
	};
	for (const file of files) walk(file.split("/").slice(0, -1)).files.push(file);
	for (const folder of folders) walk(folder.split("/"));
	return root;
}

const byName = (a: string, b: string) =>
	a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

const STATUS_CLASS: Record<CodebaseChangedFile["status"], string> = {
	added: "text-emerald-600 dark:text-emerald-400",
	modified: "text-amber-600 dark:text-amber-400",
	deleted: "text-destructive line-through",
	renamed: "text-sky-600 dark:text-sky-400",
};

const ROW_CLASS =
	"flex h-[26px] w-full cursor-pointer items-center gap-1.5 rounded-[5px] pr-2 text-left text-[12.5px] transition-colors hover:bg-hover dark:hover:bg-white/[0.05]";

export function FileTree({
	files,
	selectedPath,
	onSelect,
	changes,
	onCreate,
	onDelete,
	onRename,
	writeDisabledReason,
	className,
}: {
	files: string[];
	selectedPath: string | null;
	onSelect: (path: string) => void;
	/** Files the conversation changed, marked in the tree. */
	changes?: ReadonlyMap<string, CodebaseChangedFile["status"]>;
	/** Each resolves to whether the change went through; without them the
	 * tree is read-only. */
	onCreate?: (path: string, kind: NewEntryKind) => Promise<boolean>;
	onDelete?: (path: string, kind: NewEntryKind) => Promise<boolean>;
	onRename?: (path: string, destination: string, kind: NewEntryKind) => Promise<boolean>;
	writeDisabledReason?: string | null;
	className?: string;
}) {
	const t = useTranslations("code.explorer");
	const confirm = useConfirmDialog();
	const [pending, setPending] = useState<PendingOp[]>([]);
	if (pending.some((op) => op.written && !op.writtenOver)) {
		setPending(
			pending.map((op) => (op.written && !op.writtenOver ? { ...op, writtenOver: files } : op)),
		);
	}
	const livePending = useMemo(
		() => pending.filter((op) => !isSettled(op, files)),
		[pending, files],
	);
	if (livePending.length !== pending.length) setPending(livePending);

	// The list as it will be once the pending changes land, and the rows they
	// touch (with the folders only they bring).
	const shown = useMemo(() => {
		if (livePending.length === 0) {
			return { files, folders: [] as string[], pendingPaths: new Set<string>() };
		}
		let list = files;
		const folders: string[] = [];
		const marked = new Set<string>();
		for (const op of livePending) {
			if (op.op === "create") {
				if (op.kind === "file") list = [...list, op.path];
				else folders.push(op.path);
				marked.add(op.path);
			} else if (op.op === "delete") {
				marked.add(op.path);
				for (const file of list) if (isUnder(file, op.path)) marked.add(file);
			} else {
				const moved = list.filter((file) => isUnder(file, op.path));
				const renamed = moved.map((file) => op.to + file.slice(op.path.length));
				list = [...list.filter((file) => !isUnder(file, op.path)), ...renamed];
				marked.add(op.to);
				for (const file of renamed) marked.add(file);
			}
		}
		const listedFolders = new Set(files.flatMap((file) => ancestors(file)));
		const pendingPaths = new Set(marked);
		for (const path of marked) {
			for (const folder of ancestors(path)) {
				if (!listedFolders.has(folder)) pendingPaths.add(folder);
			}
		}
		return { files: list, folders, pendingPaths };
	}, [files, livePending]);
	const tree = useMemo(() => buildTree(shown.files, shown.folders), [shown]);
	const { pendingPaths } = shown;

	const [open, setOpen] = useState<Set<string>>(() => new Set());
	const reveal = (folders: string[]) => {
		setOpen((current) => new Set([...current, ...folders]));
	};
	// The selected file's folders open once per selection (a restored one
	// included), then stay the user's to close.
	const [revealedPath, setRevealedPath] = useState<string | null>(null);
	if (selectedPath !== revealedPath) {
		setRevealedPath(selectedPath);
		const folders = selectedPath ? ancestors(selectedPath) : [];
		if (folders.some((folder) => !open.has(folder))) {
			setOpen(new Set([...open, ...folders]));
		}
	}
	const [filter, setFilter] = useState("");
	const needle = filter.trim().toLowerCase();
	const matches = useMemo(
		() =>
			needle
				? shown.files.filter((file) => file.toLowerCase().includes(needle)).slice(0, MAX_FILTERED)
				: [],
		[shown, needle],
	);
	const changedFolders = useMemo(() => {
		const folders = new Set<string>();
		for (const path of changes?.keys() ?? []) {
			for (const folder of ancestors(path)) folders.add(folder);
		}
		return folders;
	}, [changes]);

	const settle = (op: PendingOp, ok: boolean) => {
		setPending((current) =>
			ok
				? current.map((item) => (item === op ? { ...item, written: true } : item))
				: current.filter((item) => item !== op),
		);
	};

	/** Why a new path cannot be used, or null. */
	const pathProblem = (path: string, movedFrom?: string): string | null => {
		const parts = path.split("/");
		if (parts.some((part) => part === "" || part === "." || part === "..")) {
			return t("create.invalid");
		}
		if (movedFrom !== undefined && isUnder(path, movedFrom)) return t("create.invalid");
		const fileOnPath = ancestors(path).find((folder) => shown.files.includes(folder));
		if (fileOnPath) return t("create.fileOnPath", { path: fileOnPath });
		const taken =
			shown.files.includes(path) ||
			shown.files.some((file) => file.startsWith(`${path}/`)) ||
			shown.folders.some((folder) => isUnder(folder, path));
		return taken ? t("create.exists") : null;
	};

	const canWrite = !writeDisabledReason;

	// -- create ---------------------------------------------------------------

	const [creating, setCreating] = useState<NewEntryKind | null>(null);
	const [draft, setDraft] = useState("");
	const [draftError, setDraftError] = useState<string | null>(null);
	const [draftInput, setDraftInput] = useState<HTMLInputElement | null>(null);
	const [draftPrefix, setDraftPrefix] = useState("");
	useLayoutEffect(() => {
		draftInput?.focus();
	}, [draftInput]);

	const startCreating = (kind: NewEntryKind, folder?: string) => {
		const base = folder ?? selectedPath?.split("/").slice(0, -1).join("/");
		const prefix = base ? `${base}/` : "";
		setDraftPrefix(prefix);
		setCreating(kind);
		setDraft(prefix);
		setDraftError(null);
		if (folder) reveal(ancestors(folder, true));
	};

	// A menu hands focus back to its trigger once closed: not over an input
	// one of its items just opened.
	const onMenuCloseAutoFocus = (event: Event) => {
		if (creating === null && renaming === null) return;
		event.preventDefault();
		(draftInput ?? renameInput)?.focus();
	};

	const cancelCreating = () => {
		setCreating(null);
		setDraftError(null);
	};

	const submitDraft = async () => {
		if (!creating || !onCreate) return;
		const kind = draft.trim().endsWith("/") ? "folder" : creating;
		const path = draft.trim().replace(/^\/+|\/+$/g, "");
		if (!path) return;
		const problem = pathProblem(path);
		if (problem) {
			setDraftError(problem);
			return;
		}
		const typed = draft;
		const op: PendingOp = { op: "create", path, kind };
		setPending((current) => [...current, op]);
		reveal(ancestors(path, kind === "folder"));
		setFilter("");
		setCreating(null);
		const created = await onCreate(path, kind);
		settle(op, created);
		if (!created) {
			setDraftPrefix(typed);
			setCreating(kind);
			setDraft(typed);
		}
	};

	// -- rename ---------------------------------------------------------------

	const [renaming, setRenaming] = useState<{ path: string; kind: NewEntryKind } | null>(null);
	const [renameDraft, setRenameDraft] = useState("");
	const [renameError, setRenameError] = useState<string | null>(null);
	const [renameInput, setRenameInput] = useState<HTMLInputElement | null>(null);

	const startRenaming = (path: string, kind: NewEntryKind, name?: string) => {
		setRenaming({ path, kind });
		setRenameDraft(name ?? path.split("/").pop() ?? path);
		setRenameError(null);
	};

	// The row's menu unmounts with the row the input replaces, restoring
	// focus as it goes: the input takes it right after.
	useLayoutEffect(() => {
		if (!renameInput) return;
		const timer = window.setTimeout(() => {
			renameInput.focus();
			const name = renameInput.value;
			const dot = renameInput.dataset.kind === "file" ? name.lastIndexOf(".") : -1;
			renameInput.setSelectionRange(0, dot > 0 ? dot : name.length);
		}, 0);
		return () => {
			window.clearTimeout(timer);
		};
	}, [renameInput]);

	const submitRename = async () => {
		if (!renaming || !onRename) return;
		const { path, kind } = renaming;
		const name = renameDraft.trim().replace(/^\/+|\/+$/g, "");
		const parent = path.split("/").slice(0, -1).join("/");
		const destination = parent && name ? `${parent}/${name}` : name;
		if (!name || destination === path) {
			setRenaming(null);
			return;
		}
		const problem = pathProblem(destination, kind === "folder" ? path : undefined);
		if (problem) {
			setRenameError(problem);
			return;
		}
		const op: PendingOp = { op: "rename", path, to: destination, kind };
		setPending((current) => [...current, op]);
		reveal(ancestors(destination));
		setRenaming(null);
		const renamed = await onRename(path, destination, kind);
		settle(op, renamed);
		if (!renamed) startRenaming(path, kind, renameDraft);
	};

	// -- delete ---------------------------------------------------------------

	const deleteEntry = async (path: string, kind: NewEntryKind) => {
		if (!onDelete) return;
		const name = path.split("/").pop() ?? path;
		const accepted = await confirm({
			title: t(kind === "folder" ? "actions.deleteFolderTitle" : "actions.deleteFileTitle", {
				name,
			}),
			description: t(
				kind === "folder" ? "actions.deleteFolderDescription" : "actions.deleteFileDescription",
			),
			confirmLabel: t("actions.delete"),
			destructive: true,
		});
		if (!accepted) return;
		const op: PendingOp = { op: "delete", path, kind };
		setPending((current) => [...current, op]);
		settle(op, await onDelete(path, kind));
	};

	// -- rows -----------------------------------------------------------------

	const toggle = (path: string) => {
		setOpen((current) => {
			const next = new Set(current);
			if (next.has(path)) next.delete(path);
			else next.add(path);
			return next;
		});
	};

	const pendingSpinner = <Loader2 className="size-3 shrink-0 animate-spin text-meta" />;

	const rowMenu = (path: string, kind: NewEntryKind) => {
		const name = path.split("/").pop() ?? path;
		const items: DropdownItem[] = [];
		if (kind === "folder" && canWrite && onCreate) {
			items.push(
				{
					label: t("actions.newFileHere"),
					icon: <FilePlus />,
					onClick: () => {
						startCreating("file", path);
					},
				},
				{
					label: t("actions.newFolderHere"),
					icon: <FolderPlus />,
					onClick: () => {
						startCreating("folder", path);
					},
				},
			);
		}
		if (canWrite && onRename) {
			items.push({
				label: t("actions.rename"),
				icon: <Pencil />,
				onClick: () => {
					startRenaming(path, kind);
				},
			});
		}
		items.push({
			label: t("actions.copyPath"),
			icon: <Copy />,
			onClick: () => {
				void navigator.clipboard.writeText(path).then(() => {
					toast.success(t("actions.pathCopied"));
				});
			},
		});
		if (canWrite && onDelete) {
			items.push(
				{ separator: true },
				{
					label: t("actions.delete"),
					icon: <Trash2 />,
					destructive: true,
					onClick: () => {
						void deleteEntry(path, kind);
					},
				},
			);
		}
		return (
			<div className="absolute inset-y-0 right-1 flex items-center">
				<DropdownMenu
					align="start"
					onCloseAutoFocus={onMenuCloseAutoFocus}
					trigger={
						<button
							type="button"
							aria-label={t("actions.more", { name })}
							title={writeDisabledReason ?? undefined}
							className="flex size-5 cursor-pointer items-center justify-center rounded-[4px] text-meta opacity-0 transition-opacity hover:bg-black/5 hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100 data-[state=open]:bg-black/5 data-[state=open]:text-foreground data-[state=open]:opacity-100 dark:hover:bg-white/10 dark:data-[state=open]:bg-white/10 [@media(hover:none)]:opacity-100"
						>
							<MoreHorizontal className="size-3.5" />
						</button>
					}
					items={items}
				/>
			</div>
		);
	};

	const renameRow = (path: string, depth: number, kind: NewEntryKind) => (
		<li key={`r:${path}`} className="py-px">
			<div
				style={{ paddingLeft: `${8 + depth * 14}px` }}
				className={cn(
					"flex h-[26px] items-center gap-1.5 rounded-[5px] border bg-card pr-1.5",
					renameError ? "border-destructive" : "border-border-hover",
				)}
			>
				{kind === "folder" ? (
					<Folder className="size-3.5 shrink-0 text-meta" />
				) : (
					<FileTypeIcon path={renameDraft || path} className="text-meta" />
				)}
				<input
					ref={setRenameInput}
					data-kind={kind}
					value={renameDraft}
					onChange={(event) => {
						setRenameDraft(event.target.value);
						setRenameError(null);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							void submitRename();
						} else if (event.key === "Escape") {
							setRenaming(null);
						}
					}}
					onBlur={() => {
						if (renameError) return;
						void submitRename();
					}}
					aria-label={t("actions.renameLabel")}
					spellCheck={false}
					autoComplete="off"
					className="min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground outline-none"
				/>
			</div>
			{renameError && (
				<p
					style={{ paddingLeft: `${8 + depth * 14}px` }}
					className="mt-0.5 text-[11.5px] text-destructive"
				>
					{renameError}
				</p>
			)}
		</li>
	);

	const fileRow = (path: string, depth: number, label: string) => {
		if (renaming?.path === path) return renameRow(path, depth, "file");
		const status = changes?.get(path);
		const isPending = pendingPaths.has(path);
		return (
			<li key={path} className="group/row relative">
				<button
					type="button"
					disabled={isPending}
					aria-busy={isPending || undefined}
					onClick={() => {
						onSelect(path);
					}}
					title={path}
					style={{ paddingLeft: `${8 + depth * 14}px` }}
					className={cn(
						ROW_CLASS,
						!isPending &&
							"group-hover/row:pr-7 group-has-[[data-state=open]]/row:pr-7 [@media(hover:none)]:pr-7",
						selectedPath === path
							? "bg-hover font-medium text-foreground dark:bg-white/[0.08]"
							: "text-subtle",
						isPending && "cursor-default opacity-50",
					)}
				>
					<FileTypeIcon path={path} className="text-meta" />
					<span className={cn("min-w-0 flex-1 truncate", status && STATUS_CLASS[status])}>
						{label}
					</span>
					{isPending && pendingSpinner}
				</button>
				{!isPending && rowMenu(path, "file")}
			</li>
		);
	};

	const folderRows = (node: TreeNode, depth: number): React.ReactNode[] => {
		const rows: React.ReactNode[] = [];
		for (const folder of [...node.folders.values()].sort((a, b) => byName(a.name, b.name))) {
			const expanded = open.has(folder.path);
			const isPending = pendingPaths.has(folder.path);
			rows.push(
				renaming?.path === folder.path ? (
					renameRow(folder.path, depth, "folder")
				) : (
					<li key={`d:${folder.path}`} className="group/row relative">
						<button
							type="button"
							aria-expanded={expanded}
							aria-busy={isPending || undefined}
							onClick={() => {
								toggle(folder.path);
							}}
							style={{ paddingLeft: `${8 + depth * 14}px` }}
							className={cn(
								ROW_CLASS,
								"text-subtle",
								!isPending &&
									"group-hover/row:pr-7 group-has-[[data-state=open]]/row:pr-7 [@media(hover:none)]:pr-7",
								isPending && "opacity-50",
							)}
						>
							<ChevronRight
								className={cn(
									"-ml-1 size-3 shrink-0 text-meta transition-transform",
									expanded && "rotate-90",
								)}
							/>
							{expanded ? (
								<FolderOpen className="size-3.5 shrink-0 text-meta" />
							) : (
								<Folder className="size-3.5 shrink-0 text-meta" />
							)}
							<span
								className={cn(
									"min-w-0 flex-1 truncate",
									changedFolders.has(folder.path) && STATUS_CLASS.modified,
								)}
							>
								{folder.name}
							</span>
							{isPending && pendingSpinner}
						</button>
						{!isPending && rowMenu(folder.path, "folder")}
					</li>
				),
			);
			if (expanded) rows.push(...folderRows(folder, depth + 1));
		}
		for (const file of [...node.files].sort((a, b) => byName(a, b))) {
			rows.push(fileRow(file, depth, file.split("/").pop() ?? file));
		}
		return rows;
	};

	return (
		<div className={cn("flex min-h-0 flex-col", className)}>
			<div className="mx-2 mb-1.5 flex shrink-0 items-center gap-1.5">
				<label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[7px] border border-input bg-card px-2.5 text-meta focus-within:border-border-hover">
					<Search className="size-3.5 shrink-0" />
					<input
						value={filter}
						onChange={(event) => {
							setFilter(event.target.value);
						}}
						onKeyDown={(event) => {
							if (event.key === "Escape") setFilter("");
						}}
						placeholder={t("filter")}
						aria-label={t("filter")}
						className="min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-meta"
					/>
					{filter && (
						<button
							type="button"
							aria-label={t("clearFilter")}
							onClick={() => {
								setFilter("");
							}}
							className="cursor-pointer text-meta hover:text-foreground"
						>
							<X className="size-3" />
						</button>
					)}
				</label>
				{onCreate && (
					<DropdownMenu
						align="end"
						onCloseAutoFocus={onMenuCloseAutoFocus}
						trigger={
							<button
								type="button"
								disabled={!canWrite}
								title={writeDisabledReason ?? t("create.label")}
								aria-label={t("create.label")}
								className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border border-input bg-card text-meta transition-colors hover:border-border-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:text-foreground"
							>
								<Plus className="size-3.5" />
							</button>
						}
						items={[
							{
								label: t("create.file"),
								icon: <FilePlus />,
								onClick: () => {
									startCreating("file");
								},
							},
							{
								label: t("create.folder"),
								icon: <FolderPlus />,
								onClick: () => {
									startCreating("folder");
								},
							},
						]}
					/>
				)}
			</div>
			{creating && (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						void submitDraft();
					}}
					className="mx-2 mb-1.5 shrink-0"
				>
					<div
						className={cn(
							"flex h-8 items-center gap-2 rounded-[7px] border bg-card px-2.5 text-meta",
							draftError ? "border-destructive" : "border-border-hover",
						)}
					>
						{creating === "folder" ? (
							<FolderPlus className="size-3.5 shrink-0" />
						) : (
							<FilePlus className="size-3.5 shrink-0" />
						)}
						<input
							ref={setDraftInput}
							value={draft}
							onChange={(event) => {
								setDraft(event.target.value);
								setDraftError(null);
							}}
							onKeyDown={(event) => {
								if (event.key === "Escape") cancelCreating();
							}}
							onBlur={() => {
								if (draft.trim() === draftPrefix) cancelCreating();
							}}
							placeholder={
								creating === "folder" ? t("create.folderPlaceholder") : t("create.filePlaceholder")
							}
							aria-label={creating === "folder" ? t("create.folder") : t("create.file")}
							spellCheck={false}
							autoComplete="off"
							className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-foreground outline-none placeholder:font-sans placeholder:text-meta"
						/>
						<button
							type="button"
							aria-label={t("create.cancel")}
							onMouseDown={(event) => {
								event.preventDefault();
							}}
							onClick={cancelCreating}
							className="cursor-pointer text-meta hover:text-foreground"
						>
							<X className="size-3" />
						</button>
					</div>
					<p
						className={cn(
							"mt-1 px-0.5 text-[11.5px]",
							draftError ? "text-destructive" : "text-meta",
						)}
					>
						{draftError ?? t("create.hint")}
					</p>
				</form>
			)}
			<ul className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
				{needle ? (
					matches.length > 0 ? (
						matches.map((path) => fileRow(path, 0, path))
					) : (
						<li className="px-3 py-6 text-center text-[12px] text-meta">{t("noMatch")}</li>
					)
				) : (
					folderRows(tree, 0)
				)}
			</ul>
		</div>
	);
}
