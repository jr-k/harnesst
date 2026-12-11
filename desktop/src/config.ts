import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./paths";

export type Mode = "local" | "remote";

export interface Ports {
	postgres: number;
	backend: number;
	web: number;
}

export interface DesktopConfig {
	mode?: Mode;
	serverUrl?: string;
	/** Reused across launches: OAuth redirect URIs registered with MCP servers embed them. */
	ports?: Partial<Ports>;
	/** The version an update restart installs, read back by the next launch. */
	installingVersion?: string;
	/** When that restart quit the app (epoch ms). */
	installRequestedAt?: number;
	/** Extra environment variables for the local backend (Settings › Advanced). */
	backendEnv?: Record<string, string>;
}

const configFile = path.join(dataDir, "config.json");

export function readConfig(): DesktopConfig {
	try {
		return JSON.parse(fs.readFileSync(configFile, "utf8")) as DesktopConfig;
	} catch {
		return {};
	}
}

export function updateConfig(patch: Partial<DesktopConfig>): DesktopConfig {
	const next = { ...readConfig(), ...patch };
	fs.mkdirSync(dataDir, { recursive: true });
	fs.writeFileSync(configFile, `${JSON.stringify(next, null, 2)}\n`);
	return next;
}

/** A server URL the user typed, normalized to its origin plus path, or null. */
export function normalizeServerUrl(value: string): string | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	try {
		const url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
	} catch {
		return null;
	}
}
