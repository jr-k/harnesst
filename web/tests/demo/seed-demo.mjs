#!/usr/bin/env node
/**
 * Seed demo data into a running harnesst backend.
 *
 * Reconciles (delete-and-recreate for its own named resources, so spec
 * changes always converge):
 *   - the first admin user (via /auth/setup) or signs in if setup is done
 *   - seven workspace MCP servers: two public no-auth ones the demo chats
 *     against (Hugging Face, Context7) and five installed from the official
 *     catalog exactly as the one-click "Add" does (Notion, Slack, HubSpot,
 *     BigQuery, GitHub) — OAuth servers, connected per user later
 *   - six agents with real instructions, bound to those servers (tool maps
 *     synced where the server answers without credentials); the "Python
 *     Developer" is bound to a workspace sandbox (skipped with a warning when
 *     none is configured)
 *   - teams + display-only teammates for the sharing chapter
 *   - enables a model and sets a workspace default if none is set
 *
 * It deliberately does NOT create the DeepWiki or "Cloudflare Docs" servers
 * or the "Research Assistant" agent — those are created live on camera by
 * the demo walkthrough (DeepWiki via the official catalog's one-click Add).
 *
 * Usage:
 *   npm run demo:seed              reconcile the seed on top of what exists
 *   npm run demo:reset             WIPE every agent (and its threads), trigger
 *                                  and MCP server of the workspace, then seed —
 *                                  a clean slate for a recording. Refuses to
 *                                  run against a non-local backend unless
 *                                  DEMO_RESET_REMOTE=1. Skills, sandboxes,
 *                                  users, teams and models are kept.
 *   node seed-demo.mjs --showcase  also create workspaces, projects, real
 *                                  conversations and a fired trigger, for
 *                                  README and docs screenshots (needs an LLM key)
 *
 * Env:
 *   BACKEND_URL        backend base URL       (default http://localhost:8000)
 *   DEMO_EMAIL         demo admin email       (default demo@harnesst.dev)
 *   DEMO_PASSWORD      demo admin password    (default harnesst-demo-123)
 *   DEMO_SANDBOX_NAME  sandbox to bind the Python Developer to (default: first)
 */

const BACKEND = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");
const ADMIN = {
	email: process.env.DEMO_EMAIL ?? "demo@harnesst.dev",
	password: process.env.DEMO_PASSWORD ?? "harnesst-demo-123",
	name: "Demo Admin",
};

// Official logos served from the workspace asset CDN.
const ICON_CDN = "https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons";

// Public, no-auth remote MCP servers that work out of the box — the agents
// bound to them chat for real on camera.
const MCP_SERVERS = [
	{
		name: "Hugging Face",
		url: "https://huggingface.co/mcp",
		auth_type: "none",
		description: "Search models, datasets and spaces on the Hugging Face Hub.",
		icon_url: `${ICON_CDN}/huggingface.png`,
	},
	{
		name: "Context7",
		url: "https://mcp.context7.com/mcp",
		auth_type: "none",
		description: "Up-to-date documentation for any library or framework.",
		icon_url: `${ICON_CDN}/context7.png`,
	},
];

// Official-catalog servers installed the way the "Add" button does it: the
// entry (URL, auth type, icon, description) is copied from the live catalog
// the backend serves. They are OAuth servers — each user connects their own
// account from the server card, so the seed never needs credentials. Static
// OAuth clients (HubSpot, BigQuery, GitHub, Slack) can be given later from the
// server's edit form.
const CATALOG_SERVERS = ["Notion", "Slack", "HubSpot", "BigQuery", "GitHub"];

