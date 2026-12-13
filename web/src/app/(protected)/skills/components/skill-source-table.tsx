"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw, Unplug } from "lucide-react";
import {
	BulkConfirmDialog,
	type BulkFailure,
} from "@/components/ui/bulk-confirm-dialog";
import { BulkActionBar } from "@/components/ui/bulk-action-bar";
import { Checkbox } from "@/components/ui/checkbox";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import { useRowSelection } from "@/hooks/use-row-selection";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useSkillsStore } from "@/stores/skills-store";
import {
	shortRevision,
	type SkillIssue,
	type SkillSource,
	type SkillSourceReportEntry,
	type SkillSyncPlan,
	type SkillSyncStatus,
} from "@/types/skills";
import { relativeTime } from "../lib/relative-time";
import { SourceHostTile } from "./source-host-tile";
import { SourceStatusBadge } from "./source-status-badge";

interface SkillSourceTableProps {
	sources: SkillSource[];
	isLoading: boolean;
	canManage: boolean;
	onError: (message: string | null) => void;
}

type SourcesT = ReturnType<typeof useTranslations<"skills.sources">>;

const STATUS_CLASS = new Map<SkillSyncStatus, string>(Object.entries({
	new: "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300",
	updated: "bg-warning-bg text-warning",
	unchanged: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body",
	gone: "bg-[#FBEFED] text-[#B04A3A] dark:bg-[#B04A3A]/15",
	skipped: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body",
}) as [SkillSyncStatus, string][]);

function statusLabel(t: SourcesT, status: SkillSyncStatus): string {
	return t(`syncStatus.${status}`);
}

function statusNote(t: SourcesT, status: SkillSyncStatus): string {
	switch (status) {
		case "new":
			return t("syncNote.new");
		case "updated":
			return t("syncNote.updated");
		case "gone":
			return t("syncNote.gone");
		// Overridden by the entry's own issue, which is the actual reason —
		// an invalid SKILL.md and a name already taken in the library are not
		// the same problem and do not have the same fix.
		case "skipped":
			return t("syncNote.skipped");
		case "unchanged":
			return "";
	}
}

/** Why a skill was skipped: the first blocking error, else the first issue. */
function skipReason(issues: SkillIssue[]): string | undefined {
	return (issues.find((i) => i.severity === "error") ?? issues[0])?.message;
}

/**
 * What the sync is about to do, as the confirmation body.
 *
 * The point of showing it is that the four outcomes are not equally
 * consequential: `new` and `updated` change what agents run from their next
 * turn, while a `gone` one keeps working, pinned.
 */
function SyncPlanSummary({ plan }: { plan: SkillSyncPlan }) {
	const t = useTranslations("skills.sources");
	const order: SkillSyncStatus[] = ["new", "updated", "gone", "skipped", "unchanged"];
	const shown = [...plan.entries].sort(
		(a, b) => order.indexOf(a.status) - order.indexOf(b.status),
	);
	const changing = plan.entries.filter((e) => e.status !== "unchanged").length;
	const revisionTags = {
		from: (chunks: React.ReactNode) => (
			<span className="font-mono text-[12.5px]">{chunks}</span>
		),
		to: (chunks: React.ReactNode) => (
			<span className="font-mono text-[12.5px] font-semibold text-foreground">{chunks}</span>
		),
	};
	return (
		<span className="block">
			<span className="block">
				{plan.currentRevision
					? t.rich("plan.changed", {
							...revisionTags,
							fromRevision: shortRevision(plan.currentRevision),
							toRevision: shortRevision(plan.revision),
							count: changing,
						})
					: t.rich("plan.firstSync", {
							...revisionTags,
							toRevision: shortRevision(plan.revision),
						})}
			</span>
			{shown.length > 0 && (
				<span className="mt-3 block max-h-[280px] overflow-y-auto overflow-x-hidden rounded-[8px] border border-border [scrollbar-width:thin]">
					{shown.map((entry) => {
						const className = STATUS_CLASS.get(entry.status);
						if (className === undefined) return null;
						const note = statusNote(t, entry.status);
						return (
							<span
								key={`${entry.status}-${entry.name}-${entry.path}`}
								className="flex items-center gap-2 border-b border-hairline px-3 py-1.5 last:border-b-0 dark:border-white/5"
							>
								<span className="min-w-0 shrink-0 max-w-[40%] truncate text-[12px] font-semibold text-foreground">
									{entry.name}
								</span>
								<span
									className="min-w-0 flex-1 truncate text-right text-[11px] text-meta dark:text-panel-dim"
									title={entry.issues.map((i) => `${i.code} ${i.message}`).join("\n")}
								>
									{
										// The issue is the line only when it is the reason the
										// skill is not imported. A warning on a skill that syncs
										// fine (`W001`, an instructions reference) is a sentence
										// long and says nothing about what this sync does; it
										// stays in the tooltip here and in the row's outcome after.
										// A skipped skill's list is skillkit's, warnings and errors
										// in file order, so the error is looked for first — the
										// name-taken skip is a lone warning and still shows.
										entry.status === "skipped"
											? (skipReason(entry.issues) ?? note)
											: note
									}
								</span>
								<span
									className={cn(
										"shrink-0 rounded-[4px] px-1.5 py-px text-[9px] font-semibold ",
										className,
									)}
								>
									{statusLabel(t, entry.status)}
								</span>
							</span>
						);
					})}
				</span>
			)}
			<span className="mt-2.5 block text-[12px] leading-[1.5] text-meta dark:text-panel-dim">
				{t("plan.footer")}
			</span>
		</span>
	);
}

