"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import MCPServerTable from "@/app/(protected)/mcp-servers/components/mcp-server-table";
import {
	CredentialScopeFilterDropdown,
	parseCredentialScopeFilter,
} from "@/app/(protected)/mcp-servers/components/credential-scope-filter";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { ResourceScopeFilterDropdown } from "@/components/ui/resource-scope-filter";
import { ViewToggle } from "@/components/ui/view-toggle";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import type { ResourceScopeFilter } from "@/lib/resource-scope-filter";
import { useUserStore } from "@/stores/user-store";

export default function MCPServersPage() {
	const t = useTranslations("mcpServers.list");
	const user = useUserStore((state) => state.user);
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
	const [credentialsParam, setCredentialsParam] = useQueryParamState(
		"credentials",
		"all",
	);
	const credentialScope = parseCredentialScopeFilter(credentialsParam);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [viewMode, setViewMode] = usePersistedViewMode("mcp-servers:view-mode");

	return (
		<WorkspacePage
			slug="mcp-servers"
			title={t("title")}
			intro={t("intro")}
			fillHeight={viewMode === "table"}
			search={{
				placeholder: t("searchPlaceholder"),
				value: search,
				onChange: setSearch,
			}}
			actions={
				<WorkspaceTopBarButton
					aria-label={t("add")}
					title={t("add")}
					className="size-9 justify-center p-0 lg:h-auto lg:w-auto lg:px-[18px] lg:py-[9px]"
					// Until /auth/me resolves the role check can't run, so keep it
					// disabled rather than letting a click silently do nothing.
					disabled={!user}
					href={user?.role === "admin" ? "/mcp-servers/add" : undefined}
					onClick={() => {
						if (user && user.role !== "admin") setErrorDialogOpen(true);
					}}
				>
					<Plus className="size-3.5" />
					<span className="hidden whitespace-nowrap lg:inline">{t("add")}</span>
				</WorkspaceTopBarButton>
			}
			headerRight={
				<div className="flex w-full min-w-0 items-center gap-3">
					<ResourceScopeFilterDropdown
						value={scope}
						teamIds={filterTeamIds}
						onChange={(next, teamIds) => {
							setScopeParam(next);
							setTeamParam(teamIds.join(","));
						}}
					/>
					<CredentialScopeFilterDropdown
						value={credentialScope}
						onChange={setCredentialsParam}
					/>
					<ViewToggle
						value={viewMode}
						onChange={setViewMode}
						className="ml-auto"
					/>
				</div>
			}
		>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title={t("forbiddenTitle")}
				message={t("forbiddenMessage")}
			/>
			<MCPServerTable
				mode={viewMode}
				search={search}
				scope={scope}
				filterTeamIds={filterTeamIds}
				credentialScope={credentialScope}
				onClearSearch={() => {
					setSearch("");
				}}
			/>
		</WorkspacePage>
	);
}
