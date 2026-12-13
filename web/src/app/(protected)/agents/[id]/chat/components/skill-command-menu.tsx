"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { SkillAvatar } from "@/components/ui/skill-avatar";
import * as agentsApi from "@/lib/api/resources/agents";
import * as skillsApi from "@/lib/api/resources/skills";
import { cn } from "@/lib/utils";
import type { InvokedSkill } from "@/types/skills";

/** A message invokes at most this many skills (`MAX_INVOKED_SKILLS`). */
export const MAX_INVOKED_SKILLS = 5;

export interface SkillCommand {
	id: string;
	name: string;
	description: string;
	emoji: string | null;
	color: string | null;
	imageRevision: string | null;
	section: string;
}

export interface SkillCatalog {
	agentId: string;
	commands: SkillCommand[];
	byName: Map<string, SkillCommand>;
}

const AGENT_SECTION = "This agent";
const LIBRARY_SECTION = "Library";
const REFRESH_AFTER_MS = 60_000;

async function fetchCatalog(agentId: string): Promise<SkillCatalog> {
	const [resources, library] = await Promise.all([
		agentsApi.getAgentResources(agentId),
		skillsApi.listSkills(),
	]);
	const byName = (left: { name: string }, right: { name: string }) =>
		left.name.localeCompare(right.name);
	const agentIds = new Set(resources.skills.map((skill) => skill.id));
	const commands: SkillCommand[] = [...resources.skills].sort(byName).map(
		(skill) => ({
			id: skill.id,
			name: skill.name,
			description: skill.description,
			emoji: skill.emoji,
			color: skill.color,
			imageRevision: skill.imageRevision,
			section: AGENT_SECTION,
		}),
	);
	const others = library.filter((skill) => !agentIds.has(skill.id)).sort(byName);
	const sources = [
		...new Set(
			others
				.map((skill) => skill.sourceName)
				.filter((name): name is string => Boolean(name)),
		),
	].sort((left, right) => left.localeCompare(right));
	for (const section of [LIBRARY_SECTION, ...sources]) {
		for (const skill of others) {
			const skillSection = skill.sourceName ?? LIBRARY_SECTION;
			if (skillSection !== section) continue;
			commands.push({
				id: skill.id,
				name: skill.name,
				description: skill.description,
				emoji: skill.emoji,
				color: skill.color,
				imageRevision: skill.imageRevision,
				section,
			});
		}
	}
	return {
		agentId,
		commands,
		byName: new Map(commands.map((command) => [command.name, command])),
	};
}

/**
 * The skills the `/` menu offers for an agent: its own first, then the rest
 * of the library, then one section per connected repository. Loaded on
 * first use and refreshed in the background when the menu reopens.
 */
export function useSkillCatalog(agentId: string) {
	const [catalog, setCatalog] = useState<SkillCatalog | null>(null);
	const [loading, setLoading] = useState(false);
	const request = useRef<{
		agentId: string;
		at: number;
		promise: Promise<SkillCatalog>;
	} | null>(null);

	const load = useCallback(
		(options?: { refresh?: boolean }): Promise<SkillCatalog> => {
			const current = request.current;
			if (
				current?.agentId === agentId &&
				!(options?.refresh && Date.now() - current.at > REFRESH_AFTER_MS)
			) {
				return current.promise;
			}
			setLoading(true);
			const promise = fetchCatalog(agentId);
			request.current = { agentId, at: Date.now(), promise };
			promise
				.then((next) => {
					if (request.current?.promise === promise) setCatalog(next);
				})
				.catch(() => {
					if (request.current?.promise === promise) request.current = null;
				})
				.finally(() => {
					if (request.current?.promise === promise || !request.current) {
						setLoading(false);
					}
				});
			return promise;
		},
		[agentId],
	);

	return {
		catalog: catalog?.agentId === agentId ? catalog : null,
		loading,
		load,
	};
}

/** The `/query` being typed right before the caret, if any. */
export function findSlashQuery(
	text: string,
	caret: number,
): { start: number; query: string } | null {
	const match = /(?:^|\s)\/([a-z0-9-]*)$/i.exec(text.slice(0, caret));
	if (!match) return null;
	return { start: caret - match[1].length - 1, query: match[1].toLowerCase() };
}

const INVOCATION = /(?:^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?![\w-])/g;

