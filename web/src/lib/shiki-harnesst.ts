import type { ThemeRegistrationRaw } from "shiki";

/**
 * Harnesst as a syntax theme — the dark panel the login showcase, the
 * landing terminal and the editor console already use, so code in the app
 * reads as one surface instead of borrowing VS Code's palette.
 *
 * Every colour here is a `--hn-*` token from `globals.css`, kept as a
 * literal because shiki resolves themes before the browser has any CSS: it
 * needs real colours, not `var(...)`. If those tokens move, move these.
 *
 *   panel      #111111  background (`--hn-panel`)
 *   body       #d4d4d4  plain text  (`--hn-panel-body`)
 *   terminal   #e38f57  keywords, types, headings (`--hn-panel-terminal`, Abricot)
 *   success    #f3d97b  strings (`--hn-miel`)
 *   attention  #e38f57  numbers, constants, attributes (`--hn-panel-attention`, Abricot)
 *   button     #fafafa  function names — the brightest step (`--hn-panel-button`)
 *   dim        #8a8a8a  comments and punctuation (`--hn-panel-dim`)
 *
 * The palette is five hues on purpose. Code here is read, not written, so it
 * is grouped coarsely — what a thing *is* (ocre), what it *says* (miel),
 * what it *counts* (abricot) — rather than split into the twenty scopes a
 * writing theme wants.
 */

const PANEL = "#111111";
const BODY = "#d4d4d4";
const TERMINAL = "#e38f57";
const SUCCESS = "#f3d97b";
const ATTENTION = "#e38f57";
const BUTTON = "#fafafa";
const DIM = "#8a8a8a";

export const HARNESST_CODE_THEME: ThemeRegistrationRaw = {
	name: "harnesst",
	type: "dark",
	colors: {
		"editor.background": PANEL,
		"editor.foreground": BODY,
	},
	settings: [
		{ settings: { background: PANEL, foreground: BODY } },
		{
			scope: ["comment", "punctuation.definition.comment"],
			settings: { foreground: DIM, fontStyle: "italic" },
		},
		{
			scope: [
				"string",
				"string.quoted",
				"constant.other.symbol",
				"punctuation.definition.string",
			],
			settings: { foreground: SUCCESS },
		},
		{
			scope: [
				"constant.numeric",
				"constant.language",
				"constant.character",
				"keyword.other.unit",
				"entity.other.attribute-name",
			],
			settings: { foreground: ATTENTION },
		},
		{
			scope: [
				"keyword",
				"storage",
				"storage.type",
				"storage.modifier",
				"keyword.control",
				"keyword.operator.new",
				"variable.language",
			],
			settings: { foreground: TERMINAL },
		},
		{
			scope: [
				"entity.name.type",
				"entity.name.class",
				"support.type",
				"support.class",
				"entity.name.tag",
			],
			settings: { foreground: TERMINAL },
		},
		{
			scope: ["entity.name.function", "support.function", "meta.function-call"],
			settings: { foreground: BUTTON },
		},
		{
			scope: ["variable", "variable.parameter", "meta.definition.variable"],
			settings: { foreground: BODY },
		},
		{
			scope: ["punctuation", "meta.brace", "keyword.operator"],
			settings: { foreground: DIM },
		},
		// Markdown: a SKILL.md or a reference doc is the common case here.
		{ scope: ["markup.heading", "entity.name.section"], settings: { foreground: TERMINAL, fontStyle: "bold" } },
		{ scope: ["markup.bold"], settings: { fontStyle: "bold" } },
		{ scope: ["markup.italic"], settings: { fontStyle: "italic" } },
		{ scope: ["markup.inline.raw", "markup.fenced_code"], settings: { foreground: SUCCESS } },
		{ scope: ["markup.underline.link", "string.other.link"], settings: { foreground: ATTENTION } },
		{ scope: ["markup.list", "punctuation.definition.list"], settings: { foreground: DIM } },
		{ scope: ["invalid"], settings: { foreground: ATTENTION } },
	],
};
