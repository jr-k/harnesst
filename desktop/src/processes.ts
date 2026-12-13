import { spawn, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { t } from "./i18n";
import { logsDir } from "./paths";

const MAX_LOG_BYTES = 10 * 1024 * 1024;

/** An append-only log file per service, restarted when it grows past 10 MB. */
export function openLog(name: string): fs.WriteStream {
	fs.mkdirSync(logsDir, { recursive: true });
	const file = path.join(logsDir, `${name}.log`);
	try {
		if (fs.statSync(file).size > MAX_LOG_BYTES) {
			fs.renameSync(file, `${file}.1`);
		}
	} catch {
		// No previous log.
	}
	const stream = fs.createWriteStream(file, { flags: "a" });
	stream.write(`\n--- ${new Date().toISOString()} ---\n`);
	return stream;
}

export function pipeTo(
	log: fs.WriteStream,
	...streams: (Readable | NodeJS.ReadableStream | null | undefined)[]
): void {
	for (const stream of streams) {
		stream?.on("data", (chunk: Buffer) => {
			log.write(chunk);
		});
	}
}

export interface RunResult {
	code: number | null;
	output: string;
}

/** Run a command to completion, capturing its output into the log and the result. */
export function run(
	command: string,
	args: string[],
	log: fs.WriteStream,
	options: SpawnOptions = {},
): Promise<RunResult> {
	return new Promise((resolve, reject) => {
		log.write(`$ ${path.basename(command)} ${args.join(" ")}\n`);
		const child = spawn(command, args, {
			windowsHide: true,
			...options,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		const collect = (chunk: Buffer) => {
			output += chunk.toString();
			log.write(chunk);
		};
		child.stdout?.on("data", collect);
		child.stderr?.on("data", collect);
		child.once("error", reject);
		// On Windows, a server the command starts (pg_ctl start) inherits the
		// output pipes and keeps them open, so "close" never comes: settle on
		// "exit" once the pipes drain, or after a grace period.
		child.once("exit", (code) => {
			const timer = setTimeout(() => {
				child.stdout?.destroy();
				child.stderr?.destroy();
				resolve({ code, output });
			}, 1000);
			child.once("close", () => {
				clearTimeout(timer);
				resolve({ code, output });
			});
		});
	});
}

export function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Poll a URL until it answers 2xx, or fail after the timeout or once `failed()` returns a reason. */
export async function waitForHttp(
	url: string,
	timeoutMs: number,
	failed: () => string | null = () => null,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const reason = failed();
		if (reason) throw new Error(reason);
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
			if (response.ok) return;
		} catch {
			// Not listening yet.
		}
		await delay(300);
	}
	throw new Error(t("start.timeout", { url }));
}
