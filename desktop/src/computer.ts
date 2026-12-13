import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { Session } from "electron";
import { browserHost } from "./browser";
import { t } from "./i18n";
import { dataDir, runtimePath } from "./paths";
import { delay, openLog, pipeTo } from "./processes";
import { readSealed, token, writeSealed } from "./secrets";

/** `app.computers.bridge`: the server no longer knows this computer. */
const EXIT_UNKNOWN_COMPUTER = 3;
const MAX_RESTART_DELAY_MS = 60_000;
const SHUTDOWN_GRACE_MS = 5000;

interface Registration {
	id: string;
	userId: string;
	token: string;
}

interface ComputerFile {
	/** Encrypts the computer's own settings (its saved sudo password). */
	stateKey: string;
	/** By server origin. */
	registrations: Record<string, Registration>;
}

const computerFile = path.join(dataDir, "computer.json");

async function readComputerFile(): Promise<ComputerFile> {
	const saved = await readSealed<ComputerFile>(computerFile);
	if (saved) return saved;
	const created: ComputerFile = { stateKey: token(), registrations: {} };
	await writeSealed(computerFile, created);
	return created;
}

async function updateRegistration(origin: string, registration: Registration | null): Promise<void> {
	const file = await readComputerFile();
	if (registration) file.registrations[origin] = registration;
	else delete file.registrations[origin];
	await writeSealed(computerFile, file);
}

/** The name people know this computer by. */
function computerName(): string {
	if (process.platform === "darwin") {
		try {
			const name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8" }).trim();
			if (name) return name;
		} catch {
			// Fall back to the host name.
		}
	}
	return os.hostname().replace(/\.local$/, "") || t("start.computerName");
}

/**
 * This computer, offered to the runs of the server the app opens.
 *
 * Registers it once with the user's session in that server, then keeps the
 * bridge (`python -m app.computers.bridge`) running: it serves the Computer
 * server to those runs over a connection it opens to the server.
 */
export class ComputerBridge {
	private readonly origin: string;
	private child: ChildProcess | null = null;
	private starting = false;
	private stopped = false;
	private restartTimer: NodeJS.Timeout | null = null;
	private failures = 0;

	constructor(
		serverUrl: string,
		private readonly session: Session,
	) {
		this.origin = new URL(serverUrl).origin;
	}

	/** Connect unless already connected; called again after each navigation, as the user may sign in later. */
	ensure(): void {
		if (this.stopped || this.child || this.starting || this.restartTimer) return;
		this.starting = true;
		void this.start()
			.catch((error: unknown) => {
				openLog("computer").end(`Could not connect this computer: ${String(error)}\n`);
			})
			.finally(() => {
				this.starting = false;
			});
	}

	async stop(): Promise<void> {
		this.stopped = true;
		if (this.restartTimer) clearTimeout(this.restartTimer);
		this.restartTimer = null;
		const child = this.child;
		if (!child) return;
		const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
		child.stdin?.end();
		await Promise.race([exited, delay(SHUTDOWN_GRACE_MS)]);
		if (this.child) child.kill();
	}

	private async start(): Promise<void> {
		const file = await readComputerFile();
		const registration = file.registrations[this.origin] ?? (await this.register());
		if (!registration || this.stopped) return;
		this.spawn(registration, file.stateKey);
	}

	/** Null while the user is not signed in, or when the server cannot take computers. */
	private async register(): Promise<Registration | null> {
		const response = await this.session.fetch(`${this.origin}/api/backend/computers/`, {
			method: "POST",
			credentials: "include",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: computerName(), platform: process.platform }),
		});
		if (!response.ok) return null;
		const data = (await response.json()) as { id: string; user_id: string; token: string };
		const registration = { id: data.id, userId: data.user_id, token: data.token };
		await updateRegistration(this.origin, registration);
		return registration;
	}

	private spawn(registration: Registration, stateKey: string): void {
		const log = openLog("computer");
		const stateName = crypto.createHash("sha256").update(this.origin).digest("hex").slice(0, 16);
		const child = spawn(runtimePath("python"), ["-m", "app.computers.bridge"], {
			cwd: runtimePath("backend"),
			env: {
				...process.env,
				PYTHONHOME: undefined,
				PYTHONPATH: undefined,
				PYTHONNOUSERSITE: "1",
				PYTHONUNBUFFERED: "1",
				PYTHONDONTWRITEBYTECODE: "1",
				PYTHONUTF8: "1",
				SSL_CERT_FILE: runtimePath("certifi"),
				HARNESST_SERVER: `${this.origin}/api/backend`,
				HARNESST_COMPUTER_TOKEN: registration.token,
				HARNESST_COMPUTER_USER_ID: registration.userId,
				HARNESST_COMPUTER_STATE: path.join(dataDir, `computer-${stateName}.json`),
				HARNESST_COMPUTER_KEY: stateKey,
				...browserHost.env(),
			},
			stdio: ["pipe", "pipe", "pipe"],
			windowsHide: true,
		});
		this.child = child;
		const startedAt = Date.now();
		pipeTo(log, child.stdout, child.stderr);
		child.once("error", (error) => {
			log.write(`The computer bridge could not be launched: ${error.message}\n`);
		});
		child.once("exit", (code) => {
			this.child = null;
			if (this.stopped) return;
			if (code === EXIT_UNKNOWN_COMPUTER) {
				// Removed in the server's settings: it registers again at the next launch.
				this.stopped = true;
				void updateRegistration(this.origin, null);
				return;
			}
			if (Date.now() - startedAt > MAX_RESTART_DELAY_MS) this.failures = 0;
			this.failures += 1;
			const wait = Math.min(1000 * 2 ** this.failures, MAX_RESTART_DELAY_MS);
			this.restartTimer = setTimeout(() => {
				this.restartTimer = null;
				this.ensure();
			}, wait);
		});
	}
}
