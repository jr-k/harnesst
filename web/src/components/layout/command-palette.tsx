"use client";

import {
	useEffect,
	useEffectEvent,
	useId,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent,
	type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
	AlarmClock,
	Bot,
	Code,
	Folder,
	MessagesSquare,
	ScrollText,
	Search,
	Server,
	type LucideIcon,
} from "lucide-react";

import { ServerIconTile } from "@/app/(protected)/mcp-servers/components/server-icon-tile";
import { CodebaseGlyph, codebaseLocation } from "@/components/codebases/codebase-glyph";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { SkillAvatar } from "@/components/ui/skill-avatar";
import { navigateWithUnsavedChanges } from "@/hooks/use-unsaved-changes-warning";
import { listThreads } from "@/lib/api/resources/threads";
import {
	orderedSections,
	PALETTE_SECTIONS,
	paletteSection,
	rankMatches,
	type PaletteSection,
} from "@/lib/command-palette";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useCodebasesStore } from "@/stores/codebases-store";
import { useCommandPaletteStore } from "@/stores/command-palette-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useTriggersStore } from "@/stores/triggers-store";
import type { Thread } from "@/types/threads";

const DEBOUNCE_MS = 180;
/** Results per section while every section is shown, then in a single one. */
const MIXED_LIMIT = 5;
const SECTION_LIMIT = 30;

const SECTION_ICONS: Record<PaletteSection, { icon: LucideIcon; color: string }> = {
	conversations: { icon: MessagesSquare, color: "text-sky-600 dark:text-sky-400" },
	projects: { icon: Folder, color: "text-brand" },
	agents: { icon: Bot, color: "text-violet-600 dark:text-violet-400" },
	triggers: { icon: AlarmClock, color: "text-amber-600 dark:text-amber-400" },
	mcpServers: { icon: Server, color: "text-emerald-600 dark:text-emerald-400" },
	skills: { icon: ScrollText, color: "text-rose-600 dark:text-rose-400" },
	code: { icon: Code, color: "text-teal-600 dark:text-teal-400" },
};

interface PaletteItem {
	id: string;
	name: string;
	detail?: string | null;
	/** Searched along with the name, after it. */
	keywords?: string | null;
	href: string;
	icon: ReactNode;
}

interface PaletteGroup {
	section: PaletteSection;
	total: number;
	items: PaletteItem[];
}

interface FoundThreads {
	query: string;
	threads: Thread[];
	total: number;
}

const OPEN_DIALOGS =
	'[data-slot="dialog-content"][data-state="open"], [data-slot="sheet-content"][data-state="open"], [aria-modal="true"]';

/** The search of the whole workspace, opened with ⌘K or Ctrl+K from any page. */
export function CommandPalette() {
	const open = useCommandPaletteStore((state) => state.open);
	const setOpen = useCommandPaletteStore((state) => state.setOpen);

	const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
		if (event.key.toLowerCase() !== "k") return;
		if (!open && document.querySelector(OPEN_DIALOGS)) return;
		event.preventDefault();
		event.stopPropagation();
		setOpen(!open);
	});

	useEffect(() => {
		// Captured, as the editors keep their keys to themselves.
		window.addEventListener("keydown", onShortcut, true);
		return () => {
			window.removeEventListener("keydown", onShortcut, true);
		};
	}, []);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			{open && (
				<PaletteContent
					onClose={() => {
						setOpen(false);
					}}
				/>
			)}
		</Dialog>
	);
}

function useSectionLabels(): Record<PaletteSection, string> {
	const tNav = useTranslations("layout.nav");
	const tPages = useTranslations("layout.pageTitles");
	return {
		conversations: tNav("conversations"),
		projects: tPages("projects"),
		agents: tNav("agents"),
		triggers: tNav("triggers"),
		mcpServers: tNav("mcpServers"),
		skills: tNav("skills"),
		code: tPages("code"),
	};
}

