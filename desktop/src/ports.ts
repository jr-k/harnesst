import net from "node:net";
import type { Ports } from "./config";

function listenOn(port: number): Promise<number | null> {
	return new Promise((resolve) => {
		const server = net.createServer();
		server.once("error", () => {
			resolve(null);
		});
		server.listen(port, "127.0.0.1", () => {
			const address = server.address();
			const bound = typeof address === "object" && address ? address.port : null;
			server.close(() => {
				resolve(bound);
			});
		});
	});
}

/**
 * Keep last launch's ports when they are still free, so URLs registered with
 * MCP OAuth providers keep working; otherwise take any free loopback port.
 */
export async function reservePorts(saved: Partial<Ports> = {}): Promise<Ports> {
	const taken = new Set<number>();
	const pick = async (preferred: number | undefined): Promise<number> => {
		if (preferred && !taken.has(preferred) && (await listenOn(preferred)) !== null) {
			taken.add(preferred);
			return preferred;
		}
		for (;;) {
			const port = await listenOn(0);
			if (port !== null && !taken.has(port)) {
				taken.add(port);
				return port;
			}
		}
	};
	return {
		postgres: await pick(saved.postgres),
		backend: await pick(saved.backend),
		web: await pick(saved.web),
	};
}
