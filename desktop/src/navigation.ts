import { type Session, shell, type WebContents } from "electron";

const ALLOWED_PERMISSIONS = new Set([
	"clipboard-read",
	"clipboard-sanitized-write",
	"fullscreen",
	"media",
	"notifications",
]);

function sameOrigin(url: string, origin: string): boolean {
	try {
		return new URL(url).origin === origin;
	} catch {
		return false;
	}
}

function openOutside(url: string): void {
	if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

/**
 * Popups (MCP OAuth sign-ins open one and watch it) and same-origin pages
 * stay in the app, in the opener's session. Any other link opens in the
 * default browser. Applied to every window the app window opens, too.
 */
export function applyNavigationPolicy(contents: WebContents, origin: () => string | null): void {
	contents.setWindowOpenHandler(({ url, disposition }) => {
		const appOrigin = origin();
		if (
			url === "about:blank" ||
			disposition === "new-window" ||
			(appOrigin !== null && sameOrigin(url, appOrigin))
		) {
			return {
				action: "allow",
				overrideBrowserWindowOptions: {
					width: 640,
					height: 780,
					autoHideMenuBar: true,
					webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
				},
			};
		}
		openOutside(url);
		return { action: "deny" };
	});
	contents.on("did-create-window", (child) => {
		applyNavigationPolicy(child.webContents, origin);
	});
	// Full-page navigations to other sites stay allowed: a server's single
	// sign-on redirects through its identity provider and back.
	contents.on("will-navigate", (event, url) => {
		if (!/^https?:/i.test(url)) {
			event.preventDefault();
			openOutside(url);
		}
	});
}

export function restrictPermissions(session: Session, origin: () => string | null): void {
	session.setPermissionRequestHandler((contents, permission, callback) => {
		const appOrigin = origin();
		callback(
			appOrigin !== null &&
				sameOrigin(contents.getURL(), appOrigin) &&
				ALLOWED_PERMISSIONS.has(permission),
		);
	});
}
