"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { UsedByList, agentUsedByItem } from "@/components/editor/used-by-list";
import { ManageAgentsButton } from "@/components/editor/manage-agents-dialog";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import type { BoundAgent } from "@/types/agents";
import type { MCPServer } from "@/types/mcp-servers";

/** The agents the server is bound to, among those the viewer can see. */
export function MCPServerUsedBy({ server }: { server: MCPServer }) {
	const t = useTranslations("mcpServers.usedBy");
	const serverId = server.id;
	const [loaded, setLoaded] = useState<{
		serverId: string;
		agents: BoundAgent[];
	} | null>(null);
	const agents = loaded?.serverId === serverId ? loaded.agents : null;

	const load = useCallback(
		(isCurrent: () => boolean = () => true) =>
			mcpServersApi
				.listMcpServerAgents(serverId)
				.then((next) => {
					if (isCurrent()) setLoaded({ serverId, agents: next });
				})
				.catch((err: unknown) => {
					console.error("Error fetching the server's agents:", err);
					if (isCurrent()) {
						setLoaded((prev) =>
							prev?.serverId === serverId ? prev : { serverId, agents: [] },
						);
					}
				}),
		[serverId],
	);

	useEffect(() => {
		let current = true;
		void load(() => current);
		return () => {
			current = false;
		};
	}, [load]);

	return (
		<UsedByList
			className="mt-[30px]"
			loading={agents === null}
			items={(agents ?? []).map(agentUsedByItem)}
			emptyText={t("empty")}
			action={
				agents !== null && (
					<ManageAgentsButton
						kind="mcpServer"
						resource={{
							id: server.id,
							name: server.name,
							ownerId: server.ownerId,
							visibility: server.visibility ?? "workspace",
							teamIds: server.teamIds,
						}}
						boundAgentIds={agents.map((agent) => agent.id)}
						onChanged={() => {
							void load();
						}}
					/>
				)
			}
		/>
	);
}
