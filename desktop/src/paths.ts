import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

/**
 * The bundled runtime (Python, backend, PostgreSQL, Next.js) laid out by
 * `tools/prepare-runtime.mjs`: `resources/runtime` once packaged,
 * `desktop/build/runtime` when running from source.
 */
export const runtimeDir = app.isPackaged
	? path.join(process.resourcesPath, "runtime")
	: path.join(app.getAppPath(), "build", "runtime");

export const staticDir = path.join(app.getAppPath(), "static");
export const preloadPath = path.join(app.getAppPath(), "out", "preload.js");

export const dataDir = app.getPath("userData");
export const logsDir = path.join(dataDir, "logs");

/** Paths recorded by `prepare-runtime`, relative to `runtimeDir`. */
interface RuntimeManifest {
	python: string;
	certifi: string;
	backend: string;
	postgresBin: string;
	postgresVersion: string;
	webServer: string;
}

let manifest: RuntimeManifest | null = null;

function readManifest(): RuntimeManifest {
	if (manifest === null) {
		const file = path.join(runtimeDir, "manifest.json");
		if (!fs.existsSync(file)) {
			throw new Error(
				`The bundled runtime is missing (${file}). Run "npm run prepare-runtime" in desktop/.`,
			);
		}
		manifest = JSON.parse(fs.readFileSync(file, "utf8")) as RuntimeManifest;
	}
	return manifest;
}

export function runtimePath(key: Exclude<keyof RuntimeManifest, "postgresVersion">): string {
	return path.join(runtimeDir, readManifest()[key]);
}

export function postgresMajorVersion(): string {
	return readManifest().postgresVersion.split(".")[0];
}

export function postgresExecutable(name: string): string {
	const suffix = process.platform === "win32" ? ".exe" : "";
	return path.join(runtimePath("postgresBin"), `${name}${suffix}`);
}