/**
 * What the last sync did, under the status badge — the counterpart to the
 * plan the Sync button shows beforehand.
 *
 * A sync is the one thing here that changes the library while nobody is
 * looking at the dialog that described it, so the row has to be able to
 * answer "what happened?" afterwards. A quiet `unchanged` is left out of the
 * count — it is the majority of a steady-state sync and "14 unchanged" buries
 * the line that matters — but one carrying a warning is not quiet, and is
 * counted and listed. The title names every entry by skill *and* path.
 */
function LastSyncOutcome({ report }: { report: SkillSourceReportEntry[] }) {
	const t = useTranslations("skills.sources");
	const counted = ["new", "updated", "gone", "skipped"] as const;
	const parts = counted
		.map((status) => ({ status, n: report.filter((e) => e.status === status).length }))
		.filter((part) => part.n > 0);
	// An `unchanged` skill can still carry a warning — a validation issue that
	// does not stop the import. Those are the entries a steady-state sync is
	// made of, so dropping them silently is how a warning goes unseen forever.
	const noted = report.filter((e) => e.status !== "unchanged" || e.issues.length > 0);
	if (parts.length === 0 && noted.length === 0) return null;
	const tone = noted.some(
		(e) => e.status === "skipped" || e.status === "gone" || e.issues.length > 0,
	)
		? "text-warning"
		: "text-meta dark:text-panel-dim";
	const warnings = noted.filter((e) => e.status === "unchanged").length;
	const summary = [
		...parts.map((p) => t(`outcome.${p.status}`, { count: p.n })),
		...(warnings > 0 ? [t("outcome.warned", { count: warnings })] : []),
	].join(", ");
	return (
		<span
			className={cn("truncate text-[10px]", tone)}
			// The path, not just the name: two skills in one repository can
			// share a name (that is the `W003` skip), and the name alone cannot
			// say which folder to go and fix.
			title={noted
				.map((e) =>
					[
						t("outcome.line", {
							name: e.name,
							path: e.path,
							status: statusLabel(t, e.status),
						}),
						...e.issues.map((i) => `  ${i.code} ${i.message}`),
					].join("\n"),
				)
				.join("\n")}
		>
			{summary.split(/(\d+)/).map((part, index) =>
				/^\d+$/.test(part) ? (
					<span key={index} className="font-mono">{part}</span>
				) : (
					part
				),
			)}
		</span>
	);
}

/**
 * Row-scoped Sync button. Reads the repository, shows what the sync would
 * do, and only writes once that is confirmed — the read happens either way,
 * so there is no reason to write before showing it.
 */
