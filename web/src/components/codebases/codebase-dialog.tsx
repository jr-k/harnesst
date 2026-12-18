"use client";

import { useEffect, useMemo, useState } from "react";
import {
	FolderOpen,
	GitBranch,
	HardDrive,
	ImageIcon,
	type LucideIcon,
	Palette,
	ScrollText,
	SlidersHorizontal,
	SmilePlus,
	X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { CodebaseGlyph } from "@/components/codebases/codebase-glyph";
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
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Select } from "@/components/ui/select";
import { VisibilityPicker } from "@/components/ui/visibility-picker";
import { getApiErrorMessage } from "@/lib/api/errors";
import { codebaseImageUrl } from "@/lib/api/resources/codebases";
import { listSandboxes } from "@/lib/api/resources/sandboxes";
import { AGENT_COLORS } from "@/lib/colors";
import { isDesktop } from "@/lib/desktop";
import { canChooseFolder, chooseFolder } from "@/lib/desktop-folders";
import { groupOptions } from "@/lib/groups";
import { cn } from "@/lib/utils";
import { useCodebasesStore } from "@/stores/codebases-store";
import type { Codebase, CodebaseSource } from "@/types/codebases";
import type { Sandbox } from "@/types/sandboxes";
import type { ResourceVisibility } from "@/types/visibility";

const NO_SANDBOX = "none";

type IconMode = "emoji" | "color" | "image";

type Section = "source" | "general" | "instructions";

function initialIconMode(codebase: Codebase | null): IconMode {
	if (codebase?.imageRevision) return "image";
	if (codebase?.color && !codebase.emoji) return "color";
	return "emoji";
}

const LABEL =
	"mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground";
const INPUT =
	"h-10 w-full min-w-0 rounded-[9px] border border-input bg-card px-3 text-[13.5px] text-foreground outline-none placeholder:font-sans placeholder:text-meta focus:border-brand disabled:cursor-not-allowed disabled:opacity-60";

/** The repository's name from its URL, as a default codebase name. */
function nameFromGitUrl(url: string): string {
	const last = url.trim().replace(/\/+$/, "").split(/[/:]/).at(-1) ?? "";
	return last.replace(/\.git$/, "");
}

function nameFromPath(path: string): string {
	return path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
}

