"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { CircleAlert, CircleCheck, Eye, EyeOff, Loader2 } from "lucide-react";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { useRoleGate } from "../../lib/use-role-gate";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { HeaderButton, HeaderPrimaryButton, SubpageHeader } from "@/components/layout/subpage-header";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useSkillsStore } from "@/stores/skills-store";
import { shortRevision, type SkillSourceCreate, type SkillSourceKind, type SkillSourcePreview } from "@/types/skills";
import { SkillRequirementChip } from "../../components/skill-requirement-chip";
import { SourceHostTile } from "../../components/source-host-tile";

const LABEL_CLASS = "text-[13px] font-semibold text-foreground";
const labelHint = (chunks: React.ReactNode) => (
	<span className="font-normal text-meta dark:text-panel-dim">{chunks}</span>
);
const mono = (chunks: React.ReactNode) => <span className="font-mono">{chunks}</span>;
const SKILL_LAYOUT = "skills/<name>/SKILL.md";
const INPUT_CLASS =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]";
const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono text-[12.5px] font-normal`;

// GitHub and GitLab are not two vendors to choose between — they are the two
// APIs harnesst can read, and the whole list of them. Either can be reached at
// any hostname (GitHub Enterprise, a self-hosted GitLab), which is why the
// choice exists at all: `git.acme.com` does not say which API it serves.
const HOSTS = [
	{ value: "github", label: "GitHub API", descriptionKey: "github" },
	{ value: "gitlab", label: "GitLab API", descriptionKey: "gitlab" },
] as const satisfies readonly { value: SkillSourceKind; label: string; descriptionKey: string }[];

/** github.com / gitlab.com are recognised; anything else needs a choice. */
function detectKind(url: string): SkillSourceKind | null {
	try {
		const host = new URL(url).hostname.toLowerCase();
		if (host === "github.com" || host === "www.github.com") return "github";
		if (host === "gitlab.com" || host === "www.gitlab.com") return "gitlab";
	} catch {
		// not a URL yet
	}
	return null;
}

// Hosts that are certainly neither API. Without this the form just asks you to
// "pick one", and picking sends a GitHub or GitLab request to a server that
// serves neither — which comes back as "repository, ref or path not found, if
// it is private add a token". You would then add a token and fail again. A
// list of the usual mistakes cannot be complete, and does not need to be: it
// only has to stop the ones people actually type.
// A Map, like `CATEGORY_COPY` in the diff dialog: the key is a hostname the
// user typed, and a bracket lookup on a plain object reaches the prototype
// chain — `https://constructor/a/b` would resolve to `Object`'s constructor
// and have the form report that a function is not supported. `Map.get` has no
// such chain, and Codacy reads the object form as an injection sink besides.
const UNSUPPORTED = new Map<string, string>(Object.entries({
	"bitbucket.org": "Bitbucket",
	"dev.azure.com": "Azure DevOps",
	"codeberg.org": "Codeberg",
	"gitea.com": "Gitea",
	"git.sr.ht": "SourceHut",
	"sourceforge.net": "SourceForge",
}));

/** The name of a host harnesst certainly cannot read, if this is one. */
function unsupportedHost(url: string): string | null {
	try {
		const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
		return UNSUPPORTED.get(host) ?? null;
	} catch {
		return null;
	}
}

function HostCards({ value, onChange, detected }: { value: SkillSourceKind; onChange: (v: SkillSourceKind) => void; detected: SkillSourceKind | null }) {
	const t = useTranslations("skills.newSource.host");
	return (
		<div role="radiogroup" aria-label={t("aria")} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
			{HOSTS.map((option) => {
				const selected = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						onClick={() => {
							onChange(option.value);
						}}
						className={`flex cursor-pointer flex-col gap-[5px] rounded-[10px] border p-[13px] text-left transition-[border-color,box-shadow] ${
							selected
								? "border-brand bg-hover dark:bg-white/[0.06]"
								: "border-border hover:border-input"
						}`}
					>
						<span className="flex items-center gap-2">
							<span className={`flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px] ${selected ? "border-brand" : "border-faint"}`}>
								{selected && <span className="size-[7px] rounded-full bg-primary" />}
							</span>
							<span className="text-[13px] font-semibold text-foreground">{option.label}</span>
							{detected === option.value && (
								<span className="ml-auto text-[9.5px] text-meta dark:text-panel-dim">{t("detected")}</span>
							)}
						</span>
						<span className={`text-[11.5px] leading-[1.45] ${selected ? "text-body dark:text-panel-body" : "text-subtle dark:text-muted-foreground"}`}>
							{t(option.descriptionKey)}
						</span>
					</button>
				);
			})}
		</div>
	);
}

