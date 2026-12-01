import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { openLog } from "./processes";

/** Downloads updates in the background and installs them on the next quit. */
export function checkForUpdates(): void {
	if (!app.isPackaged) return;
	const log = openLog("updater");
	autoUpdater.logger = {
		info: (message: unknown) => log.write(`${String(message)}\n`),
		warn: (message: unknown) => log.write(`warn: ${String(message)}\n`),
		error: (message: unknown) => log.write(`error: ${String(message)}\n`),
		debug: () => undefined,
	};
	autoUpdater.checkForUpdatesAndNotify().catch((error: unknown) => {
		log.write(`error: ${String(error)}\n`);
	});
}