export function CodebaseDialog({
	open,
	onOpenChange,
	codebase,
	onSaved,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	codebase: Codebase | null;
	onSaved?: (codebase: Codebase) => void;
}) {
	const t = useTranslations("code.dialog");
	const tc = useTranslations("common");
	const createCodebase = useCodebasesStore((state) => state.createCodebase);
	const updateCodebase = useCodebasesStore((state) => state.updateCodebase);
	const setCodebaseImage = useCodebasesStore((state) => state.setCodebaseImage);
	const codebases = useCodebasesStore((state) => state.codebases);
	const availableGroups = useMemo(() => groupOptions(codebases), [codebases]);
	const folderPicker = canChooseFolder();

	const [source, setSource] = useState<CodebaseSource>("git");
	const [name, setName] = useState("");
	const [nameTouched, setNameTouched] = useState(false);
	const [iconMode, setIconMode] = useState<IconMode>("emoji");
	const [emoji, setEmoji] = useState<string | null>(null);
	const [color, setColor] = useState<string | null>(null);
	const [imageFile, setImageFile] = useState<File | null>(null);
	const [removeImage, setRemoveImage] = useState(false);
	const [group, setGroup] = useState("");
	const [description, setDescription] = useState("");
	const [gitUrl, setGitUrl] = useState("");
	const [gitRef, setGitRef] = useState("");
	const [gitToken, setGitToken] = useState("");
	const [clearToken, setClearToken] = useState(false);
	const [localPath, setLocalPath] = useState("");
	const [sandboxId, setSandboxId] = useState<string>(NO_SANDBOX);
	const [instructions, setInstructions] = useState("");
	const [visibility, setVisibility] = useState<ResourceVisibility>("personal");
	const [teamIds, setTeamIds] = useState<string[]>([]);
	const [sandboxes, setSandboxes] = useState<Sandbox[]>([]);
	const [pickerOpen, setPickerOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [section, setSection] = useState<Section>("source");

	useEffect(() => {
		if (!open) return;
		setSection(codebase ? "general" : "source");
		setSource(codebase?.source ?? (folderPicker ? "local" : "git"));
		setName(codebase?.name ?? "");
		setNameTouched(Boolean(codebase));
		setIconMode(initialIconMode(codebase));
		setEmoji(codebase?.emoji ?? null);
		setColor(codebase?.color ?? null);
		setImageFile(null);
		setRemoveImage(false);
		setGroup(codebase?.group ?? "");
		setDescription(codebase?.description ?? "");
		setGitUrl(codebase?.gitUrl ?? "");
		setGitRef(codebase?.gitRef ?? "");
		setGitToken("");
		setClearToken(false);
		setLocalPath(codebase?.localPath ?? "");
		setSandboxId(codebase?.sandboxId ?? NO_SANDBOX);
		setInstructions(codebase?.instructions ?? "");
		setVisibility(codebase?.visibility ?? "personal");
		setTeamIds(codebase?.teamIds ?? []);
		setPickerOpen(false);
	}, [open, codebase, folderPicker]);

	useEffect(() => {
		if (!open || isDesktop) return;
		let cancelled = false;
		listSandboxes()
			.then((next) => {
				if (!cancelled) setSandboxes(next);
			})
			.catch(() => {
				if (!cancelled) setSandboxes([]);
			});
		return () => {
			cancelled = true;
		};
	}, [open]);

	const editing = codebase !== null;
	const usesSandbox = source === "git" && !isDesktop;
	const canSave =
		name.trim().length > 0 &&
		(visibility !== "teams" || teamIds.length > 0) &&
		(editing ||
			(source === "git" ? gitUrl.trim().length > 0 : localPath.trim().length > 0));

	const pickFolder = async () => {
		const folder = await chooseFolder();
		if (!folder) return;
		setLocalPath(folder);
		if (!nameTouched) setName(nameFromPath(folder));
	};

	const save = async () => {
		if (!canSave || saving) return;
		setSaving(true);
		const shared = {
			name: name.trim(),
			emoji: iconMode === "emoji" ? emoji : null,
			color: iconMode === "color" ? color : null,
			group: group || null,
			description: description.trim(),
			instructions: instructions.trim(),
			visibility,
			teamIds,
		};
		const sandbox = usesSandbox && sandboxId !== NO_SANDBOX ? sandboxId : null;
		try {
			const saved = codebase
				? await updateCodebase(codebase.id, {
						...shared,
						...(codebase.source === "git"
							? {
									gitRef: gitRef.trim() || null,
									...(gitToken.trim()
										? { gitToken: gitToken.trim() }
										: clearToken
											? { gitToken: "" }
											: {}),
									...(usesSandbox ? { sandboxId: sandbox } : {}),
								}
							: {}),
					})
				: await createCodebase({
						...shared,
						source,
						...(source === "git"
							? {
									gitUrl: gitUrl.trim(),
									gitRef: gitRef.trim() || null,
									gitToken: gitToken.trim() || null,
									sandboxId: sandbox,
								}
							: { localPath: localPath.trim() }),
					});
			if (iconMode === "image" && imageFile) {
				await setCodebaseImage(saved.id, imageFile);
			} else if (codebase?.imageRevision && (iconMode !== "image" || removeImage)) {
				await setCodebaseImage(saved.id, null);
			}
			onOpenChange(false);
			onSaved?.(saved);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveError")));
		} finally {
			setSaving(false);
		}
	};

	const sourceFields = (
		<>
			{!editing && folderPicker && (
				<SegmentedTabs
					tabs={[
						{ key: "local", label: t("sources.local"), icon: HardDrive },
						{ key: "git", label: t("sources.git"), icon: GitBranch },
					]}
					value={source}
					onChange={setSource}
					className="h-9 w-full"
					tabClassName="flex-1 px-3 text-[12.5px]"
				/>
			)}

			{source === "local" ? (
				<div>
					<span className={LABEL}>{t("folder")}</span>
					<div className="flex items-center gap-2">
						<input
							readOnly
							value={localPath}
							placeholder={t("folderPlaceholder")}
							className={`${INPUT} font-mono text-[12.5px]`}
						/>
						{!editing && (
							<DialogButton
								variant="outline"
								onClick={() => {
									void pickFolder();
								}}
							>
								<FolderOpen className="size-3.5" />
								{t("chooseFolder")}
							</DialogButton>
						)}
					</div>
					<p className="mt-1.5 text-[11.5px] leading-[17px] text-meta">{t("folderHint")}</p>
				</div>
			) : (
				<>
					<label className="block">
						<span className={LABEL}>{t("gitUrl")}</span>
						<input
							autoFocus={!editing}
							disabled={editing}
							value={gitUrl}
							onChange={(event) => {
								setGitUrl(event.target.value);
								if (!nameTouched) setName(nameFromGitUrl(event.target.value));
							}}
							placeholder="https://github.com/acme/app.git"
							className={`${INPUT} font-mono text-[12.5px]`}
						/>
					</label>
					<div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
						<label className="block">
							<span className={LABEL}>{t("gitRef")}</span>
							<input
								value={gitRef}
								onChange={(event) => {
									setGitRef(event.target.value);
								}}
								placeholder={t("gitRefPlaceholder")}
								className={`${INPUT} font-mono text-[12.5px]`}
							/>
						</label>
						<label className="block">
							<span className={LABEL}>{t("gitToken")}</span>
							<input
								type="password"
								autoComplete="off"
								value={gitToken}
								onChange={(event) => {
									setGitToken(event.target.value);
									setClearToken(false);
								}}
								placeholder={
									codebase?.hasGitToken && !clearToken
										? t("gitTokenKept")
										: t("gitTokenPlaceholder")
								}
								className={INPUT}
							/>
							{codebase?.hasGitToken && !clearToken && !gitToken && (
								<button
									type="button"
									onClick={() => {
										setClearToken(true);
									}}
									className="mt-1 cursor-pointer text-[11.5px] text-meta underline-offset-2 hover:text-foreground hover:underline"
								>
									{t("removeToken")}
								</button>
							)}
						</label>
					</div>
					{usesSandbox && (
						<div>
							<span className={LABEL}>{t("sandbox")}</span>
							<Select
								value={sandboxId}
								onChange={setSandboxId}
								options={[
									{ value: NO_SANDBOX, label: t("agentSandbox") },
									...sandboxes.map((sandbox) => ({
										value: sandbox.id,
										label: sandbox.name,
									})),
								]}
							/>
							<p className="mt-1.5 text-[11.5px] leading-[17px] text-meta">
								{t("sandboxHint")}
							</p>
						</div>
					)}
				</>
			)}
		</>
	);

	const generalFields = (
		<>
			<div>
				<label htmlFor="codebase-name" className={LABEL}>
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
							<CodebaseGlyph
								codebase={{
									id: codebase?.id ?? "",
									source,
									emoji: iconMode === "emoji" ? emoji : null,
									color: iconMode === "color" ? color : null,
									imageRevision:
										iconMode === "image" && !removeImage
											? (codebase?.imageRevision ?? null)
											: null,
								}}
								className={
									iconMode === "image" ? "size-full rounded-none" : "size-5 text-lg"
								}
								iconClassName="size-4"
							/>
						)}
					</span>
					<input
						id="codebase-name"
						maxLength={255}
						value={name}
						onChange={(event) => {
							setName(event.target.value);
							setNameTouched(true);
						}}
						placeholder={t("namePlaceholder")}
						className={`${INPUT} flex-1 font-medium`}
					/>
				</div>
			</div>

			<div>
				<span className={LABEL}>{t("icon")}</span>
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
										if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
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
									title={t("useSourceIcon")}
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
								codebase?.imageRevision
									? codebaseImageUrl(codebase.id, codebase.imageRevision)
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
								setRemoveImage(Boolean(codebase?.imageRevision));
							}}
							label={t("image")}
						/>
					)}
				</div>
			</div>

			<label className="block">
				<span className={LABEL}>{tc("description")}</span>
				<input
					maxLength={2_000}
					value={description}
					onChange={(event) => {
						setDescription(event.target.value);
					}}
					placeholder={t("descriptionPlaceholder")}
					className={INPUT}
				/>
			</label>

			<GroupPicker value={group} groups={availableGroups} onChange={setGroup} />

			<VisibilityPicker
				visibility={visibility}
				teamIds={teamIds}
				onChange={(nextVisibility, nextTeamIds) => {
					setVisibility(nextVisibility);
					setTeamIds(nextTeamIds);
				}}
			/>
		</>
	);

	const sections: { key: Section; icon: LucideIcon }[] = [
		{ key: "source", icon: source === "local" ? HardDrive : GitBranch },
		{ key: "general", icon: SlidersHorizontal },
		{ key: "instructions", icon: ScrollText },
	];

	const sectionDescription =
		section === "source"
			? isDesktop
				? t("descriptionDesktop")
				: t("description")
			: t(`sections.${section}.description`);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden! p-0 sm:h-[min(600px,calc(100dvh-4rem))] sm:max-w-[860px]">
				<div className="flex min-h-0 flex-1 max-sm:flex-col">
					<aside className="flex shrink-0 flex-col border-border bg-sidebar/40 max-sm:border-b sm:w-[220px] sm:border-r dark:border-white/[0.06] dark:bg-white/[0.012]">
						<DialogHeader className="px-5 pt-5 pb-4 max-sm:pr-12">
							<DialogTitle>{editing ? t("editTitle") : t("createTitle")}</DialogTitle>
						</DialogHeader>
						<nav
							aria-label={t("sections.label")}
							className="flex gap-px px-3 pb-3 max-sm:overflow-x-auto sm:flex-col"
						>
							{sections.map(({ key, icon: Icon }) => {
								const active = key === section;
								return (
									<button
										key={key}
										type="button"
										aria-current={active ? "page" : undefined}
										onClick={() => {
											setSection(key);
										}}
										className={cn(
											"flex h-8 shrink-0 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-full",
											active
												? "bg-hover font-medium text-foreground dark:bg-white/[0.08]"
												: "text-body hover:bg-hover/70 hover:text-foreground dark:text-panel-body dark:hover:bg-white/[0.04]",
										)}
									>
										<Icon
											aria-hidden
											strokeWidth={1.75}
											className={cn(
												"size-[15px] shrink-0 max-sm:hidden",
												active ? "text-foreground" : "text-meta dark:text-panel-dim",
											)}
										/>
										<span className="truncate">{t(`sections.${key}.label`)}</span>
									</button>
								);
							})}
						</nav>
					</aside>

					<section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-6 pt-5 pb-6">
						<div className="pr-8">
							<h3 className="text-[15px] font-semibold text-foreground">
								{t(`sections.${section}.label`)}
							</h3>
							<DialogDescription className="mt-1 text-[12.5px]">
								{sectionDescription}
							</DialogDescription>
						</div>
						<div className="mt-5 flex flex-1 flex-col gap-5">
							{section === "source" && sourceFields}
							{section === "general" && generalFields}
							{section === "instructions" && (
								<textarea
									maxLength={20_000}
									value={instructions}
									aria-label={t("instructions")}
									onChange={(event) => {
										setInstructions(event.target.value);
									}}
									placeholder={t("instructionsPlaceholder")}
									className="min-h-40 w-full flex-1 resize-none rounded-[9px] border border-input bg-card px-3 py-2.5 text-[13px] leading-5 text-foreground outline-none placeholder:text-meta focus:border-brand"
								/>
							)}
						</div>
					</section>
				</div>

				<DialogFooter className="shrink-0 border-t border-border px-5 py-3 dark:border-white/[0.06]">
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
						{saving ? tc("saving") : editing ? tc("saveChanges") : t("create")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
