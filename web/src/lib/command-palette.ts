import { matchesQuery } from "@/lib/quick-search";

export const PALETTE_SECTIONS = [
	"conversations",
	"projects",
	"agents",
	"triggers",
	"mcpServers",
	"skills",
	"code",
] as const;
export type PaletteSection = (typeof PALETTE_SECTIONS)[number];

const SECTION_ROUTES: [RegExp, PaletteSection][] = [
	[/^\/agents\/[^/]+\/chat(\/|$)/, "conversations"],
	[/^\/agents(\/|$)/, "agents"],
	[/^\/projects(\/|$)/, "projects"],
	[/^\/triggers(\/|$)/, "triggers"],
	[/^\/mcp-servers(\/|$)/, "mcpServers"],
	[/^\/skills(\/|$)/, "skills"],
	[/^\/code(\/|$)/, "code"],
];

/** The section a page belongs to, listed first in its palette. */
export function paletteSection(pathname: string): PaletteSection | null {
	return SECTION_ROUTES.find(([route]) => route.test(pathname))?.[1] ?? null;
}

/** Every section, the browsed one first. */
export function orderedSections(current: PaletteSection | null): PaletteSection[] {
	if (!current) return [...PALETTE_SECTIONS];
	return [current, ...PALETTE_SECTIONS.filter((section) => section !== current)];
}

/** The items matching the query, those matched by their name alone first. */
export function rankMatches<T extends { name: string; keywords?: string | null }>(
	query: string,
	items: T[],
): T[] {
	const byName: T[] = [];
	const byKeywords: T[] = [];
	for (const item of items) {
		if (matchesQuery(query, item.name)) byName.push(item);
		else if (matchesQuery(query, item.name, item.keywords)) byKeywords.push(item);
	}
	return [...byName, ...byKeywords];
}
