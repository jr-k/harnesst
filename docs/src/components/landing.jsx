"use client";

import Link from "next/link";
import { useState } from "react";

const CLONE_COMMAND = "git clone https://github.com/jr-k/harnesst && cd harnesst && make up";

function CloneChip() {
	const [copied, setCopied] = useState(false);

	const copy = () => {
		void navigator.clipboard.writeText(CLONE_COMMAND).then(() => {
			setCopied(true);
			setTimeout(() => {
				setCopied(false);
			}, 2000);
		});
	};

	return (
		// Display and clipboard share CLONE_COMMAND — a reader copying the
		// visible text by hand must get the same runnable command.
		<span className="hn-clone-chip">
			<span className="hn-dollar">$</span> {CLONE_COMMAND}
			<button type="button" className="hn-clone-copy" onClick={copy}>
				{copied ? "copied!" : "copy"}
			</button>
		</span>
	);
}

export function LandingHero() {
	return (
		<div className="hn-hero">
			<div className="hn-eyebrow">{"// Open-source MCP client for teams"}</div>
			<h1 className="hn-hero-title">
				Ship agents to your team, not to someone&apos;s laptop.
			</h1>
			<p className="hn-hero-sub">
				Register MCP servers once, define agents with guardrails, and run them
				in the browser, in Slack, or on a schedule, all on infrastructure you
				control.
			</p>
			<div className="hn-cta-row">
				<Link href="/get-started" className="hn-btn-cta">
					Get started →
				</Link>
				<CloneChip />
			</div>
		</div>
	);
}

const FEATURES = [
	{
		num: "01 / Agents",
		title: "Prompt, tools, subagents",
		text: "Coordinators dispatch work to specialized subagents, with streaming and checkpointing.",
	},
	{
		num: "02 / Guardrails",
		title: "Per-tool approval rules",
		text: "Always allow, needs approval, or disabled. Approvals land in chat or Slack.",
	},
	{
		num: "03 / Runs",
		title: "Durable & scheduled",
		text: "Redis-backed runs survive the browser; cron triggers run agents in the background.",
	},
	{
		num: "04 / Your infra",
		title: "Self-hosted, encrypted",
		text: "AES-GCM keys, Argon2 auth, per-user OAuth tokens, all in your own Postgres.",
	},
];

export function FeatureStrip() {
	return (
		<div className="hn-feature-strip">
			{FEATURES.map((feature) => (
				<div key={feature.num} className="hn-feature-cell">
					<div className="hn-feature-num">{feature.num}</div>
					<div className="hn-feature-title">{feature.title}</div>
					<p className="hn-feature-text">{feature.text}</p>
				</div>
			))}
		</div>
	);
}

const AGENT_CHIPS = [
	{ emoji: "📊", name: "data-analyst", background: "#FBF0C9" },
	{ emoji: "🎧", name: "support-orchestrator", background: "#F6DDE5" },
	{ emoji: "💶", name: "pricing-analyst", background: "#F8E4C6" },
];

export function AgentChips() {
	return (
		<div className="hn-agent-chips">
			<span className="hn-agent-chips-label">agents in production:</span>
			{AGENT_CHIPS.map((chip) => (
				<span key={chip.name} className="hn-agent-chip">
					<span
						className="hn-agent-chip-emoji"
						style={{ background: chip.background }}
					>
						{chip.emoji}
					</span>
					{chip.name}
				</span>
			))}
		</div>
	);
}
