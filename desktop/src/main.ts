import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
	app,
	BrowserWindow,
	dialog,
	type IpcMainInvokeEvent,
	ipcMain,
	Menu,
	type MenuItem,
	type MenuItemConstructorOptions,
	Notification,
	nativeTheme,
	session,
	shell,
} from "electron";
import { parseBackendEnv, savedBackendEnv } from "./backend-env";
import { browserHost } from "./browser";
import { ComputerBridge } from "./computer";
import { type Mode, normalizeServerUrl, readConfig, updateConfig } from "./config";
import { launcherLocale, roleLabel, startLanguage, t } from "./i18n";
import { requestLocalNetworkAccess } from "./local-network";
import { applyNavigationPolicy, restrictPermissions } from "./navigation";
import { dataDir, logsDir, preloadPath, staticDir } from "./paths";
import { delay } from "./processes";
import { appSession } from "./session";
import { LocalStack, type StartStep, type StopStep } from "./stack";
import { installOnQuit, readyUpdateVersion, startUpdater, updateMenuItem } from "./updater";

/** How the last update restart went, told once on the next start. */
type UpdateOutcome = { version: string; installed: boolean };

type LauncherState =
	| { view: "choose"; serverUrl?: string; error?: string }
	| {
			view: "starting";
			step: StartStep | "session";
			firstLaunch: boolean;
			update?: UpdateOutcome;
	  }
	| { view: "starting"; step: "remote"; serverUrl: string; update?: UpdateOutcome }
	| { view: "updating"; version: string; step: StopStep | "install"; local: boolean; reopens: boolean }
	| { view: "failed"; message: string; mode: Mode };

let launcher: BrowserWindow | null = null;
let appWindow: BrowserWindow | null = null;
let stack: LocalStack | null = null;
let computer: ComputerBridge | null = null;
let appOrigin: string | null = null;
let state: LauncherState = { view: "choose" };
let quitting = false;
let appQuitting = false;
let lastSessionRestore = 0;
let updateOutcome: UpdateOutcome | undefined;

const isMac = process.platform === "darwin";
// Squirrel names its installer job after the bundle id (electron-builder appId).
const SHIPIT_LABEL = "app.harnesst.desktop.ShipIt";
const INSTALL_GRACE_MS = 5 * 60 * 1000;
// The NSIS installer first uninstalls the old version, then extracts ~36k
// files: five minutes or more on a slow disk.
const WINDOWS_INSTALL_GRACE_MS = 15 * 60 * 1000;
// Right before exiting, the installer starts the app it installed.
const WINDOWS_INSTALLER_EXIT_WAIT_MS = 5000;
// Windows and macOS read it from the executable / bundle; Linux window
// managers only know the icon a window is given.
const windowIcon = process.platform === "linux" ? path.join(staticDir, "icon.png") : undefined;

// Identity providers (Google in particular) refuse to sign in inside what
// they detect as an embedded browser.
app.userAgentFallback = app.userAgentFallback
	.replace(/ Electron\/\S+/, "")
	.replace(/ (Harnesst|harnesst-desktop)\/\S+/i, "");

