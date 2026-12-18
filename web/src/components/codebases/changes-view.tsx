"use client";

import { useMemo, useState } from "react";
import { ChevronRight, FileDiff, RotateCcw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { CodebaseChangeBatch, CodebaseChangedFile, CodebaseChanges } from "@/types/codebases";
import { DiffView, splitDiff } from "./diff-view";

type Mode = "turns" | "total";

const STATUS_LETTER: Record<CodebaseChangedFile["status"], string> = {
	added: "A",
	modified: "M",
	deleted: "D",
	renamed: "R",
};

const STATUS_CLASS: Record<CodebaseChangedFile["status"], string> = {
	added: "text-emerald-600 dark:text-emerald-400",
	modified: "text-amber-600 dark:text-amber-400",
	deleted: "text-destructive",
	renamed: "text-sky-600 dark:text-sky-400",
};

function lineCounts(files: CodebaseChangedFile[]) {
	return files.reduce(
		(sum, file) => ({
			additions: sum.additions + file.additions,
			deletions: sum.deletions + file.deletions,
		}),
		{ additions: 0, deletions: 0 },
	);
}

/** The agent's changes in a conversation, turn by turn or in total, above
 *  the diff of the selected turn or file. */
export function ChangesView({
	changes,
	pullRequests,
	canRestore,
	onRestore,
}: {
	changes: CodebaseChanges;
	/** Listed first, in the same column as the turns. */
	pullRequests?: React.ReactNode;
	/** The viewer owns the conversation and no run is going on. */
	canRestore: boolean;
	onRestore: (checkpointId: string) => void;
}) {
	const t = useTranslations("code.panel");
	const format = useFormatter();
	const [mode, setMode] = useState<Mode>("turns");
	const [selection, setSelection] = useState<{
		batch: string | null;
		path: string | null;
	}>({
		batch: null,
		path: null,
	});
	// Only the newest turn starts open.
	const [opened, setOpened] = useState<Record<string, boolean>>({});

	const batches = changes.batches;
	const selectedBatch =
		mode === "turns"
			? (batches.find((batch) => batch.checkpoint.id === selection.batch) ?? batches.at(0))
			: undefined;
	const source = selectedBatch ?? changes;
	const sections = useMemo(() => splitDiff(source.diff), [source.diff]);
	const path = selection.path && sections.has(selection.path) ? selection.path : null;
	const totals = lineCounts(changes.files);

	const when = (iso: string) => {
		const date = new Date(iso);
		const today = new Date().toDateString() === date.toDateString();
		return format.dateTime(
			date,
			today
				? { hour: "2-digit", minute: "2-digit" }
				: {
						day: "numeric",
						month: "short",
						hour: "2-digit",
						minute: "2-digit",
					},
		);
	};
	const title = (batch: CodebaseChangeBatch) => {
		if (batch.kind === "restore") return t("batch.restore");
		if (batch.kind === "manual") return batch.checkpoint.label;
		const firstLine = batch.prompt?.split("\n").find((line) => line.trim());
		return firstLine?.trim() ?? t("batch.turnAt", { time: when(batch.checkpoint.createdAt) });
	};

	const select = (batch: string | null, nextPath: string | null) => {
		setSelection({ batch, path: nextPath });
	};

	return (
		// Wide enough, the lists sit beside the diff; otherwise above it.
		<div className="@container/changes flex min-h-0 flex-1 flex-col">
			<div className="flex min-h-0 flex-1 flex-col @min-[520px]/changes:flex-row">
				<div className="flex max-h-[55%] min-h-0 shrink-0 flex-col overflow-y-auto border-b border-hairline @min-[520px]/changes:max-h-none @min-[520px]/changes:w-[clamp(14rem,40%,24rem)] @min-[520px]/changes:border-r @min-[520px]/changes:border-b-0">
					{pullRequests}
					<section className="flex flex-col">
						<header className="sticky top-0 z-10 flex shrink-0 items-center gap-2 bg-background py-2 pr-2 pl-3">
							<FileDiff className="size-3.5 shrink-0 text-meta" />
							<span className="flex min-w-0 flex-1 flex-col">
								<h3 className="text-[12.5px] font-semibold text-foreground">{t("changes")}</h3>
								<span className="truncate text-[11px] text-meta">
									{t("batch.files", { count: changes.files.length })}{" "}
									<span className="font-mono text-emerald-600 dark:text-emerald-400">
										+{totals.additions}
									</span>{" "}
									<span className="font-mono text-red-600 dark:text-red-400">
										-{totals.deletions}
									</span>
								</span>
							</span>
							<div className="flex shrink-0 items-center gap-0.5 rounded-[7px] bg-hover/70 p-0.5 dark:bg-white/[0.04]">
								{(["turns", "total"] as const).map((key) => (
									<button
										key={key}
										type="button"
										aria-pressed={mode === key}
										onClick={() => {
											setMode(key);
											select(null, null);
										}}
										className={cn(
											"h-5.5 cursor-pointer rounded-[5px] px-1.5 text-[11px] font-medium transition-colors",
											mode === key
												? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
												: "text-meta hover:text-foreground",
										)}
									>
										{t(`batch.mode.${key}`)}
									</button>
								))}
							</div>
						</header>
						<div className="px-1.5 pb-1.5">
							{mode === "total" ? (
								<FileRows
									files={changes.files}
									selectedPath={path}
									onSelect={(next) => {
										select(null, next === path ? null : next);
									}}
								/>
							) : (
								<ol>
									{batches.map((batch, index) => {
										const id = batch.checkpoint.id;
										const open = opened[id] ?? index === 0;
										const active = selectedBatch?.checkpoint.id === id;
										const counts = lineCounts(batch.files);
										const name = title(batch);
										return (
											<li key={id} className={cn(index > 0 && "mt-0.5")}>
												<div
													className={cn(
														"group flex items-center gap-1 rounded-[6px] transition-colors hover:bg-hover",
														active && !path && "bg-hover",
													)}
												>
													<button
														type="button"
														aria-expanded={open}
														onClick={() => {
															setOpened((current) => ({
																...current,
																[id]: !open,
															}));
															select(id, null);
														}}
														title={batch.prompt ?? name}
														className="flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 px-1.5 py-1.5 text-left"
													>
														<ChevronRight
															className={cn(
																"mt-[3px] size-3.5 shrink-0 text-meta transition-transform",
																open && "rotate-90",
															)}
														/>
														<span className="flex min-w-0 flex-1 flex-col gap-0.5">
															<span className="truncate text-[12.5px] font-medium text-foreground">
																{name}
															</span>
															<span className="truncate text-[11px] text-meta">
																{when(batch.checkpoint.createdAt)}
																{" / "}
																{t("batch.files", {
																	count: batch.files.length,
																})}
																{" / "}
																<span className="font-mono text-emerald-600 dark:text-emerald-400">
																	+{counts.additions}
																</span>{" "}
																<span className="font-mono text-red-600 dark:text-red-400">
																	-{counts.deletions}
																</span>
															</span>
														</span>
													</button>
													{canRestore && (
														<button
															type="button"
															title={t("batch.restoreBefore")}
															aria-label={t("batch.restoreBefore")}
															onClick={() => {
																onRestore(id);
															}}
															className="mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-meta opacity-0 transition-[opacity,color,background-color] group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100 dark:hover:bg-white/[0.08]"
														>
															<RotateCcw className="size-3.5" />
														</button>
													)}
												</div>
												{open && (
													<FileRows
														files={batch.files}
														selectedPath={active ? path : null}
														indent
														onSelect={(next) => {
															select(id, active && next === path ? null : next);
														}}
													/>
												)}
											</li>
										);
									})}
								</ol>
							)}
						</div>
					</section>
				</div>
				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					<div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-hairline px-3 text-[11.5px] text-meta">
						<span className="min-w-0 truncate">
							{path && (
								<>
									<span className="font-mono text-foreground">{path}</span>
									{" / "}
								</>
							)}
							<span className={cn(!path && "text-foreground")}>
								{selectedBatch ? title(selectedBatch) : t("batch.allChanges")}
							</span>
						</span>
					</div>
					<div className="min-h-0 flex-1 overflow-auto">
						{source.truncated && (
							<p className="border-b border-hairline bg-muted/40 px-3 py-1.5 text-[11.5px] text-meta">
								{t("diffTruncated")}
							</p>
						)}
						<DiffView diff={path ? (sections.get(path) ?? "") : source.diff} />
					</div>
				</div>
			</div>
		</div>
	);
}

function FileRows({
	files,
	selectedPath,
	indent = false,
	onSelect,
}: {
	files: CodebaseChangedFile[];
	selectedPath: string | null;
	indent?: boolean;
	onSelect: (path: string) => void;
}) {
	const t = useTranslations("code.panel");
	return (
		<ul className={cn(indent && "pb-1")}>
			{files.map((file) => (
				<li key={file.path}>
					<button
						type="button"
						onClick={() => {
							onSelect(file.path);
						}}
						className={cn(
							"flex h-7 w-full cursor-pointer items-center gap-2 rounded-[5px] pr-2 text-left text-[12.5px] transition-colors hover:bg-hover",
							indent ? "pl-[26px]" : "pl-2",
							selectedPath === file.path && "bg-hover",
						)}
					>
						<span
							title={t(`status.${file.status}`)}
							className={cn(
								"w-3 shrink-0 text-center font-mono text-[11px] font-semibold",
								STATUS_CLASS[file.status],
							)}
						>
							{STATUS_LETTER[file.status]}
						</span>
						<span className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
							{file.path}
						</span>
						<span className="shrink-0 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
							+{file.additions}
						</span>
						<span className="shrink-0 font-mono text-[11px] text-red-600 dark:text-red-400">
							-{file.deletions}
						</span>
					</button>
				</li>
			))}
		</ul>
	);
}
