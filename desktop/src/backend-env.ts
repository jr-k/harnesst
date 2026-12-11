/**
 * Environment variables the user adds to the local backend (Settings ›
 * Advanced). They are read when the backend starts, so a change applies at
 * the next restart of the local server.
 */

const KEY = /^[A-Z_][A-Z0-9_]*$/;
const MAX_ENTRIES = 100;
const MAX_VALUE_LENGTH = 4096;

// Set by the app itself (`backend.ts`) or needed by the processes it starts:
// overriding them would break the local server or leak its secrets.
const MANAGED_PREFIXES = ["PYTHON", "DB_", "REDIS_", "DESKTOP_", "HARNESST_"];
const MANAGED_KEYS = new Set([
	"SSL_CERT_FILE",
	"CHECKPOINTER_POOL_MAX_SIZE",
	"BACKEND_URL",
	"FRONTEND_URL",
	"BACKEND_JWT_SECRET_KEY",
	"JWT_SECRET_KEY",
	"BACKEND_ENCRYPTION_SALT",
	"SALT",
	"ARTIFACT_LOCAL_PATH",
	"DATABASE_FILES_STORAGE_PATH",
	"PATH",
	"PATHEXT",
	"SYSTEMROOT",
	"COMSPEC",
	"HOME",
	"USERPROFILE",
	"TEMP",
	"TMP",
]);

export type BackendEnv = Record<string, string>;

function isManaged(key: string): boolean {
	return MANAGED_KEYS.has(key) || MANAGED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Checks a set of variables sent by the settings page; empty values are dropped. */
export function parseBackendEnv(input: unknown): { env: BackendEnv } | { error: string } {
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return { error: "Invalid settings." };
	}
	const env: BackendEnv = {};
	for (const [key, value] of Object.entries(input)) {
		if (typeof value !== "string") return { error: `${key}: the value must be text.` };
		const trimmed = value.trim();
		if (!trimmed) continue;
		if (!KEY.test(key)) {
			return { error: `${key}: use capital letters, digits and underscores, not starting with a digit.` };
		}
		if (isManaged(key)) return { error: `${key} is set by Harnesst and cannot be changed.` };
		if (trimmed.length > MAX_VALUE_LENGTH || /[\0\r\n]/.test(trimmed)) {
			return { error: `${key}: the value must be a single line under ${MAX_VALUE_LENGTH} characters.` };
		}
		env[key] = trimmed;
	}
	if (Object.keys(env).length > MAX_ENTRIES) return { error: `At most ${MAX_ENTRIES} variables.` };
	return { env };
}

/** The saved variables, minus any a hand-edited config.json slipped in. */
export function savedBackendEnv(saved: unknown): BackendEnv {
	const parsed = parseBackendEnv(saved ?? {});
	if ("env" in parsed) return parsed.env;
	const env: BackendEnv = {};
	for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
		const one = parseBackendEnv({ [key]: value });
		if ("env" in one) Object.assign(env, one.env);
	}
	return env;
}
