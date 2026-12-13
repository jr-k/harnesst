import { session as electronSession, type Session } from "electron";
import type { Mode } from "./config";
import { t } from "./i18n";

const BOOTSTRAP_TOKEN_HEADER = "X-Desktop-Bootstrap-Token";

/** The persistent session of the app window in `mode`: its sign-in and the interface's own cookies. */
export function appSession(mode: Mode): Session {
	return electronSession.fromPartition(`persist:${mode}`);
}

interface ParsedCookie {
	name: string;
	value: string;
	maxAge?: number;
	expires?: number;
}

function parseSetCookie(header: string): ParsedCookie | null {
	const [pair, ...attributes] = header.split(";");
	const separator = pair.indexOf("=");
	if (separator <= 0) return null;
	const cookie: ParsedCookie = {
		name: pair.slice(0, separator).trim(),
		value: pair.slice(separator + 1).trim().replace(/^"(.*)"$/, "$1"),
	};
	for (const attribute of attributes) {
		const [key, ...rest] = attribute.split("=");
		const value = rest.join("=").trim();
		switch (key.trim().toLowerCase()) {
			case "max-age":
				cookie.maxAge = Number(value);
				break;
			case "expires":
				cookie.expires = Date.parse(value);
				break;
		}
	}
	return cookie;
}

export interface LocalSession {
	/** No usable model yet: open the model onboarding rather than the home page. */
	needsModelSetup: boolean;
}

/**
 * Exchange the launch's bootstrap token for the local owner's session and
 * store its cookies for the interface origin. Cookies are scoped to the host,
 * not the port, so the backend's cookies are the interface's cookies.
 */
export async function openLocalSession(
	backendOrigin: string,
	webOrigin: string,
	bootstrapToken: string,
	session: Session,
): Promise<LocalSession> {
	const response = await fetch(`${backendOrigin}/desktop/session`, {
		method: "POST",
		headers: { [BOOTSTRAP_TOKEN_HEADER]: bootstrapToken },
	});
	if (!response.ok) {
		throw new Error(t("start.sessionHttp", { status: response.status }));
	}
	for (const header of response.headers.getSetCookie()) {
		const cookie = parseSetCookie(header);
		if (!cookie) continue;
		const expirationDate =
			cookie.maxAge !== undefined
				? Date.now() / 1000 + cookie.maxAge
				: cookie.expires !== undefined && !Number.isNaN(cookie.expires)
					? cookie.expires / 1000
					: undefined;
		if (expirationDate !== undefined && expirationDate <= Date.now() / 1000) {
			await session.cookies.remove(webOrigin, cookie.name);
			continue;
		}
		await session.cookies.set({
			url: webOrigin,
			name: cookie.name,
			value: cookie.value,
			path: "/",
			httpOnly: true,
			sameSite: "lax",
			expirationDate,
		});
	}
	await session.cookies.flushStore();
	const body = (await response.json()) as { needs_model_setup?: boolean };
	return { needsModelSetup: body.needs_model_setup === true };
}