function setState(next: LauncherState): void {
	state = next;
	launcher?.webContents.send("launcher:state", next);
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function showLauncher(): BrowserWindow {
	if (launcher && !launcher.isDestroyed()) {
		launcher.show();
		launcher.focus();
		return launcher;
	}
	launcher = new BrowserWindow({
		width: 920,
		height: 620,
		minWidth: 560,
		minHeight: 560,
		maximizable: false,
		fullscreenable: false,
		title: "Harnesst",
		icon: windowIcon,
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#0c0c0c" : "#eeeeec",
		show: false,
		webPreferences: {
			preload: preloadPath,
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
		},
	});
	launcher.removeMenu();
	launcher.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	launcher.webContents.on("will-navigate", (event) => {
		event.preventDefault();
	});
	launcher.once("ready-to-show", () => launcher?.show());
	launcher.on("closed", () => {
		launcher = null;
	});
	void launcher.loadFile(path.join(staticDir, "launcher.html"));
	return launcher;
}

function closeLauncher(): void {
	if (launcher && !launcher.isDestroyed()) launcher.close();
}

function createAppWindow(mode: Mode): BrowserWindow {
	const win = new BrowserWindow({
		width: 1360,
		height: 880,
		minWidth: 900,
		minHeight: 600,
		title: "Harnesst",
		icon: windowIcon,
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#0c0c0c" : "#eeeeec",
		show: false,
		webPreferences: {
			session: appSession(mode),
			preload: preloadPath,
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			spellcheck: true,
		},
	});
	applyNavigationPolicy(win.webContents, () => appOrigin);
	restrictPermissions(win.webContents.session, () => appOrigin);
	if (mode === "local") {
		win.webContents.on("did-navigate", (_event, url) => {
			if (new URL(url).pathname === "/auth") void restoreLocalSession(win, url);
		});
	}
	// macOS keeps the app running without windows: hide instead, so the page
	// stays connected and its notifications keep coming.
	win.on("close", (event) => {
		if (isMac && !appQuitting) {
			event.preventDefault();
			win.hide();
		}
	});
	win.on("closed", () => {
		if (appWindow === win) appWindow = null;
	});
	appWindow = win;
	browserHost.setWindow(win);
	return win;
}

function showAppWindow(win: BrowserWindow): void {
	win.show();
	win.focus();
	closeLauncher();
	updateOutcome = undefined;
}

function takeUpdateOutcome(): UpdateOutcome | undefined {
	const { installingVersion } = readConfig();
	if (!installingVersion) return undefined;
	updateConfig({ installingVersion: undefined, installRequestedAt: undefined });
	return { version: installingVersion, installed: installingVersion === app.getVersion() };
}

/**
 * The version Squirrel's installer is still putting in place, if any. It
 * verifies the new bundle for a minute or two with no window on screen, and
 * gives up if the app is opened meanwhile. Past the grace period a failing
 * installer (which launchd keeps restarting) must not stop the app from opening.
 */
function pendingMacInstall(): string | undefined {
	const { installingVersion, installRequestedAt } = readConfig();
	if (!installingVersion || installingVersion === app.getVersion()) return undefined;
	if (!installRequestedAt || Date.now() - installRequestedAt > INSTALL_GRACE_MS) return undefined;
	try {
		execFileSync("pgrep", ["-f", SHIPIT_LABEL], { stdio: "ignore" });
		return installingVersion;
	} catch {
		return undefined;
	}
}

/** Whether the NSIS installer electron-updater downloaded for this version is running. */
function windowsInstallerRunning(version: string): boolean {
	const tasklist = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tasklist.exe");
	try {
		const output = execFileSync(tasklist, ["/FI", `IMAGENAME eq Harnesst-${version}-win-*`, "/FO", "CSV", "/NH"], {
			encoding: "utf8",
			windowsHide: true,
		});
		return output.toLowerCase().includes(`"harnesst-${version}-win-`);
	} catch {
		return false;
	}
}

/**
 * The version the NSIS installer is still putting in place, if any. Opened
 * meanwhile, the app runs from a half-removed or half-extracted folder (its
 * PostgreSQL binaries may not be there yet), and the installer kills it.
 */
async function pendingWindowsInstall(): Promise<string | undefined> {
	const { installingVersion, installRequestedAt } = readConfig();
	if (!installingVersion || !installRequestedAt) return undefined;
	if (Date.now() - installRequestedAt > WINDOWS_INSTALL_GRACE_MS) return undefined;
	const deadline = Date.now() + WINDOWS_INSTALLER_EXIT_WAIT_MS;
	while (windowsInstallerRunning(installingVersion)) {
		if (Date.now() > deadline) return installingVersion;
		await delay(500);
	}
	return undefined;
}

async function pendingInstall(): Promise<string | undefined> {
	if (isMac) return pendingMacInstall();
	if (process.platform === "win32") return pendingWindowsInstall();
	return undefined;
}

/** Opened mid-install: say so, then get out of the installer's way. */
function yieldToInstaller(version: string): void {
	appQuitting = true;
	quitting = true;
	showLauncher();
	// Squirrel reopens the app; the NSIS installer only does after "Restart now".
	setState({ view: "updating", version, step: "install", local: false, reopens: isMac });
	setTimeout(() => app.quit(), 4000);
}

/** Restart to update: the launcher shows each step until the installer takes over. */
async function prepareUpdateInstall(version: string): Promise<void> {
	appQuitting = true;
	quitting = true;
	updateConfig({ installingVersion: version, installRequestedAt: Date.now() });
	const local = stack !== null;
	// Launcher first: closing the last window quits the app on Windows and Linux.
	showLauncher();
	appWindow?.destroy();
	appWindow = null;
	setState({ view: "updating", version, step: local ? "server" : "install", local, reopens: true });
	const running = stack;
	stack = null;
	const bridge = computer;
	computer = null;
	await bridge?.stop();
	await running?.stop((step) => setState({ view: "updating", version, step, local, reopens: true }));
	setState({ view: "updating", version, step: "install", local, reopens: true });
	// The installer runs once the app has quit, with no window of its own.
	if (Notification.isSupported()) {
		new Notification({
			title: t("update.installingTitle", { version }),
			body: t("update.installingBody"),
		}).show();
	}
}

/** The proxy sent the window to /auth: the session expired or was cleared. */
async function restoreLocalSession(win: BrowserWindow, url: string): Promise<void> {
	if (!stack || !appOrigin) return;
	if (Date.now() - lastSessionRestore < 5000) {
		await fail("local", t("start.sessionFailed"));
		return;
	}
	lastSessionRestore = Date.now();
	const params = new URL(url).searchParams;
	const next = params.get("returnTo") ?? params.get("next") ?? "/";
	const target = next.startsWith("/") && !next.startsWith("//") ? next : "/";
	try {
		await stack.openSession(win.webContents.session);
		await win.loadURL(new URL(target, appOrigin).toString());
	} catch (error) {
		await fail("local", message(error));
	}
}

async function stopLocal(): Promise<void> {
	browserHost.closeAll();
	const running = stack;
	stack = null;
	const bridge = computer;
	computer = null;
	await Promise.all([running?.stop(), bridge?.stop()]);
}

/** Offer this computer to the remote server's runs, once the user is signed in there. */
function connectComputer(win: BrowserWindow, serverUrl: string): void {
	const bridge = new ComputerBridge(serverUrl, win.webContents.session);
	computer = bridge;
	const ensure = () => {
		if (computer === bridge) bridge.ensure();
	};
	win.webContents.on("did-navigate", ensure);
	win.webContents.on("did-navigate-in-page", ensure);
	ensure();
}

async function fail(mode: Mode, reason: string): Promise<void> {
	if (quitting) return;
	showLauncher();
	appWindow?.destroy();
	appWindow = null;
	appOrigin = null;
	await stopLocal();
	setState({ view: "failed", message: reason, mode });
}

/** Restart the local server, e.g. to apply Settings › Advanced, then reopen `returnTo`. */
async function restartLocal(returnTo: string): Promise<void> {
	if (quitting || !stack) return;
	showLauncher();
	appWindow?.destroy();
	appWindow = null;
	appOrigin = null;
	await launchLocal(returnTo);
}

async function launchLocal(returnTo = "/"): Promise<void> {
	showLauncher();
	const firstLaunch = !fs.existsSync(path.join(dataDir, "postgres"));
	const update = updateOutcome;
	setState({ view: "starting", step: "database", firstLaunch, update });
	await stopLocal();
	const local = new LocalStack((reason) => {
		if (stack === local) void fail("local", reason);
	});
	stack = local;
	try {
		await local.start((step) => setState({ view: "starting", step, firstLaunch, update }));
		setState({ view: "starting", step: "session", firstLaunch, update });
		appOrigin = local.origin;
		const win = createAppWindow("local");
		const { needsModelSetup } = await local.openSession(win.webContents.session);
		await win.loadURL(new URL(needsModelSetup ? "/onboarding/models" : returnTo, local.origin).toString());
		showAppWindow(win);
		requestLocalNetworkAccess();
	} catch (error) {
		if (stack === local) await fail("local", message(error));
	}
}

async function launchRemote(serverUrl: string): Promise<void> {
	showLauncher();
	setState({ view: "starting", step: "remote", serverUrl, update: updateOutcome });
	await stopLocal();
	try {
		await fetch(serverUrl, { signal: AbortSignal.timeout(15_000) });
	} catch {
		await fail("remote", t("start.unreachable", { url: serverUrl }));
		return;
	}
	appOrigin = new URL(serverUrl).origin;
	const win = createAppWindow("remote");
	win.webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
		if (isMainFrame && code !== -3) {
			void fail("remote", t("start.loadFailed", { url: serverUrl, reason: description }));
		}
	});
	try {
		await win.loadURL(serverUrl);
		showAppWindow(win);
		connectComputer(win, serverUrl);
	} catch (error) {
		await fail("remote", message(error));
	}
}

