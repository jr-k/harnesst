import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { LOCALE_COOKIE, type Locale, isLocale } from "@/i18n/config";
import { isDesktop } from "@/lib/desktop";

const PUBLIC_PATHS = [
	"/auth",
	"/setup",
	"/invite",
	"/forgot-password",
	"/reset-password",
];
const ALWAYS_PUBLIC_PATHS = ["/share"];
// Account and team pages have no meaning with the desktop app's single local user.
const DESKTOP_HIDDEN_PATHS = [
	"/setup",
	"/invite",
	"/forgot-password",
	"/reset-password",
	"/two-factor",
	"/users",
];
const PUBLIC_MCP_ENDPOINTS = new Set([
	"/mcp",
	"/register",
	"/authorize",
	"/token",
	"/revoke",
]);

// Same default as lib/api/client.ts — without it, an unset BACKEND_URL makes
// the verify fetch throw on every request and bounces signed-in users to /auth.
const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";

// A codebase preview on its own origin, `p--{token}.<the app's host>`: the
// code an agent wrote never shares the app's origin, cookies or storage.
const PREVIEW_HOST = /^p--([a-f0-9]{24})\./;

function previewRewrite(request: NextRequest): NextResponse | null {
	const match = PREVIEW_HOST.exec(request.headers.get("host") ?? "");
	if (!match) return null;
	const target = new URL(
		`${BACKEND_URL}/codebases/previews/${match[1]}${request.nextUrl.pathname}${request.nextUrl.search}`,
	);
	const headers = new Headers(request.headers);
	headers.set("x-harnesst-preview-host", "1");
	return NextResponse.rewrite(target, { request: { headers } });
}

function isPathWithin(pathname: string, root: string): boolean {
	return pathname === root || pathname.startsWith(`${root}/`);
}

function oauthReturnTo(value: string | null): string | null {
	if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
	try {
		const target = new URL(value, "http://harnesst.local");
		if (
			target.origin !== "http://harnesst.local" ||
			target.pathname !== "/mcp/authorize"
		) {
			return null;
		}
		return `${target.pathname}${target.search}`;
	} catch {
		return null;
	}
}

function safeNext(value: string | null): string | null {
	return value && /^\/(?![/\\])[^\t\n\r]*$/.test(value) ? value : null;
}

/** The signed-in user's chosen language. A supervising admin keeps their own. */
async function savedLanguage(response: Response): Promise<Locale | null> {
	try {
		const user = (await response.json()) as {
			language?: unknown;
			supervision?: unknown;
		};
		return !user.supervision && isLocale(user.language) ? user.language : null;
	} catch {
		return null;
	}
}

function withLocale(response: NextResponse, locale: Locale | null): NextResponse {
	if (locale) {
		response.cookies.set(LOCALE_COOKIE, locale, {
			path: "/",
			maxAge: 60 * 60 * 24 * 365,
			sameSite: "lax",
		});
	}
	return response;
}

function authRedirect(request: NextRequest): NextResponse {
	const returnTo =
		request.nextUrl.pathname === "/mcp/authorize"
			? `${request.nextUrl.pathname}${request.nextUrl.search}`
			: null;
	const url = new URL("/auth", request.url);
	if (returnTo) {
		url.searchParams.set("returnTo", returnTo);
	} else if (
		request.nextUrl.pathname !== "/" &&
		!PUBLIC_PATHS.some((path) => isPathWithin(request.nextUrl.pathname, path))
	) {
		url.searchParams.set(
			"next",
			`${request.nextUrl.pathname}${request.nextUrl.search}`,
		);
	}
	return NextResponse.redirect(url);
}