/**
 * The "test before adding" result: revision, then every skill with its chip
 * and findings.
 *
 * A repository that resolves but holds no SKILL.md is the interesting case:
 * it is reachable, the credentials work, and nothing is wrong — it simply
 * is not a skills repository. That used to render as a green tick over
 * "0 skills ready to import", which reads as success. It now says what was
 * looked for and where.
 */
function PreviewPanel({ preview }: { preview: SkillSourcePreview }) {
	const t = useTranslations("skills.newSource.preview");
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const importable = preview.skills.filter((s) => s.ok).length;
	const nothingToImport = importable === 0;
	return (
		<div className="overflow-hidden rounded-[10px] border border-border bg-card">
			<div
				className={cn(
					"flex items-center gap-2.5 border-b border-hairline px-4 py-2.5 dark:border-white/5",
					nothingToImport
						? "bg-[#FDF9F0] dark:bg-[#7A5C1E]/10"
						: "bg-sidebar dark:bg-white/[0.02]",
				)}
			>
				{nothingToImport ? (
					<CircleAlert className="size-4 shrink-0 text-warning" />
				) : (
					<CircleCheck className="size-4 shrink-0 text-success" />
				)}
				<span className="text-[13px] font-medium text-foreground">
					{nothingToImport
						? t("noSkillFound")
						: t("readyToImport", { count: importable })}
				</span>
				<span className="ml-auto font-mono text-[11px] text-meta dark:text-panel-dim">@ {shortRevision(preview.revision)}</span>
			</div>
			{nothingToImport && (
				<p className="border-b border-hairline px-4 py-2.5 text-[12.5px] leading-[1.5] text-subtle dark:border-white/5 dark:text-muted-foreground">
					{t.rich(preview.skills.length > 0 ? "lookedForErrors" : "lookedForEmpty", {
						appName,
						layout: SKILL_LAYOUT,
						mono: (chunks) => (
							<span className="font-mono text-[11.5px]">{chunks}</span>
						),
					})}
				</p>
			)}
			{preview.skills.map((skill) => (
				<div key={skill.path} className="border-b border-hairline px-4 py-2.5 last:border-b-0 dark:border-white/5">
					<div className="flex min-w-0 items-center gap-2">
						<span className={`truncate text-[12.5px] font-semibold ${skill.ok ? "text-brand" : "text-meta line-through"}`}>{skill.name}</span>
						<SkillRequirementChip scriptCount={skill.scriptCount} />
						<span className="ml-auto truncate font-mono text-[10.5px] text-meta dark:text-panel-dim">{skill.path}</span>
					</div>
					{skill.description && <p className="mt-0.5 truncate text-[12px] text-subtle dark:text-muted-foreground">{skill.description}</p>}
					{skill.issues.length > 0 && (
						<ul className="mt-1.5 flex flex-col gap-0.5">
							{skill.issues.map((issue, i) => (
								<li key={i} className={`text-[10.5px] ${issue.severity === "error" ? "text-[#B04A3A]" : "text-warning"}`}>
									<span className="font-mono">{issue.code}</span> {issue.message}
									{issue.suggestion ? ` → ${issue.suggestion}` : ""}
								</li>
							))}
						</ul>
					)}
				</div>
			))}
			{preview.issues.map((issue, i) => (
				<div key={`s-${i}`} className="border-t border-hairline px-4 py-2 text-[10.5px] text-warning dark:border-white/5">
					<span className="font-mono">{issue.code}</span> {issue.message}
				</div>
			))}
		</div>
	);
}


/**
 * What connecting is about to bring into the library, as the confirmation
 * body. Connecting used to import on the first click and only then show what
 * arrived; the repository is read either way, so the read may as well be the
 * thing you confirm against.
 */
