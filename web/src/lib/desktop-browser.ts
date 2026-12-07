/**
 * The browser an agent drives next to a conversation, which only the desktop
 * app has (`desktop/src/browser.ts`). Its preload exposes it on
 * `window.harnesstShell.browser`; older versions of the app do not.
 */

export type BrowserControl = "agent" | "user";

export interface ConversationBrowserState {
	threadId: string;
	url: string;
	title: string;
	loading: boolean;
	canGoBack: boolean;
	canGoForward: boolean;
	control: BrowserControl;
	/** What the agent asked the user to do, while it waits for the browser back. */
	handOver: string | null;
	/** The agent is acting right now. */
	busy: boolean;
	closed?: boolean;
}

export interface BrowserRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export type BrowserCommand =
	| "back"
	| "forward"
	| "reload"
	| "navigate"
	| "take_over"
	| "give_back"
	| "close";

interface ShellBrowser {
	/** Draw the conversation's browser over `rect` of the page, or hide it. */
	attach: (
		threadId: string,
		rect: BrowserRect | null,
	) => Promise<ConversationBrowserState | null>;
	state: (threadId: string) => Promise<ConversationBrowserState | null>;
	/** An image of the page, shown in its place while something covers it. */
	capture: (threadId: string) => Promise<string | null>;
	command: (
		threadId: string,
		command: BrowserCommand,
		arg?: string,
	) => Promise<ConversationBrowserState | { error: string } | null>;
	onState: (
		listener: (state: ConversationBrowserState) => void,
	) => () => void;
}

export function shellBrowser(): ShellBrowser | null {
	if (typeof window === "undefined") return null;
	const shell = (window as { harnesstShell?: { browser?: ShellBrowser } })
		.harnesstShell;
	return shell?.browser ?? null;
}
