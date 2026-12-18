import type { BundledLanguage, SpecialLanguage } from "shiki";

// A Map, not a `Record`: the key comes from a repository file name, so
// `x.__proto__` would reach Object.prototype through bracket lookup.
const BY_EXTENSION = new Map<string, BundledLanguage>(
	Object.entries({
		py: "python",
		pyi: "python",
		ts: "typescript",
		mts: "typescript",
		cts: "typescript",
		tsx: "tsx",
		js: "javascript",
		mjs: "javascript",
		cjs: "javascript",
		jsx: "jsx",
		json: "json",
		jsonc: "jsonc",
		md: "markdown",
		mdx: "mdx",
		yaml: "yaml",
		yml: "yaml",
		toml: "toml",
		ini: "ini",
		sh: "bash",
		bash: "bash",
		zsh: "bash",
		fish: "fish",
		ps1: "powershell",
		sql: "sql",
		html: "html",
		htm: "html",
		vue: "vue",
		svelte: "svelte",
		astro: "astro",
		css: "css",
		scss: "scss",
		sass: "sass",
		less: "less",
		xml: "xml",
		svg: "xml",
		go: "go",
		rs: "rust",
		java: "java",
		kt: "kotlin",
		kts: "kotlin",
		scala: "scala",
		swift: "swift",
		c: "c",
		h: "c",
		cc: "cpp",
		cpp: "cpp",
		cxx: "cpp",
		hpp: "cpp",
		cs: "csharp",
		rb: "ruby",
		php: "php",
		lua: "lua",
		dart: "dart",
		ex: "elixir",
		exs: "elixir",
		erl: "erlang",
		hs: "haskell",
		clj: "clojure",
		r: "r",
		jl: "julia",
		tf: "terraform",
		hcl: "hcl",
		proto: "proto",
		graphql: "graphql",
		gql: "graphql",
		prisma: "prisma",
		zig: "zig",
		nix: "nix",
	}),
);

const BY_NAME = new Map<string, BundledLanguage>(
	Object.entries({
		dockerfile: "docker",
		makefile: "makefile",
		"cmakelists.txt": "cmake",
		gemfile: "ruby",
		rakefile: "ruby",
		".bashrc": "bash",
		".zshrc": "bash",
		".env": "dotenv",
	}),
);

/** The shiki grammar for a path, or plain text when we are not sure of one. */
export function codeLanguage(path: string): BundledLanguage | SpecialLanguage {
	const name = (path.split("/").pop() ?? "").toLowerCase();
	const byName = BY_NAME.get(name);
	if (byName) return byName;
	if (name.startsWith(".env")) return "dotenv";
	if (name.startsWith("dockerfile")) return "docker";
	const dot = name.lastIndexOf(".");
	return (dot > 0 && BY_EXTENSION.get(name.slice(dot + 1))) || "plaintext";
}
