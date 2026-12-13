import { getTranslator } from "@/i18n/translator";
import type { Thread } from "@/types/threads";
import type { ThreadTab } from "@/types/thread-tabs";

const TITLE_MAX_LENGTH = 200;

export const THREAD_ROUTE = /^\/agents\/([^/]+)\/chat\/([^/]+)\/?$/;

export function threadTabHref(tab: Pick<ThreadTab, "agentId" | "threadId">): string {
	return `/agents/${tab.agentId}/chat/${tab.threadId}`;
}

export function threadTabFromThread(thread: Thread): ThreadTab {
	return {
		threadId: thread.id,
		agentId: thread.agentId,
		title: thread.firstMessageContent?.trim().slice(0, TITLE_MAX_LENGTH) || null,
		agentName: thread.agentName ?? null,
		agentEmoji: thread.agentEmoji ?? null,
		agentColor: thread.agentColor ?? null,
		agentImageRevision: thread.agentImageRevision ?? null,
	};
}

export function threadTabTitle(tab: ThreadTab): string {
	return tab.title ?? getTranslator("lib.threadTabs")("untitled");
}
