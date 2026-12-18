/**
 * The desktop shell's native folder picker, for adding a local codebase.
 * Shells from before codebases do not expose `window.harnesstShell.folders`.
 */
interface ShellFolders {
	choose: () => Promise<string | null>;
}

function shellFolders(): ShellFolders | null {
	if (typeof window === "undefined") return null;
	const shell = (window as { harnesstShell?: { folders?: ShellFolders } })
		.harnesstShell;
	return shell?.folders ?? null;
}

export function canChooseFolder(): boolean {
	return shellFolders() !== null;
}

/** The chosen folder's absolute path, or null when cancelled. */
export async function chooseFolder(): Promise<string | null> {
	const folders = shellFolders();
	return folders ? folders.choose() : null;
}
