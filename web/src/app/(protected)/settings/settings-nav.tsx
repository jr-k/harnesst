"use client";

import { Building2, Search, UserRound, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { UserAvatar } from "@/components/ui/user-avatar";
import { WorkspaceAvatar } from "@/components/ui/workspace-avatar";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/user-store";
import { useWorkspacesStore } from "@/stores/workspaces-store";
import type { TabDefinition } from "./settings-tab-bar";

type TabsT = ReturnType<typeof useTranslations<"settings.tabs">>;

function matches(tab: TabDefinition, query: string, t: TabsT): boolean {
	const haystack = [
		t(`labels.${tab.labelKey}`),
		tab.groupKey ? t(`groups.${tab.groupKey}`) : "",
		t(`keywords.${tab.labelKey}`),
		tab.keywords ?? "",
	]
		.join(" ")
		.toLocaleLowerCase();
	return query
		.toLocaleLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.every((word) => haystack.includes(word));
}

/**
 * Left column of the settings window: title, search, grouped sections, and a
 * footer that switches between personal and workspace settings.
 */
export function SettingsNav({
	scope,
	tabs,
	activeKey,
	counts,
	onSelect,
	onSwitchScope,
	canSwitchScope,
}: {
	scope: "personal" | "workspace";
	tabs: TabDefinition[];
	activeKey: string;
	counts?: Partial<Record<string, number | null>>;
	onSelect: (key: string) => void;
	onSwitchScope: () => void;
	canSwitchScope: boolean;
}) {
	const t = useTranslations("settings.nav");
	const tTabs = useTranslations("settings.tabs");
	const [query, setQuery] = useState("");
	const user = useUserStore((state) => state.user);
	const workspace = useWorkspacesStore((state) =>
		state.workspaces.find((item) => item.id === state.activeWorkspaceId),
	);

	const groups = useMemo(() => {
		const visible = query.trim()
			? tabs.filter((tab) => matches(tab, query.trim(), tTabs))
			: tabs;
		const ordered: { groupKey: TabDefinition["groupKey"]; tabs: TabDefinition[] }[] = [];
		for (const tab of visible) {
			const last = ordered.at(-1);
			if (last && last.groupKey === tab.groupKey) last.tabs.push(tab);
			else ordered.push({ groupKey: tab.groupKey, tabs: [tab] });
		}
		return ordered;
	}, [tabs, query, tTabs]);

	const workspaceName = workspace?.name ?? t("workspace");

	return (
		<aside className="hidden w-[248px] shrink-0 flex-col border-r border-border bg-sidebar/40 lg:flex dark:border-white/[0.06] dark:bg-white/[0.012]">
			<div className="px-4 pt-6 pb-3">
				{canSwitchScope && (
					<div
						role="tablist"
						aria-label={t("scope")}
						className="mb-4 grid grid-cols-2 rounded-[9px] border border-input bg-hover/60 p-0.5 dark:border-white/10 dark:bg-white/[0.04]"
					>
						{(["personal", "workspace"] as const).map((value) => {
							const active = scope === value;
							return (
								<button
									key={value}
									type="button"
									role="tab"
									aria-selected={active}
									onClick={() => {
										if (!active) onSwitchScope();
									}}
									className={cn(
										"flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-2 text-[12.5px] font-medium transition-colors",
										active
											? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
											: "text-subtle hover:text-foreground dark:text-panel-body",
									)}
								>
									{value === "personal" ? (
										<UserRound aria-hidden className="size-3.5 shrink-0" />
									) : (
										<Building2 aria-hidden className="size-3.5 shrink-0" />
									)}
									<span className="truncate">
										{value === "personal" ? t("personal") : t("workspace")}
									</span>
								</button>
							);
						})}
					</div>
				)}
				<div className="flex min-w-0 items-center gap-2.5 px-1">
					{scope === "workspace" ? (
						<WorkspaceAvatar
							workspaceId={workspace?.id}
							name={workspace?.name}
							emoji={workspace?.emoji}
							color={workspace?.color}
							imageRevision={workspace?.imageRevision}
							size="xs"
							className="bg-primary text-primary-foreground"
						/>
					) : (
						<UserAvatar
							name={user?.name}
							pictureUrl={user?.pictureUrl}
							userId={user?.id}
							imageRevision={user?.imageRevision}
							className="size-6"
							fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
						/>
					)}
					<h1 className="min-w-0 truncate font-display text-[17px] font-semibold text-foreground">
						{scope === "workspace" ? workspaceName : t("yourSettings")}
					</h1>
				</div>
				<p className="mt-1.5 px-1 text-[12px] leading-[1.45] text-meta dark:text-panel-dim">
					{scope === "workspace"
						? t("workspaceScope")
						: t("personalScope")}
				</p>
				<div className="relative mt-4">
					<Search
						aria-hidden
						className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-meta dark:text-panel-dim"
					/>
					<input
						type="search"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						onKeyDown={(event) => {
							if (event.key === "Escape") setQuery("");
							if (event.key === "Enter") {
								const first = groups[0]?.tabs[0];
								if (first) onSelect(first.key);
							}
						}}
						placeholder={t("search")}
						aria-label={t("search")}
						className="h-8 w-full rounded-[8px] border border-transparent bg-hover pr-7 pl-8 text-[12.5px] text-foreground outline-none transition-colors placeholder:text-meta focus:border-brand/60 dark:bg-white/[0.06] dark:placeholder:text-panel-dim [&::-webkit-search-cancel-button]:hidden"
					/>
					{query && (
						<button
							type="button"
							aria-label={t("clearSearch")}
							onClick={() => {
								setQuery("");
							}}
							className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[5px] text-meta hover:text-foreground"
						>
							<X className="size-3" />
						</button>
					)}
				</div>
			</div>

			<nav
				aria-label={scope === "workspace" ? t("workspaceSettings") : t("yourSettings")}
				className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				{groups.length === 0 && (
					<p className="px-2.5 py-2 text-[12.5px] text-meta dark:text-panel-dim">
						{t("noMatch")}
					</p>
				)}
				{groups.map((group) => (
					<div key={group.groupKey ?? "main"} className="mb-4 last:mb-0">
						{group.groupKey && (
							<p className="mb-1 px-2.5 text-[12px] font-medium text-meta dark:text-panel-dim">
								{tTabs(`groups.${group.groupKey}`)}
							</p>
						)}
						<ul className="flex flex-col gap-px">
							{group.tabs.map(({ key, labelKey, icon: Icon }) => {
								const active = key === activeKey;
								const count = counts?.[key];
								return (
									<li key={key}>
										<button
											type="button"
											aria-current={active ? "page" : undefined}
											onClick={() => {
												onSelect(key);
											}}
											className={cn(
												"flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
												active
													? "bg-hover font-medium text-foreground dark:bg-white/[0.08]"
													: "text-body hover:bg-hover/70 hover:text-foreground dark:text-panel-body dark:hover:bg-white/[0.04]",
											)}
										>
											<Icon
												aria-hidden
												strokeWidth={1.75}
												className={cn(
													"size-[15px] shrink-0",
													active
														? "text-foreground"
														: "text-meta dark:text-panel-dim",
												)}
											/>
											<span className="min-w-0 flex-1 truncate">{tTabs(`labels.${labelKey}`)}</span>
											{count !== undefined && count !== null && (
												<span className="font-mono text-[10.5px] text-meta dark:text-panel-dim">
													{count}
												</span>
											)}
										</button>
									</li>
								);
							})}
						</ul>
					</div>
				))}
			</nav>

		</aside>
	);
}
