/**
 * The files coding agents read from a repository: Claude Code, Codex and the
 * conventions a custom harness may follow. Matched against the explorer's
 * file list, so nothing here touches the working copy.
 */

export type AgentFileSection = "claude" | "openai" | "common";

const CONVENTIONS = [
	["system", "SYSTEM.md"],
	["soul", "SOUL.md"],
	["user", "USER.md"],
	["tools", "TOOLS.md"],
	["plan", "PLAN.md"],
	["tasks", "TASKS.md"],
	["context", "CONTEXT.md"],
	["state", "STATE.md"],
	["architecture", "ARCHITECTURE.md"],
	["workflow", "WORKFLOW.md"],
	["security", "SECURITY.md"],
	["evals", "EVALS.md"],
	["lessons", "LESSONS.md"],
	["handoff", "HANDOFF.md"],
	["heartbeat", "HEARTBEAT.md"],
] as const;

export type AgentFileId =
	| "claudeMd"
	| "claudeLocalMd"
	| "claudeRules"
	| "claudeAgents"
	| "claudeCommands"
	| "claudeMemory"
	| "agentsOverride"
	| "memorySummary"
	| "references"
	| "agentsMd"
	| "memoryMd"
	| "skills"
	| (typeof CONVENTIONS)[number][0];

export interface AgentFileSpec {
	/** Key of the description in `code.agentFiles.items`. */
	id: AgentFileId;
	section: AgentFileSection;
	/** Harness conventions are listed apart from the files both vendors read. */
	convention?: boolean;
	/** How the entry reads in the list: a path or a glob. */
	label: string;
	/**
	 * A single well-known file: the row opens it, and "+" creates it at
	 * `newPath` right away. Otherwise the entry is a family of files and "+"
	 * asks for the new file's path.
	 */
	fixed: boolean;
	matches: (path: string, files: ReadonlySet<string>) => boolean;
	newPath: (files: readonly string[]) => string;
	template: (path: string) => string;
}

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const dirname = (path: string) => {
	const index = path.lastIndexOf("/");
	return index < 0 ? "" : path.slice(0, index);
};

const stem = (path: string) => basename(path).replace(/\.md$/i, "");

const titleCase = (value: string) =>
	value
		.replace(/[-_]+/g, " ")
		.replace(/\b\w/g, (letter) => letter.toUpperCase())
		.trim();

const heading = (path: string) => `# ${stem(path)}\n\n`;

/** A file every folder may carry, nearest one wins (CLAUDE.md, AGENTS.md). */
function nestedFile(
	id: AgentFileId,
	section: AgentFileSection,
	name: string,
	template: (path: string) => string = heading,
): AgentFileSpec {
	return {
		id,
		section,
		label: name,
		fixed: true,
		matches: (path) => basename(path) === name,
		newPath: () => name,
		template,
	};
}

function rootFile(
	id: AgentFileId,
	section: AgentFileSection,
	name: string,
	options: { convention?: boolean; template?: (path: string) => string } = {},
): AgentFileSpec {
	return {
		id,
		section,
		convention: options.convention,
		label: name,
		fixed: true,
		matches: (path) => path === name,
		newPath: () => name,
		template: options.template ?? heading,
	};
}

/** Markdown files under a folder at the repository root, sub-folders included. */
function folderFiles(
	id: AgentFileId,
	section: AgentFileSection,
	folder: string,
	example: string,
	template: (path: string) => string,
): AgentFileSpec {
	return {
		id,
		section,
		label: `${folder}/*.md`,
		fixed: false,
		matches: (path) => path.startsWith(`${folder}/`) && path.endsWith(".md"),
		newPath: () => `${folder}/${example}.md`,
		template,
	};
}

const skillDirs = (files: readonly string[]) =>
	files.filter((path) => basename(path) === "SKILL.md").map(dirname);

const instructions = (title: string) => (path: string) =>
	`# ${basename(path)}\n\n${title}\n\n## Project overview\n\n## Commands\n\n## Conventions\n`;