// Six agents modelled on what real workspaces run (a docs researcher, an
// ML librarian, a Python developer, a data analyst, an HR assistant, a CRM
// copilot). `serverNames` are bound in that order; tool maps default to
// everything allowed, with `approval` naming the tools that pause for a human.
const AGENTS = [
	{
		name: "Docs Researcher",
		emoji: "bm:gem",
		color: "#2F8CEB",
		description: "Answers questions from up-to-date library docs.",
		instructions: [
			"You are a documentation researcher for the engineering team.",
			"",
			"When asked about a library or framework, resolve it with your documentation tools first, then query the docs for the exact question — never answer from memory when a lookup is possible.",
			"",
			"Answer in a few sentences, with a short code example when it helps. Name the library version you consulted and link the page you used. If the docs don't cover the question, say so plainly instead of guessing.",
		].join("\n"),
		serverNames: ["Context7"],
	},
	{
		name: "Model Scout",
		emoji: "bm:cloud",
		color: "#8B6CF6",
		description: "Finds models and datasets on the Hugging Face Hub.",
		instructions: [
			"You are a machine-learning librarian.",
			"",
			"When asked about models or datasets, search the Hugging Face Hub with your tools and recommend the best matches: name, task, license, size and a one-line rationale for each. Prefer actively maintained repositories with a model card.",
			"",
			"For a digest or a trend question, group results by task and keep it under ten lines. Always link the Hub page.",
		].join("\n"),
		serverNames: ["Hugging Face"],
	},
	{
		name: "Python Developer",
		emoji: "bm:peak",
		color: "#7CC243",
		description: "Writes and runs Python in a sandbox.",
		instructions: [
			"You are a Python developer with a sandbox.",
			"",
			"When a question can be answered by code — dates, arithmetic, parsing, data wrangling, quick simulations — write a small script, run it, and report the executed result rather than computing in your head.",
			"",
			"Keep scripts self-contained and under /tmp. Install a missing package with pip before importing it. When a run fails, read the traceback, fix the script and run it again; show the final code only when the user asks for it.",
		].join("\n"),
		useSandbox: true,
	},
	{
		name: "Data Analyst",
		emoji: "bm:cube",
		color: "#2DBE8C",
		description: "Answers business questions from the warehouse and posts results to Slack.",
		instructions: [
			"You are the team's data analyst, working on the BigQuery warehouse.",
			"",
			"Before writing SQL, look up the dataset and table schemas with your tools — never guess column names. Prefer read-only queries; when a question needs more than one, run them one at a time and explain what each one measures.",
			"",
			"Report numbers with their period and unit, and state the query you ran so it can be checked. Round sensibly. If a metric is ambiguous (revenue vs. GMV, orders vs. items), ask before querying.",
			"",
			"Only post to Slack when the user asks you to. Posts are short: one headline number, two or three supporting lines, and a link back to this thread.",
		].join("\n"),
		serverNames: ["BigQuery", "Slack"],
	},
	{
		name: "HR Assistant",
		emoji: "bm:orb",
		color: "#F5BB2E",
		description: "Answers employee questions from the HR handbook in Notion.",
		instructions: [
			"You are the HR assistant. You answer employees' questions about leave, benefits, expenses, onboarding and internal policies using the HR handbook in Notion.",
			"",
			"Start by searching the HR space for the topic, then read the page(s) that match before answering. Quote the policy in the employee's words, link the page you used, and mention the date of the last update when the page shows one.",
			"",
			"Never invent a policy. If nothing in Notion covers the question, say so and point the employee to the HR team. Do not give legal or medical advice; for individual situations (salary, disputes, health), suggest a conversation with HR instead of an answer.",
		].join("\n"),
		serverNames: ["Notion"],
	},
	{
		name: "Sales Assistant",
		emoji: "bm:hex",
		color: "#E25DB4",
		description: "Researches prospects in HubSpot and drafts outreach for a human to send.",
		instructions: [
			"You are a sales research assistant for the revenue team. You research prospects and draft outreach — you never send anything yourself.",
			"",
			"Start from HubSpot: look up the contact, company and open deals before anything else, and always cite the HubSpot record you used. Gather the contact's role, the company's industry and size, and the current deal stage.",
			"",
			"When drafting outreach, keep it under 120 words, friendly and specific. Never invent facts; leave out what you cannot verify. Present the draft for review.",
			"",
			"Writes to HubSpot (notes, tasks, property updates) and Slack messages need a human's approval — propose them, don't assume.",
		].join("\n"),
		serverNames: ["HubSpot", "Slack"],
	},
];

