import { useCallback, useEffect, useRef, useState } from "react";
import { getTranslator } from "@/i18n/translator";
import * as agentsApi from "@/lib/api/resources/agents";
import type { AgentReadyStatus as ReadyStatus } from "@/lib/api/resources/agents";
import type { ThreadResourceSettings } from "@/types/threads";

type AgentReadyStatus = ReadyStatus | null;

interface AgentReadyState {
	ready: boolean | null;
	acceptsFiles: boolean | null;
	disconnectedServers: string[];
	status: AgentReadyStatus;
	/** Human-readable reason for a resource warning, when available. */
	detail: string | null;
	refetch: () => Promise<void>;
}

export function useAgentConnectionStatus(
	agentId: string | undefined,
	resources?: ThreadResourceSettings,
	codebaseId?: string | null,
): AgentReadyState {
	const [ready, setReady] = useState<boolean | null>(null);
	const [acceptsFiles, setAcceptsFiles] = useState(false);
	const [disconnectedServers, setDisconnectedServers] = useState<string[]>([]);
	const [status, setStatus] = useState<AgentReadyStatus>(null);
	const [detail, setDetail] = useState<string | null>(null);
	const [resolvedAgentId, setResolvedAgentId] = useState<string | null>(null);
	const requestIdRef = useRef(0);

	const refetch = useCallback(async () => {
		const requestedAgentId = agentId;
		const requestId = ++requestIdRef.current;
		if (!requestedAgentId) return;
		await agentsApi
			.getAgentReadiness(requestedAgentId, resources, codebaseId)
			.then((readiness) => {
				if (requestId !== requestIdRef.current) return;
				setReady(readiness.ready);
				setAcceptsFiles(readiness.acceptsFiles);
				setDisconnectedServers(readiness.disconnectedServers);
				setStatus(readiness.status);
				setDetail(readiness.detail ?? null);
				setResolvedAgentId(requestedAgentId);
			})
			.catch(() => {
				if (requestId !== requestIdRef.current) return;
				setReady(false);
				setAcceptsFiles(false);
				setDisconnectedServers([]);
				setStatus("disconnected");
				setDetail(getTranslator("hooks")("agentConnectionStatus.checkFailed"));
				setResolvedAgentId(requestedAgentId);
			});
	}, [agentId, resources, codebaseId]);

	useEffect(() => {
		void refetch();
		return () => {
			requestIdRef.current += 1;
		};
	}, [refetch]);

	// A resource toggle keeps the previous answer on screen until the new one
	// lands; only switching agents drops it.
	const belongsToCurrentAgent =
		agentId !== undefined && resolvedAgentId === agentId;
	return {
		ready: belongsToCurrentAgent ? ready : null,
		acceptsFiles: belongsToCurrentAgent ? acceptsFiles : null,
		disconnectedServers: belongsToCurrentAgent ? disconnectedServers : [],
		status: belongsToCurrentAgent ? status : null,
		detail: belongsToCurrentAgent ? detail : null,
		refetch,
	};
}