function launch(): void {
	const config = readConfig();
	if (config.mode === "local") {
		void launchLocal();
	} else if (config.mode === "remote" && config.serverUrl) {
		void launchRemote(config.serverUrl);
	} else {
		showLauncher();
		setState({ view: "choose", serverUrl: config.serverUrl });
	}
}

async function chooseMode(): Promise<void> {
	showLauncher();
	appWindow?.destroy();
	appWindow = null;
	appOrigin = null;
	await stopLocal();
	updateConfig({ mode: undefined });
	setState({ view: "choose", serverUrl: readConfig().serverUrl });
}

function fromLauncher(event: IpcMainInvokeEvent): boolean {
	return event.senderFrame?.url.startsWith("file://") === true;
}

/** The app page itself, local or remote: its main frame, on the app's origin. */
function fromAppPage(event: IpcMainInvokeEvent): boolean {
	const frame = event.senderFrame;
	if (!appWindow || event.sender !== appWindow.webContents || !appOrigin || !frame) return false;
	if (frame !== event.sender.mainFrame) return false;
	try {
		return new URL(frame.url).origin === appOrigin;
	} catch {
		return false;
	}
}

/** The local app's page: only it may change how the local server starts. */
function fromLocalAppPage(event: IpcMainInvokeEvent): boolean {
	return stack !== null && fromAppPage(event);
}

