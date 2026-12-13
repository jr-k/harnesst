"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ResourceScopeFilterDropdown } from "@/components/ui/resource-scope-filter";
import { ViewToggle } from "@/components/ui/view-toggle";
import { WorkspacePage, WorkspaceTopBarButton } from "@/components/layout/workspace-page";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import {
	matchesResourceScope,
	type ResourceScopeFilter,
} from "@/lib/resource-scope-filter";
import { useSkillsStore } from "@/stores/skills-store";
import { useUserStore } from "@/stores/user-store";
import { SkillDeleteDescription } from "./components/skill-delete-description";
import SkillInUseDialog from "./components/skill-in-use-dialog";
import SkillSourceTable from "./components/skill-source-table";
import SkillTable from "./components/skill-table";
import { useDeleteSkill } from "./lib/use-delete-skill";

type View = "library" | "sources";

export default function SkillsPage() {
	const t = useTranslations("skills.page");
	const ts = useTranslations("skills");
	const user = useUserStore((state) => state.user);
	const isAdmin = user?.role === "admin";
	// Editors curate the library; admins cover editors. Reading and using a
	// skill stays open to everyone, so only the *write* affordances check this.
	const isEditor = isAdmin || user?.role === "editor";
	const skills = useSkillsStore((state) => state.skills);
	const isInitialized = useSkillsStore((state) => state.isInitialized);
	const fetchSkills = useSkillsStore((state) => state.fetchSkills);
	const sources = useSkillsStore((state) => state.sources);
	const sourcesInitialized = useSkillsStore((state) => state.sourcesInitialized);
	const fetchSources = useSkillsStore((state) => state.fetchSources);
	const [search, setSearch] = useQueryParamState("q");
	const [scopeParam, setScopeParam] = useQueryParamState("scope", "all");
	const [teamParam, setTeamParam] = useQueryParamState("teams");
	const [viewParam, setViewParam] = useQueryParamState("view", "library");
	const view: View = viewParam === "sources" ? "sources" : "library";
	const scope: ResourceScopeFilter =
		scopeParam === "personal" ||
		scopeParam === "workspace" ||
		scopeParam === "teams"
			? scopeParam
			: "all";
	const filterTeamIds = teamParam.split(",").filter(Boolean);
	const [viewMode, setViewMode] = usePersistedViewMode("skills:view-mode");
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		fetchSkills().catch((err: unknown) => {
			setError(getApiErrorMessage(err, getTranslator("skills.page")("loadError")));
		});
		fetchSources().catch((err: unknown) => {
			setError(
				getApiErrorMessage(err, getTranslator("skills.page")("loadSourcesError")),
			);
		});
	}, [fetchSkills, fetchSources]);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		return skills.filter(
			(skill) =>
				matchesResourceScope(skill, scope, filterTeamIds) &&
				(!term ||
					skill.name.toLowerCase().includes(term) ||
					skill.description.toLowerCase().includes(term) ||
					(skill.group ?? "").toLowerCase().includes(term)),
		);
	}, [filterTeamIds, scope, search, skills]);

	const remove = useDeleteSkill({
		onError: (err) => {
			setError(getApiErrorMessage(err, ts("delete.error")));
		},
	});

	const isEmpty = isInitialized && skills.length === 0;

	return (
		<WorkspacePage
			slug="skills"
			title={t("title")}
			intro={view === "sources" ? t("introSources") : t("introLibrary")}
			fillHeight={view === "sources" || viewMode === "table"}
			search={
				view === "library"
					? { placeholder: t("searchPlaceholder"), value: search, onChange: setSearch }
					: undefined
			}
			headerRight={
				<div className="flex w-full min-w-0 items-center gap-3">
					<UnderlineTabs<View>
						tabs={[
							{ key: "library", label: t("tabs.library"), count: isInitialized ? skills.length : undefined },
							{ key: "sources", label: t("tabs.sources"), count: sourcesInitialized ? sources.length : undefined },
						]}
						value={view}
						onChange={(key) => {
							setViewParam(key);
						}}
						className="border-b border-border"
					/>
					{view === "library" && (
						<>
							<ResourceScopeFilterDropdown
								value={scope}
								teamIds={filterTeamIds}
								onChange={(next, teamIds) => {
									setScopeParam(next);
									setTeamParam(teamIds.join(","));
								}}
							/>
							<ViewToggle
								value={viewMode}
								onChange={setViewMode}
								className="ml-auto"
							/>
						</>
					)}
				</div>
			}
			actions={
				view === "sources" ? (
					isAdmin ? (
						<WorkspaceTopBarButton
							aria-label={t("connectRepository")}
							title={t("connectRepository")}
							className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
							href="/skills/sources/new"
						>
							<Plus className="size-3.5" />
							<span className="hidden whitespace-nowrap lg:inline">
								{t("connectRepository")}
							</span>
						</WorkspaceTopBarButton>
					) : null
				) : isEditor ? (
					<WorkspaceTopBarButton
						aria-label={t("newSkill")}
						title={t("newSkill")}
						className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
						href="/skills/new"
					>
						<Plus className="size-3.5" />
						<span className="hidden whitespace-nowrap lg:inline">{t("newSkill")}</span>
					</WorkspaceTopBarButton>
				) : null
			}
		>
			<SkillInUseDialog
				open={remove.guard !== null}
				onOpenChange={(open) => {
					if (!open) remove.clearGuard();
				}}
				skillName={remove.guard?.skill.name ?? null}
				agents={remove.guard?.agents ?? []}
				onConfirm={remove.confirmDetachAndDelete}
			/>
			<ConfirmDialog
				open={remove.pending !== null}
				onOpenChange={(open) => {
					if (!open) remove.clearPending();
				}}
				title={ts("delete.title")}
				description={<SkillDeleteDescription skill={remove.pending} />}
				confirmLabel={ts("delete.confirm")}
				destructive
				onConfirm={remove.confirmDelete}
				errorMessage={ts("delete.retryError")}
			/>
			{error && (
				<div className="mb-3 shrink-0 rounded-[10px] bg-destructive/10 px-4 py-2.5 text-[13px] font-medium text-destructive">
					{error}
				</div>
			)}
			{view === "sources" ? (
				sourcesInitialized && sources.length === 0 ? (
					<div className="rounded-[12px] border border-dashed border-input p-6 dark:border-white/10">
						<p className="text-[10.5px] font-semibold text-label dark:text-muted-foreground">
							{t("noSources.title")}
						</p>
						<p className="mt-2 max-w-[560px] text-[13.5px] leading-[1.55] text-body dark:text-panel-body">
							{t.rich("noSources.description", {
								path: "skills/<name>/SKILL.md",
								mono: (chunks) => (
									<span className="font-mono text-[12px]">{chunks}</span>
								),
							})}
						</p>
						{isAdmin ? (
							<Link
								href="/skills/sources/new"
								className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-foreground px-3.5 py-[7px] text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
							>
								<Plus className="size-3.5" />
								{t("connectRepository")}
							</Link>
						) : (
							<p className="mt-4 text-[12.5px] text-meta dark:text-panel-dim">
								{t("noSources.adminHint")}
							</p>
						)}
					</div>
				) : (
					<SkillSourceTable
						sources={sources}
						isLoading={!sourcesInitialized}
						canManage={isAdmin}
						onError={setError}
					/>
				)
			) : isEmpty ? (
				<div className="rounded-[12px] border border-dashed border-input p-6 dark:border-white/10">
					<p className="text-[10.5px] font-semibold text-label dark:text-muted-foreground">
						{t("empty.title")}
					</p>
					<p className="mt-2 max-w-[560px] text-[13.5px] leading-[1.55] text-body dark:text-panel-body">
						{t("empty.description")}
					</p>
					{!isEditor && (
						<p className="mt-4 text-[12.5px] text-meta dark:text-panel-dim">
							{t("empty.editorHint")}
						</p>
					)}
					<div className="mt-5 flex flex-wrap gap-2.5">
						{isEditor && (
							<Link
								href="/skills/new"
								className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-foreground px-3.5 py-[7px] text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
							>
								<Plus className="size-3.5" />
								{t("empty.write")}
							</Link>
						)}
						{isAdmin && (
							<Link
								href="/skills/sources/new"
								className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-input bg-card px-3.5 py-[7px] text-[12.5px] font-semibold text-foreground transition-colors hover:bg-sidebar dark:hover:bg-white/5"
							>
								{t("empty.connect")}
							</Link>
						)}
					</div>
				</div>
			) : !search && visible.length === 0 ? (
				<div className="rounded-[12px] border border-dashed border-input p-8 text-center text-[13px] text-subtle dark:border-white/10">
					{t("noScopeMatch")}
				</div>
			) : (
				<>
				<SkillTable
					mode={viewMode}
					skills={visible}
					isLoading={!isInitialized}
					search={search}
					onClearSearch={() => {
						setSearch("");
					}}
					onDelete={(skill) => {
						setError(null);
						void remove.requestDelete(skill);
					}}
				/>
				</>
			)}
		</WorkspacePage>
	);
}
