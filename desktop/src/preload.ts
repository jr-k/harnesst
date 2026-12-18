import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

// The bundled launcher page drives the app's start. The app itself, local or
// remote, learns that it runs in the desktop app (it then shows system
// notifications itself, Electron having no Web Push) and places the browser
// an agent drives next to a conversation (`browser.ts`).
if (location.protocol === "file:") {
	contextBridge.exposeInMainWorld("harnesstDesktop", {
		getState: () => ipcRenderer.invoke("launcher:get-state"),
		getLocale: () => ipcRenderer.invoke("launcher:get-locale"),
		chooseLocal: () => ipcRenderer.invoke("launcher:choose-local"),
		chooseRemote: (url: string) => ipcRenderer.invoke("launcher:choose-remote", url),
		retry: () => ipcRenderer.invoke("launcher:retry"),
		changeMode: () => ipcRenderer.invoke("launcher:change-mode"),
		showLogs: () => ipcRenderer.invoke("launcher:show-logs"),
		onState: (listener: (state: unknown) => void) => {
			ipcRenderer.on("launcher:state", (_event: IpcRendererEvent, state: unknown) => {
				listener(state);
			});
		},
		onLocale: (listener: (locale: unknown) => void) => {
			ipcRenderer.on("launcher:locale", (_event: IpcRendererEvent, locale: unknown) => {
				listener(locale);
			});
		},
	});
} else {
	contextBridge.exposeInMainWorld("harnesstShell", {
		platform: process.platform,
		// Settings › Advanced: the local server's environment variables. The
		// main process only answers the local app's page.
		settings: {
			get: () => ipcRenderer.invoke("settings:get"),
			save: (env: Record<string, string>) => ipcRenderer.invoke("settings:save", env),
			restart: (returnTo: string) => ipcRenderer.invoke("settings:restart", returnTo),
		},
		folders: {
			choose: () => ipcRenderer.invoke("folders:choose"),
		},
		browser: {
			attach: (threadId: string, rect: unknown) => ipcRenderer.invoke("browser:attach", threadId, rect),
			state: (threadId: string) => ipcRenderer.invoke("browser:state", threadId),
			capture: (threadId: string) => ipcRenderer.invoke("browser:capture", threadId),
			command: (threadId: string, command: string, arg?: string) =>
				ipcRenderer.invoke("browser:command", threadId, command, arg),
			onState: (listener: (state: unknown) => void) => {
				const handler = (_event: IpcRendererEvent, state: unknown) => {
					listener(state);
				};
				ipcRenderer.on("browser:state", handler);
				return () => {
					ipcRenderer.removeListener("browser:state", handler);
				};
			},
		},
	});
}
