import { useSyncExternalStore } from "react";

import { inDesktopShell, isDesktop } from "@/lib/desktop";

function subscribe(): () => void {
	return () => {};
}

/** `inDesktopShell()` for rendering: the desktop bundle always runs in the shell. */
export function useDesktopShell(): boolean {
	return useSyncExternalStore(subscribe, inDesktopShell, () => isDesktop);
}