function registerSettingsIpc(): void {
	ipcMain.handle("settings:get", (event) => {
		if (!fromLocalAppPage(event) || !stack) return null;
		return {
			saved: savedBackendEnv(readConfig().backendEnv),
			applied: stack.appliedBackendEnv,
		};
	});
	ipcMain.handle("settings:save", (event, value: unknown) => {
		if (!fromLocalAppPage(event)) return null;
		const parsed = parseBackendEnv(value);
		if ("error" in parsed) return parsed;
		updateConfig({ backendEnv: parsed.env });
		return { saved: parsed.env };
	});
	ipcMain.handle("settings:restart", (event, value: unknown) => {
		if (!fromLocalAppPage(event)) return false;
		const returnTo = typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";
		// After the reply: the restart closes the window that asked for it.
		setImmediate(() => {
			void restartLocal(returnTo);
		});
		return true;
	});
	// A local codebase is a folder on this computer, which only the local
	// server can reach.
	ipcMain.handle("folders:choose", async (event) => {
		if (!fromLocalAppPage(event)) return null;
		const owner = BrowserWindow.fromWebContents(event.sender);
		const options = { properties: ["openDirectory" as const, "createDirectory" as const] };
		const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
		return result.canceled ? null : (result.filePaths[0] ?? null);
	});
}

function registerLauncherIpc(): void {
	ipcMain.handle("launcher:get-state", (event) => (fromLauncher(event) ? state : null));
	ipcMain.handle("launcher:get-locale", (event) => (fromLauncher(event) ? launcherLocale() : null));
	ipcMain.handle("launcher:choose-local", (event) => {
		if (!fromLauncher(event)) return;
		updateConfig({ mode: "local" });
		void launchLocal();
	});
	ipcMain.handle("launcher:choose-remote", (event, value: unknown) => {
		if (!fromLauncher(event)) return;
		const serverUrl = typeof value === "string" ? normalizeServerUrl(value) : null;
		if (!serverUrl) {
			return { error: t("start.invalidServerUrl") };
		}
		updateConfig({ mode: "remote", serverUrl });
		void launchRemote(serverUrl);
		return {};
	});
	ipcMain.handle("launcher:retry", (event) => {
		if (fromLauncher(event)) launch();
	});
	ipcMain.handle("launcher:change-mode", (event) => {
		if (fromLauncher(event)) void chooseMode();
	});
	ipcMain.handle("launcher:show-logs", (event) => {
		if (fromLauncher(event)) void shell.openPath(logsDir);
	});
}

