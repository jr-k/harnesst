import { readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";

// DBHub hot-reloads only through fs.watch on its config file, and inotify
// events do not reliably cross container boundaries on a shared volume. The
// backend's generated config is polled here and copied to a container-local
// file, whose writes DBHub does observe.
const sourceConfigPath =
	process.env.DBHUB_SOURCE_CONFIG ?? "/var/lib/harnesst/dbhub/dbhub.toml";
const liveConfigPath = "/tmp/dbhub.toml";
const pollIntervalMs = 500;

async function readSourceConfig() {
	for (;;) {
		try {
			// The backend rewrites the file in place: retry until a read is not
			// torn by a concurrent write.
			const before = await stat(sourceConfigPath, { bigint: true });
			const content = await readFile(sourceConfigPath);
			const after = await stat(sourceConfigPath, { bigint: true });
			if (before.mtimeNs === after.mtimeNs && before.size === after.size) {
				return {
					content,
					version: `${after.mtimeNs}:${after.size}`,
				};
			}
		} catch {
			// The backend may not have created the shared config yet.
		}
		await new Promise((resolve) => {
			setTimeout(resolve, 250);
		});
	}
}

const initialConfig = await readSourceConfig();
await writeFile(liveConfigPath, initialConfig.content, { mode: 0o600 });

const child = spawn(
	process.execPath,
	["/app/dist/index.js", ...process.argv.slice(2), "--config", liveConfigPath],
	{
		stdio: "inherit",
	},
);

let sourceVersion = initialConfig.version;
let checking = false;

async function relayConfigChange() {
	if (checking) return;
	checking = true;
	try {
		const nextConfig = await readSourceConfig();
		if (nextConfig.version !== sourceVersion) {
			await writeFile(liveConfigPath, nextConfig.content, { mode: 0o600 });
			sourceVersion = nextConfig.version;
		}
	} catch (error) {
		console.error("DBHub config relay failed:", error);
	} finally {
		checking = false;
	}
}

const interval = setInterval(() => {
	void relayConfigChange();
}, pollIntervalMs);
interval.unref();

for (const signal of ["SIGINT", "SIGTERM"]) {
	process.on(signal, () => {
		child.kill(signal);
	});
}

child.on("exit", (code, signal) => {
	clearInterval(interval);
	if (signal) {
		process.kill(process.pid, signal);
		return;
	}
	process.exit(code ?? 1);
});
