/**
 * System notifications in the desktop app. Browsers get them through Web Push
 * (`public/sw.js`); Electron has no push service, so the backend also sends
 * them on the workspace event stream and the page shows them itself.
 */

interface SystemNotification {
	title: string;
	body?: string;
	tag?: string;
	icon?: string;
	requireInteraction?: boolean;
	data: { url: string; threadId?: string };
}

function isSystemNotification(value: unknown): value is SystemNotification {
	if (value === null || typeof value !== "object") return false;
	const notification = value as Record<string, unknown>;
	const data = notification.data as Record<string, unknown> | undefined;
	return (
		typeof notification.title === "string" &&
		typeof data === "object" &&
		data !== null &&
		typeof data.url === "string"
	);
}

/** Event ids already shown: a reconnecting stream replays what it missed. */
const shown = new Set<string>();

export function showSystemNotification(
	event: MessageEvent,
	open: (url: string) => void,
): void {
	if (typeof Notification === "undefined") return;
	if (event.lastEventId) {
		if (shown.has(event.lastEventId)) return;
		shown.add(event.lastEventId);
	}
	let payload: unknown;
	try {
		payload = JSON.parse(String(event.data));
	} catch {
		return;
	}
	if (!isSystemNotification(payload)) return;

	// Same rule as the service worker: the open conversation already shows it.
	const threadId = payload.data.threadId;
	if (
		threadId &&
		document.hasFocus() &&
		document.visibilityState === "visible" &&
		decodeURIComponent(window.location.pathname).endsWith(`/chat/${threadId}`)
	) {
		return;
	}

	const notification = new Notification(payload.title, {
		body: payload.body,
		tag: payload.tag,
		icon: payload.icon,
		requireInteraction: Boolean(payload.requireInteraction),
	});
	const url = payload.data.url;
	notification.onclick = () => {
		notification.close();
		window.focus();
		open(url);
	};
}