function ImportSummary({ preview }: { preview: SkillSourcePreview }) {
	const t = useTranslations("skills.newSource.import");
	const locale = useLocale();
	const ready = preview.skills.filter((s) => s.ok);
	const skipped = preview.skills.filter((s) => !s.ok);
	return (
		<span className="block">
			<span className="block">
				{t.rich("from", {
					name: preview.name,
					revision: shortRevision(preview.revision),
					source: (chunks) => (
						<span className="font-mono text-[12.5px] font-semibold text-foreground">{chunks}</span>
					),
					rev: (chunks) => <span className="font-mono text-[12.5px]">{chunks}</span>,
				})}
			</span>
			{ready.length > 0 && (
				<span className="mt-3 block overflow-hidden rounded-[8px] border border-border">
					{ready.map((skill) => (
						<span
							key={skill.path}
							className="flex items-center gap-2 border-b border-hairline px-3 py-1.5 last:border-b-0 dark:border-white/5"
						>
							<span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-foreground">
								{skill.name}
							</span>
							<SkillRequirementChip scriptCount={skill.scriptCount} />
						</span>
					))}
				</span>
			)}
			{skipped.length > 0 && (
				<span className="mt-2.5 block text-[12.5px] text-warning">
					{t("skipped", {
						count: skipped.length,
						names: new Intl.ListFormat(locale, { type: "unit", style: "short" }).format(
							skipped.map((s) => s.name),
						),
					})}
				</span>
			)}
			{ready.length === 0 && (
				<span className="mt-2.5 block text-[12.5px] text-warning">
					{t("nothingYet")}
				</span>
			)}
		</span>
	);
}

/**
 * Connect a repository as a skill source (design 15b: centred 640px form,
 * back link, header actions). Preview reads the repository without saving
 * anything; Connect saves it and runs the first sync.
 */
