"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Copy, MoreVertical, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { Agent, AgentPermission } from "@/types/agents";
import { agentColorBackground } from "@/lib/colors";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";
import ArchivedAgentDialog from "@/app/(protected)/agents/components/archived-agent-dialog";
import { useDuplicateAgent } from "@/app/(protected)/agents/lib/use-duplicate-agent";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { AgentGlyph } from "@/components/ui/botmoji";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SelectableLeading } from "@/components/ui/selectable-leading";
import { LONG_PRESS_TARGET_CLASS, useLongPress } from "@/hooks/use-long-press";
import { VisibilityBadge } from "@/components/ui/visibility-badge";
import { UsageBadge } from "@/components/usage/usage-badge";
import { mcpServerImageUrl } from "@/lib/api/resources/mcp-servers";

interface AgentCardProps {
	agent: Agent;
	// In the Archived view the card opens a restore/delete dialog instead of
	// navigating to the agent page, and only manage-capable users can open it.
	archived?: boolean;
	onRemoved?: (agentId: string) => void;
	selected?: boolean;
	selectionMode?: boolean;
	onToggleSelection?: (shiftKey: boolean) => void;
}

const ROLE_BADGE_CONFIG: Record<
	AgentPermission,
	{ bg: string; text: string }
> = {
	owner: {
		bg: "bg-hover dark:bg-emerald-950",
		text: "text-success dark:text-emerald-300",
	},
	admin: {
		bg: "bg-hover dark:bg-emerald-950",
		text: "text-success dark:text-emerald-300",
	},
	editor: {
		bg: "bg-[#f5edda] dark:bg-amber-950",
		text: "text-[#9a7b3c] dark:text-amber-300",
	},
	member: {
		bg: "bg-hover dark:bg-stone-800",
		text: "text-label dark:text-stone-400",
	},
};

const NO_ACCESS_BADGE = {
	bg: "bg-[#F3E4E6] dark:bg-rose-950",
	text: "text-[#A35462] dark:text-rose-300",
};

const MCP_SERVER_PREVIEW_LIMIT = 8;

