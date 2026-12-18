"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
	ChevronRight,
	Folder,
	Pencil,
	Plus,
	Star,
	StarOff,
	Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { CodebaseDialog } from "@/components/codebases/codebase-dialog";
import { CodebaseGlyph, codebaseLocation } from "@/components/codebases/codebase-glyph";
import { WorkspacePage, WorkspaceTopBarButton } from "@/components/layout/workspace-page";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { GroupExpansionToggle } from "@/components/ui/group-expansion-toggle";
import { ResourceScopeFilterDropdown } from "@/components/ui/resource-scope-filter";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { getApiErrorMessage } from "@/lib/api/errors";
import { isDesktop } from "@/lib/desktop";
import { groupTreeStorageKeys, useGroupExpanded } from "@/lib/group-expansion";
import { buildGroupTree, type GroupNode } from "@/lib/groups";
import {
	matchesResourceScope,
	type ResourceScopeFilter,
} from "@/lib/resource-scope-filter";
import { cn } from "@/lib/utils";
import { useCodebasesStore } from "@/stores/codebases-store";
import type { Codebase } from "@/types/codebases";

const GROUP_STORAGE_KEY = "codebases:list-group";
const LIST_CLASS =
	"divide-y divide-border overflow-hidden rounded-[10px] border border-border bg-card dark:divide-white/10 dark:border-white/10";

const favoritesFirst = (a: Codebase, b: Codebase) =>
	Number(b.isFavorite) - Number(a.isFavorite);

function pinFavorites(node: GroupNode<Codebase>): GroupNode<Codebase> {
	return {
		...node,
		items: [...node.items].sort(favoritesFirst),
		children: node.children.map(pinFavorites),
	};
}

function CodebaseGroupRows({
	node,
	storageKey,
	renderRow,
}: {
	node: GroupNode<Codebase>;
	storageKey: string;
	renderRow: (codebase: Codebase, depth: number) => ReactNode;
}) {
	const [expanded, toggle] = useGroupExpanded(storageKey);
	return (
		<>
			<li>
				<button
					type="button"
					aria-expanded={expanded}
					onClick={toggle}
					style={{ paddingLeft: `${16 + node.depth * 20}px` }}
					className="flex w-full cursor-pointer items-center gap-2 bg-sidebar py-[9px] pr-4 text-left transition-colors hover:bg-hover dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
				>
					<ChevronRight
						className={cn(
							"size-3.5 shrink-0 text-meta transition-transform",
							expanded && "rotate-90",
						)}
					/>
					<Folder className="size-3.5 shrink-0 text-meta" />
					<span className="min-w-0 truncate text-[12px] font-medium text-subtle dark:text-panel-dim">
						{node.name}
					</span>
					<span className="font-mono text-[10.5px] text-meta dark:text-panel-dim">
						{node.count}
					</span>
				</button>
			</li>
			{expanded && (
				<>
					{node.items.map((codebase) => renderRow(codebase, node.depth + 1))}
					{node.children.map((child) => (
						<CodebaseGroupRows
							key={child.path}
							node={child}
							storageKey={`${storageKey}:${child.path}`}
							renderRow={renderRow}
						/>
					))}
				</>
			)}
		</>
	);
}