/** What the browser already holds, every section but the conversations. */
function useLocalItems(): Record<Exclude<PaletteSection, "conversations">, PaletteItem[]> {
	const tStatus = useTranslations("triggers.status");
	const agents = useAgentsStore((state) => state.agents);
	const projects = useProjectsStore((state) => state.projects);
	const triggers = useTriggersStore((state) => state.triggers);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const skills = useSkillsStore((state) => state.skills);
	const codebases = useCodebasesStore((state) => state.codebases);

	return useMemo(() => {
		const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]));
		return {
			agents: agents
				.filter((agent) => !agent.isArchived && agent.currentUserPermission)
				.map((agent) => ({
					id: agent.id,
					name: agent.name,
					detail: agent.description,
					keywords: [agent.description, agent.group].join(" "),
					href: `/agents/${agent.id}`,
					icon: (
						<AgentAvatar
							agentId={agent.id}
							name={agent.name}
							emoji={agent.emoji}
							color={agent.color}
							imageRevision={agent.imageRevision}
							size="2xs"
						/>
					),
				})),
			projects: projects.map((project) => ({
				id: project.id,
				name: project.name,
				detail: project.description,
				keywords: [project.description, project.group].join(" "),
				href: `/projects/${project.id}`,
				icon: <ProjectGlyph project={project} className="size-4 text-[14px]" />,
			})),
			// Archived ones stay within reach, after the others.
			triggers: [...triggers]
				.sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null))
				.map((trigger) => {
					const agentName = agentNames.get(trigger.agentId);
					return {
						id: trigger.id,
						name: trigger.name,
						detail: trigger.archivedAt
							? tStatus("archived")
							: trigger.isActive
								? agentName
								: tStatus("paused"),
						keywords: [agentName, trigger.group].join(" "),
						href: `/triggers/${trigger.id}`,
						icon: <AlarmClock className="size-4 text-amber-600 dark:text-amber-400" />,
					};
				}),
			mcpServers: mcpServers.map((server) => ({
				id: server.id,
				name: server.name,
				detail: server.description,
				keywords: [server.description, server.group].join(" "),
				href: `/mcp-servers/${server.id}`,
				icon: (
					<ServerIconTile
						serverId={server.id}
						name={server.name}
						iconUrl={server.iconUrl}
						imageRevision={server.imageRevision}
						size={26}
						className="size-[22px] text-[11px]"
					/>
				),
			})),
			skills: skills.map((skill) => ({
				id: skill.id,
				name: skill.name,
				detail: skill.description,
				keywords: [skill.description, skill.group].join(" "),
				href: `/skills/${skill.id}`,
				icon: (
					<SkillAvatar
						skillId={skill.id}
						name={skill.name}
						emoji={skill.emoji}
						color={skill.color}
						imageRevision={skill.imageRevision}
						size="xs"
						className="size-[22px]"
					/>
				),
			})),
			code: codebases.map((codebase) => ({
				id: codebase.id,
				name: codebase.name,
				detail: codebaseLocation(codebase),
				keywords: [codebaseLocation(codebase), codebase.description, codebase.group].join(" "),
				href: `/code/${codebase.id}`,
				icon: <CodebaseGlyph codebase={codebase} className="size-4 text-[14px]" />,
			})),
		};
	}, [agents, projects, triggers, mcpServers, skills, codebases, tStatus]);
}

