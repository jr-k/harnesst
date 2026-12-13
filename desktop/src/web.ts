import path from "node:path";
import { type UtilityProcess, utilityProcess } from "electron";
import type { Ports } from "./config";
import { t } from "./i18n";
import { runtimePath } from "./paths";
import { openLog, pipeTo, waitForHttp } from "./processes";

const STARTUP_TIMEOUT_MS = 60_000;

/**
 * The Next.js standalone server, run by Electron's own Node.js in a utility
 * process: no separate Node binary to ship, and it dies with the app.
 */
export class WebServer {
	private child: UtilityProcess | null = null;
	private exitReason: string | null = null;
	private stopping = false;

	constructor(
		private readonly ports: Ports,
		private readonly onUnexpectedExit: (reason: string) => void,
	) {}

	get origin(): string {
		return `http://127.0.0.1:${this.ports.web}`;
	}

	async start(): Promise<void> {
		const log = openLog("web");
		const server = runtimePath("webServer");
		this.exitReason = null;
		this.stopping = false;
		const child = utilityProcess.fork(server, [], {
			cwd: path.dirname(server),
			serviceName: "Harnesst web server",
			stdio: "pipe",
			env: {
				...process.env,
				NODE_ENV: "production",
				NEXT_TELEMETRY_DISABLED: "1",
				HOSTNAME: "127.0.0.1",
				PORT: String(this.ports.web),
				BACKEND_URL: `http://127.0.0.1:${this.ports.backend}`,
				FRONTEND_URL: this.origin,
			},
		});
		this.child = child;
		pipeTo(log, child.stdout, child.stderr);
		child.once("exit", (code) => {
			this.child = null;
			this.exitReason ??= t("start.interfaceExit", { code: String(code) });
			if (!this.stopping) this.onUnexpectedExit(this.exitReason);
		});
		await waitForHttp(`${this.origin}/favicon.svg`, STARTUP_TIMEOUT_MS, () => this.exitReason);
	}

	stop(): void {
		this.stopping = true;
		this.child?.kill();
		this.child = null;
	}
}