export const AGENT_FILES: readonly AgentFileSpec[] = [
	nestedFile(
		"claudeMd",
		"claude",
		"CLAUDE.md",
		instructions("Guidance for Claude Code when it works in this repository."),
	),
	nestedFile("claudeLocalMd", "claude", "CLAUDE.local.md", (path) =>
		`# ${basename(path)}\n\nPersonal instructions, kept out of version control.\n`,
	),
	folderFiles("claudeRules", "claude", ".claude/rules", "new-rule", (path) =>
		`---\npaths:\n  - "src/**"\n---\n\n# ${titleCase(stem(path))}\n\n`,
	),
	folderFiles("claudeAgents", "claude", ".claude/agents", "new-agent", (path) =>
		`---\nname: ${stem(path)}\ndescription: When Claude should hand a task to this subagent.\n---\n\nYou are a specialist in…\n`,
	),
	folderFiles("claudeCommands", "claude", ".claude/commands", "new-command", () =>
		`---\ndescription: What this command does.\n---\n\n$ARGUMENTS\n`,
	),
	folderFiles("claudeMemory", "claude", "memory", "new-topic", (path) =>
		`# ${titleCase(stem(path))}\n\n`,
	),

	nestedFile("agentsOverride", "openai", "AGENTS.override.md", (path) =>
		`# ${basename(path)}\n\nInstructions that take precedence over AGENTS.md.\n`,
	),
	rootFile("memorySummary", "openai", "memory_summary.md", {
		template: () => "# Memory summary\n\n",
	}),
	{
		id: "references",
		section: "openai",
		label: "references/*.md",
		fixed: false,
		matches: (path, files) => {
			const folder = dirname(path);
			return (
				path.endsWith(".md") &&
				basename(folder) === "references" &&
				files.has(`${dirname(folder)}/SKILL.md`)
			);
		},
		newPath: (files) =>
			`${skillDirs(files)[0] ?? ".agents/skills/my-skill"}/references/notes.md`,
		template: (path) => `# ${titleCase(stem(path))}\n\n`,
	},

	nestedFile(
		"agentsMd",
		"common",
		"AGENTS.md",
		instructions("Guidance for coding agents that work in this repository."),
	),
	rootFile("memoryMd", "common", "MEMORY.md", {
		template: () => "# Memory\n\n",
	}),
	{
		id: "skills",
		section: "common",
		label: "SKILL.md",
		fixed: false,
		matches: (path) => basename(path) === "SKILL.md",
		newPath: () => ".claude/skills/new-skill/SKILL.md",
		template: (path) =>
			`---\nname: ${basename(dirname(path)) || "new-skill"}\ndescription: What the skill does and when to use it.\n---\n\n# ${titleCase(basename(dirname(path)) || "New skill")}\n\n## Steps\n\n1. \n`,
	},
	...CONVENTIONS.map(([id, name]) =>
		rootFile(id, "common", name, {
			convention: true,
			template: () => `# ${titleCase(stem(name).toLowerCase())}\n\n`,
		}),
	),
];

export interface AgentFileEntry {
	spec: AgentFileSpec;
	/** For a fixed entry, whether its file exists at `newPath`. */
	exists: boolean;
	/** The matching files, the fixed file itself excluded. */
	files: string[];
}

export function matchAgentFiles(files: readonly string[]): AgentFileEntry[] {
	const set = new Set(files);
	return AGENT_FILES.map((spec) => {
		const own = spec.fixed ? spec.newPath(files) : null;
		const matched = files
			.filter((path) => path !== own && spec.matches(path, set))
			.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
		return { spec, exists: own !== null && set.has(own), files: matched };
	});
}

export const agentFileCount = (entries: readonly AgentFileEntry[]) =>
	entries.reduce((total, entry) => total + entry.files.length + (entry.exists ? 1 : 0), 0);

export const isPresent = (entry: AgentFileEntry) => entry.exists || entry.files.length > 0;

/** `path`, or a numbered variant no file in `taken` has yet: a skill gets a
 * new folder, any other file a new name. */
export function freePath(path: string, taken: ReadonlySet<string>): string {
	if (!taken.has(path)) return path;
	const skill = basename(path) === "SKILL.md";
	const base = skill ? dirname(path) : path.replace(/\.md$/i, "");
	for (let index = 2; ; index++) {
		const candidate = skill ? `${base}-${index}/SKILL.md` : `${base}-${index}.md`;
		if (!taken.has(candidate)) return candidate;
	}
}
