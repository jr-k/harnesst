import { app, BrowserWindow, dialog, type MenuItemConstructorOptions, type MessageBoxOptions } from "electron";
import { autoUpdater } from "electron-updater";
import { openLog } from "./processes";

// macOS keeps the app running with its window hidden, so a check at launch
// alone could leave it on an old version for days.
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

type UpdateStatus =
	| { state: "idle" }
	| { state: "checking" }
	| { state: "downloading"; version: string }
	| { state: "ready"; version: string };

type UpdaterOptions = {
	onStatusChange: () => void;
	/** Shuts the app down cleanly, showing progress, before the installer replaces it. */
	beforeInstall: (version: string) => Promise<void>;
};

let status: UpdateStatus = { state: "idle" };
let options: UpdaterOptions | null = null;
let reportNextResult = false;
let installing = false;

function setStatus(next: UpdateStatus): void {
	status = next;
	options?.onStatusChange();
}

async function showMessage(box: MessageBoxOptions): Promise<number> {
	const parent = BrowserWindow.getFocusedWindow();
	const { response } = parent ? await dialog.showMessageBox(parent, box) : await dialog.showMessageBox(box);
	return response;
}

function check(): void {
	if (status.state !== "idle") return;
	// Failures also reach the "error" listener, which logs and reports them.
	autoUpdater.checkForUpdates().catch(() => undefined);
}

async function promptRestart(version: string): Promise<void> {
	const response = await showMessage({
		type: "info",
		buttons: ["Restart now", "Later"],
		defaultId: 0,
		cancelId: 1,
		message: `Harnesst ${version} is ready to install`,
		detail: "Restart Harnesst to finish updating. If you choose later, it is installed the next time you quit.",
	});
	if (response === 0) await installUpdate();
}

async function installUpdate(): Promise<void> {
	if (status.state !== "ready" || installing) return;
	installing = true;
	await options?.beforeInstall(status.version);
	autoUpdater.quitAndInstall(true, true);
}

/** The downloaded update waiting to be installed, if any. */
export function readyUpdateVersion(): string | null {
	return status.state === "ready" && !installing ? status.version : null;
}

/**
 * Starts the installer of the ready update, without reopening the app: the
 * user quit. Only call it once the local stack is down, since the Windows
 * installer kills every process left running from the install folder.
 */
export function installOnQuit(): void {
	if (status.state !== "ready" || installing) return;
	installing = true;
	autoUpdater.quitAndInstall(true, false);
}

/** Downloads updates in the background, then offers to restart. */
export function startUpdater(updaterOptions: UpdaterOptions): void {
	options = updaterOptions;
	if (!app.isPackaged) return;
	const log = openLog("updater");
	// electron-updater's own install-on-quit starts the installer from the
	// "quit" event, outside of our shutdown: before-quit runs it instead, once
	// the local stack is stopped (see installOnQuit).
	autoUpdater.autoInstallOnAppQuit = false;
	autoUpdater.logger = {
		info: (message: unknown) => log.write(`${String(message)}\n`),
		warn: (message: unknown) => log.write(`warn: ${String(message)}\n`),
		error: (message: unknown) => log.write(`error: ${String(message)}\n`),
		debug: () => undefined,
	};
	autoUpdater.on("checking-for-update", () => {
		setStatus({ state: "checking" });
	});
	autoUpdater.on("update-available", (info) => {
		setStatus({ state: "downloading", version: info.version });
		if (!reportNextResult) return;
		reportNextResult = false;
		void showMessage({
			type: "info",
			message: `Harnesst ${info.version} is available`,
			detail: "It is downloading in the background. You will be asked to restart once it is ready.",
		});
	});
	autoUpdater.on("update-not-available", () => {
		setStatus({ state: "idle" });
		if (!reportNextResult) return;
		reportNextResult = false;
		void showMessage({
			type: "info",
			message: "Harnesst is up to date",
			detail: `You are running the latest version (${app.getVersion()}).`,
		});
	});
	autoUpdater.on("update-downloaded", (event) => {
		setStatus({ state: "ready", version: event.version });
		void promptRestart(event.version);
	});
	autoUpdater.on("error", (error) => {
		log.write(`error: ${error.message}\n`);
		setStatus({ state: "idle" });
		if (!reportNextResult) return;
		reportNextResult = false;
		void showMessage({
			type: "warning",
			message: "Could not check for updates",
			detail: error.message,
		});
	});
	check();
	setInterval(check, CHECK_INTERVAL_MS);
}

export function updateMenuItem(): MenuItemConstructorOptions {
	switch (status.state) {
		case "checking":
			return { label: "Checking for updates…", enabled: false };
		case "downloading":
			return { label: `Downloading Harnesst ${status.version}…`, enabled: false };
		case "ready":
			return {
				label: `Restart to install Harnesst ${status.version}`,
				click: () => {
					void installUpdate();
				},
			};
		case "idle":
			return {
				label: "Check for updates…",
				enabled: app.isPackaged,
				click: () => {
					reportNextResult = true;
					check();
				},
			};
	}
}
