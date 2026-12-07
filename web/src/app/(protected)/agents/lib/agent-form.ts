import { Agent, ToolDiscoveryMode, ToolStatus } from "@/types/agents";
import {
	botmojiCode,
	botmojiColor,
	randomBotmoji,
	seededBotmojiShape,
} from "@/lib/botmoji";
import type { ResourceVisibility } from "@/types/visibility";

export interface AgentMCPServerForm {
	mcpServerId: string;
	enabledByDefault?: boolean;
	/** Complete per-tool map, or null = never synced (server not connected). */
	tools: Record<string, ToolStatus> | null;
}

export interface AgentSandboxForm {
	sandboxId: string;
	enabledByDefault?: boolean;
	tools: Record<string, ToolStatus> | null;
}

/** The draft the agent editor works on — the client side of `AgentConfig`. */
export interface AgentFormState {
	name: string;
	description: string;
	group: string;
	visibility: ResourceVisibility;
	teamIds: string[];
	instructions: string;
	emoji: string;
	color: string;
	webSearchEnabled: boolean;
	codeModeEnabled: boolean;
	browserEnabled: boolean;
	toolDiscoveryMode: ToolDiscoveryMode;
	defaultModelId: string | null;
	defaultReasoningEffort: string | null;
	mcpServers: AgentMCPServerForm[];
	/** At most one — list-shaped to match the API. */
	sandboxes: AgentSandboxForm[];
	subagentIds: string[];
	disabledSubagentIdsByDefault: string[];
	skillIds: string[];
	disabledSkillIdsByDefault: string[];
}

/** Blank draft for the create page (`/agents/new`). */
export function defaultAgentForm(): AgentFormState {
	const botmoji = randomBotmoji();
	return {
		name: "",
		description: "",
		group: "",
		visibility: "personal",
		teamIds: [],
		instructions: "",
		emoji: botmoji.emoji,
		color: botmoji.color,
		webSearchEnabled: false,
		codeModeEnabled: false,
		browserEnabled: false,
		toolDiscoveryMode: "lazy",
		defaultModelId: null,
		defaultReasoningEffort: null,
		mcpServers: [],
		sandboxes: [],
		subagentIds: [],
		disabledSubagentIdsByDefault: [],
		skillIds: [],
		disabledSkillIdsByDefault: [],
	};
}

export function fromAgent(agent: Agent): AgentFormState {
	return {
		name: agent.name || "",
		description: agent.description || "",
		group: agent.group || "",
		visibility: agent.visibility,
		teamIds: agent.teamIds,
		instructions: agent.instructions || "",
		emoji: agent.emoji || botmojiCode(seededBotmojiShape(agent.id)),
		color: agent.color || botmojiColor(null, agent.id),
		webSearchEnabled: agent.webSearchEnabled ?? false,
		codeModeEnabled: agent.codeModeEnabled ?? false,
		browserEnabled: agent.browserEnabled ?? false,
		toolDiscoveryMode: agent.toolDiscoveryMode ?? "lazy",
		defaultModelId: agent.defaultModelId ?? null,
		defaultReasoningEffort: agent.defaultReasoningEffort ?? null,
		mcpServers: (agent.mcpServers || []).map((server) => ({
			mcpServerId: server.mcpServerId,
			enabledByDefault: server.enabledByDefault ?? true,
			tools: server.tools ? { ...server.tools } : null,
		})),
		sandboxes: (agent.sandboxes || []).map((sandbox) => ({
			sandboxId: sandbox.sandboxId,
			enabledByDefault: sandbox.enabledByDefault ?? true,
			tools: sandbox.tools ? { ...sandbox.tools } : null,
		})),
		subagentIds: (agent.subagents || []).map((sub) => sub.id),
		disabledSubagentIdsByDefault: (agent.subagents || [])
			.filter((sub) => sub.enabledByDefault === false)
			.map((sub) => sub.id),
		skillIds: (agent.skills || []).map((skill) => skill.id),
		disabledSkillIdsByDefault: (agent.skills || [])
			.filter((skill) => skill.enabledByDefault === false)
			.map((skill) => skill.id),
	};
}

/**
 * Canonical serializer used both as the PUT /agents/{id}/config body and for
 * dirty-checking — servers, tool keys and subagent ids are sorted so the
 * JSON comparison never trips on ordering.
 */
export function toPayload(form: AgentFormState) {
	const sortTools = (tools: Record<string, ToolStatus> | null) =>
		tools
			? Object.fromEntries(
					Object.entries(tools).sort(([a], [b]) => a.localeCompare(b)),
				)
			: null;
	return {
		name: form.name.trim(),
		instructions: form.instructions.trim(),
		description: form.description.trim() || null,
		group:
			form.group
				.split("/")
				.map((part) => part.trim())
				.filter(Boolean)
				.join("/") || null,
		visibility: form.visibility,
		teamIds: [...form.teamIds].sort(),
		emoji: form.emoji || null,
		color: form.color || null,
		webSearchEnabled: form.webSearchEnabled,
		codeModeEnabled: form.codeModeEnabled,
		browserEnabled: form.browserEnabled,
		toolDiscoveryMode: form.toolDiscoveryMode,
		defaultModelId: form.defaultModelId,
		defaultReasoningEffort: form.defaultReasoningEffort,
		mcpServers: [...form.mcpServers]
			.sort((a, b) => a.mcpServerId.localeCompare(b.mcpServerId))
			.map((server) => ({
				mcpServerId: server.mcpServerId,
				enabledByDefault: server.enabledByDefault ?? true,
				tools: sortTools(server.tools),
			})),
		sandboxes: [...form.sandboxes]
			.sort((a, b) => a.sandboxId.localeCompare(b.sandboxId))
			.map((sandbox) => ({
				sandboxId: sandbox.sandboxId,
				enabledByDefault: sandbox.enabledByDefault ?? true,
				tools: sortTools(sandbox.tools),
			})),
		subagentIds: [...form.subagentIds].sort(),
		disabledSubagentIdsByDefault: form.disabledSubagentIdsByDefault
			.filter((id) => form.subagentIds.includes(id))
			.sort(),
		skillIds: [...form.skillIds].sort(),
		disabledSkillIdsByDefault: form.disabledSkillIdsByDefault
			.filter((id) => form.skillIds.includes(id))
			.sort(),
	};
}

export function isFormDirty(
	form: AgentFormState,
	initial: AgentFormState,
): boolean {
	return JSON.stringify(toPayload(form)) !== JSON.stringify(toPayload(initial));
}
