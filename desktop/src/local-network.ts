import dgram from "node:dgram";
import os from "node:os";

// macOS attributes the commands agents run to the app, but they exit too fast
// for it to show the Local Network alert (FB16131937): the privilege would
// stay undetermined, and every LAN access denied. There is no API to ask for
// it; connecting a UDP socket to a local network address brings up the alert
// without sending anything (TN3179), so the app asks on their behalf.
const MDNS_PORT = 5353;
const HOLD_MS = 2000;

function targets(): { type: "udp4" | "udp6"; address: string }[] {
	const found: { type: "udp4" | "udp6"; address: string }[] = [{ type: "udp4", address: "224.0.0.251" }];
	// Wi-Fi and Ethernet are en*; utun (VPN), awdl and llw are not local networks.
	for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
		if (!name.startsWith("en")) continue;
		if (addresses?.some((entry) => entry.family === "IPv6" && entry.address.startsWith("fe80:"))) {
			found.push({ type: "udp6", address: `ff02::fb%${name}` });
		}
	}
	return found;
}

/** Brings up the Local Network alert on macOS if the user has not answered it yet. */
export function requestLocalNetworkAccess(): void {
	if (process.platform !== "darwin") return;
	for (const { type, address } of targets()) {
		const socket = dgram.createSocket(type);
		let closed = false;
		const close = () => {
			if (closed) return;
			closed = true;
			socket.close();
		};
		socket.on("error", close);
		socket.connect(MDNS_PORT, address, () => {
			setTimeout(close, HOLD_MS);
		});
	}
}
