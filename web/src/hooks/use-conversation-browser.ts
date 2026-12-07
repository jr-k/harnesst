import { useEffect, useState } from "react";

import {
	type ConversationBrowserState,
	shellBrowser,
} from "@/lib/desktop-browser";

/** The desktop app's browser for this conversation, while it is open. */
export function useConversationBrowser(
	threadId: string,
): ConversationBrowserState | null {
	const [state, setState] = useState<ConversationBrowserState | null>(null);
	useEffect(() => {
		const browser = shellBrowser();
		if (!browser) return;
		let active = true;
		void browser.state(threadId).then((initial) => {
			if (active) setState(initial);
		});
		const unsubscribe = browser.onState((next) => {
			if (next.threadId === threadId) setState(next.closed ? null : next);
		});
		return () => {
			active = false;
			unsubscribe();
		};
	}, [threadId]);
	// A state left from the previous thread, until this one's arrives.
	return state?.threadId === threadId ? state : null;
}