export default function CodePage() {
	const t = useTranslations("code.page");
	const tSidebar = useTranslations("code.sidebar");
	const tGroups = useTranslations("ui.groups");
	const tc = useTranslations("common");
	const confirm = useConfirmDialog();
	const codebases = useCodebasesStore((state) => state.codebases);
	const isInitialized = useCodebasesStore((state) => state.isInitialized);
	const fetchCodebases = useCodebasesStore((state) => state.fetchCodebases);
	const deleteCodebase = useCodebasesStore((state) => state.deleteCodebase);
	const setCodebaseFavorite = useCodebasesStore((state) => state.setCodebaseFavorite);
	const [search, setSearch] = useQueryParamState("q");
	const [scopeParam, setScopeParam] = useQueryParamState("scope", "all");
	const [teamParam, setTeamParam] = useQueryParamState("teams");
	const scope: ResourceScopeFilter =
		scopeParam === "personal" || scopeParam === "workspace" || scopeParam === "teams"
			? scopeParam
			: "all";
	const filterTeamIds = teamParam.split(",").filter(Boolean);
	const [dialog, setDialog] = useState<{ codebase: Codebase | null } | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		fetchCodebases().catch((cause: unknown) => {
			setError(getApiErrorMessage(cause, t("loadError")));
		});
	}, [fetchCodebases, t]);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		return codebases
			.filter(
				(codebase) =>
					matchesResourceScope(codebase, scope, filterTeamIds) &&
					(!term ||
						codebase.name.toLowerCase().includes(term) ||
						codebase.description.toLowerCase().includes(term) ||
						(codebaseLocation(codebase) ?? "").toLowerCase().includes(term) ||
						(codebase.group ?? "").toLowerCase().includes(term)),
			)
			.sort(favoritesFirst);
	}, [codebases, filterTeamIds, scope, search]);
	const groupTree = useMemo(() => {
		const tree = buildGroupTree(visible);
		return {
			groups: tree.groups.map(pinFavorites),
			ungrouped: [...tree.ungrouped].sort(favoritesFirst),
		};
	}, [visible]);

	const toggleFavorite = async (codebase: Codebase) => {
		try {
			await setCodebaseFavorite(codebase.id, !codebase.isFavorite);
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, tSidebar("favoriteError")));
		}
	};

	const remove = async (codebase: Codebase) => {
		const accepted = await confirm({
			title: t("delete.title", { name: codebase.name }),
			description:
				codebase.source === "local" ? t("delete.descriptionLocal") : t("delete.description"),
			confirmLabel: t("delete.confirm"),
			destructive: true,
		});
		if (!accepted) return;
		try {
			await deleteCodebase(codebase.id);
		} catch (cause) {
			toast.error(getApiErrorMessage(cause, t("delete.error")));
		}
	};

	const renderRow = (codebase: Codebase, depth = 0) => (
		<li
			key={codebase.id}
			style={depth > 0 ? { paddingLeft: `${16 + depth * 20}px` } : undefined}
			className="group relative flex items-center gap-3.5 px-4 py-3 transition-colors hover:bg-sidebar dark:hover:bg-white/[0.03]"
		>
			<CodebaseGlyph codebase={codebase} className="size-8 text-lg" iconClassName="size-5" />
			<div className="min-w-0 flex-1">
				<Link
					href={`/code/${codebase.id}`}
					className="block truncate text-[14px] font-semibold text-foreground after:absolute after:inset-0 focus-visible:outline-none"
				>
					{codebase.name}
				</Link>
				<p className="mt-0.5 truncate font-mono text-[11.5px] text-meta">
					{codebaseLocation(codebase)}
					{codebase.gitRef ? ` / ${codebase.gitRef}` : ""}
				</p>
				{codebase.description && (
					<p className="mt-1 line-clamp-1 text-[12.5px] text-label dark:text-panel-dim">
						{codebase.description}
					</p>
				)}
			</div>
			<span className="hidden shrink-0 text-[12px] tabular-nums text-meta sm:block">
				{t("conversations", { count: codebase.threadCount })}
			</span>
			{!isDesktop && (
				<span className="hidden shrink-0 md:block">
					<VisibilityBadge visibility={codebase.visibility} teamIds={codebase.teamIds} />
				</span>
			)}
			<span className="relative z-[1] flex shrink-0 items-center gap-0.5">
				<button
					type="button"
					aria-label={
						codebase.isFavorite
							? tSidebar("removeFavorite")
							: tSidebar("addFavorite")
					}
					title={
						codebase.isFavorite
							? tSidebar("removeFavorite")
							: tSidebar("addFavorite")
					}
					aria-pressed={codebase.isFavorite}
					onClick={() => {
						void toggleFavorite(codebase);
					}}
					className={cn(
						"flex size-7 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground focus-visible:opacity-100",
						codebase.isFavorite
							? "text-foreground"
							: "opacity-0 group-hover:opacity-100",
					)}
				>
					<Star
						className={cn("size-3.5", codebase.isFavorite && "fill-current")}
					/>
				</button>
				<DropdownMenu
					items={[
						{
							label: codebase.isFavorite
								? tSidebar("removeFavorite")
								: tSidebar("addFavorite"),
							icon: codebase.isFavorite ? <StarOff /> : <Star />,
							onClick: () => {
								void toggleFavorite(codebase);
							},
						},
						...(codebase.canEdit
							? [
									{ separator: true as const },
									{
										label: tc("edit"),
										icon: <Pencil />,
										onClick: () => {
											setDialog({ codebase });
										},
									},
									{ separator: true as const },
									{
										label: t("delete.confirm"),
										icon: <Trash2 />,
										destructive: true,
										onClick: () => {
											void remove(codebase);
										},
									},
								]
							: []),
					]}
				/>
			</span>
		</li>
	);

	return (
		<WorkspacePage
			slug={t("slug")}
			title={t("title")}
			intro={isDesktop ? t("introDesktop") : t("intro")}
			search={{ placeholder: t("searchPlaceholder"), value: search, onChange: setSearch }}
			headerRight={
				isDesktop ? undefined : (
					<ResourceScopeFilterDropdown
						value={scope}
						teamIds={filterTeamIds}
						onChange={(next, teamIds) => {
							setScopeParam(next);
							setTeamParam(teamIds.join(","));
						}}
					/>
				)
			}
			actions={
				<WorkspaceTopBarButton
					aria-label={t("add")}
					title={t("add")}
					className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
					onClick={() => {
						setDialog({ codebase: null });
					}}
				>
					<Plus className="size-3.5" />
					<span className="hidden whitespace-nowrap lg:inline">{t("add")}</span>
				</WorkspaceTopBarButton>
			}
		>
			<CodebaseDialog
				open={dialog !== null}
				onOpenChange={(open) => {
					if (!open) setDialog(null);
				}}
				codebase={dialog?.codebase ?? null}
			/>
			{error && (
				<div className="mb-3 rounded-[10px] bg-destructive/10 px-4 py-2.5 text-[13px] font-medium text-destructive">
					{error}
				</div>
			)}
			{!isInitialized ? (
				<div className="space-y-2">
					{[0, 1, 2].map((index) => (
						<div key={index} className="h-[68px] animate-pulse rounded-[10px] bg-hover/70" />
					))}
				</div>
			) : codebases.length === 0 ? (
				<div className="rounded-[10px] border border-dashed border-input p-6 dark:border-white/10">
					<p className="text-[14px] font-semibold text-foreground">{t("empty.title")}</p>
					<p className="mt-1.5 max-w-[560px] text-[13.5px] leading-[1.55] text-body dark:text-panel-body">
						{isDesktop ? t("empty.descriptionDesktop") : t("empty.description")}
					</p>
					<button
						type="button"
						onClick={() => {
							setDialog({ codebase: null });
						}}
						className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-foreground px-3.5 py-[7px] text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
					>
						<Plus className="size-3.5" />
						{t("add")}
					</button>
				</div>
			) : visible.length === 0 ? (
				<div className="rounded-[10px] border border-dashed border-input p-8 text-center text-[13px] text-subtle dark:border-white/10">
					{t("noMatch")}
				</div>
			) : groupTree.groups.length === 0 ? (
				<ul className={LIST_CLASS}>{visible.map((codebase) => renderRow(codebase))}</ul>
			) : (
				<>
					<GroupExpansionToggle
						storageKeys={groupTreeStorageKeys(
							groupTree,
							(path) => `${GROUP_STORAGE_KEY}:${path}`,
						)}
						className="mb-2"
					/>
					<ul className={LIST_CLASS}>
						{groupTree.groups.map((group) => (
							<CodebaseGroupRows
								key={group.path}
								node={group}
								storageKey={`${GROUP_STORAGE_KEY}:${group.path}`}
								renderRow={renderRow}
							/>
						))}
						{groupTree.ungrouped.length > 0 && (
							<CodebaseGroupRows
								node={{
									name: tGroups("defaultGroup"),
									path: "__ungrouped__",
									depth: 0,
									items: groupTree.ungrouped,
									children: [],
									count: groupTree.ungrouped.length,
								}}
								storageKey={`${GROUP_STORAGE_KEY}:__ungrouped__`}
								renderRow={renderRow}
							/>
						)}
					</ul>
				</>
			)}
		</WorkspacePage>
	);
}
