import type * as React from "react";

interface ShortcutCandidate {
	label?: React.ReactNode;
	destructive?: boolean;
}

function letterFor(label: string, taken: Set<string>): string | null {
	const lower = label
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
	const initials = lower.split(/\s+/).map((word) => word.charAt(0));
	const letter = [...initials, ...lower].find(
		(char) => /^[a-z]$/.test(char) && !taken.has(char),
	);
	return letter ?? null;
}

/**
 * One distinct letter per text item, preferring word initials. Destructive
 * items pick first, so "Delete" keeps D next to "Duplicate". Letters come from
 * `toSource(label)`, the English text, so they stay the same in every language.
 */
export function assignMenuShortcuts(
	items: (ShortcutCandidate | null)[],
	toSource: (label: string) => string = (label) => label,
): (string | null)[] {
	const taken = new Set<string>();
	const letters: (string | null)[] = items.map(() => null);
	const order = items
		.map((item, index) => ({ item, index }))
		.sort((a, b) => Number(!!b.item?.destructive) - Number(!!a.item?.destructive));
	for (const { item, index } of order) {
		if (typeof item?.label !== "string") continue;
		const letter = letterFor(toSource(item.label), taken);
		if (!letter) continue;
		taken.add(letter);
		letters[index] = letter;
	}
	return letters;
}

export function menuShortcutProps(letter: string | null | undefined) {
	return letter
		? { "data-menu-shortcut": letter, "aria-keyshortcuts": letter.toUpperCase() }
		: {};
}

/** Activates the item whose letter was pressed, instead of only focusing it. */
export function handleMenuShortcutKeyDown(event: React.KeyboardEvent<HTMLElement>) {
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (!/^[a-z]$/i.test(event.key)) return;
	// Keys from a portalled submenu bubble here too: look in the menu that has focus.
	const menu =
		(event.target as HTMLElement).closest<HTMLElement>('[role="menu"]') ??
		event.currentTarget;
	const item = menu.querySelector<HTMLElement>(
		`[data-menu-shortcut="${event.key.toLowerCase()}"]:not([data-disabled])`,
	);
	if (!item) return;
	event.preventDefault();
	item.click();
}
