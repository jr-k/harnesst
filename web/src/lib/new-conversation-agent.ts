import * as threadsApi from "@/lib/api/resources/threads";
import type { Agent } from "@/types/agents";
import type { NewConversationAgent } from "@/types/auth";

/**
 * The agent a new conversation opens with: the workspace default agent, or
 * with "last_used" the agent of the user's latest conversation started in the
 * app, falling back to the default one. `cookie` forwards the session from a
 * server component.
 */
export async function pickNewConversationAgent(
	agents: Agent[],
	preference: NewConversationAgent | undefined,
	options: { cookie?: string } = {},
): Promise<Agent | undefined> {
	if (preference === "last_used") {
		const lastAgentId = await threadsApi
			.listThreads({ limit: 1, offset: 0, source: "web" }, options)
			.then((page) => page.items.at(0)?.agentId)
			.catch(() => undefined);
		const lastAgent = agents.find((agent) => agent.id === lastAgentId);
		if (lastAgent) return lastAgent;
	}
	return agents.find((agent) => agent.isDefault);
}