function SyncButton({ source, onError }: { source: SkillSource; onError: (m: string | null) => void }) {
	const t = useTranslations("skills.sources");
	const planSync = useSkillsStore((state) => state.planSync);
	const syncSource = useSkillsStore((state) => state.syncSource);
	const [busy, setBusy] = useState(false);
	const [plan, setPlan] = useState<SkillSyncPlan | null>(null);

	const open = () => {
		setBusy(true);
		onError(null);
		planSync(source.id)
			.then(setPlan)
			.catch((err: unknown) => {
				onError(getApiErrorMessage(err, t("sync.readError")));
			})
			.finally(() => {
				setBusy(false);
			});
	};

	return (
		<>
			{plan && (
				<ConfirmDialog
					open
					onOpenChange={(next) => {
						if (!next) setPlan(null);
					}}
					title={t("sync.title")}
					description={<SyncPlanSummary plan={plan} />}
					confirmLabel={t("sync.action")}
					onConfirm={async () => {
						try {
							await syncSource(source.id);
						} catch (err) {
							onError(getApiErrorMessage(err, t("sync.error")));
						}
					}}
				/>
			)}
			<button
				type="button"
				disabled={busy}
				title={t("sync.buttonTitle")}
				onClick={open}
				className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border px-[11px] py-[5px] text-[12px] font-semibold text-foreground transition-colors hover:bg-sidebar disabled:cursor-default dark:border-white/10 dark:text-foreground dark:hover:bg-white/5"
			>
				<RefreshCw className={busy ? "size-3 animate-spin" : "size-3"} />
				{busy ? t("sync.reading") : t("sync.action")}
			</button>
		</>
	);
}

/**
 * The repositories the workspace syncs skills from (design 13b rows):
 * host tile + `owner/repo` + URL, the ref, the last sync's outcome, how many
 * skills it contributes, when it last ran. Sync and Disconnect are admin-only.
 */
