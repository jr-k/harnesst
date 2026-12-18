import { useEffect, useMemo } from "react";
import { useAgentConnectionStatus } from "@/hooks/use-agent-connection-status";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import type { ThreadResourceSettings } from "@/types/threads";

export function useAgentReadiness(
	agentId: string | undefined,
	resources?: ThreadResourceSettings,
	codebaseId?: string | null,
) {
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const fetchMcpServers = useMcpServersStore((state) => state.fetchMcpServers);
	const { ready, acceptsFiles, disconnectedServers, status, detail, refetch } =
		useAgentConnectionStatus(agentId, resources, codebaseId);

	useEffect(() => {
		fetchMcpServers().catch(console.error);
	}, [fetchMcpServers]);

	const disconnectedMcpServers = useMemo(() => {
		if (!disconnectedServers || disconnectedServers.length === 0) return [];
		const set = new Set(disconnectedServers);
		return mcpServers.filter((s) => set.has(s.id));
	}, [mcpServers, disconnectedServers]);

	return {
		ready,
		acceptsFiles,
		status,
		detail,
		disconnectedMcpServers,
		refetch,
	};
}
