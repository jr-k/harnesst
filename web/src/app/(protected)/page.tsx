import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { isApiError } from "@/lib/api/errors";
import * as agentsApi from "@/lib/api/resources/agents";
import * as authApi from "@/lib/api/resources/auth";
import { pickNewConversationAgent } from "@/lib/new-conversation-agent";
import type { Agent } from "@/types/agents";

export default async function HomePage() {
	const cookie = (await cookies()).toString();
	let agents: Agent[];
	try {
		agents = await agentsApi.listAgents({ cookie });
	} catch (error) {
		// Without an active workspace the protected layout renders the
		// workspace picker in place of this page.
		if (isApiError(error) && error.status === 400) return null;
		throw error;
	}
	const preference = await authApi
		.getCurrentUser({ cookie })
		.then((user) => user.newConversationAgent)
		.catch(() => undefined);
	const agent = await pickNewConversationAgent(agents, preference, { cookie });

	redirect(agent ? `/agents/${agent.id}/chat` : "/agents");
}