export async function proxy(request: NextRequest) {
	const preview = previewRewrite(request);
	if (preview) return preview;
	// The app defines no Server Actions, so a `Next-Action` header only comes
	// from scanners probing for RSC exploits; each one otherwise logs a
	// "Server Reference ID did not match" error.
	if (request.headers.has("next-action")) {
		return new NextResponse(null, { status: 404 });
	}
	const { pathname } = request.nextUrl;
	if (
		PUBLIC_MCP_ENDPOINTS.has(pathname) ||
		pathname.startsWith("/.well-known/")
	) {
		return NextResponse.next();
	}
	if (
		isDesktop &&
		DESKTOP_HIDDEN_PATHS.some((path) => isPathWithin(pathname, path))
	) {
		return NextResponse.redirect(new URL("/", request.url));
	}
	const accessToken = request.cookies.get("access_token")?.value;
	const isAlwaysPublicPath = ALWAYS_PUBLIC_PATHS.some((path) =>
		isPathWithin(pathname, path),
	);
	if (isAlwaysPublicPath) {
		return NextResponse.next();
	}
	const isPublicPath = PUBLIC_PATHS.some((path) => isPathWithin(pathname, path));
	const isInvitePath = isPathWithin(pathname, "/invite");
	const isPasswordRecoveryPath =
		isPathWithin(pathname, "/forgot-password") ||
		isPathWithin(pathname, "/reset-password");

	// Router prefetches (Next 16 issues two per visible <Link>: a route-tree
	// request and a segment request) would each pay a blocking backend
	// round-trip here. They only warm the client cache — the real navigation
	// still gets verified, and the backend authenticates every data call — so
	// let them through unverified. Accepted trade-off: with an expired or
	// revoked token, a prefetched server render's backend calls 401 and the
	// prefetch is discarded; no protected data is served, and the actual
	// navigation still redirects to /auth and clears the cookie.
	const isPrefetch =
		request.headers.has("next-router-prefetch") ||
		request.headers.has("next-router-segment-prefetch");
	if (accessToken && isPrefetch && !isPublicPath) {
		return NextResponse.next();
	}

	if (accessToken) {
		try {
			const cookieHeader = request.headers.get("cookie");
			const verifyRes = await fetch(`${BACKEND_URL}/auth/me`, {
				headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
			});

			if (verifyRes.ok) {
				const language = await savedLanguage(verifyRes);
				// A signed-in user may still need to accept an invitation to
				// another workspace. Auth/setup pages are no longer useful once
				// authenticated, but invite pages must remain reachable.
				if (isPublicPath && !isInvitePath && !isPasswordRecoveryPath) {
					const returnTo = oauthReturnTo(
						request.nextUrl.searchParams.get("returnTo"),
					);
					if (returnTo) {
						return withLocale(
							NextResponse.redirect(new URL(returnTo, request.url)),
							language,
						);
					}
					const next = safeNext(request.nextUrl.searchParams.get("next"));
					if (next) {
						return withLocale(
							NextResponse.redirect(new URL(next, request.url)),
							language,
						);
					}
					return withLocale(
						NextResponse.redirect(new URL("/", request.url)),
						language,
					);
				}
				if (
					language &&
					request.cookies.get(LOCALE_COOKIE)?.value !== language
				) {
					// Rendered in the saved language from this very request on.
					request.cookies.set(LOCALE_COOKIE, language);
					return withLocale(
						NextResponse.next({ request: { headers: request.headers } }),
						language,
					);
				}
				return NextResponse.next();
			}
			if (verifyRes.status !== 401) {
				console.error(
					`Session validation failed with status ${verifyRes.status}`,
				);
				return NextResponse.next();
			}
		} catch (err) {
			console.error("Backend unreachable or validation failed", err);
			return NextResponse.next();
		}

		// A public page renders as is: redirecting it to /auth would loop
		// whenever the browser keeps a cookie this response cannot delete
		// (e.g. an `access_token` scoped to a parent domain).
		const response = isPublicPath ? NextResponse.next() : authRedirect(request);
		response.cookies.delete("access_token");
		response.cookies.delete("active_workspace_id");
		return response;
	}

	if (!isPublicPath) {
		return authRedirect(request);
	}

	return NextResponse.next();
}

export const config = {
	matcher: [
		/*
		 * Match all request paths except:
		 * - api routes
		 * - _next/static (static files)
		 * - _next/image (image optimization)
		 * - static assets (any path with a file extension, e.g. logo.svg)
		 */
		"/((?!api|_next/static|_next/image|.*\\..*).*)",
		// A preview's every path, its assets and API included.
		{
			source: "/:path*",
			has: [{ type: "host", value: "p--[a-f0-9]{24}\\..*" }],
		},
	],
};