export default function NewSkillSourcePage() {
	const t = useTranslations("skills.newSource");
	const ts = useTranslations("skills");
	const tc = useTranslations("common");
	const router = useRouter();
	const appName = useAppearanceStore((state) => state.appearance.appName);
	const gate = useRoleGate("admin");
	const previewSource = useSkillsStore((state) => state.previewSource);
	const createSource = useSkillsStore((state) => state.createSource);
	const [url, setUrl] = useState("");
	const [kind, setKind] = useState<SkillSourceKind>("github");
	const [kindTouched, setKindTouched] = useState(false);
	const [ref, setRef] = useState("main");
	const [subpath, setSubpath] = useState("");
	const [token, setToken] = useState("");
	const [showToken, setShowToken] = useState(false);
	const [preview, setPreview] = useState<SkillSourcePreview | null>(null);
	const [busy, setBusy] = useState<"preview" | "create" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const importableCount = preview?.skills.filter((skill) => skill.ok).length ?? 0;

	const detected = useMemo(() => detectKind(url), [url]);
	const unsupported = useMemo(() => unsupportedHost(url), [url]);
	const effectiveKind = kindTouched ? kind : (detected ?? kind);
	// Only github.com and gitlab.com are recognisable from the URL. For a
	// self-hosted instance nothing is detected and `kind` sat on its default,
	// so a GitLab Enterprise repository was quietly sent to GitHub's API.
	// Make the choice explicit instead of guessing it.
	const hostUnconfirmed = detected === null && !kindTouched;
	const urlValid = /^https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+/.test(url.trim());
	// Preview and Connect are both gated on `urlValid`. A disabled button with
	// nothing next to it is indistinguishable from a broken page — which is
	// exactly how pasting "owner/repo" felt. Only complain once something has
	// been typed: an empty required field is what the disabled button says.
	const urlError =
		url.trim().length > 0 && !urlValid
			? t("urlError", { example: "https://github.com/acme/skills" })
			: null;
	const payload = (): SkillSourceCreate => ({
		url: url.trim(),
		kind: effectiveKind,
		ref: ref.trim() || "main",
		subpath: subpath.trim() || null,
		token: token.trim() || null,
	});

	const handlePreview = async () => {
		setBusy("preview");
		setError(null);
		try {
			setPreview(await previewSource(payload()));
		} catch (err) {
			setPreview(null);
			setError(getApiErrorMessage(err, t("readError")));
		} finally {
			setBusy(null);
		}
	};

	/**
	 * Connect reads the repository before writing anything: the preview is the
	 * confirmation. An already-loaded preview is reused, so pressing Preview
	 * and then Connect does not read twice.
	 */
	const handleConnect = async () => {
		if (preview) {
			setConfirmOpen(true);
			return;
		}
		setBusy("preview");
		setError(null);
		try {
			setPreview(await previewSource(payload()));
			setConfirmOpen(true);
		} catch (err) {
			setPreview(null);
			setError(getApiErrorMessage(err, t("readError")));
		} finally {
			setBusy(null);
		}
	};

	const handleCreate = async () => {
		setBusy("create");
		setError(null);
		try {
			await createSource(payload());
			router.push("/skills?view=sources");
		} catch (err) {
			setError(getApiErrorMessage(err, t("connectError")));
		} finally {
			setBusy(null);
		}
	};

	// Same rule as `/skills/new`: withhold until the role is known, or the
	// connect form renders for a member while `/auth/me` is still in flight.
	if (gate === "pending") return null;

	if (gate === "denied") {
		return (
			<ForbiddenErrorDialog
				open
				onOpenChange={(open) => {
					if (!open) router.push("/skills");
				}}
				title={ts("forbidden.title")}
				message={t("forbidden")}
			/>
		);
	}

	return (
		<div className="flex h-svh min-w-0 flex-1 flex-col bg-background">
			{preview && (
				<ConfirmDialog
					open={confirmOpen}
					onOpenChange={setConfirmOpen}
					title={t("import.title", { count: importableCount })}
					description={<ImportSummary preview={preview} />}
					confirmLabel={t("connect")}
					onConfirm={handleCreate}
					errorMessage={t("connectError")}
				/>
			)}
			<SubpageHeader
				trail={[
					{ label: ts("trail.workspace") },
					{ label: ts("trail.skills"), href: "/skills" },
					{ label: t("trail") },
				]}
			>
				<HeaderButton disabled={busy !== null} href="/skills?view=sources">
					{tc("cancel")}
				</HeaderButton>
				<HeaderPrimaryButton
					disabled={!urlValid || hostUnconfirmed || unsupported !== null || busy !== null}
					onClick={() => {
						void handleConnect();
					}}
				>
					{busy === "create"
						? t("connecting")
						: busy === "preview"
							? t("reading")
							: t("connect")}
				</HeaderPrimaryButton>
			</SubpageHeader>

			<div className="flex-1 overflow-y-auto px-4 py-8 sm:px-6 lg:px-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				<div className="mx-auto max-w-[640px]">
					<Link href="/skills?view=sources" className="text-[11.5px] text-meta transition-colors hover:text-foreground dark:text-panel-dim">
						{t("back")}
					</Link>
					<div className="mt-4 flex items-start gap-4">
						<SourceHostTile url={url} kind={effectiveKind} size={38} />
						<div className="min-w-0">
							<h1 className="font-display text-[26px] font-semibold tracking-[-0.025em] text-foreground">{t("title")}</h1>
							<p className="mt-1.5 text-[14px] leading-[1.55] text-body dark:text-panel-body">
								{t.rich("intro", {
									mono: (chunks) => <span className="font-mono text-[12.5px]">{chunks}</span>,
								})}
							</p>
						</div>
					</div>

					<div className="mt-8 flex flex-col gap-6">
						<div className="flex flex-col gap-1.5">
							<label htmlFor="source-url" className={LABEL_CLASS}>
								{t("urlLabel")} <span className="text-[#B04A3A]">*</span>
							</label>
							<input
								id="source-url"
								type="url"
								value={url}
								spellCheck={false}
								placeholder="https://github.com/acme/skills"
								onChange={(e) => {
									setUrl(e.target.value);
									setPreview(null);
								}}
								aria-invalid={urlError !== null}
								className={cn(MONO_INPUT_CLASS, urlError && "border-destructive")}
							/>
							{urlError ? (
								<p className="text-[12px] text-destructive">{urlError}</p>
							) : (
								<p className="text-[12px] text-meta dark:text-panel-dim">
									{t.rich("urlHint", { layout: SKILL_LAYOUT, mono })}
								</p>
							)}
						</div>

						<div className="flex flex-col gap-2">
							<span className={LABEL_CLASS}>
								{t("apiLabel")}
								{unsupported && (
									<span className="ml-2 font-normal text-destructive">
										{t("unsupported", { host: unsupported, appName })}
									</span>
								)}
								{!unsupported && hostUnconfirmed && urlValid && (
									<span className="ml-2 font-normal text-destructive">
										{t("sayWhich")}
									</span>
								)}
							</span>
							<HostCards
								value={effectiveKind}
								detected={detected}
								onChange={(v) => {
									setKind(v);
									setKindTouched(true);
									setPreview(null);
								}}
							/>
						</div>

						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div className="flex flex-col gap-1.5">
								<label htmlFor="source-ref" className={LABEL_CLASS}>
									{t("refLabel")}
								</label>
								<input
									id="source-ref"
									type="text"
									value={ref}
									spellCheck={false}
									onChange={(e) => {
										setRef(e.target.value);
										setPreview(null);
									}}
									className={MONO_INPUT_CLASS}
								/>
								<p className="text-[12px] text-meta dark:text-panel-dim">{t("refHint")}</p>
							</div>
							<div className="flex flex-col gap-1.5">
								<label htmlFor="source-path" className={LABEL_CLASS}>
									{t.rich("folderLabel", { hint: labelHint })}
								</label>
								<input
									id="source-path"
									type="text"
									value={subpath}
									spellCheck={false}
									placeholder="skills/"
									onChange={(e) => {
										setSubpath(e.target.value);
										setPreview(null);
									}}
									className={MONO_INPUT_CLASS}
								/>
								<p className="text-[12px] text-meta dark:text-panel-dim">{t("folderHint")}</p>
							</div>
						</div>

						<div className="flex flex-col gap-1.5">
							<label htmlFor="source-token" className={LABEL_CLASS}>
								{t.rich("tokenLabel", { hint: labelHint })}
							</label>
							<div className="relative">
								<input
									id="source-token"
									type={showToken ? "text" : "password"}
									value={token}
									autoComplete="off"
									spellCheck={false}
									placeholder={t("tokenPlaceholder")}
									onChange={(e) => {
										setToken(e.target.value);
										setPreview(null);
									}}
									className={`${MONO_INPUT_CLASS} pr-10`}
								/>
								<button
									type="button"
									aria-label={showToken ? t("hideToken") : t("showToken")}
									onClick={() => {
										setShowToken((v) => !v);
									}}
									className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-meta transition-colors hover:text-foreground dark:text-panel-dim"
								>
									{showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
								</button>
							</div>
							<p className="text-[12px] text-meta dark:text-panel-dim">
								{t.rich("tokenHint", { mono })}
							</p>
						</div>

						<div className="flex items-center gap-3 rounded-[10px] border border-border bg-sidebar px-4 py-3 dark:bg-white/[0.02]">
							<div className="min-w-0 flex-1">
								<p className="text-[13px] font-semibold text-foreground">{t("previewTitle")}</p>
								<p className="text-[12px] text-subtle dark:text-muted-foreground">{t("previewDescription")}</p>
							</div>
							<HeaderButton
								accent
								className="px-3.5 py-[7px] text-[12.5px]"
								disabled={!urlValid || hostUnconfirmed || unsupported !== null || busy !== null}
								onClick={() => {
									void handlePreview();
								}}
							>
								{busy === "preview" && <Loader2 className="size-3.5 animate-spin" />}
								{t("previewAction")}
							</HeaderButton>
						</div>

						{error && (
							<div className="flex items-center gap-2.5 rounded-[10px] bg-destructive/10 px-4 py-3 text-[13px] font-medium text-destructive">
								<CircleAlert className="size-4 shrink-0" />
								<span>{error}</span>
							</div>
						)}
						{preview && <PreviewPanel preview={preview} />}
					</div>
				</div>
			</div>
		</div>
	);
}
