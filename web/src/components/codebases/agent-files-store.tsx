"use client";

import { useMemo, useState, type ReactNode } from "react";
import { CheckIcon, FileText, Layers, Loader2, Plus, SearchIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { ClaudeLogo } from "@/components/claude-logo";
import { OpenAILogo } from "@/components/openai-logo";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { type AgentFileEntry, type AgentFileSpec, freePath } from "./agent-files";

type Group = "claude" | "openai" | "common" | "conventions";

const groupOf = (spec: AgentFileSpec): Group => (spec.convention ? "conventions" : spec.section);

const GROUP_LOGO: Record<Group, ReactNode> = {
	claude: <ClaudeLogo className="size-5" />,
	openai: <OpenAILogo className="size-5" />,
	common: <Layers className="size-5 text-meta" />,
	conventions: <FileText className="size-5 text-meta" />,
};

export interface AgentFilePick {
	spec: AgentFileSpec;
	path: string;
}

/** The files an agent may read, to pick several and create them at once:
 * groups on a rail, the chosen group's files beside it, like the model
 * picker. */
export function AgentFilesStore({
	open,
	onOpenChange,
	files,
	entries,
	disabledReason,
	onDeploy,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	files: readonly string[];
	entries: readonly AgentFileEntry[];
	/** Deploying is not possible right now (an agent is working). */
	disabledReason?: string;
	/** Resolves true once every file exists: the store closes. */
	onDeploy: (picks: AgentFilePick[]) => Promise<boolean>;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden! p-0 sm:max-w-[600px]">
				{open && (
					<StoreBody
						files={files}
						entries={entries}
						disabledReason={disabledReason}
						onDeploy={async (picks) => {
							if (await onDeploy(picks)) onOpenChange(false);
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function StoreBody({
	files,
	entries,
	disabledReason,
	onDeploy,
}: {
	files: readonly string[];
	entries: readonly AgentFileEntry[];
	disabledReason?: string;
	onDeploy: (picks: AgentFilePick[]) => Promise<void>;
}) {
	const t = useTranslations("code.agentFiles");
	const [group, setGroup] = useState<Group>("claude");
	const [query, setQuery] = useState("");
	// Spec id → the path it will be created at.
	const [picked, setPicked] = useState<ReadonlyMap<string, string>>(() => new Map());
	const [deploying, setDeploying] = useState(false);

	const groups: { key: Group; title: string; hint?: string }[] = [
		{ key: "claude", title: "Claude Code" },
		{ key: "openai", title: "Codex / ChatGPT" },
		{ key: "common", title: t("common"), hint: t("commonHint") },
		{ key: "conventions", title: t("conventions"), hint: t("conventionsHint") },
	];
	const active = groups.find((item) => item.key === group) ?? groups[0];
	const taken = useMemo(() => new Set(files), [files]);
	const needle = query.trim().toLowerCase();
	const shown = entries.filter((entry) =>
		needle
			? entry.spec.label.toLowerCase().includes(needle) ||
				t(`items.${entry.spec.id}`).toLowerCase().includes(needle)
			: groupOf(entry.spec) === group,
	);

	const toggle = (entry: AgentFileEntry) => {
		setPicked((current) => {
			const next = new Map(current);
			if (next.has(entry.spec.id)) next.delete(entry.spec.id);
			else next.set(entry.spec.id, freePath(entry.spec.newPath(files), taken));
			return next;
		});
	};

	const picks = entries.flatMap((entry) => {
		const path = picked.get(entry.spec.id);
		return path === undefined ? [] : [{ spec: entry.spec, path }];
	});

	return (
		<>
			<DialogTitle className="sr-only">{t("store.title")}</DialogTitle>
			<DialogDescription className="sr-only">{t("store.description")}</DialogDescription>
			<div className="flex h-[min(70dvh,520px)] min-h-0">
				<nav
					aria-label={t("store.groups")}
					className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 border-r border-hairline py-3 dark:border-white/10"
				>
					{groups.map((item) => {
						const selected = !needle && item.key === group;
						return (
							<button
								key={item.key}
								type="button"
								title={item.title}
								aria-label={item.title}
								aria-pressed={selected}
								onClick={() => {
									setGroup(item.key);
									setQuery("");
								}}
								className={cn(
									"flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand/35",
									selected ? "bg-hover dark:bg-white/10" : "hover:bg-hover dark:hover:bg-white/5",
								)}
							>
								{GROUP_LOGO[item.key]}
							</button>
						);
					})}
				</nav>

				<div className="flex min-w-0 flex-1 flex-col">
					<div className="px-5 pt-5 pr-12">
						<h2 className="truncate text-[17px] font-semibold text-foreground">
							{needle ? t("store.results") : active.title}
						</h2>
						<p className="mt-0.5 text-[13px] text-meta dark:text-panel-dim">
							{!needle && active.hint ? active.hint : t("store.count", { count: shown.length })}
						</p>
					</div>

					<label className="mx-4 mt-3 flex h-10 shrink-0 cursor-text items-center gap-2.5 rounded-[10px] bg-hover px-3 text-meta dark:bg-white/[0.06] dark:text-panel-dim">
						<SearchIcon className="size-4 shrink-0" />
						<input
							value={query}
							onChange={(event) => {
								setQuery(event.target.value);
							}}
							placeholder={t("store.search")}
							aria-label={t("store.search")}
							className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-meta dark:placeholder:text-panel-dim"
						/>
					</label>

					<ul className="min-h-0 flex-1 overflow-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
						{shown.length === 0 ? (
							<li className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
								{t("store.empty")}
							</li>
						) : (
							shown.map((entry) => (
								<StoreRow
									key={entry.spec.id}
									entry={entry}
									path={picked.get(entry.spec.id) ?? null}
									groupLogo={needle ? GROUP_LOGO[groupOf(entry.spec)] : null}
									onToggle={() => {
										toggle(entry);
									}}
									onPathChange={(path) => {
										setPicked((current) => new Map(current).set(entry.spec.id, path));
									}}
								/>
							))
						)}
					</ul>

					<div className="flex shrink-0 items-center justify-between gap-3 border-t border-hairline px-5 py-3 dark:border-white/10">
						<span className="min-w-0 truncate text-[13px] text-meta dark:text-panel-dim">
							{disabledReason ?? t("store.selected", { count: picks.length })}
						</span>
						<button
							type="button"
							disabled={picks.length === 0 || deploying || Boolean(disabledReason)}
							onClick={() => {
								setDeploying(true);
								void onDeploy(picks).finally(() => {
									setDeploying(false);
								});
							}}
							className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
						>
							{deploying && <Loader2 className="size-4 animate-spin" />}
							{t("store.deploy")}
						</button>
					</div>
				</div>
			</div>
		</>
	);
}

function StoreRow({
	entry,
	path,
	groupLogo,
	onToggle,
	onPathChange,
}: {
	entry: AgentFileEntry;
	/** Where the file will be created, when it is picked. */
	path: string | null;
	/** In search results: the group the file belongs to. */
	groupLogo: ReactNode;
	onToggle: () => void;
	onPathChange: (path: string) => void;
}) {
	const t = useTranslations("code.agentFiles");
	const { spec } = entry;
	const installed = spec.fixed && entry.exists;
	const picked = path !== null;
	const existing = entry.files.length + (entry.exists ? 1 : 0);
	return (
		<li
			className={cn(
				"rounded-[10px] px-3 py-2.5 transition-colors",
				picked ? "bg-hover dark:bg-white/5" : "hover:bg-hover/60 dark:hover:bg-white/[0.03]",
			)}
		>
			<div className="flex items-center gap-3">
				<div className="min-w-0 flex-1">
					<p className="flex items-center gap-2">
						<span className="truncate font-mono text-[13px] font-medium text-foreground">
							{spec.label}
						</span>
						{groupLogo && <span className="shrink-0 [&_svg]:size-3.5">{groupLogo}</span>}
					</p>
					<p className="mt-0.5 truncate text-[12.5px] text-meta dark:text-panel-dim">
						{t(`items.${spec.id}`)}
						{!spec.fixed && existing > 0 && ` / ${t("store.existing", { count: existing })}`}
					</p>
				</div>
				{installed ? (
					<span className="shrink-0 text-[12.5px] text-meta dark:text-panel-dim">
						{t("store.installed")}
					</span>
				) : (
					<button
						type="button"
						aria-pressed={picked}
						onClick={onToggle}
						className={cn(
							"inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12.5px] font-medium transition-colors",
							picked
								? "bg-foreground text-background hover:bg-foreground/90"
								: "border border-input bg-card text-foreground hover:bg-hover dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]",
						)}
					>
						{picked ? (
							<CheckIcon className="size-3.5" strokeWidth={3} />
						) : (
							<Plus className="size-3.5" />
						)}
						{picked ? t("store.added") : t("store.add")}
					</button>
				)}
			</div>
			{picked && !spec.fixed && (
				<input
					value={path}
					aria-label={t("newPath")}
					spellCheck={false}
					onChange={(event) => {
						onPathChange(event.target.value);
					}}
					className="mt-2 h-8 w-full rounded-[8px] border border-input bg-card px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-brand dark:border-white/10"
				/>
			)}
		</li>
	);
}
