"use client";

import {
	AlarmClock,
	ArrowUpRight,
	Bell,
	BellOff,
	Brain,
	Cpu,
	Files,
	Folder,
	FolderInput,
	LoaderCircle,
	MoreHorizontal,
	Pencil,
	ScrollText,
	Settings2,
	Trash2,
} from "lucide-react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	type ReactElement,
	type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
	type ChatHeaderProject,
	useChatHeaderStore,
} from "@/stores/chat-header-store";
import { useModelsStore } from "@/stores/models-store";
import { useProjectsStore } from "@/stores/projects-store";
import { useUserStore } from "@/stores/user-store";
import * as modelsApi from "@/lib/api/resources/models";
import { cn } from "@/lib/utils";
import type {
	Model,
	ModelCredentialSource,
	SubscriptionProvider,
	SubscriptionQuotaWindow,
	SubscriptionUsage,
} from "@/types/models";
import { getProjectFolderPath } from "@/lib/project-folders";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ThreadCost } from "@/lib/api/resources/thread-costs";
import { formatRunAt } from "@/lib/triggers/schedule";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { FadingText } from "@/components/ui/fading-text";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	AGENT_EDITOR_FORBIDDEN_MESSAGE,
	useOpenAgentEditor,
} from "@/hooks/use-open-agent-editor";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import type { ThreadNotifications } from "@/hooks/use-thread-notifications";
import { useEdgeSwipe } from "@/hooks/use-edge-swipe";
import { Switch } from "@/components/ui/switch";
import type { WebPushState } from "@/types/web-push";

/** Round, icon-only header action; `active` tints it brand. */
export function headerIconButtonClass(active = false): string {
	return `relative flex size-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
		active
			? "border-border bg-hover text-foreground hover:bg-hover dark:border-white/10 dark:bg-white/[0.06] dark:text-foreground"
			: "border-border bg-card text-meta hover:bg-hover hover:text-foreground dark:bg-white/5"
	}`;
}

/**
 * The label of an icon-only header action: a bold name, plus an optional
 * line saying what it does or why it is unavailable.
 */
export function HeaderTip({
	label,
	hint,
	children,
}: {
	label: ReactNode;
	hint?: ReactNode;
	children: ReactElement;
}) {
	return (
		<Tooltip delayDuration={120}>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent
				side="bottom"
				sideOffset={8}
				className="max-w-[260px] rounded-[9px] px-3 py-2 text-left shadow-[0_10px_30px_rgba(0,0,0,0.22)]"
			>
				<span className="block text-[12px] font-semibold leading-4">{label}</span>
				{hint && (
					<span className="mt-0.5 block text-[11px] leading-[15px] text-background/70">
						{hint}
					</span>
				)}
			</TooltipContent>
		</Tooltip>
	);
}

/** Pill amount: two decimals, or less than one cent. */
export function formatPillCost(amount: string): string {
	const value = Number(amount);
	return value > 0 && value < 0.01 ? "<\u20090.01$" : `${value.toFixed(2)}$`;
}

/** Hover amount: retain useful precision for small per-token totals. */
export function formatExactCost(amount: string): string {
	return `${Number(amount).toLocaleString("en-US", {
		maximumFractionDigits: 10,
	})}$`;
}

function CostBreakdown({ cost }: { cost: ThreadCost }) {
	if (cost.unpricedCallCount === cost.callCount) {
		return (
			<div className="text-[12px]">
				<p className="font-semibold text-foreground">Cost unavailable</p>
				<p className="mt-1 leading-5 text-meta">
					Token usage or catalog pricing was not retained for these calls. New
					compatible model calls will include usage automatically.
				</p>
			</div>
		);
	}
	const rows = [
		["Input", cost.usageDetails.input, cost.costDetails.input],
		[
			"Cached input",
			cost.usageDetails.inputCacheRead,
			cost.costDetails.inputCacheRead,
		],
		[
			"Cache write",
			cost.usageDetails.inputCacheCreation,
			cost.costDetails.inputCacheCreation,
		],
		["Output", cost.usageDetails.output, cost.costDetails.output],
	] as const;
	return (
		<div className="text-[12px]">
			<table className="w-full tabular-nums">
				<thead>
					<tr className="text-meta">
						<th className="pb-1 text-left font-medium" />
						<th className="pb-1 text-right font-medium">Tokens</th>
						<th className="pb-1 pl-4 text-right font-medium">Cost</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(([label, tokens, amount]) => (
						<tr key={label}>
							<td className="py-0.5 text-subtle">{label}</td>
							<td className="py-0.5 text-right">
								{tokens.toLocaleString("en-US")}
							</td>
							<td className="py-0.5 pl-4 text-right font-mono">
								{formatExactCost(amount)}
							</td>
						</tr>
					))}
					<tr className="border-t border-border font-semibold">
						<td className="pt-1.5">Total</td>
						<td className="pt-1.5 text-right">
							{cost.usageDetails.total.toLocaleString("en-US")}
						</td>
						<td className="pt-1.5 pl-4 text-right font-mono">
							{formatExactCost(cost.costDetails.total)}
						</td>
					</tr>
				</tbody>
			</table>
			{!cost.complete && (
				<p className="mt-2 text-meta">
					{cost.unpricedCallCount} of {cost.callCount} calls have no price or
					usage; this subtotal covers priced calls only.
				</p>
			)}
		</div>
	);
}

