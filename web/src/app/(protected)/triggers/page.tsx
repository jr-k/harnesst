"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import TriggerList from "@/app/(protected)/triggers/components/trigger-list";
import { ResourceScopeFilterDropdown } from "@/components/ui/resource-scope-filter";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ViewToggle } from "@/components/ui/view-toggle";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import type { ResourceScopeFilter } from "@/lib/resource-scope-filter";
import { useTriggersStore } from "@/stores/triggers-store";
import { useUserStore } from "@/stores/user-store";

export default function TriggersPage() {
	const t = useTranslations("triggers.page");
	const tt = useTranslations("triggers");
	const canCreate = useUserStore(
		(state) => state.user !== null && state.user.role !== "member",
	);
	const triggers = useTriggersStore((state) => state.triggers);
	const [search, setSearch] = useQueryParamState("q");
	const [scopeParam, setScopeParam] = useQueryParamState("scope", "all");
	const [teamParam, setTeamParam] = useQueryParamState("teams");
	const scope: ResourceScopeFilter =
		scopeParam === "personal" ||
		scopeParam === "workspace" ||
		scopeParam === "teams"
			? scopeParam
			: "all";
	const filterTeamIds = teamParam.split(",").filter(Boolean);
	const [view, setView] = useState<"active" | "paused">("active");
	const [viewMode, setViewMode] = usePersistedViewMode("triggers:view-mode");

	const activeCount = triggers.filter((trigger) => trigger.isActive).length;
	const pausedCount = triggers.length - activeCount;

	return (
		<WorkspacePage
			slug="triggers"
			title={t("title")}
			intro={t("intro")}
			fillHeight={viewMode === "table"}
			fullWidth
			search={{
				placeholder: t("searchPlaceholder"),
				value: search,
				onChange: setSearch,
			}}
			actions={canCreate ? (
				<WorkspaceTopBarButton
					aria-label={tt("actions.new")}
					title={tt("actions.new")}
					className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
					href="/triggers/new"
				>
					<Plus className="size-3.5" />
					<span className="hidden whitespace-nowrap lg:inline">
						{tt("actions.new")}
					</span>
				</WorkspaceTopBarButton>
			) : undefined}
			headerRight={
				<div className="flex w-full min-w-0 items-center gap-3">
					<UnderlineTabs
						tabs={[
							{ key: "active", label: tt("status.active"), count: activeCount },
							{ key: "paused", label: tt("status.paused"), count: pausedCount },
						]}
						value={view}
						onChange={setView}
					/>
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
				</div>
			}
		>
			<TriggerList
				view={view}
				mode={viewMode}
				canCreate={canCreate}
				search={search}
				scope={scope}
				filterTeamIds={filterTeamIds}
				onClearSearch={() => {
					setSearch("");
				}}
			/>
		</WorkspacePage>
	);
}
