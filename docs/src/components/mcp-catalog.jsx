"use client";

import { useEffect, useMemo, useState } from "react";
import { withBasePath } from "../lib/base-path";

const DEFAULT_ICON =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png";

const BADGES = {
	oauth2: { label: "OAUTH 2.0", className: "hn-badge-oauth" },
	api_key: { label: "API KEY", className: "hn-badge-neutral" },
	none: { label: "OPEN", className: "hn-badge-neutral" },
};

function AuthBadge({ authType }) {
	// An auth type this component doesn't know is not "no auth" — label it
	// honestly rather than presenting the server as openly accessible.
	const badge = BADGES[authType] ?? {
		label: "UNKNOWN",
		className: "hn-badge-neutral",
	};
	return (
		<span className={`hn-catalog-badge ${badge.className}`}>{badge.label}</span>
	);
}

function CatalogCard({ server }) {
	return (
		<div className="hn-catalog-card">
			<div className="hn-catalog-card-head">
				<span className="hn-catalog-icon">
					<img src={server.iconUrl ?? DEFAULT_ICON} alt="" loading="lazy" />
				</span>
				<div className="hn-catalog-id">
					<div className="hn-catalog-name-row">
						<span className="hn-catalog-name">{server.name}</span>
						<AuthBadge authType={server.authType} />
					</div>
					<div className="hn-catalog-url">{server.url}</div>
				</div>
			</div>
			<p className="hn-catalog-desc">
				{server.description || "No description provided."}
			</p>
		</div>
	);
}

export function MCPCatalog() {
	const [servers, setServers] = useState(null); // null = loading
	const [failed, setFailed] = useState(false);
	const [query, setQuery] = useState("");

	useEffect(() => {
		const controller = new AbortController();
		void (async () => {
			try {
				const res = await fetch(withBasePath("/api/mcp-catalog.json"), {
					signal: controller.signal,
				});
				if (!res.ok) throw new Error("unavailable");
				const data = await res.json();
				if (!data.servers) throw new Error("unavailable");
				setServers(data.servers);
			} catch {
				if (!controller.signal.aborted) setFailed(true);
			}
		})();
		return () => {
			controller.abort();
		};
	}, []);

	const filtered = useMemo(() => {
		if (!servers) return [];
		const q = query.trim().toLowerCase();
		if (!q) return servers;
		return servers.filter(
			(server) =>
				server.name.toLowerCase().includes(q) ||
				(server.description ?? "").toLowerCase().includes(q),
		);
	}, [servers, query]);

	if (failed) {
		return (
			<div className="hn-catalog-empty">
				The official catalog is unavailable right now — see the{" "}
				<a
					href="https://github.com/jr-k/harnesst/blob/main/backend/app/mcp/servers/catalog.yaml"
					target="_blank"
					rel="noreferrer"
				>
					bundled snapshot
				</a>{" "}
				for the list it falls back to.
			</div>
		);
	}

	return (
		<div className="hn-catalog">
			<div className="hn-catalog-toolbar">
				<input
					type="search"
					className="hn-catalog-search"
					placeholder="Search the catalog…"
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
					}}
				/>
				{servers && (
					<span className="hn-catalog-count">
						{query.trim()
							? `${filtered.length} of ${servers.length} servers`
							: `${servers.length} server${servers.length === 1 ? "" : "s"}`}
					</span>
				)}
			</div>
			{servers === null ? (
				<div className="hn-catalog-grid">
					{Array.from({ length: 6 }, (_, i) => (
						<div key={i} className="hn-catalog-skeleton" />
					))}
				</div>
			) : filtered.length > 0 ? (
				<div className="hn-catalog-grid">
					{filtered.map((server) => (
						<CatalogCard key={server.url} server={server} />
					))}
				</div>
			) : (
				<div className="hn-catalog-empty">
					No catalog servers match your search.
				</div>
			)}
		</div>
	);
}
