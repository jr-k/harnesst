import { describe, expect, it } from "vitest";
import {
	orderedSections,
	PALETTE_SECTIONS,
	paletteSection,
	rankMatches,
} from "@/lib/command-palette";

describe("paletteSection", () => {
	it("tells a conversation from its agent", () => {
		expect(paletteSection("/agents/a1/chat/t1")).toBe("conversations");
		expect(paletteSection("/agents/a1")).toBe("agents");
		expect(paletteSection("/mcp-servers/s1")).toBe("mcpServers");
		expect(paletteSection("/settings")).toBeNull();
	});
});

describe("orderedSections", () => {
	it("puts the browsed section first and keeps every other one", () => {
		const sections = orderedSections("skills");
		expect(sections[0]).toBe("skills");
		expect([...sections].sort()).toEqual([...PALETTE_SECTIONS].sort());
	});
});

describe("rankMatches", () => {
	it("lists names before keywords, ignoring case and accents", () => {
		const items = [
			{ name: "Veille", keywords: "équipe RevOps" },
			{ name: "RevOps", keywords: null },
			{ name: "Autre", keywords: "" },
		];
		expect(rankMatches("revops", items).map((item) => item.name)).toEqual([
			"RevOps",
			"Veille",
		]);
		expect(rankMatches("equipe", items).map((item) => item.name)).toEqual(["Veille"]);
	});
});