export default function AgentCard({
	agent,
	archived = false,
	onRemoved,
	selected = false,
	selectionMode = false,
	onToggleSelection,
}: AgentCardProps) {
	const t = useTranslations("agents.card");
	const tRoles = useTranslations("agents.roles");
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	// Only the agent owner/admin (or workspace admin, which resolves to "admin")
	// may manage an archived agent.
	const canManage =
		agent.currentUserPermission === "owner" ||
		agent.currentUserPermission === "admin";
	const hasAccess = archived ? canManage : !!agent.currentUserPermission;
	const canCreateAgents = useUserStore(
		(state) => !!state.user && state.user.role !== "member",
	);
	const canDuplicate = !archived && canManage && canCreateAgents;
	const duplicateAgent = useDuplicateAgent();

	const resolvedServers = useMemo(() => {
		if (!agent.mcpServers) return [];
		return agent.mcpServers.map((s) => {
			const full = mcpServers.find((m) => m.id === s.mcpServerId);
			return {
				id: s.mcpServerId,
				name: full?.name ?? s.mcpServerId,
				iconUrl: full?.iconUrl,
				imageRevision: full?.imageRevision,
			};
		});
	}, [agent.mcpServers, mcpServers]);

	// Clicking a live card goes straight to the agent's detail page (read-only
	// for members; editing is gated there). Archived cards open the
	// restore/delete dialog instead. No access → explain via a dialog rather
	// than silently doing nothing.
	const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
		if (selectionMode && canManage && onToggleSelection) {
			onToggleSelection(event.shiftKey);
			return;
		}
		if (!hasAccess) {
			setForbiddenOpen(true);
			return;
		}
		if (archived) {
			setOpen(true);
			return;
		}
		router.push(`/agents/${agent.id}`);
	};

	const longPress = useLongPress();
	const longPressSelectable = canManage && !!onToggleSelection;
	const pressProps = longPress.bind(
		longPressSelectable
			? () => {
					if (!selected) onToggleSelection(false);
				}
			: undefined,
	);

	const ownerName = agent.owner?.name || agent.owner?.email;

	return (
		<>
			<div
				className={`group flex h-full cursor-pointer flex-col rounded-xl border bg-white p-4 pb-0 transition-[border-color,box-shadow] duration-[130ms] ease-out hover:shadow-[0_3px_10px_rgba(0,0,0,0.06)] dark:bg-card ${
					selected
						? "border-brand/45 shadow-[inset_0_0_0_1px_rgba(227,143,87,0.12)] dark:border-brand/60"
						: "border-hairline hover:border-border-hover dark:border-white/10 dark:hover:border-white/20"
				} ${longPressSelectable ? LONG_PRESS_TARGET_CLASS : ""}`}
				{...pressProps}
				onClickCapture={longPress.onClickCapture}
				onClick={handleClick}
			>
				{/* Head: narrow cards wrap both badges beneath the identity. */}
				<div className="mb-2.5 flex min-w-0 flex-wrap items-center gap-x-[11px] gap-y-2">
					<SelectableLeading
						selected={selected}
						selectionMode={selectionMode}
						disabled={!canManage || !onToggleSelection}
						label={t("select", { name: agent.name })}
						onToggle={(shiftKey) => {
							onToggleSelection?.(shiftKey);
						}}
						className="size-8"
					>
						<AgentAvatar
							agentId={agent.id}
							name={agent.name}
							imageRevision={agent.imageRevision}
							color={agent.color}
							emoji={agent.emoji}
							size="sm"
						/>
					</SelectableLeading>
					<div className="min-w-[90px] flex-1">
						<div className="flex min-w-0 items-center gap-1.5 font-[family-name:var(--font-jakarta-sans)] text-[14.5px] font-bold tracking-[-0.01em] text-ink dark:text-foreground">
							<span className="truncate">{agent.name}</span>
							{agent.isDefault && (
								<Star
									aria-label={t("defaultAgent")}
									className="size-3.5 shrink-0 fill-amber-400 text-amber-500 dark:fill-amber-300 dark:text-amber-300"
								/>
							)}
						</div>
						{ownerName && (
							<div className="mt-px truncate text-[11px] text-meta dark:text-muted-foreground">
								{t("byOwner", { name: ownerName })}
							</div>
						)}
					</div>
					<div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
						<VisibilityBadge
							visibility={agent.visibility}
							teamIds={agent.teamIds}
						/>
						{(() => {
							const badge = agent.currentUserPermission
								? ROLE_BADGE_CONFIG[agent.currentUserPermission]
								: NO_ACCESS_BADGE;
							const badgeLabel = agent.currentUserPermission
								? tRoles(agent.currentUserPermission)
								: t("noAccess");
							return (
								<span
									className={`shrink-0 rounded-[4px] px-[9px] py-[3px] text-[10.5px] font-semibold ${badge.bg} ${badge.text}`}
								>
									{badgeLabel}
								</span>
							);
						})()}
						{!archived && (
							<UsageBadge
								dimension="agent"
								id={agent.id}
								title={agent.name}
								variant="pill"
								hideWhenEmpty
							/>
						)}
						{canDuplicate && (
							<div
								onClick={(event) => {
									event.stopPropagation();
								}}
							>
								<DropdownMenu
									trigger={
										<button
											type="button"
											className="flex size-7 cursor-pointer items-center justify-center rounded-[7px] text-meta opacity-100 transition-all hover:bg-hover hover:text-ink md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:bg-hover data-[state=open]:opacity-100 dark:hover:bg-white/10 dark:hover:text-panel-button"
										>
											<MoreVertical className="size-[15px]" />
											<span className="sr-only">{t("options")}</span>
										</button>
									}
									items={[
										{
											label: t("duplicate"),
											icon: <Copy />,
											onClick: () => {
												void duplicateAgent(agent.id);
											},
										},
									]}
								/>
							</div>
						)}
					</div>
				</div>

				{/* Description — 2-line clamp, reserves height so rows align */}
				<p className="mb-3 min-h-[38px] flex-1 font-[family-name:var(--font-dm-sans)] text-[12.5px] leading-[1.5] text-subtle dark:text-muted-foreground line-clamp-2">
					{agent.description || t("noDescription")}
				</p>

				{/* Meta — MCP server icons (left) · subagents (right) */}
				{(resolvedServers.length > 0 || agent.subagents?.length > 0) && (
					<div className="flex items-center justify-between border-t border-hairline dark:border-white/5 py-2.5">
						<div className="flex items-center">
							{resolvedServers
								.slice(0, MCP_SERVER_PREVIEW_LIMIT)
								.map((server) => (
								<span
									key={server.id}
									title={server.name}
									className="-ml-1.5 flex size-5 items-center justify-center overflow-hidden rounded-full border border-hairline bg-surface first:ml-0 dark:border-white/10 dark:bg-white/5"
								>
									{/* eslint-disable-next-line @next/next/no-img-element */}
									<img
										src={
											(server.imageRevision
												? mcpServerImageUrl(server.id, server.imageRevision)
												: server.iconUrl) ??
											"https://cdn.harnesst.run/assets/icons/mcp.png"
										}
										alt={server.name}
										width={20}
										height={20}
										className="size-full object-cover"
									/>
								</span>
							))}
							{resolvedServers.length > MCP_SERVER_PREVIEW_LIMIT && (
								<span
									title={resolvedServers
										.slice(MCP_SERVER_PREVIEW_LIMIT)
										.map((server) => server.name)
										.join(", ")}
									className="-ml-1.5 flex size-5 items-center justify-center rounded-full border border-hairline bg-surface text-[9px] font-semibold text-label first:ml-0 dark:border-white/10 dark:bg-white/5 dark:text-muted-foreground"
								>
									+{resolvedServers.length - MCP_SERVER_PREVIEW_LIMIT}
								</span>
							)}
						</div>
						{agent.subagents?.length > 0 && (
							<div className="flex items-center">
								{agent.subagents.slice(0, 4).map((sub) => (
									<span
										key={sub.id}
										title={sub.name}
										style={
											sub.color
												? {
														background: agentColorBackground(sub.color),
														border: `1px solid ${sub.color}18`,
													}
												: undefined
										}
										className="-ml-1.5 flex size-5 items-center justify-center rounded-full border border-hairline bg-surface text-[13px] leading-none first:ml-0 dark:border-white/10 dark:bg-white/5"
									>
										<AgentGlyph
											emoji={sub.emoji}
											color={sub.color}
											seed={sub.id}
											className="size-4"
										/>
									</span>
								))}
								{agent.subagents.length > 4 && (
									<span
										title={agent.subagents
											.slice(4)
											.map((s) => s.name)
											.join(", ")}
										className="-ml-1.5 flex size-5 items-center justify-center rounded-full border border-hairline bg-surface text-[9px] font-semibold text-label first:ml-0 dark:border-white/10 dark:bg-white/5 dark:text-muted-foreground"
									>
										+{agent.subagents.length - 4}
									</span>
								)}
							</div>
						)}
					</div>
				)}
			</div>

			{open && archived && (
				<ArchivedAgentDialog
					agent={agent}
					onClose={() => {
						setOpen(false);
					}}
					onRemoved={(id) => onRemoved?.(id)}
				/>
			)}

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title={t("noAccess")}
				message={t("noAccessMessage")}
			/>
		</>
	);
}
