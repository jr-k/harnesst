import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type BackendEnv, savedBackendEnv } from "./backend-env";
import { type Ports, readConfig } from "./config";
import { dataDir, runtimePath } from "./paths";
import { browserHost } from "./browser";
import { t } from "./i18n";
import { DATABASE_NAME, DATABASE_USER } from "./postgres";
import { delay, openLog, pipeTo, waitForHttp } from "./processes";
import type { LocalSecrets } from "./secrets";

/** First launch runs every migration, which can take a while on a slow disk. */
const STARTUP_TIMEOUT_MS = 5 * 60 * 1000;
const SHUTDOWN_GRACE_MS = 15_000;

/**
 * Clones of Git codebases and every codebase's checkpoints. Earlier
 * versions left them in `~/.harnesst/codebases`: moved here once, since a
 * local folder's checkpoints exist nowhere else.
 */
function codebasesDir(log: fs.WriteStream): string {
	const target = path.join(dataDir, "codebases");
	const legacy = path.join(os.homedir(), ".harnesst", "codebases");
	if (!fs.existsSync(target) && fs.existsSync(legacy)) {
		try {
			fs.renameSync(legacy, target);
		} catch (error) {
			// Another disk: keep using the old folder rather than lose it.
			log.write(`Could not move ${legacy}: ${String(error)}\n`);
			return legacy;
		}
	}
	return target;
}

export class Backend {
	private child: ChildProcess | null = null;
	private exitReason: string | null = null;
	private stopping = false;
	/** The user's variables (Settings › Advanced) this process started with. */
	appliedEnv: BackendEnv = {};

	constructor(
		private readonly ports: Ports,
		private readonly secrets: LocalSecrets,
		private readonly bootstrapToken: string,
		private readonly onUnexpectedExit: (reason: string) => void,
	) {}

	get origin(): string {
		return `http://127.0.0.1:${this.ports.backend}`;
	}

	async start(): Promise<void> {
		const log = openLog("backend");
		const python = runtimePath("python");
		this.appliedEnv = savedBackendEnv(readConfig().backendEnv);
		const env: NodeJS.ProcessEnv = {
			...process.env,
			// The user's own settings win over the OS environment, never over
			// what the app sets below.
			...this.appliedEnv,
			PYTHONHOME: undefined,
			PYTHONPATH: undefined,
			PYTHONNOUSERSITE: "1",
			PYTHONUNBUFFERED: "1",
			PYTHONDONTWRITEBYTECODE: "1",
			PYTHONUTF8: "1",
			// The bundled interpreter does not know where the OS keeps its CA
			// certificates; clients that skip certifi (aiohttp) need this.
			SSL_CERT_FILE: runtimePath("certifi"),
			DB_HOST: "127.0.0.1",
			DB_PORT: String(this.ports.postgres),
			DB_USER: DATABASE_USER,
			DB_PASSWORD: this.secrets.databasePassword,
			DB_NAME: DATABASE_NAME,
			CHECKPOINTER_POOL_MAX_SIZE: "10",
			REDIS_MODE: "memory",
			REDIS_SNAPSHOT_PATH: path.join(dataDir, "redis-snapshot.json"),
			BACKEND_URL: this.origin,
			FRONTEND_URL: `http://127.0.0.1:${this.ports.web}`,
			BACKEND_JWT_SECRET_KEY: this.secrets.jwtSecret,
			BACKEND_ENCRYPTION_SALT: this.secrets.encryptionSalt,
			ARTIFACT_LOCAL_PATH: path.join(dataDir, "artifacts"),
			DATABASE_FILES_STORAGE_PATH: path.join(dataDir, "databases"),
			CODEBASES_LOCAL_PATH: codebasesDir(log),
			DESKTOP_ENABLED: "true",
			DESKTOP_BOOTSTRAP_TOKEN: this.bootstrapToken,
			DESKTOP_OWNER_NAME: os.userInfo().username || t("start.ownerName"),
			...browserHost.env(),
		};
		this.exitReason = null;
		this.stopping = false;
		const child = spawn(python, ["-m", "app.desktop.serve", "--port", String(this.ports.backend)], {
			cwd: runtimePath("backend"),
			env,
			stdio: ["pipe", "pipe", "pipe"],
			windowsHide: true,
		});
		this.child = child;
		pipeTo(log, child.stdout, child.stderr);
		child.once("error", (error) => {
			this.exitReason = t("start.serverLaunch", { reason: error.message });
		});
		child.once("exit", (code, signal) => {
			this.child = null;
			this.exitReason ??= signal
				? t("start.serverSignal", { signal })
				: t("start.serverExit", { code: String(code) });
			if (!this.stopping) this.onUnexpectedExit(this.exitReason);
		});
		await waitForHttp(`${this.origin}/health`, STARTUP_TIMEOUT_MS, () => this.exitReason);
	}

	/** Closing stdin is the backend's stop signal (see `app/desktop/serve.py`). */
	async stop(): Promise<void> {
		const child = this.child;
		if (!child) return;
		this.stopping = true;
		const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
		child.stdin?.end();
		await Promise.race([exited, delay(SHUTDOWN_GRACE_MS)]);
		if (this.child) {
			child.kill();
			await Promise.race([exited, delay(3000)]);
		}
	}
}
