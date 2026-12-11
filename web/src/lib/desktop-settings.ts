/**
 * Settings › Advanced: environment variables the desktop app's local server
 * starts with (`desktop/src/backend-env.ts`). Its preload exposes them on
 * `window.harnesstShell.settings`; older versions of the app do not.
 */

export type BackendEnv = Record<string, string>;

export interface BackendEnvState {
	/** What the next start of the local server uses. */
	saved: BackendEnv;
	/** What the running server started with. */
	applied: BackendEnv;
}

interface ShellSettings {
	get: () => Promise<BackendEnvState | null>;
	save: (env: BackendEnv) => Promise<{ saved: BackendEnv } | { error: string } | null>;
	restart: (returnTo: string) => Promise<boolean>;
}

export function shellSettings(): ShellSettings | null {
	if (typeof window === "undefined") return null;
	const shell = (window as { harnesstShell?: { settings?: ShellSettings } })
		.harnesstShell;
	return shell?.settings ?? null;
}

export function sameEnv(a: BackendEnv, b: BackendEnv): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
