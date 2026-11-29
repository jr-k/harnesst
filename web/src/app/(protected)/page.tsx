import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { isApiError } from "@/lib/api/errors";
import * as agentsApi from "@/lib/api/resources/agents";
import type { Agent } from "@/types/agents";

export default async function HomePage() {
	const cookieStore = await cookies();
	let agents: Agent[];
	try {
		agents = await agentsApi.listAgents({
			cookie: cookieStore.toString(),
		});
	} catch (error) {
		// Without an active workspace the protected layout renders the
		// workspace picker in place of this page.
		if (isApiError(error) && error.status === 400) return null;
		throw error;
	}
	const defaultAgent = agents.find((agent) => agent.isDefault);

	redirect(defaultAgent ? `/agents/${defaultAgent.id}/chat` : "/agents");
}
