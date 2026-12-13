import fs from "node:fs";
import path from "node:path";
import { t } from "./i18n";
import { dataDir, logsDir, postgresExecutable, postgresMajorVersion } from "./paths";
import { openLog, run } from "./processes";

export const DATABASE_USER = "harnesst";
export const DATABASE_NAME = "harnesst";

/**
 * A private PostgreSQL cluster in the user's data folder, driven through
 * `pg_ctl` (on Windows it is what drops administrator rights, which the
 * server refuses to run with). The data folder is keyed by major version: a
 * new major needs `pg_upgrade`, never an in-place start.
 */
export class Postgres {
	private readonly log = openLog("postgres-control");
	private readonly clusterDir = path.join(dataDir, "postgres", postgresMajorVersion());

	constructor(
		private readonly port: number,
		private readonly password: string,
	) {}

	async start(): Promise<void> {
		if (!fs.existsSync(path.join(this.clusterDir, "PG_VERSION"))) {
			await this.init();
		}
		// A cluster left running by a crashed launch holds the data folder.
		if ((await this.pgCtl(["status", "-D", this.clusterDir])).code === 0) {
			await this.stop();
		}
		const started = await this.pgCtl([
			"start",
			"-D",
			this.clusterDir,
			"-w",
			"-t",
			"120",
			"-l",
			path.join(logsDir, "postgres.log"),
			"-o",
			// The bundle ships without LLVM.
			`-p ${this.port} -c jit=off`,
		]);
		if (started.code !== 0) {
			throw new Error(t("start.databaseStart", { reason: lastLine(started.output) }));
		}
		await this.ensureDatabase();
	}

	async stop(): Promise<void> {
		await this.pgCtl(["stop", "-D", this.clusterDir, "-m", "fast", "-w", "-t", "30"]);
	}

	private async init(): Promise<void> {
		fs.rmSync(this.clusterDir, { recursive: true, force: true });
		fs.mkdirSync(path.dirname(this.clusterDir), { recursive: true });
		const passwordFile = path.join(path.dirname(this.clusterDir), ".pwfile");
		fs.writeFileSync(passwordFile, this.password, { mode: 0o600 });
		try {
			const result = await run(
				postgresExecutable("initdb"),
				[
					"-D",
					this.clusterDir,
					"-U",
					DATABASE_USER,
					"--pwfile",
					passwordFile,
					"-A",
					"scram-sha-256",
					"-E",
					"UTF8",
					"--no-locale",
				],
				this.log,
			);
			if (result.code !== 0) {
				throw new Error(t("start.databaseCreate", { reason: lastLine(result.output) }));
			}
		} finally {
			fs.rmSync(passwordFile, { force: true });
		}
		fs.appendFileSync(
			path.join(this.clusterDir, "postgresql.conf"),
			[
				"",
				"# Harnesst desktop: loopback TCP only, sized for one user.",
				"listen_addresses = '127.0.0.1'",
				"unix_socket_directories = ''",
				"max_connections = 60",
				"shared_buffers = 64MB",
				"",
			].join("\n"),
		);
	}

	private async ensureDatabase(): Promise<void> {
		const result = await run(
			postgresExecutable("createdb"),
			["-h", "127.0.0.1", "-p", String(this.port), "-U", DATABASE_USER, DATABASE_NAME],
			this.log,
			{ env: { ...process.env, PGPASSWORD: this.password } },
		);
		if (result.code !== 0 && !result.output.includes("already exists")) {
			throw new Error(t("start.databaseCreate", { reason: lastLine(result.output) }));
		}
	}

	private pgCtl(args: string[]) {
		return run(postgresExecutable("pg_ctl"), args, this.log);
	}
}

function lastLine(output: string): string {
	return output.trim().split(/\r?\n/).at(-1) ?? t("start.unknownError");
}
