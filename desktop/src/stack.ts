import type { Session } from "electron";
import { Backend } from "./backend";
import type { BackendEnv } from "./backend-env";
import { readConfig, updateConfig } from "./config";
import { reservePorts } from "./ports";
import { Postgres } from "./postgres";
import { loadSecrets, newBootstrapToken } from "./secrets";
import { type LocalSession, openLocalSession } from "./session";
import { WebServer } from "./web";

export type StartStep = "database" | "server" | "interface";
export type StopStep = "server" | "database";

/** Everything "run on this computer" needs: PostgreSQL, the backend and the interface. */
export class LocalStack {
	private postgres: Postgres | null = null;
	private backend: Backend | null = null;
	private web: WebServer | null = null;
	private bootstrapToken = "";

	constructor(private readonly onCrash: (reason: string) => void) {}

	get origin(): string {
		if (!this.web) throw new Error("The local stack is not running");
		return this.web.origin;
	}

	async start(onStep: (step: StartStep) => void): Promise<void> {
		const secrets = await loadSecrets();
		const ports = await reservePorts(readConfig().ports);
		updateConfig({ ports });
		this.bootstrapToken = newBootstrapToken();

		onStep("database");
		this.postgres = new Postgres(ports.postgres, secrets.databasePassword);
		await this.postgres.start();

		onStep("server");
		this.backend = new Backend(ports, secrets, this.bootstrapToken, this.onCrash);
		await this.backend.start();

		onStep("interface");
		this.web = new WebServer(ports, this.onCrash);
		await this.web.start();
	}

	/** The Settings › Advanced variables the running backend started with. */
	get appliedBackendEnv(): BackendEnv {
		return this.backend?.appliedEnv ?? {};
	}

	async openSession(session: Session): Promise<LocalSession> {
		if (!this.backend || !this.web) throw new Error("The local stack is not running");
		return openLocalSession(this.backend.origin, this.web.origin, this.bootstrapToken, session);
	}

	/** Reverse start order; each stop is awaited so the backend's final snapshot reaches disk. */
	async stop(onStep?: (step: StopStep) => void): Promise<void> {
		onStep?.("server");
		this.web?.stop();
		this.web = null;
		await this.backend?.stop();
		this.backend = null;
		onStep?.("database");
		await this.postgres?.stop();
		this.postgres = null;
	}
}
