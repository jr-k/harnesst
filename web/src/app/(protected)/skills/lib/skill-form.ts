/**
 * The SKILL.md document is the editor's single source of truth — what the
 * API stores and the model reads. These helpers let the editor offer a form
 * (name, description, body) over that document without a YAML library: the
 * two required keys are split out of the frontmatter, every other line of it
 * is carried through verbatim, and a document whose frontmatter cannot be
 * round-tripped safely (folded scalars, nested mappings…) is edited raw.
 */

import { getActiveLocale, getTranslator } from "@/i18n/translator";
import type { SkillFile } from "@/types/skills";
import {
	SKILL_DESCRIPTION_MAX,
	SKILL_NAME_MAX,
	isValidSkillName,
} from "@/types/skills";

export interface SkillFields {
	name: string;
	description: string;
	/** Frontmatter lines other than `name:` / `description:`, verbatim. */
	extra: string[];
	/** The markdown after the frontmatter. */
	body: string;
}

// The blank line `composeSkillMarkdown` writes after the closing `---` is
// the separator, not the first line of the body: consume it here too, or
// the form shows a leading blank line that cannot be deleted (removing it
// composes a byte-identical document, so the split puts it straight back).
const FRONTMATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)\n?([\s\S]*)$/;
// `key: value` on one line. Anything else (a folded `>` / `|` scalar, a
// nested mapping, a list) means the document is not ours to rewrite.
const SIMPLE_LINE = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/;

/**
 * Split a SKILL.md into editable fields, or `null` when a top-level line
 * uses YAML the editor cannot round-trip (a folded scalar, a flow
 * collection…) — the editor then shows the document read-only and says so.
 */
export function splitSkillMarkdown(content: string): SkillFields | null {
	const match = FRONTMATTER.exec(content.replace(/\r\n/g, "\n"));
	if (!match) return null;
	const fields: SkillFields = { name: "", description: "", extra: [], body: match[2] };
	for (const line of match[1].split("\n")) {
		// Blank lines, comments and indented lines (the inside of a nested
		// block such as `metadata:`) are carried through verbatim, in order,
		// so the block stays intact under its parent key.
		if (!line.trim() || line.trimStart().startsWith("#") || /^\s/.test(line)) {
			fields.extra.push(line);
			continue;
		}
		const pair = SIMPLE_LINE.exec(line);
		if (!pair) return null;
		const [, key, raw] = pair;
		const value = unquote(raw.trim());
		if (value === null) return null;
		if (key === "name") fields.name = value;
		else if (key === "description") fields.description = value;
		else fields.extra.push(line);
	}
	return fields;
}

/**
 * The markdown after the frontmatter, whatever the frontmatter holds — for
 * rendering a document the form cannot edit (nested `metadata`, folded
 * scalars…). `null` when there is no frontmatter block at all.
 */
export function skillBody(content: string): string | null {
	const match = FRONTMATTER.exec(content.replace(/\r\n/g, "\n"));
	return match ? match[2] : null;
}

/** Rebuild the document; the inverse of `splitSkillMarkdown`. */
export function composeSkillMarkdown(fields: SkillFields): string {
	const lines = [
		`name: ${yamlScalar(fields.name)}`,
		`description: ${yamlScalar(fields.description)}`,
		...fields.extra,
	];
	return `---\n${lines.join("\n")}\n---\n\n${fields.body.replace(/^\n+/, "")}`;
}

/**
 * Quote a value whenever YAML could read it as anything but this string:
 * indicators, a leading/trailing space, an empty value, a `key: value`
 * shape, or a word YAML types (`yes`, `null`, `1.5`…).
 */
export function yamlScalar(value: string): string {
	const plainSafe =
		value !== "" &&
		!/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(value) &&
		!/\s$/.test(value) &&
		!/:\s|\s#/.test(value) &&
		!/^(?:true|false|yes|no|on|off|null|~|[-+]?(?:\d[\d_]*)?\.?\d+(?:e[-+]?\d+)?|0x[0-9a-f]+|[-+]?\.(?:inf|nan))$/i.test(
			value,
		);
	if (plainSafe) return value;
	return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * The string a simple `key: value` line holds: plain, or double/single
 * quoted with the quotes removed. `null` when the value uses a YAML feature
 * this parser does not handle (folded scalars, flow collections, anchors…).
 */
function unquote(raw: string): string | null {
	if (raw === "") return "";
	if (raw.startsWith('"')) {
		if (!raw.endsWith('"') || raw.length < 2) return null;
		try {
			return JSON.parse(raw) as string;
		} catch {
			return null;
		}
	}
	if (raw.startsWith("'")) {
		if (!raw.endsWith("'") || raw.length < 2) return null;
		return raw.slice(1, -1).replace(/''/g, "'");
	}
	if (/^[>|[{&*!]/.test(raw)) return null;
	// A trailing comment is dropped by YAML too; keep the value only.
	return raw.replace(/\s+#.*$/, "");
}

export function skillNameError(name: string): string | null {
	const t = getTranslator("skills.validation");
	if (!name) return t("nameRequired");
	if (name.length > SKILL_NAME_MAX) return t("tooLong", { max: SKILL_NAME_MAX });
	if (!isValidSkillName(name)) {
		return t("nameFormat");
	}
	return null;
}

export function skillDescriptionError(description: string): string | null {
	const t = getTranslator("skills.validation");
	if (!description.trim()) return t("descriptionRequired");
	if (description.length > SKILL_DESCRIPTION_MAX) {
		return t("tooLong", { max: SKILL_DESCRIPTION_MAX });
	}
	return null;
}

/** Byte size of a file's content, shown next to it in the viewer. */
export function skillFileSize(file: SkillFile): number {
	if (file.encoding === "base64") {
		const padding = (file.content.match(/=+$/) ?? [""])[0].length;
		return Math.floor((file.content.length * 3) / 4) - padding;
	}
	return new TextEncoder().encode(file.content).length;
}

export function formatBytes(size: number): string {
	const t = getTranslator("skills.bytes");
	if (size < 1024) return t("b", { size });
	const oneDecimal = new Intl.NumberFormat(getActiveLocale(), {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	if (size < 1024 * 1024) return t("kb", { size: oneDecimal.format(size / 1024) });
	return t("mb", { size: oneDecimal.format(size / (1024 * 1024)) });
}