/** The catalog skills written as `/name` in `text`, in order, once each. */
export function invokedSkillsInText(
	text: string,
	catalog: SkillCatalog | null,
): InvokedSkill[] {
	if (!catalog || !text.includes("/")) return [];
	const found = new Map<string, InvokedSkill>();
	for (const match of text.matchAll(INVOCATION)) {
		const command = catalog.byName.get(match[1]);
		if (command && !found.has(command.id)) {
			found.set(command.id, { id: command.id, name: command.name });
		}
	}
	return [...found.values()].slice(0, MAX_INVOKED_SKILLS);
}

/** `text` without its `/name` invocation(s). */
export function removeInvocation(text: string, name: string): string {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return text
		.replace(new RegExp(`(^|\\s)/${escaped}(?![\\w-])[ \\t]?`, "g"), "$1")
		.replace(/^[ \t]+/, "");
}

function rank(command: SkillCommand, query: string): number | null {
	if (!query) return 0;
	const name = command.name;
	if (name.startsWith(query)) return 0;
	if (name.split("-").some((word) => word.startsWith(query))) return 1;
	if (name.includes(query)) return 2;
	if (command.description.toLowerCase().includes(query)) return 3;
	return null;
}

/** The commands matching `query`, still grouped by section. */
export function filterCommands(
	commands: SkillCommand[],
	query: string,
): SkillCommand[] {
	const sections = [...new Set(commands.map((command) => command.section))];
	const ranked = commands
		.map((command, index) => ({ command, index, rank: rank(command, query) }))
		.filter(
			(entry): entry is { command: SkillCommand; index: number; rank: number } =>
				entry.rank !== null,
		);
	return ranked
		.sort(
			(left, right) =>
				sections.indexOf(left.command.section) -
					sections.indexOf(right.command.section) ||
				left.rank - right.rank ||
				left.index - right.index,
		)
		.map((entry) => entry.command);
}

export function SkillCommandMenu({
	commands,
	query,
	loading,
	activeIndex,
	onActiveIndexChange,
	onPick,
}: {
	commands: SkillCommand[];
	query: string;
	loading: boolean;
	activeIndex: number;
	onActiveIndexChange: (index: number) => void;
	onPick: (command: SkillCommand) => void;
}) {
	const t = useTranslations("chat.skillMenu");
	const listRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		listRef.current
			?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [activeIndex]);

	const rows = useMemo(() => {
		const items: Array<
			| { kind: "section"; label: string }
			| { kind: "command"; command: SkillCommand; index: number }
		> = [];
		commands.forEach((command, index) => {
			if (index === 0 || commands[index - 1].section !== command.section) {
				items.push({ kind: "section", label: command.section });
			}
			items.push({ kind: "command", command, index });
		});
		return items;
	}, [commands]);

	return (
		<div
			ref={listRef}
			role="listbox"
			id="skill-command-menu"
			aria-label={t("label")}
			className="max-h-80 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
			// Keeps the focus, and so the caret, in the textarea.
			onMouseDown={(event) => {
				event.preventDefault();
			}}
		>
			{commands.length === 0 ? (
				<div className="flex items-center gap-2 px-2.5 py-2 text-[13px] text-muted-foreground">
					{loading ? (
						<>
							<Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
							{t("loading")}
						</>
					) : query ? (
						t("noMatch", { query })
					) : (
						t("empty")
					)}
				</div>
			) : (
				rows.map((row) =>
					row.kind === "section" ? (
						<div
							key={`section-${row.label}`}
							className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground first:pt-1"
						>
							{row.label === AGENT_SECTION
								? t("sections.agent")
								: row.label === LIBRARY_SECTION
									? t("sections.library")
									: row.label}
						</div>
					) : (
						<div
							key={row.command.id}
							role="option"
							id={`skill-command-${row.command.id}`}
							aria-selected={row.index === activeIndex}
							data-index={row.index}
							className={cn(
								"flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5",
								row.index === activeIndex && "bg-accent text-accent-foreground",
							)}
							onMouseMove={() => {
								if (row.index !== activeIndex) onActiveIndexChange(row.index);
							}}
							onClick={() => {
								onPick(row.command);
							}}
						>
							<SkillAvatar
								skillId={row.command.id}
								name={row.command.name}
								emoji={row.command.emoji}
								color={row.command.color}
								imageRevision={row.command.imageRevision}
								size="xs"
							/>
							<div className="min-w-0 flex-1">
								<div className="truncate text-[13px] font-medium">
									/{row.command.name}
								</div>
								<div className="truncate text-xs text-muted-foreground">
									{row.command.description}
								</div>
							</div>
						</div>
					),
				)
			)}
		</div>
	);
}
