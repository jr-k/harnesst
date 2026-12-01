/**
 * An open conversation tab. Everything but the ids is a display snapshot,
 * refreshed whenever the thread itself is read.
 */
export interface ThreadTab {
	threadId: string;
	agentId: string;
	title: string | null;
	agentName: string | null;
	agentEmoji: string | null;
	agentColor: string | null;
	agentImageRevision: string | null;
}
