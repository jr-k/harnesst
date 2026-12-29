/**
 * Thread tag resource — `/thread-tags`, the caller's own conversation tags,
 * and the tag set on one of their conversations.
 */
import { api } from "@/lib/api/client";
import type { Thread, ThreadTag } from "@/types/threads";

export type ThreadTagWrite = Pick<ThreadTag, "name" | "color">;

export async function listThreadTags(): Promise<ThreadTag[]> {
	const response = await api.get<ThreadTag[]>("/thread-tags");
	return response.data;
}

export async function createThreadTag(payload: ThreadTagWrite): Promise<ThreadTag> {
	const response = await api.post<ThreadTag>("/thread-tags", payload);
	return response.data;
}

export async function updateThreadTagDefinition(
	tagId: string,
	payload: Partial<ThreadTagWrite>,
): Promise<ThreadTag> {
	const response = await api.patch<ThreadTag>(`/thread-tags/${tagId}`, payload);
	return response.data;
}

export async function deleteThreadTag(tagId: string): Promise<void> {
	await api.delete(`/thread-tags/${tagId}`);
}

/** Tags a conversation, or clears its tag with null. */
export async function updateThreadTag(
	threadId: string,
	tagId: string | null,
): Promise<Thread> {
	const response = await api.put<Thread>(`/threads/${threadId}/tag`, { tagId });
	return response.data;
}
