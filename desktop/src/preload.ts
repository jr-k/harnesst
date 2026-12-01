import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

// Only the bundled launcher page talks to the main process; the app itself,
// local or remote, never gets this bridge.
if (location.protocol === "file:") {
	contextBridge.exposeInMainWorld("harnesstDesktop", {
		getState: () => ipcRenderer.invoke("launcher:get-state"),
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
	});
}