export default function SkillSourceTable({ sources, isLoading, canManage, onError }: SkillSourceTableProps) {
	const t = useTranslations("skills.sources");
	const tc = useTranslations("common");
	const deleteSource = useSkillsStore((state) => state.deleteSource);
	const deleteSources = useSkillsStore((state) => state.deleteSources);
	const [toDisconnect, setToDisconnect] = useState<SkillSource | null>(null);
	const [bulkOpen, setBulkOpen] = useState(false);
	const orderedSources = useMemo(
		() => [...sources].sort((a, b) => a.name.localeCompare(b.name)),
		[sources],
	);
	const selection = useRowSelection({
		orderedIds: orderedSources.map((source) => source.id),
		eligibleIds: canManage
			? orderedSources.map((source) => source.id)
			: [],
	});
	const selectedSources = orderedSources.filter((source) =>
		selection.selectedIds.has(source.id),
	);

	const columns: DataTableColumn<SkillSource>[] = [
		{
			key: "source",
			header: selection.selectionMode ? (
				""
			) : (
				<span className="flex items-center gap-3">
					<Checkbox
						checked={false}
						aria-label={t("selectAllAria")}
						disabled={!canManage}
						onCheckedChange={selection.toggleAll}
					/>
					<button
						type="button"
						disabled={!canManage}
						onClick={selection.toggleAll}
						className="cursor-pointer text-[12px]! font-semibold text-foreground hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
					>
						{t("selectAll")}
					</button>
				</span>
			),
			width: "minmax(240px, 1.5fr)",
			sortValue: (source) => source.name,
			sortLabel: tc("name"),
			cell: (source) => (
				<div className="flex min-w-0 items-center gap-3">
					<SelectableLeading
						selected={selection.isSelected(source.id)}
						selectionMode={selection.selectionMode}
						disabled={!canManage}
						label={t("selectOne", { name: source.name })}
						onToggle={(shiftKey) => {
							selection.toggle(source.id, shiftKey);
						}}
						className="size-8"
					>
						<SourceHostTile url={source.url} kind={source.kind} />
					</SelectableLeading>
					<div className="min-w-0">
						<div className="truncate text-[13.5px] font-semibold text-foreground">{source.name}</div>
						<div className="mt-px truncate font-mono text-[11px] text-subtle dark:text-muted-foreground">
							{source.url.replace(/^https:\/\//, "")}
							{source.subpath ? `, ${source.subpath}/` : ""}
						</div>
					</div>
				</div>
			),
		},
		{
			key: "ref",
			header: t("columns.ref"),
			width: "150px",
			sortValue: (source) => source.ref,
			cell: (source) => (
				<span className="block truncate font-mono text-[11px] text-subtle dark:text-muted-foreground">
					{source.ref}
					{source.lastRevision ? (
						<span className="text-meta dark:text-panel-dim"> @ {shortRevision(source.lastRevision)}</span>
					) : null}
				</span>
			),
		},
		{
			key: "status",
			header: t("columns.status"),
			width: "150px",
			mobileWidth: "auto",
			sortValue: (source) => source.lastStatus,
			cell: (source) => (
				<div className="flex min-w-0 flex-col items-start gap-1">
					<SourceStatusBadge status={source.lastStatus} title={source.lastError} />
					<LastSyncOutcome report={source.lastReport} />
				</div>
			),
		},
		{
			key: "skills",
			header: t("columns.skills"),
			width: "80px",
			sortValue: (source) => source.skillCount,
			cell: (source) => (
				<span className="font-mono text-[11px] text-subtle dark:text-muted-foreground">{source.skillCount}</span>
			),
		},
		{
			key: "synced",
			header: t("columns.lastSync"),
			width: "110px",
			sortValue: (source) =>
				source.lastSyncedAt ? new Date(source.lastSyncedAt) : null,
			cell: (source) => (
				<span className="text-[11px] text-meta dark:text-panel-dim">
					{source.lastSyncedAt ? (
						<span className="font-mono">{relativeTime(source.lastSyncedAt)}</span>
					) : (
						t("notAvailable")
					)}
				</span>
			),
		},
		{
			key: "actions",
			header: "",
			width: "150px",
			mobileWidth: "auto",
			cell: (source) =>
				canManage ? (
					<div
						className="flex items-center justify-end gap-1.5"
						onClick={(e) => {
							e.stopPropagation();
						}}
					>
						<SyncButton source={source} onError={onError} />
						<DropdownMenu
							items={[
								{
									label: t("disconnect.action"),
									icon: <Unplug />,
									destructive: true,
									onClick: () => {
										setToDisconnect(source);
									},
								},
							]}
						/>
					</div>
				) : null,
		},
	];

	return (
		<>
			<ConfirmDialog
				open={toDisconnect !== null}
				onOpenChange={(open) => {
					if (!open) setToDisconnect(null);
				}}
				title={t("disconnect.title")}
				description={t.rich("disconnect.description", {
					name: toDisconnect?.name ?? "",
					count: toDisconnect?.skillCount ?? 0,
					source: (chunks) => (
						<span className="text-[12.5px] font-semibold text-foreground">{chunks}</span>
					),
					strong: (chunks) => <span className="font-semibold">{chunks}</span>,
				})}
				confirmLabel={t("disconnect.action")}
				destructive
				onConfirm={async () => {
					if (toDisconnect) await deleteSource(toDisconnect.id);
				}}
				errorMessage={t("disconnect.error")}
			/>
			<BulkConfirmDialog
				open={bulkOpen}
				onOpenChange={setBulkOpen}
				title={t("disconnect.bulkTitle")}
				description={t("disconnect.bulkDescription")}
				items={selectedSources.map((source) => ({
					id: source.id,
					name: source.name,
					note: t("disconnect.bulkNote", { count: source.skillCount }),
				}))}
				confirmLabel={t("disconnect.action")}
				busyLabel={t("disconnect.busy")}
				onConfirm={async (items) => {
					const { results, refreshError } = await deleteSources(
						items.map((item) => item.id),
					);
					if (refreshError) {
						onError(
							getApiErrorMessage(
								refreshError,
								t("disconnect.refreshError"),
							),
						);
					}
					const succeeded: string[] = [];
					const failures: BulkFailure[] = [];
					results.forEach((result, index) => {
						const item = items.at(index);
						if (!item) return;
						if (result.status === "fulfilled") succeeded.push(item.id);
						else
							failures.push({
								id: item.id,
								name: item.name,
								message: getApiErrorMessage(
									result.reason,
									t("disconnect.failed"),
								),
							});
					});
					selection.remove(succeeded);
					return failures;
				}}
			/>
			<BulkActionBar
				selectedCount={selection.selectedCount}
				totalCount={canManage ? sources.length : 0}
				allSelected={selection.allSelected}
				someSelected={selection.someSelected}
				onToggleAll={selection.toggleAll}
				onClear={selection.clear}
				actionLabel={t("disconnect.action")}
				actionIcon={<Unplug className="size-3.5" />}
				onAction={() => {
					setBulkOpen(true);
				}}
			/>
			<DataTable
				columns={columns}
				rows={orderedSources}
				rowKey={(source) => source.id}
				isRowSelected={(source) => selection.isSelected(source.id)}
				selectionMode={selection.selectionMode}
				isRowSelectable={() => canManage}
				onRowSelectionClick={(source, shiftKey) => {
					selection.toggle(source.id, shiftKey);
				}}
				isLoading={isLoading}
				scrollBody
				minTableWidth="1000px"
				bleedOnNarrow
				emptyMessage={t("empty")}
			/>
		</>
	);
}
