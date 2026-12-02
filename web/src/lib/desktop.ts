/**
 * Set at build time for the desktop app's bundle (`NEXT_PUBLIC_HARNESST_DESKTOP=1`).
 * The app then has a single local user whose session the desktop shell opens:
 * no sign-in, no account recovery, no users, teams or sharing.
 */
export const isDesktop = process.env.NEXT_PUBLIC_HARNESST_DESKTOP === "1";

/**
 * Whether this page runs in the desktop app's window, local or connected to a
 * server (whose bundle is the regular one). The shell's preload sets the flag.
 */
export function inDesktopShell(): boolean {
	return typeof window !== "undefined" && "harnesstShell" in window;
}