const SUBSCRIPTION_NAMES: Record<SubscriptionProvider, string> = {
	chatgpt: "ChatGPT",
	claude: "Claude",
};

const QUOTA_WARNING_PERCENT = 80;

/** The subscription paying for the thread, mirroring the backend's choice:
 * the account serves unless the thread asked for a key that exists. */
function billedSubscription(
	model: Model | undefined,
	credentialSource: ModelCredentialSource | null,
): SubscriptionProvider | null {
	const sources = model?.credentialSources ?? [];
	if (!sources.includes("account")) return null;
	if (credentialSource === "api_key" && sources.includes("api_key")) return null;
	if (model?.providers.includes("openai")) return "chatgpt";
	if (model?.providers.includes("anthropic")) return "claude";
	return null;
}

function formatQuotaPercent(value: number): string {
	if (value > 0 && value < 1) return "<1%";
	if (value > 99 && value < 100) return ">99%";
	return `${Math.round(value)}%`;
}

function formatQuotaReset(iso: string, now = Date.now()): string {
	const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
	if (minutes <= 0) return "Resets now";
	if (minutes < 60) return `Resets in ${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `Resets in ${hours} h ${minutes % 60} min`;
	return `Resets ${new Date(iso).toLocaleString("en-US", {
		weekday: "short",
		hour: "numeric",
		minute: "2-digit",
	})}`;
}

function quotaTone(percent: number) {
	if (percent >= 100) return { text: "text-destructive", bar: "bg-destructive" };
	if (percent >= QUOTA_WARNING_PERCENT) return { text: "text-warning", bar: "bg-warning" };
	return { text: "", bar: "bg-primary" };
}

const RING_RADII = [7.75, 4.25];

/** Concentric rings, outermost first: the short window, then the long one. */
function QuotaRings({ windows }: { windows: SubscriptionQuotaWindow[] }) {
	return (
		<svg viewBox="0 0 18 18" aria-hidden="true" className="size-[18px] shrink-0 -rotate-90">
			{windows.map((window, index) => {
				const radius = RING_RADII[index];
				const circumference = 2 * Math.PI * radius;
				const filled = (Math.min(window.usedPercent, 100) / 100) * circumference;
				return (
					<g key={window.label}>
						<circle
							cx="9"
							cy="9"
							r={radius}
							fill="none"
							strokeWidth="2"
							className="stroke-current opacity-20"
						/>
						{filled > 0 && (
							<circle
								cx="9"
								cy="9"
								r={radius}
								fill="none"
								strokeWidth="2"
								strokeLinecap="round"
								strokeDasharray={`${filled} ${circumference}`}
								className={cn("stroke-current", quotaTone(window.usedPercent).text)}
							/>
						)}
					</g>
				);
			})}
		</svg>
	);
}

/** Rings plus each window's percentage, e.g. "12% / 40%". */
function QuotaGauge({ windows }: { windows: SubscriptionQuotaWindow[] }) {
	return (
		<span className="flex flex-none items-center gap-1.5 tabular-nums">
			<QuotaRings windows={windows} />
			<span>
				{windows.map((window, index) => (
					<span key={window.label}>
						{index > 0 && <span className="text-meta"> / </span>}
						<span className={quotaTone(window.usedPercent).text}>
							{formatQuotaPercent(window.usedPercent)}
						</span>
					</span>
				))}
			</span>
		</span>
	);
}

interface HeaderQuota {
	provider: SubscriptionProvider;
	usage: SubscriptionUsage | null;
	loading: boolean;
	/** The header gauge: the plan's first (shortest) window, then the
	 * fullest of the longer ones. Empty when nothing was reported. */
	rings: SubscriptionQuotaWindow[];
}

function gaugeWindows(windows: SubscriptionQuotaWindow[]): SubscriptionQuotaWindow[] {
	const [short, ...longer] = windows;
	if (!short) return [];
	const fullest = longer.reduce<SubscriptionQuotaWindow | null>(
		(best, window) =>
			best === null || window.usedPercent > best.usedPercent ? window : best,
		null,
	);
	return fullest ? [short, fullest] : [short];
}

/** The quota of the subscription paying for the open thread, re-read with
 * every cost refresh (each settled run) and when the details open. */
function useHeaderQuota(
	provider: SubscriptionProvider | null,
	refreshKey: unknown,
): { quota: HeaderQuota | null; refresh: () => void } {
	const [result, setResult] = useState<{
		provider: SubscriptionProvider;
		usage: SubscriptionUsage | null;
	} | null>(null);
	const [tick, setTick] = useState(0);
	useEffect(() => {
		if (!provider) return;
		let stale = false;
		void modelsApi.getSubscriptionUsage(provider).then(
			(usage) => {
				if (!stale) setResult({ provider, usage });
			},
			() => {
				if (!stale) setResult({ provider, usage: null });
			},
		);
		return () => {
			stale = true;
		};
	}, [provider, refreshKey, tick]);
	const refresh = useCallback(() => {
		setTick((value) => value + 1);
	}, []);
	if (!provider) return { quota: null, refresh };
	const usage = result?.provider === provider ? result.usage : null;
	return {
		quota: {
			provider,
			usage,
			loading: result?.provider !== provider,
			rings: usage?.available ? gaugeWindows(usage.windows) : [],
		},
		refresh,
	};
}

function useHeaderModelCost() {
	const modelId = useChatHeaderStore((state) => state.modelId);
	const ownerId = useChatHeaderStore((state) => state.ownerId);
	const credentialSource = useChatHeaderStore((state) => state.credentialSource);
	const cost = useChatHeaderStore((state) => state.cost);
	const userId = useUserStore((state) => state.user?.id ?? null);
	const model = useModelsStore((state) =>
		state.models.find((candidate) => candidate.id === modelId),
	);
	// Quotas belong to the viewer's own subscription: never shown on
	// someone else's thread.
	const provider =
		ownerId !== null && ownerId === userId
			? billedSubscription(model, credentialSource)
			: null;
	const { quota, refresh: refreshQuota } = useHeaderQuota(
		provider,
		cost?.callCount,
	);
	const showCost = cost !== null && cost.callCount > 0;
	const costLabel = !showCost
		? null
		: cost.unpricedCallCount === cost.callCount
			? "Unavailable"
			: `${cost.complete ? "" : "≥"}${formatPillCost(cost.knownCost)}`;
	return {
		modelId,
		model,
		cost: showCost ? cost : null,
		costLabel,
		quota,
		refreshQuota,
	};
}

function QuotaBreakdown({ quota }: { quota: HeaderQuota }) {
	const name = SUBSCRIPTION_NAMES[quota.provider];
	if (quota.loading) {
		return (
			<div className="space-y-2">
				<div className="h-3 w-24 animate-pulse rounded bg-hairline dark:bg-white/10" />
				<div className="h-1.5 w-full animate-pulse rounded-full bg-hairline dark:bg-white/10" />
				<div className="h-3 w-32 animate-pulse rounded bg-hairline dark:bg-white/10" />
			</div>
		);
	}
	const usage = quota.usage;
	if (!usage?.available) {
		return (
			<div className="text-[12px]">
				<p className="font-semibold text-foreground">Quota unavailable</p>
				<p className="mt-1 leading-5 text-meta">
					{name} did not report the usage of your subscription. Try again in a
					moment.
				</p>
			</div>
		);
	}
	const plan = usage.planType
		? `${usage.planType.charAt(0).toUpperCase()}${usage.planType.slice(1).replaceAll("_", " ")} plan`
		: "Subscription";
	return (
		<div className="text-[12px]">
			<p className="text-meta">
				{name} / {plan}
			</p>
			{usage.windows.length === 0 ? (
				<p className="mt-2 leading-5 text-meta">
					No usage limit reported for this plan.
				</p>
			) : (
				<ul className="mt-2.5 space-y-3">
					{usage.windows.map((window) => {
						const tone = quotaTone(window.usedPercent);
						return (
							<li key={window.label}>
								<div className="flex items-baseline justify-between gap-3">
									<span className="text-subtle">{window.label}</span>
									<span
										className={cn(
											"font-mono font-semibold tabular-nums text-foreground",
											tone.text,
										)}
									>
										{formatQuotaPercent(window.usedPercent)}
									</span>
								</div>
								<div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-hairline dark:bg-white/10">
									<div
										className={cn("h-full rounded-full", tone.bar)}
										style={{ width: `${Math.min(window.usedPercent, 100)}%` }}
									/>
								</div>
								{window.resetsAt && (
									<p className="mt-1 text-[11px] text-meta">
										{formatQuotaReset(window.resetsAt)}
									</p>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{usage.limitReached && (
				<p className="mt-3 rounded-[8px] bg-warning-bg px-3 py-2 leading-[1.5] text-warning">
					Usage limit reached. {name} refuses new requests until the limit
					resets.
				</p>
			)}
		</div>
	);
}

const USAGE_VIEWS = [
	{ key: "cost", label: "Cost" },
	{ key: "quota", label: "Quota" },
] as const;

/** Cost alone on an API key; Cost and Quota side by side on a subscription. */
function ModelUsageDetails({
	cost,
	quota,
}: {
	cost: ThreadCost | null;
	quota: HeaderQuota | null;
}) {
	const [view, setView] = useState<"cost" | "quota">("quota");
	const costView = cost ? (
		<>
			<CostBreakdown cost={cost} />
			{quota && (
				<p className="mt-2 text-[12px] leading-5 text-meta">
					Estimated at API prices. Your {SUBSCRIPTION_NAMES[quota.provider]}{" "}
					subscription covers these calls.
				</p>
			)}
		</>
	) : (
		<p className="text-[12px] leading-5 text-meta">No model calls recorded yet.</p>
	);
	if (!quota) return costView;
	return (
		<>
			<div
				role="tablist"
				aria-label="Usage view"
				className="mb-3 grid grid-cols-2 rounded-[6px] bg-hover p-0.5 dark:bg-white/5"
			>
				{USAGE_VIEWS.map(({ key, label }) => (
					<button
						key={key}
						type="button"
						role="tab"
						aria-selected={view === key}
						className={cn(
							"cursor-pointer whitespace-nowrap rounded-[4px] px-2 py-1 text-[11.5px] font-semibold transition-colors",
							view === key
								? "bg-card text-foreground shadow-xs dark:bg-white/10"
								: "text-meta hover:text-foreground",
						)}
						onClick={() => {
							setView(key);
						}}
					>
						{label}
					</button>
				))}
			</div>
			{view === "cost" ? costView : <QuotaBreakdown quota={quota} />}
		</>
	);
}

function ModelCostPill() {
	const { modelId, model, cost, costLabel, quota, refreshQuota } =
		useHeaderModelCost();
	if (!modelId) return null;

	const showCost = cost !== null;
	const rings = quota?.rings ?? [];
	const showDetails = showCost || rings.length > 0;
	const name = model?.name ?? modelId;
	const ariaParts = [
		`Model ${name}`,
		...rings.map(
			(window) => `${window.label} ${formatQuotaPercent(window.usedPercent)} used`,
		),
		showCost && `cost ${costLabel}`,
	].filter(Boolean);
	const pill = (
		<span
			tabIndex={0}
			aria-label={ariaParts.join(", ")}
			className={`hidden h-[30px] shrink-0 cursor-pointer items-center gap-2 rounded-full border border-border bg-white text-[13px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-brand/40 md:flex dark:bg-white/5 ${
				showDetails ? "pl-2 pr-3" : "w-[30px] justify-center"
			}`}
		>
			{model?.chefSlug ? (
				<ModelSelectorLogo provider={model.chefSlug} />
			) : (
				<Cpu className="size-3.5 text-meta" />
			)}
			{rings.length > 0 && (
				<span className="flex-none border-l border-border pl-2 text-subtle">
					<QuotaGauge windows={rings} />
				</span>
			)}
			{showCost && (
				<span className="flex-none border-l border-border pl-2 text-right tabular-nums text-subtle">
					{costLabel}
				</span>
			)}
		</span>
	);
	return showCost || quota ? (
		<HoverCard
			openDelay={150}
			closeDelay={100}
			onOpenChange={(open) => {
				if (open && quota) refreshQuota();
			}}
		>
			<HoverCardTrigger asChild>{pill}</HoverCardTrigger>
			<HoverCardContent align="end" className="w-80">
				<div className="mb-3 flex items-center gap-2 border-b border-border pb-2.5 text-[12.5px] font-semibold text-foreground">
					{model?.chefSlug && <ModelSelectorLogo provider={model.chefSlug} />}
					<span className="min-w-0 truncate">{name}</span>
				</div>
				<ModelUsageDetails cost={cost} quota={quota} />
			</HoverCardContent>
		</HoverCard>
	) : (
		<HeaderTip label={name} hint="Model used in this conversation">
			{pill}
		</HeaderTip>
	);
}

function ChatMobileModelCost() {
	const { modelId, model, cost, costLabel, quota } = useHeaderModelCost();
	if (!modelId) return null;
	const rings = quota?.rings ?? [];
	return (
		<section className="mb-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					{quota ? "Model, cost and quota" : "Model and cost"}
				</h2>
			</div>
			<div className="overflow-hidden rounded-[12px] border border-sidebar-border bg-card">
				<div className="flex min-h-14 items-center gap-2.5 px-4 py-2.5 text-[15px] font-semibold text-sidebar-foreground">
					{model?.chefSlug && <ModelSelectorLogo provider={model.chefSlug} />}
					<span className="min-w-0 truncate">{model?.name ?? modelId}</span>
					<span className="ml-auto flex flex-none items-center gap-2.5 tabular-nums text-sidebar-muted">
						{rings.length > 0 && <QuotaGauge windows={rings} />}
						{costLabel}
					</span>
				</div>
				<div className="border-t border-sidebar-border px-4 py-3">
					<ModelUsageDetails cost={cost} quota={quota} />
				</div>
			</div>
		</section>
	);
}

/**
 * Publishes the conversation's project to the header. A project the viewer
 * cannot see resolves to none.
 */
export function useChatHeaderProject(
	projectId: string | null,
	folderId: string | null,
) {
	const tree = useProjectsStore((state) => state.tree);
	const setProject = useChatHeaderStore((state) => state.setProject);
	const project = useMemo<ChatHeaderProject | null>(() => {
		const match = projectId
			? tree.find((candidate) => candidate.id === projectId)
			: undefined;
		if (!match) return null;
		const folder = folderId
			? match.folders.find((candidate) => candidate.id === folderId)
			: undefined;
		return {
			id: match.id,
			name: match.name,
			emoji: match.emoji,
			folderPath: folder ? getProjectFolderPath(folder, match.folders) : null,
			href: folder
				? `/projects/${match.id}?folder=${folder.id}`
				: `/projects/${match.id}`,
		};
	}, [folderId, projectId, tree]);
	useEffect(() => {
		setProject(project);
	}, [project, setProject]);
	useEffect(
		() => () => {
			setProject(null);
		},
		[setProject],
	);
}

function ProjectGlyph({
	emoji,
	className,
}: {
	emoji: string | null;
	className?: string;
}) {
	return emoji ? (
		<span aria-hidden className="shrink-0 leading-none">
			{emoji}
		</span>
	) : (
		<Folder className={`shrink-0 text-foreground dark:text-foreground ${className ?? ""}`} />
	);
}

/**
 * Breadcrumb leading the header title: project, then folder. Desktop only
 * beside a title; `standalone` (no title yet) shows it everywhere.
 */
function ProjectCrumb({ standalone = false }: { standalone?: boolean }) {
	const project = useChatHeaderStore((state) => state.project);
	const openPanel = useChatHeaderStore((state) => state.openProjectPanel);
	if (!project) return null;
	const label = project.folderPath
		? `${project.name} / ${project.folderPath}`
		: project.name;
	const chipClass =
		"flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12.5px] font-semibold text-subtle transition-colors hover:border-border hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 data-[state=open]:text-brand dark:bg-white/5 dark:text-muted-foreground dark:hover:text-panel-terminal dark:data-[state=open]:text-panel-terminal";
	const chipContent = (
		<>
			<ProjectGlyph emoji={project.emoji} className="size-3.5" />
			<span className="truncate">{project.name}</span>
			{project.folderPath && (
				<span className="hidden min-w-0 truncate font-medium text-meta lg:inline dark:text-panel-dim">
					/ {project.folderPath}
				</span>
			)}
		</>
	);
	return (
		<span
			className={
				standalone
					? "flex min-w-0 max-w-72 items-center"
					: "hidden min-w-0 max-w-64 shrink items-center gap-2 md:flex"
			}
		>
			{openPanel ? (
				<DropdownMenu
					align="start"
					trigger={
						<button
							type="button"
							aria-label={`Project ${label}`}
							className={chipClass}
						>
							{chipContent}
						</button>
					}
					items={[
						{
							label: "Open project page",
							icon: <ArrowUpRight />,
							href: project.href,
						},
						{ separator: true },
						{
							label: "Open context",
							icon: <Files />,
							onClick: () => {
								openPanel("context");
							},
						},
						{
							label: "Open instructions",
							icon: <ScrollText />,
							onClick: () => {
								openPanel("instructions");
							},
						},
					]}
				/>
			) : (
				<Tooltip>
					<TooltipTrigger asChild>
						<Link
							href={project.href}
							aria-label={`Open project ${label}`}
							className={chipClass}
						>
							{chipContent}
						</Link>
					</TooltipTrigger>
					<TooltipContent side="bottom" sideOffset={7}>
						Open project
					</TooltipContent>
				</Tooltip>
			)}
			{!standalone && (
				<span aria-hidden className="text-ghost dark:text-panel-dim">
					/
				</span>
			)}
		</span>
	);
}

export function ChatMoveToProjectButton({ onMove }: { onMove: () => void }) {
	const inProject = useChatHeaderStore((state) => state.project !== null);
	const label = inProject ? "Move to another project" : "Move to project";
	return (
		<HeaderTip
			label="Move"
			hint={inProject ? "File this conversation in another project" : "File this conversation in a project"}
		>
			<button
				type="button"
				aria-label={label}
				onClick={onMove}
				className={headerIconButtonClass()}
			>
				<FolderInput className="size-3.5" />
			</button>
		</HeaderTip>
	);
}

export function ChatRenameButton({ onRename }: { onRename: () => void }) {
	return (
		<HeaderTip label="Rename" hint="Give this conversation a new title">
			<button
				type="button"
				aria-label="Rename conversation"
				onClick={onRename}
				className={headerIconButtonClass()}
			>
				<Pencil className="size-3.5" />
			</button>
		</HeaderTip>
	);
}

export function ChatDeleteButton({
	onDelete,
	deleting,
}: {
	onDelete: () => void;
	deleting: boolean;
}) {
	return (
		<HeaderTip label="Delete" hint="Delete this conversation and its history">
			<button
				type="button"
				aria-label="Delete conversation"
				disabled={deleting}
				onClick={onDelete}
				className={cn(
					headerIconButtonClass(),
					"hover:text-[#B04A3A] disabled:cursor-wait",
				)}
			>
				{deleting ? (
					<LoaderCircle className="size-3.5 animate-spin" />
				) : (
					<Trash2 className="size-3.5" />
				)}
			</button>
		</HeaderTip>
	);
}

const MobileActionsCloseContext = createContext<() => void>(() => {});

export function ChatMobileTitleRow({
	title,
	onRename,
	onDelete,
}: {
	title: string;
	onRename?: () => void;
	/** Unset when the viewer may not delete this conversation. */
	onDelete?: () => void;
}) {
	const close = useContext(MobileActionsCloseContext);
	return (
		<section className="mt-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					Title
				</h2>
			</div>
			<div className="flex min-h-14 items-center justify-between gap-4 rounded-[12px] border border-sidebar-border bg-card px-4 py-2.5">
				<span className="min-w-0 truncate text-[15px] font-semibold text-sidebar-foreground">
					{title}
				</span>
				<div className="flex shrink-0 items-center gap-2">
					{onDelete && (
						<button
							type="button"
							aria-label="Delete conversation"
							onClick={() => {
								close();
								onDelete();
							}}
							className="flex size-10 touch-manipulation cursor-pointer items-center justify-center rounded-[8px] border border-sidebar-border text-[#B04A3A] transition-[background-color,transform] hover:bg-[#B04A3A]/10 active:scale-[0.98]"
						>
							<Trash2 className="size-4" />
						</button>
					)}
					{onRename && (
						<button
							type="button"
							onClick={() => {
								close();
								onRename();
							}}
							className="flex h-10 shrink-0 touch-manipulation cursor-pointer items-center rounded-[8px] bg-foreground px-3.5 text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] hover:bg-foreground/90 active:scale-[0.98]"
						>
							Rename
						</button>
					)}
				</div>
			</div>
		</section>
	);
}

export function ChatMobileProjectRow({ onMove }: { onMove: () => void }) {
	const close = useContext(MobileActionsCloseContext);
	const project = useChatHeaderStore((state) => state.project);
	return (
		<section className="mt-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					Project
				</h2>
			</div>
			<div className="flex min-h-14 items-center justify-between gap-4 rounded-[12px] border border-sidebar-border bg-card px-4 py-2.5">
				{project ? (
					<Link
						href={project.href}
						onClick={close}
						className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-sidebar-foreground transition-colors hover:text-sidebar-active-icon"
					>
						<ProjectGlyph emoji={project.emoji} className="size-[18px]" />
						<span className="min-w-0">
							<span className="block truncate">{project.name}</span>
							{project.folderPath && (
								<span className="block truncate text-[13px] font-medium text-sidebar-muted">
									{project.folderPath}
								</span>
							)}
						</span>
					</Link>
				) : (
					<span className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-sidebar-muted">
						<Folder className="size-[18px] shrink-0" />
						No project
					</span>
				)}
				<button
					type="button"
					onClick={() => {
						close();
						onMove();
					}}
					className="flex h-10 shrink-0 touch-manipulation cursor-pointer items-center rounded-[8px] bg-foreground px-3.5 text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] hover:bg-foreground/90 active:scale-[0.98]"
				>
					Move
				</button>
			</div>
		</section>
	);
}

function MobileSidebarTrigger() {
	return (
		<SidebarTrigger className="absolute left-3 top-1/2 z-10 size-9 -translate-y-1/2 cursor-pointer rounded-lg border border-sidebar-border bg-sidebar shadow-raised md:hidden" />
	);
}

export function ChatHeaderActions({
	children,
	mobileOnly = false,
}: {
	children: ReactNode;
	mobileOnly?: boolean;
}) {
	const element = useChatHeaderStore((state) => state.actionsEl);
	return element
		? createPortal(
				<div className={mobileOnly ? "contents md:hidden" : "hidden md:contents"}>
					{children}
				</div>,
				element,
			)
		: null;
}

export function ChatHeaderLeadingActions({
	children,
}: {
	children: ReactNode;
}) {
	const element = useChatHeaderStore((state) => state.leadingActionsEl);
	return element ? createPortal(children, element) : null;
}

export function ChatMobileActionsSheet({
	children,
}: {
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const { isMobile } = useSidebar();
	const openMobileActions = useCallback(() => {
		setOpen(true);
	}, []);
	const closeMobileActions = useCallback(() => {
		setOpen(false);
	}, []);

	const {
		contentRef,
		contentStyle,
		gestureControlled,
		handleSheetOpenChange,
		overlayStyle,
	} = useEdgeSwipe({
		edge: "right",
		enabled: isMobile,
		open,
		onOpenChange: setOpen,
	});

	return (
		<Sheet open={open} onOpenChange={handleSheetOpenChange}>
			<ChatHeaderActions mobileOnly>
				<button
					type="button"
					onClick={openMobileActions}
					aria-label="Open conversation options"
					className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-sidebar-border bg-sidebar text-sidebar-muted shadow-raised transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
				>
					<MoreHorizontal className="size-4.5" />
				</button>
			</ChatHeaderActions>
			<SheetContent
				ref={contentRef}
				side="right"
				data-gesture-controlled={gestureControlled || undefined}
				className="w-72 max-w-72 gap-0 border-sidebar-border bg-sidebar p-0 sm:max-w-72"
				overlayStyle={overlayStyle}
				style={contentStyle}
			>
				<SheetHeader className="border-b border-sidebar-border px-5 py-5 pr-12">
					<SheetTitle className="text-[18px]">Conversation options</SheetTitle>
					<SheetDescription className="text-[14px] leading-5">
						Manage this conversation and its sharing settings.
					</SheetDescription>
				</SheetHeader>
				<div className="overflow-y-auto p-5">
					<ChatMobileModelCost />
					<MobileActionsCloseContext.Provider value={closeMobileActions}>
						{children}
					</MobileActionsCloseContext.Provider>
				</div>
			</SheetContent>
		</Sheet>
	);
}

export function ChatMemoryToggle({
	enabled,
	disabled,
	saving,
	onChange,
}: {
	enabled: boolean;
	disabled?: boolean;
	saving?: boolean;
	onChange: (enabled: boolean) => void;
}) {
	const label = enabled
		? "Memories enabled for this conversation"
		: "Memories disabled for this conversation";
	return (
		<div
			className={`flex h-[30px] items-center overflow-hidden rounded-full border text-[11.5px] font-semibold transition-colors ${
				enabled
					? "border-primary bg-primary text-primary-foreground dark:border-white/15 dark:bg-white/[0.14] dark:text-foreground"
					: "border-border bg-card text-meta dark:bg-white/5"
			}`}
		>
			<HeaderTip
				label={enabled ? "Memories on" : "Memories off"}
				hint={
					enabled
						? "The agent can recall and save memories in this conversation"
						: "The agent neither recalls nor saves memories here"
				}
			>
				<button
					type="button"
					aria-label={label}
					aria-pressed={enabled}
					disabled={disabled || saving}
					onClick={() => {
						onChange(!enabled);
					}}
					className={`flex h-full w-[30px] cursor-pointer items-center justify-center transition-colors hover:bg-current/10 disabled:cursor-default disabled:opacity-45 ${enabled ? "" : "hover:text-foreground"}`}
				>
					{saving ? (
						<LoaderCircle className="size-3.5 animate-spin" />
					) : (
						<Brain className="size-3.5" />
					)}
				</button>
			</HeaderTip>
			<HeaderTip label="Memory settings" hint="Review and manage what the agent remembers">
				<Link
					href="/settings?tab=profile&section=memories"
					aria-label="Open memory settings"
					className="flex h-full w-6 items-center justify-center border-l border-current/15 opacity-65 transition-colors hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
				>
					<Settings2 className="size-3" />
				</Link>
			</HeaderTip>
		</div>
	);
}

function threadNotificationsLabel(
	enabled: boolean,
	webPushState: WebPushState,
): string {
	if (!enabled) return "Notifications are off for this conversation";
	if (webPushState === "denied") {
		return "Notifications are on for this conversation, but this browser blocks them";
	}
	if (webPushState === "disabled" || webPushState === "unsupported") {
		return "Notifications are on for this conversation, but not on this browser";
	}
	if (webPushState === "not-configured") {
		return "Notifications are on for this conversation, but push is not configured on this server";
	}
	return "Notifications are on for this conversation";
}

export function ChatMobileNotificationsRow({
	notifications: { enabled, saving, webPushState, setEnabled },
}: {
	notifications: ThreadNotifications;
}) {
	return (
		<div className="border-t border-sidebar-border px-4 py-3">
			<div className="flex min-h-10 items-center justify-between gap-4">
				<span className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-sidebar-foreground">
					{saving ? (
						<LoaderCircle className="size-[18px] shrink-0 animate-spin text-sidebar-active-icon" />
					) : enabled ? (
						<Bell className="size-[18px] shrink-0 text-sidebar-active-icon" />
					) : (
						<BellOff className="size-[18px] shrink-0 text-sidebar-muted" />
					)}
					Notifications
				</span>
				<Switch
					className="h-6 w-11 [&_[data-slot=switch-thumb]]:size-5 [&[data-state=checked]_[data-slot=switch-thumb]]:translate-x-5"
					checked={enabled}
					disabled={saving}
					aria-label="Notifications for this conversation"
					onCheckedChange={(checked) => {
						void setEnabled(checked);
					}}
				/>
			</div>
			<p className="mt-1 text-[13px] leading-5 text-sidebar-muted">
				{threadNotificationsLabel(enabled, webPushState)}.
			</p>
		</div>
	);
}

export function ChatNotificationsToggle({
	notifications: { enabled, saving, webPushState, setEnabled },
}: {
	notifications: ThreadNotifications;
}) {
	const label = threadNotificationsLabel(enabled, webPushState);
	return (
		<div
			className={`flex h-[30px] items-center overflow-hidden rounded-full border text-[11.5px] font-semibold transition-colors ${
				enabled
					? "border-primary bg-primary text-primary-foreground dark:border-white/15 dark:bg-white/[0.14] dark:text-foreground"
					: "border-border bg-card text-meta dark:bg-white/5"
			}`}
		>
			<HeaderTip label={enabled ? "Notifications on" : "Notifications off"} hint={label}>
				<button
					type="button"
					role="switch"
					aria-label="Notifications for this conversation"
					aria-checked={enabled}
					disabled={saving}
					onClick={() => {
						void setEnabled(!enabled);
					}}
					className={`flex h-full w-[30px] cursor-pointer items-center justify-center transition-colors hover:bg-current/10 disabled:cursor-wait disabled:opacity-45 ${enabled ? "" : "hover:text-foreground"}`}
				>
					{saving ? (
						<LoaderCircle className="size-3.5 animate-spin" />
					) : enabled ? (
						<Bell className="size-3.5" />
					) : (
						<BellOff className="size-3.5" />
					)}
				</button>
			</HeaderTip>
			<HeaderTip label="Notification settings" hint="Default for new conversations">
				<Link
					href="/settings?tab=profile&section=preferences"
					aria-label="Default for new conversations"
					className="flex h-full w-6 items-center justify-center border-l border-current/15 opacity-65 transition-colors hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
				>
					<Settings2 className="size-3" />
				</Link>
			</HeaderTip>
		</div>
	);
}

function HeaderActionsSlot() {
	const setActionsEl = useChatHeaderStore((state) => state.setActionsEl);
	return <div ref={setActionsEl} className="flex min-w-0 items-center gap-2" />;
}

function HeaderLeadingActionsSlot() {
	const setLeadingActionsEl = useChatHeaderStore(
		(state) => state.setLeadingActionsEl,
	);
	return (
		<div
			ref={setLeadingActionsEl}
			className="col-start-1 hidden min-w-0 items-center gap-2 md:flex"
		/>
	);
}

function HeaderBar({
	children,
	className,
}: {
	children?: ReactNode;
	className?: string;
}) {
	return (
		<div className="relative grid h-14 shrink-0 grid-cols-[44px_minmax(0,1fr)_auto] items-center border-b border-border px-3 md:grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] md:px-5">
			<MobileSidebarTrigger />
			<HeaderLeadingActionsSlot />
			<div
				className={`col-start-2 flex min-w-0 items-center justify-center-safe gap-2 overflow-x-clip ${className ?? ""}`}
			>
				{children}
			</div>
			<div className="col-start-3 flex min-w-0 items-center gap-1 justify-self-end md:gap-2">
				<ModelCostPill />
				<HeaderActionsSlot />
			</div>
		</div>
	);
}

/**
 * Desktop counterpart of `ChatHeader`, laid out in the window title bar
 * above the tabs: conversation actions, the agent (or trigger), the model
 * and the page's own actions.
 */
export function ChatTitleBarActions() {
	const {
		agentId,
		agentName,
		agentEmoji,
		agentColor,
		agentImageRevision,
		triggerId,
		triggerName,
	} = useChatHeaderStore();
	const { openAgentEditor, forbiddenOpen, setForbiddenOpen } =
		useOpenAgentEditor();
	const chipClass =
		"hidden h-[30px] min-w-0 max-w-52 shrink cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card pl-1 pr-3 text-[12.5px] font-semibold text-foreground transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 lg:flex dark:bg-white/5";

	return (
		<div className="flex min-w-0 flex-1 items-center gap-1.5">
			<HeaderLeadingActionsSlot />
			<span className="hidden lg:contents">
				<ProjectCrumb standalone />
			</span>
			{triggerName ? (
				triggerId ? (
					<Link href={`/triggers/${triggerId}`} className={chipClass}>
						<span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-hover dark:bg-white/10">
							<AlarmClock className="size-3" />
						</span>
						<span className="truncate">{triggerName}</span>
					</Link>
				) : (
					<span className={chipClass}>
						<AlarmClock className="ml-1.5 size-3.5 shrink-0" />
						<span className="truncate">{triggerName}</span>
					</span>
				)
			) : (
				agentName &&
				agentId && (
					<HeaderTip label={agentName} hint="Open the agent settings">
						<button
							type="button"
							onClick={() => {
								void openAgentEditor(agentId);
							}}
							className={chipClass}
						>
							<AgentAvatar
								agentId={agentId}
								name={agentName}
								imageRevision={agentImageRevision}
								color={agentColor}
								emoji={agentEmoji}
								size="2xs"
							/>
							<span className="truncate">{agentName}</span>
						</button>
					</HeaderTip>
				)
			)}
			<div className="ml-auto flex shrink-0 items-center gap-1.5">
				<ModelCostPill />
				<HeaderActionsSlot />
			</div>
			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="No access"
				message={AGENT_EDITOR_FORBIDDEN_MESSAGE}
			/>
		</div>
	);
}

/**
 * Harnesst chat header (design 8a): 56px, centered round avatar +
 * agent name, hairline bottom border like the other page top bars. The agent
 * name leads to the agent's page, gated on `editor` there (the gate opens a
 * "No access" dialog when the viewer is too weak).
 */
export function ChatHeader() {
	const {
		agentId,
		agentName,
		agentEmoji,
		agentColor,
		agentImageRevision,
		triggerId,
		triggerName,
		triggerRunAt,
	} = useChatHeaderStore();
	const { openAgentEditor, forbiddenOpen, setForbiddenOpen } =
		useOpenAgentEditor();

	if (triggerName) {
		return (
			<HeaderBar className="text-[14px]">
				<ProjectCrumb />
				{agentName ? (
					<span
						title={`${agentName} / Started by a trigger`}
						className="relative flex shrink-0"
					>
						<AgentAvatar
							agentId={agentId}
							name={agentName}
							imageRevision={agentImageRevision}
							color={agentColor}
							emoji={agentEmoji}
							size="xs"
						/>
						<span className="absolute -right-1 -bottom-1 flex size-[15px] items-center justify-center rounded-full bg-sidebar-accent text-foreground ring-2 ring-background">
							<AlarmClock className="size-[9px]" strokeWidth={2.75} />
						</span>
					</span>
				) : (
					<div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-hover dark:bg-white/10">
						<AlarmClock className="size-3.5 text-foreground" />
					</div>
				)}
				{triggerId ? (
					<Link
						href={`/triggers/${triggerId}`}
						className="flex min-w-0 cursor-pointer rounded-sm font-semibold leading-none text-foreground transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 dark:hover:text-panel-terminal"
					>
						<FadingText text={triggerName} />
					</Link>
				) : (
					<FadingText
						text={triggerName}
						className="font-semibold leading-none text-foreground"
					/>
				)}
				{triggerRunAt && (
					<span className="hidden md:contents">
						<span className="shrink-0 text-ghost dark:text-panel-dim">/</span>
						<FadingText
							text={formatRunAt(
								triggerRunAt,
								Intl.DateTimeFormat().resolvedOptions().timeZone,
							)}
							className="font-mono text-[12px] leading-none text-meta dark:text-panel-dim"
						/>
					</span>
				)}
			</HeaderBar>
		);
	}

	if (!agentName) {
		return (
			<HeaderBar>
				<ProjectCrumb standalone />
			</HeaderBar>
		);
	}

	return (
		<HeaderBar>
			<ProjectCrumb />
			<AgentAvatar
				agentId={agentId}
				name={agentName}
				imageRevision={agentImageRevision}
				color={agentColor}
				emoji={agentEmoji}
				size="xs"
			/>
			{agentId ? (
				<button
					type="button"
					onClick={() => {
						void openAgentEditor(agentId);
					}}
					className="flex min-w-0 cursor-pointer rounded-sm text-[14px] font-semibold leading-none tracking-[-0.01em] text-foreground transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 dark:hover:text-panel-terminal"
				>
					<FadingText text={agentName} />
				</button>
			) : (
				<FadingText
					text={agentName}
					className="text-[14px] font-semibold leading-none tracking-[-0.01em] text-foreground"
				/>
			)}

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="No access"
				message={AGENT_EDITOR_FORBIDDEN_MESSAGE}
			/>
		</HeaderBar>
	);
}