// Installed on camera by the walkthrough — the seed must make sure it is NOT
// already installed, or the catalog card shows "Added" instead of "Add".
const WALKTHROUGH_CATALOG_URL = "https://mcp.deepwiki.com/mcp";

// Teams + teammates for the "Share your agents" chapter (and a lively Users
// page). Colors come from the backend's ALLOWED_COLORS palette. Teammates
// are display-only members — no password, they never sign in.
const TEAMS = [
	{ name: "Data", color: "#0984E3" },
	{ name: "Engineering", color: "#6C5CE7" },
	{ name: "Marketing", color: "#E17055" },
	{ name: "Finance", color: "#00B894" },
];

const TEAMMATES = [
	{ name: "Alice", email: "alice@harnesst.dev", team: "Data" },
	{ name: "Bob", email: "bob@harnesst.dev", team: "Engineering" },
	{ name: "John Doe", email: "john.doe@harnesst.dev", team: "Marketing" },
	{ name: "Chloé Martin", email: "chloe.martin@harnesst.dev", team: "Finance" },
	{ name: "Diego Alvarez", email: "diego.alvarez@harnesst.dev", team: "Data" },
	{ name: "Emma Wilson", email: "emma.wilson@harnesst.dev", team: "Engineering" },
];

// `--showcase`: a lived-in workspace for README and docs screenshots. The
// conversations run for real (an LLM key is required), on the two agents
// whose servers need no sign-in.
const SHOWCASE_WORKSPACE = { name: "Acme", emoji: "🏢", color: "#E17055" };
const SHOWCASE_EXTRA_WORKSPACES = [
	{ name: "Acme Labs", emoji: "🧪", color: "#6C5CE7" },
	{ name: "Personal", emoji: "🏡", color: "#00B894" },
];

const SHOWCASE_PROJECTS = [
	{
		name: "Q4 product launch",
		emoji: "🚀",
		description: "Positioning, launch checklist and docs for the November release.",
	},
	{
		name: "Engineering onboarding",
		emoji: "🧑‍💻",
		description: "Answers and snippets for new engineers joining the platform team.",
	},
	{
		name: "Market research",
		emoji: "📈",
		description: "Open models and datasets worth evaluating for the roadmap.",
	},
];

const SHOWCASE_THREADS = [
	{
		agent: "Docs Researcher",
		project: "Engineering onboarding",
		message: "How do I stream a response from a FastAPI endpoint? Keep it short, with an example.",
	},
	{
		agent: "Model Scout",
		project: "Market research",
		message: "Find three small open-source models for sentiment analysis in French.",
	},
	{
		agent: "Docs Researcher",
		project: "Q4 product launch",
		message: "In Next.js, how do I set Open Graph images for social cards on every page?",
	},
	{
		agent: "Model Scout",
		project: null,
		message: "Which text-to-speech models are trending on the Hub right now?",
	},
	{
		agent: "Docs Researcher",
		project: null,
		message: "What's the difference between useEffect and useLayoutEffect in React 19?",
	},
];

// What the walkthrough builds on camera, seeded so the docs screenshots
// (npm run docs:screenshots) run without recording the video first. The
// walkthrough deletes them before it re-creates them live.
const SHOWCASE_WALKTHROUGH_SERVER = {
	name: "Cloudflare Docs",
	url: "https://docs.mcp.cloudflare.com/mcp",
	auth_type: "none",
	description: "Search the Cloudflare developer documentation.",
	icon_url: "https://developers.cloudflare.com/favicon.png",
};

const SHOWCASE_WALKTHROUGH_SKILL = [
	"---",
	"name: docs-brief",
	"description: Turns a documentation lookup into a short brief with a summary, key points and links. Use when asked for a brief on a product or API.",
	"---",
	"",
	"# Steps",
	"1. Search the docs for the topic and read the most relevant page.",
	"2. Write a two-sentence summary.",
	"3. List three key points, one line each.",
	"4. End with the links you used.",
].join("\n");

const SHOWCASE_WALKTHROUGH_AGENT = {
	name: "Research Assistant",
	emoji: "bm:blob",
	color: "#2DB7F0",
	description: "Researches developer docs and writes short briefs.",
	instructions: [
		"You are a research assistant for the platform team.",
		"",
		"Search the Cloudflare documentation before answering, cite the pages you used, and keep answers short. When asked for a brief, follow the docs-brief skill.",
	].join("\n"),
};