/** Conversations are searched on the server, which holds more than the sidebar. */
function useFoundThreads(query: string): FoundThreads | null {
	const [found, setFound] = useState<FoundThreads | null>(null);

	useEffect(() => {
		if (!query) return;
		let cancelled = false;
		const timer = window.setTimeout(() => {
			listThreads({
				q: query,
				limit: SECTION_LIMIT,
				offset: 0,
				order: "activity",
				includeApi: true,
			})
				.then((page) => {
					if (!cancelled) setFound({ query, threads: page.items, total: page.total });
				})
				.catch((error: unknown) => {
					console.error("Error searching conversations:", error);
					if (!cancelled) setFound({ query, threads: [], total: 0 });
				});
		}, DEBOUNCE_MS);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [query]);

	return found;
}

function PaletteContent({ onClose }: { onClose: () => void }) {
	const tc = useTranslations("common");
	const tThread = useTranslations("layout.thread");
	const tResources = useTranslations("chat.resources");
	const labels = useSectionLabels();
	const pathname = usePathname();
	const router = useRouter();
	const listId = useId();
	const list = useRef<HTMLDivElement>(null);
	const filters = useRef<HTMLDivElement>(null);
	const [term, setTerm] = useState("");
	const [only, setOnly] = useState<PaletteSection | null>(null);
	const [active, setActive] = useState(0);
	const query = term.trim();
	const localItems = useLocalItems();
	const recentThreads = useThreadsStore((state) => state.threads);
	const found = useFoundThreads(query);
	// Earlier conversations stay in sight while the next ones load, but Enter
	// must not open one of them.
	const settled =
		query === "" ||
		found?.query === query ||
		(only !== null && only !== "conversations");

	useEffect(() => {
		// The only section the app does not load at startup.
		useCodebasesStore
			.getState()
			.fetchCodebases()
			.catch(() => undefined);
	}, []);

	const groups = useMemo<PaletteGroup[]>(() => {
		const threads = query
			? (found?.threads ?? [])
			: recentThreads.filter((thread) => !thread.archivedAt);
		return orderedSections(paletteSection(pathname)).map((section) => {
			if (section !== "conversations") {
				const items = rankMatches(query, localItems[section]);
				return { section, items, total: items.length };
			}
			return {
				section,
				total: query ? (found?.total ?? 0) : threads.length,
				items: threads.map((thread) => ({
					id: thread.id,
					name: thread.firstMessageContent?.trim() || tThread("untitled"),
					detail: thread.agentName,
					href: `/agents/${thread.agentId}/chat/${thread.id}`,
					icon: (
						<AgentAvatar
							agentId={thread.agentId}
							name={thread.agentName}
							emoji={thread.agentEmoji}
							color={thread.agentColor}
							imageRevision={thread.agentImageRevision}
							size="2xs"
						/>
					),
				})),
			};
		});
	}, [query, found, recentThreads, localItems, pathname, tThread]);

	// Before anything is typed, the browsed section stands in for all of them.
	const shownSection =
		only ?? (query ? null : (paletteSection(pathname) ?? "conversations"));
	const shownGroups = groups
		.filter((group) => shownSection === null || group.section === shownSection)
		.map((group) => ({
			...group,
			items: group.items.slice(0, only ? SECTION_LIMIT : MIXED_LIMIT),
		}))
		.filter((group) => group.items.length > 0);
	const items = shownGroups.flatMap((group) => group.items);
	const activeIndex = Math.min(active, Math.max(items.length - 1, 0));
	const offsets = shownGroups.map((_, index) =>
		shownGroups.slice(0, index).reduce((count, group) => count + group.items.length, 0),
	);

	useEffect(() => {
		list.current
			?.querySelector('[aria-selected="true"]')
			?.scrollIntoView({ block: "nearest" });
	}, [activeIndex]);

	useEffect(() => {
		filters.current
			?.querySelector('[aria-pressed="true"]')
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [only]);

	const narrow = (next: PaletteSection | null) => {
		setOnly(next);
		setActive(0);
		list.current?.scrollTo({ top: 0 });
	};

	const visit = (href: string) => {
		onClose();
		void navigateWithUnsavedChanges(() => {
			router.push(href);
		});
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Tab") {
			// The field is the only stop of the dialog: Tab goes through the
			// sections, the arrows through the results.
			event.preventDefault();
			const choices = [null, ...PALETTE_SECTIONS];
			const step = event.shiftKey ? -1 : 1;
			const next = (choices.indexOf(only) + step + choices.length) % choices.length;
			narrow(choices.at(next) ?? null);
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (items.length === 0) return;
			const step = event.key === "ArrowDown" ? 1 : -1;
			setActive((activeIndex + step + items.length) % items.length);
		} else if (event.key === "Enter") {
			event.preventDefault();
			const item = settled ? items.at(activeIndex) : undefined;
			if (item) visit(item.href);
		}
	};

	return (
		<DialogContent
			showCloseButton={false}
			aria-describedby={undefined}
			// Hung from a fixed height, so the field stays put while the results
			// grow and shrink below it.
			className="top-3 flex max-h-[min(560px,calc(100dvh-1.5rem))] translate-y-0 flex-col gap-0 overflow-hidden! p-0 sm:top-[14vh] sm:max-h-[min(560px,80dvh)] sm:max-w-[min(760px,calc(100%-2rem))]"
		>
			<DialogTitle className="sr-only">{tc("search")}</DialogTitle>
			<div className="flex h-[52px] shrink-0 items-center gap-3 pr-3.5 pl-[18px]">
				<Search aria-hidden className="size-4 shrink-0 text-meta" />
				<input
					type="text"
					role="combobox"
					autoFocus
					autoComplete="off"
					spellCheck={false}
					placeholder={tc("search")}
					aria-label={tc("search")}
					aria-autocomplete="list"
					aria-expanded={items.length > 0}
					aria-controls={listId}
					aria-activedescendant={
						items.length > 0 ? `${listId}-${activeIndex}` : undefined
					}
					value={term}
					onChange={(event) => {
						setTerm(event.target.value);
						setActive(0);
					}}
					onKeyDown={onKeyDown}
					className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-meta"
				/>
				<div className="flex shrink-0 gap-1.5">
					<Key>Tab</Key>
					<Key>Esc</Key>
				</div>
			</div>
			<div
				role="group"
				aria-label={tc("select")}
				// Keeps the focus, and so the keyboard, in the field.
				onMouseDown={(event) => {
					event.preventDefault();
				}}
				ref={filters}
				className="flex shrink-0 gap-0.5 overflow-x-auto px-2.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				<SectionFilter
					label={tc("all")}
					pressed={only === null}
					onClick={() => {
						narrow(null);
					}}
				/>
				{PALETTE_SECTIONS.map((section) => (
					<SectionFilter
						key={section}
						section={section}
						label={labels[section]}
						pressed={only === section}
						dimmed={
							query !== "" &&
							settled &&
							!groups.some(
								(group) => group.section === section && group.items.length > 0,
							)
						}
						onClick={() => {
							narrow(only === section ? null : section);
						}}
					/>
				))}
			</div>
			<div
				ref={list}
				id={listId}
				role="listbox"
				aria-label={tc("search")}
				aria-busy={!settled}
				onMouseDown={(event) => {
					event.preventDefault();
				}}
				className="min-h-0 overflow-y-auto overscroll-contain border-t border-border px-2 pt-1.5 pb-2"
			>
				{items.length === 0 && (
					<p className="px-2.5 py-3.5 text-center text-[13px] text-label dark:text-panel-dim">
						{settled ? tResources("noMatches") : tc("loading")}
					</p>
				)}
				{shownGroups.map((group, groupIndex) => (
					<div
						key={group.section}
						role="group"
						aria-label={labels[group.section]}
						className="[&+&]:mt-1.5 [&+&]:border-t [&+&]:border-border [&+&]:pt-1.5"
					>
						<div className="flex justify-between px-2.5 py-1.5 text-[12px] font-semibold text-label dark:text-panel-dim">
							{labels[group.section]}
							<span className="font-normal tabular-nums text-meta">
								{group.total > group.items.length
									? `${group.items.length} / ${group.total}`
									: group.total}
							</span>
						</div>
						{group.items.map((item, itemIndex) => {
							const position = (offsets.at(groupIndex) ?? 0) + itemIndex;
							return (
								<Link
									key={item.id}
									id={`${listId}-${position}`}
									href={item.href}
									prefetch={false}
									role="option"
									tabIndex={-1}
									aria-selected={position === activeIndex}
									onMouseMove={() => {
										setActive(position);
									}}
									onClick={(event) => {
										if (event.metaKey || event.ctrlKey || event.shiftKey) return;
										event.preventDefault();
										visit(item.href);
									}}
									className="flex min-h-[34px] items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-foreground aria-selected:bg-hover dark:aria-selected:bg-white/[0.08]"
								>
									<span className="flex size-[22px] shrink-0 items-center justify-center">
										{item.icon}
									</span>
									<span className="min-w-[40%] shrink truncate">{item.name}</span>
									{item.detail && (
										<span className="min-w-0 flex-1 truncate text-right text-[12px] text-meta">
											{item.detail}
										</span>
									)}
								</Link>
							);
						})}
					</div>
				))}
			</div>
		</DialogContent>
	);
}

/** A key to press, hidden where there is no keyboard. */
function Key({ children }: { children: string }) {
	return (
		<kbd
			aria-hidden
			className="shrink-0 rounded-[5px] border border-border bg-muted px-1.5 py-px font-sans text-[10.5px] font-medium text-label pointer-coarse:hidden dark:border-white/10 dark:bg-white/[0.06] dark:text-panel-dim"
		>
			{children}
		</kbd>
	);
}

function SectionFilter({
	section,
	label,
	pressed,
	dimmed = false,
	onClick,
}: {
	section?: PaletteSection;
	label: string;
	pressed: boolean;
	/** Nothing matches in it. */
	dimmed?: boolean;
	onClick: () => void;
}) {
	const style = section ? SECTION_ICONS[section] : null;
	const Icon = style?.icon;
	return (
		<button
			type="button"
			tabIndex={-1}
			aria-pressed={pressed}
			onClick={onClick}
			className={cn(
				"flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors",
				pressed
					? "bg-hover text-foreground dark:bg-white/10"
					: "text-label hover:bg-hover dark:text-panel-dim dark:hover:bg-white/[0.06]",
				dimmed && !pressed && "opacity-45",
			)}
		>
			{Icon && <Icon aria-hidden className={cn("size-3.5", style.color)} />}
			{label}
		</button>
	);
}