function localizedItem(item: MenuItem): MenuItemConstructorOptions {
	if (item.type === "separator") return { type: "separator" };
	return {
		role: item.role ?? undefined,
		label: roleLabel(item.label),
		submenu: item.submenu?.items.map(localizedItem),
	};
}

/** Electron's own item for `role` (with its platform's submenu), in the app's language. */
function roleItem(role: NonNullable<MenuItemConstructorOptions["role"]>): MenuItemConstructorOptions {
	return localizedItem(Menu.buildFromTemplate([{ role }]).items[0]);
}

function buildMenu(): void {
	const appMenu: MenuItemConstructorOptions = {
		label: app.name,
		submenu: [
			roleItem("about"),
			updateMenuItem(),
			{ type: "separator" },
			roleItem("services"),
			{ type: "separator" },
			roleItem("hide"),
			roleItem("hideOthers"),
			roleItem("unhide"),
			{ type: "separator" },
			roleItem("quit"),
		],
	};
	const template: MenuItemConstructorOptions[] = [
		...(isMac ? [appMenu] : []),
		{
			label: t("menu.file"),
			submenu: [
				{
					label: t("menu.chooseMode"),
					click: () => {
						void chooseMode();
					},
				},
				{
					label: t("menu.openLogs"),
					click: () => {
						fs.mkdirSync(logsDir, { recursive: true });
						void shell.openPath(logsDir);
					},
				},
				{ type: "separator" },
				roleItem(isMac ? "close" : "quit"),
			],
		},
		roleItem("editMenu"),
		roleItem("viewMenu"),
		roleItem("windowMenu"),
		{
			role: "help",
			label: t("role.help"),
			submenu: [
				{
					label: t("menu.github"),
					click: () => {
						void shell.openExternal("https://github.com/jr-k/harnesst");
					},
				},
				...(isMac ? [] : [{ type: "separator" as const }, updateMenuItem()]),
			],
		},
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function languageChanged(): void {
	buildMenu();
	launcher?.webContents.send("launcher:locale", launcherLocale());
}

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	// Windows attributes notifications to the Start menu shortcut with this id
	// (the installer's appId); without it they show up as Electron's.
	if (process.platform === "win32") app.setAppUserModelId("app.harnesst.desktop");
	app.on("second-instance", () => {
		const win = appWindow ?? launcher;
		if (!win) return;
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
	});

	// While shutting down or installing an update, the app quits by itself once
	// the local stack is stopped: quitting here would skip that.
	app.on("window-all-closed", () => {
		if (!isMac && !quitting) app.quit();
	});

	app.on("activate", () => {
		if (quitting) return;
		if (appWindow && !appWindow.isVisible()) {
			appWindow.show();
			return;
		}
		if (BrowserWindow.getAllWindows().length > 0) return;
		if (stack && appOrigin) {
			const win = createAppWindow("local");
			void win.loadURL(appOrigin).then(() => showAppWindow(win));
		} else {
			launch();
		}
	});

	// Stop the local stack before exiting: the backend writes its final Redis
	// snapshot on the way out, and PostgreSQL shuts down cleanly.
	// A downloaded update is installed on the way out, only once the stack is
	// down: the installer kills whatever still runs from the install folder.
	app.on("before-quit", (event) => {
		appQuitting = true;
		if (quitting) return;
		const update = readyUpdateVersion();
		if (!stack && !update) return;
		event.preventDefault();
		quitting = true;
		void stopLocal().finally(() => {
			if (update) {
				updateConfig({ installingVersion: update, installRequestedAt: Date.now() });
				installOnQuit();
			}
			app.quit();
		});
	});

	void app.whenReady().then(async () => {
		session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
			callback(false);
		});
		registerLauncherIpc();
		registerSettingsIpc();
		await browserHost.start(fromAppPage);
		await startLanguage(languageChanged);
		buildMenu();
		const installing = await pendingInstall();
		if (installing) {
			yieldToInstaller(installing);
			return;
		}
		updateOutcome = takeUpdateOutcome();
		launch();
		startUpdater({
			onStatusChange: buildMenu,
			// The installer quits the app itself; the local stack must be down
			// first, as on a regular quit.
			beforeInstall: prepareUpdateInstall,
		});
	});
}