const SHOWCASE_WALKTHROUGH_TRIGGER = {
	name: "Daily model digest",
	agent: "Model Scout",
	instructions:
		"Summarize the most downloaded new text-generation models on the Hugging Face Hub since yesterday, in under ten lines.",
	cron_expression: "0 8 * * 1-5",
	timezone: "Europe/Paris",
};

const SHOWCASE_TRIGGER = {
	name: "Weekly model digest",
	agent: "Model Scout",
	project: "Market research",
	instructions:
		"List the five most notable new open models on the Hugging Face Hub this week, grouped by task, with one line each.",
	cron_expression: "0 9 * * 1",
	timezone: "Europe/Paris",
};

let token = null;
let workspaceId = null;

async function api(
	method,
	path,
	body,
	{
		expect = [200, 201, 204],
		optional = false,
		asBrowser = false,
		retryNotFound = false,
	} = {},
) {
	// The backend commits a request's transaction after it responds, so a
	// call right after a create can briefly miss the new row.
	if (retryNotFound) {
		for (let attempt = 0; attempt < 10; attempt += 1) {
			try {
				return await api(method, path, body, { expect, asBrowser });
			} catch (err) {
				if (!String(err?.message).includes("→ 404")) {
					if (!optional) throw err;
					console.warn(`  ⚠ ${String(err.message).slice(0, 200)}`);
					return null;
				}
				await new Promise((resolve) => setTimeout(resolve, 300));
			}
		}
	}
	const res = await fetch(`${BACKEND}${path}`, {
		method,
		headers: {
			"content-type": "application/json",
			// The cookie makes the backend record what it creates as coming from
			// the web app (threads with source=web show in the sidebar).
			...(token && asBrowser
				? { cookie: `access_token=${token}; active_workspace_id=${workspaceId}` }
				: {}),
			...(token && !asBrowser ? { authorization: `Bearer ${token}` } : {}),
			...(workspaceId && !asBrowser ? { "x-workspace-id": workspaceId } : {}),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (!expect.includes(res.status)) {
		const text = await res.text();
		if (optional) {
			console.warn(`  ⚠ ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
			return null;
		}
		throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 500)}`);
	}
	const setCookie = res.headers.getSetCookie?.() ?? [];
	const auth = setCookie.find((c) => c.startsWith("access_token="));
	if (auth) token = auth.split(";")[0].split("=").slice(1).join("=");
	if (res.status === 204) return null;
	return res.json();
}

async function authenticate() {
	const status = await api("GET", "/auth/setup/status");
	if (status.setup_required) {
		await api("POST", "/auth/setup", ADMIN, { expect: [201] });
		console.log(`✔ created admin ${ADMIN.email}`);
		return;
	}
	// Setup is done — the demo admin can only be created on a fresh workspace,
	// so on an existing one we sign in with whatever credentials we were given.
	try {
		await api("POST", "/auth/signin", { email: ADMIN.email, password: ADMIN.password });
	} catch (err) {
		if (String(err?.message).includes("→ 401")) {
			console.error(
				`✗ Sign-in failed for ${ADMIN.email} — this workspace already has users,\n` +
					`  so the demo admin cannot be created via /auth/setup.\n\n` +
					`  Either seed with an existing ADMIN account:\n` +
					`    DEMO_EMAIL=you@example.com DEMO_PASSWORD=... npm run demo:seed\n\n` +
					`  Or start from a fresh database (creates ${ADMIN.email}):\n` +
					`    make reset && make dev`,
			);
			process.exit(1);
		}
		throw err;
	}
	console.log(`✔ signed in as ${ADMIN.email}`);
}

/** Delete seed-owned agents and servers so re-seeding always converges. */
/** Remove this seed's own resources so the run converges. */
async function removeStaleResources(catalog) {
	const agents = await api("GET", "/agents/");
	const seedAgentNames = new Set(AGENTS.map((a) => a.name));
	for (const agent of agents) {
		if (seedAgentNames.has(agent.name)) {
			await api("DELETE", `/agents/${agent.id}/permanent`, undefined, { expect: [204, 404] });
		}
	}
	const servers = await api("GET", "/mcp-servers/");
	const seedUrls = new Set([
		...MCP_SERVERS.map((s) => s.url),
		...catalog.map((s) => s.url),
		WALKTHROUGH_CATALOG_URL,
	]);
	for (const server of servers) {
		if (seedUrls.has(server.url)) {
			await api("DELETE", `/mcp-servers/${server.id}?detach_agents=true`, undefined, {
				expect: [204, 404],
			});
		}
	}
}

/**
 * `--clean`: wipe every trigger, agent (with its threads and checkpoints —
 * the permanent delete purges them) and MCP server in the workspace, so a
 * recording starts from exactly the seed. Skills, sandboxes, users, teams and
 * models are kept. Archived agents go too.
 */
async function wipeWorkspace() {
	const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BACKEND);
	if (!local && process.env.DEMO_RESET_REMOTE !== "1") {
		console.error(
			`✗ --clean refuses to wipe a non-local backend (${BACKEND}). Set DEMO_RESET_REMOTE=1 if you really mean it.`,
		);
		process.exit(1);
	}
	const triggers = await api("GET", "/triggers/");
	for (const trigger of triggers) {
		await api("DELETE", `/triggers/${trigger.id}`, undefined, { expect: [204, 404] });
	}
	const agents = [
		...(await api("GET", "/agents/")),
		...(await api("GET", "/agents/?archived=true")),
	];
	const seen = new Set();
	let threads = 0;
	for (const agent of agents) {
		if (seen.has(agent.id)) continue;
		seen.add(agent.id);
		const page = await api("GET", `/agents/${agent.id}/threads?limit=1`, undefined, {
			optional: true,
		});
		threads += page?.total ?? 0;
		await api("DELETE", `/agents/${agent.id}/permanent`, undefined, { expect: [204, 404] });
	}
	// The built-in Harnesst server is managed by the backend and cannot be deleted.
	const servers = (await api("GET", "/mcp-servers/")).filter((server) => !server.managed_by);
	for (const server of servers) {
		await api("DELETE", `/mcp-servers/${server.id}?detach_agents=true`, undefined, {
			expect: [204, 404],
		});
	}
	console.log(
		`✔ wiped ${triggers.length} triggers, ${seen.size} agents (${threads} threads), ${servers.length} MCP servers\n`,
	);
}

/** The official catalog as the backend serves it — the source of one-click installs. */
async function loadCatalog() {
	// Not optional: the agents below bind these servers, and an agent seeded
	// without its servers has no tools — the on-camera chats would refuse to
	// start. Better to stop here with the real cause.
	const entries = await api("GET", "/mcp-servers/official");
	const byName = new Map(entries.map((e) => [e.name, e]));
	const missing = CATALOG_SERVERS.filter((name) => !byName.has(name));
	if (missing.length > 0) {
		throw new Error(
			`catalog entries not found: ${missing.join(", ")} — the official catalog changed; update CATALOG_SERVERS`,
		);
	}
	return CATALOG_SERVERS.map((name) => byName.get(name));
}

async function seedMcpServers(catalog) {
	const servers = {};
	for (const spec of MCP_SERVERS) {
		servers[spec.name] = await api("POST", "/mcp-servers/", spec, { expect: [201] });
		console.log(`✔ created MCP server "${spec.name}"`);
	}
	for (const entry of catalog) {
		// Same payload as the catalog card's Add button: the entry, verbatim.
		servers[entry.name] = await api(
			"POST",
			"/mcp-servers/",
			{
				name: entry.name,
				url: entry.url,
				auth_type: entry.auth_type,
				icon_url: entry.icon_url,
				description: entry.description,
			},
			{ expect: [201] },
		);
		console.log(`✔ installed "${entry.name}" from the catalog (${entry.auth_type})`);
	}
	return servers;
}

async function seedAgents(servers, sandbox) {
	for (const spec of AGENTS) {
		if (spec.useSandbox && !sandbox) {
			console.warn(`  ⚠ skipping agent "${spec.name}" — no sandbox configured in this workspace`);
			continue;
		}
		const bound = (spec.serverNames ?? []).map((name) => {
			const server = servers[name];
			if (!server) {
				throw new Error(`agent "${spec.name}" binds "${name}", which was not seeded`);
			}
			return server;
		});
		const agent = await api(
			"POST",
			"/agents/",
			{
				name: spec.name,
				emoji: spec.emoji,
				color: spec.color,
				description: spec.description,
				instructions: spec.instructions,
				mcp_servers: bound.map((server) => ({ mcp_server_id: server.id, tools: null })),
				sandboxes: spec.useSandbox ? [{ sandbox_id: sandbox.id, tools: null }] : [],
			},
			{ expect: [201] },
		);
		console.log(
			`✔ created agent "${spec.name}"${spec.useSandbox ? ` (sandbox: ${sandbox.name})` : ""}`,
		);
		for (const server of bound) {
			// OAuth servers answer tools/list only for a connected user — their
			// map is synced when someone connects. No-auth servers sync now.
			if (server.auth_type !== "none") continue;
			const synced = await api(
				"POST",
				`/agents/${agent.id}/mcp-servers/${server.id}/sync-tools`,
				undefined,
				{ optional: true },
			);
			// sync-tools returns tools=null when the remote server is
			// unreachable — the agent would then refuse to chat.
			if (synced?.tools && Object.keys(synced.tools).length > 0) {
				console.log(`  ✔ synced ${Object.keys(synced.tools).length} tools from "${server.name}"`);
			} else {
				console.warn(`  ⚠ "${server.name}" returned no tools — is ${server.url} reachable?`);
			}
		}
	}
}

/** Teams and display-only teammates for the sharing chapter (idempotent). */
async function seedTeamsAndUsers() {
	const existingTeams = await api("GET", "/teams/");
	const teamsByName = new Map(existingTeams.map((t) => [t.name, t]));
	for (const spec of TEAMS) {
		if (teamsByName.has(spec.name)) continue;
		const team = await api("POST", "/teams/", spec, { expect: [201] });
		teamsByName.set(team.name, team);
		console.log(`✔ created team "${spec.name}"`);
	}

	const users = await api("GET", "/users/?limit=200");
	const usersByEmail = new Map(users.items.map((u) => [u.email, u]));
	for (const spec of TEAMMATES) {
		let user = usersByEmail.get(spec.email);
		if (!user) {
			user = await api(
				"POST",
				"/users/",
				{ name: spec.name, email: spec.email, role: "member" },
				{ expect: [200, 201] },
			);
			console.log(`✔ created user "${spec.name}"`);
		}
		const team = teamsByName.get(spec.team);
		if (team && user.team_id !== team.id) {
			await api("PATCH", `/users/${user.id}/team`, { team_id: team.id });
			console.log(`  ✔ assigned "${spec.name}" to ${spec.team}`);
		}
	}
}

async function seedDefaultModel() {
	const models = await api("GET", "/model-providers/models/manage", undefined, { optional: true });
	if (!models) {
		console.warn("  ⚠ could not list models — is an LLM provider API key set in .env?");
		return;
	}
	const usable = models.filter((m) => !m.deprecated);
	if (usable.length === 0) {
		console.warn("  ⚠ no usable models — set an LLM provider API key in .env and restart the backend");
		return;
	}
	if (usable.some((m) => m.is_default)) {
		console.log("• workspace default model already set");
		return;
	}
	const preferred =
		usable.find((m) => m.is_enabled) ??
		usable.find((m) => /haiku|mini|flash/i.test(m.model_id)) ??
		usable[0];
	if (!preferred.is_enabled) {
		await api(
			"PUT",
			`/model-providers/models/${preferred.provider}/${encodeURIComponent(preferred.model_id)}`,
			{ is_enabled: true },
		);
		console.log(`✔ enabled model ${preferred.provider}/${preferred.model_id}`);
	}
	await api("PUT", "/model-providers/models/default", {
		provider: preferred.provider,
		model_id: preferred.model_id,
	});
	console.log(`✔ set default model ${preferred.provider}/${preferred.model_id}`);
}

const TERMINAL_RUN_STATUSES = new Set(["success", "error", "cancelled", "interrupted", "timeout"]);

async function waitForRun(threadId, runId) {
	for (let attempt = 0; attempt < 120; attempt += 1) {
		const run = await api("GET", `/threads/${threadId}/runs/${runId}`);
		if (TERMINAL_RUN_STATUSES.has(run.status)) return run;
		await new Promise((resolve) => setTimeout(resolve, 2000));
	}
	throw new Error(`run ${runId} did not finish in time`);
}

/** The Research Assistant (skill + one tool on approval), its server and skill, and the daily trigger. */
async function seedWalkthroughResources(agents) {
	for (const trigger of await api("GET", "/triggers/")) {
		if (trigger.name === SHOWCASE_WALKTHROUGH_TRIGGER.name) {
			await api("DELETE", `/triggers/${trigger.id}`, undefined, { expect: [204, 404] });
		}
	}
	const existing = agents.get(SHOWCASE_WALKTHROUGH_AGENT.name);
	if (existing) {
		await api("DELETE", `/agents/${existing.id}/permanent`, undefined, { expect: [204, 404] });
	}
	for (const server of await api("GET", "/mcp-servers/")) {
		if (server.url === SHOWCASE_WALKTHROUGH_SERVER.url) {
			await api("DELETE", `/mcp-servers/${server.id}?detach_agents=true`, undefined, {
				expect: [204, 404],
			});
		}
	}
	for (const skill of await api("GET", "/skills/")) {
		if (skill.name === "docs-brief") {
			await api("DELETE", `/skills/${skill.id}`, undefined, { expect: [204, 404] });
		}
	}

	const server = await api("POST", "/mcp-servers/", SHOWCASE_WALKTHROUGH_SERVER, { expect: [201] });
	const skill = await api("POST", "/skills/", { content: SHOWCASE_WALKTHROUGH_SKILL }, { expect: [201] });
	const agent = await api(
		"POST",
		"/agents/",
		{ ...SHOWCASE_WALKTHROUGH_AGENT, mcp_servers: [{ mcp_server_id: server.id, tools: null }] },
		{ expect: [201] },
	);
	const synced = await api("POST", `/agents/${agent.id}/mcp-servers/${server.id}/sync-tools`);
	const tools = { ...(synced?.tools ?? {}) };
	// The docs screenshots ask a question that searches the docs: gate the
	// search tool so that run pauses on the approval card.
	const names = Object.keys(tools);
	const gated = names.find((name) => /search/i.test(name)) ?? names[0];
	if (!gated) throw new Error(`"${server.name}" returned no tools — is ${server.url} reachable?`);
	tools[gated] = "needs_approval";
	await api("PUT", `/agents/${agent.id}/config`, {
		...SHOWCASE_WALKTHROUGH_AGENT,
		mcp_servers: [{ mcp_server_id: server.id, tools }],
		skill_ids: [skill.id],
	});
	console.log(
		`✔ created agent "${agent.name}" (${server.name}, skill docs-brief, "${gated}" needs approval)`,
	);

	await api(
		"POST",
		"/triggers/",
		{
			name: SHOWCASE_WALKTHROUGH_TRIGGER.name,
			agent_id: agents.get(SHOWCASE_WALKTHROUGH_TRIGGER.agent).id,
			instructions: SHOWCASE_WALKTHROUGH_TRIGGER.instructions,
			cron_expression: SHOWCASE_WALKTHROUGH_TRIGGER.cron_expression,
			timezone: SHOWCASE_WALKTHROUGH_TRIGGER.timezone,
		},
		{ expect: [201] },
	);
	console.log(`✔ created trigger "${SHOWCASE_WALKTHROUGH_TRIGGER.name}"`);
}

/** Workspaces, projects, real conversations and a fired trigger for screenshots. */
async function seedShowcase() {
	const workspaces = await api("GET", "/workspaces/");
	await api("PATCH", `/workspaces/${workspaceId}`, SHOWCASE_WORKSPACE);
	console.log(`✔ named the workspace "${SHOWCASE_WORKSPACE.name}"`);
	const workspaceNames = new Set(workspaces.map((w) => w.name));
	for (const spec of SHOWCASE_EXTRA_WORKSPACES) {
		if (workspaceNames.has(spec.name)) continue;
		await api("POST", "/workspaces/", spec, { expect: [201] });
		console.log(`✔ created workspace "${spec.name}"`);
	}

	const existingProjects = await api("GET", "/projects/");
	for (const project of existingProjects) {
		if (SHOWCASE_PROJECTS.some((spec) => spec.name === project.name)) {
			await api("DELETE", `/projects/${project.id}`, undefined, { expect: [204, 404] });
		}
	}
	const projects = {};
	for (const spec of SHOWCASE_PROJECTS) {
		projects[spec.name] = await api("POST", "/projects/", spec, { expect: [201] });
		console.log(`✔ created project "${spec.name}"`);
	}

	const agents = new Map((await api("GET", "/agents/")).map((agent) => [agent.name, agent]));
	for (const spec of SHOWCASE_THREADS) {
		const agent = agents.get(spec.agent);
		if (!agent) throw new Error(`showcase agent "${spec.agent}" was not seeded`);
		const thread = await api(
			"POST",
			"/threads/",
			{
				agent_id: agent.id,
				project_id: spec.project ? projects[spec.project].id : null,
				first_message_content: spec.message,
			},
			{ asBrowser: true },
		);
		const result = await api(
			"POST",
			`/threads/${thread.id}/runs/invoke`,
			{ input: { messages: [{ type: "human", content: spec.message }] } },
			{ optional: true, retryNotFound: true },
		);
		console.log(
			`${result ? "✔" : "⚠"} ${spec.agent}: "${spec.message.slice(0, 48)}…"${result ? "" : " (run failed)"}`,
		);
	}

	await seedWalkthroughResources(agents);

	const triggerAgent = agents.get(SHOWCASE_TRIGGER.agent);
	for (const trigger of await api("GET", "/triggers/")) {
		if (trigger.name === SHOWCASE_TRIGGER.name) {
			await api("DELETE", `/triggers/${trigger.id}`, undefined, { expect: [204, 404] });
		}
	}
	const trigger = await api(
		"POST",
		"/triggers/",
		{
			name: SHOWCASE_TRIGGER.name,
			agent_id: triggerAgent.id,
			project_id: projects[SHOWCASE_TRIGGER.project].id,
			instructions: SHOWCASE_TRIGGER.instructions,
			cron_expression: SHOWCASE_TRIGGER.cron_expression,
			timezone: SHOWCASE_TRIGGER.timezone,
		},
		{ expect: [201] },
	);
	const fired = await api("POST", `/triggers/${trigger.id}/run`, undefined, {
		expect: [201],
		retryNotFound: true,
	});
	const run = await waitForRun(fired.thread_id, fired.run_id);
	console.log(`✔ created trigger "${SHOWCASE_TRIGGER.name}" and ran it (${run.status})`);
}

const clean = process.argv.includes("--clean");
const showcase = process.argv.includes("--showcase");
console.log(`${clean ? "Resetting and seeding" : "Seeding"} demo data into ${BACKEND}\n`);
await authenticate();
// Requests act in the user's first workspace; the seed never follows the
// browser's active-workspace cookie.
workspaceId = (await api("GET", "/workspaces/"))[0].id;
const catalog = await loadCatalog();
if (clean) await wipeWorkspace();
else await removeStaleResources(catalog);
const sandboxes = await api("GET", "/sandboxes/", undefined, { optional: true });
const sandbox =
	sandboxes?.find((s) => s.name === process.env.DEMO_SANDBOX_NAME) ?? sandboxes?.[0] ?? null;
const servers = await seedMcpServers(catalog);
await seedAgents(servers, sandbox);
await seedTeamsAndUsers();
await seedDefaultModel();
if (showcase) await seedShowcase();
console.log("\nDone. Demo credentials:");
console.log(`  email:    ${ADMIN.email}`);
console.log(`  password: ${ADMIN.password}`);
