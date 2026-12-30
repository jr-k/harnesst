"use client";

import {
	AlarmClock,
	Archive,
	ArchiveRestore,
	ArrowUpRight,
	Bell,
	BellOff,
	Brain,
	CircleCheck,
	Cpu,
	Files,
	Folder,
	FolderInput,
	FolderMinus,
	LoaderCircle,
	Mail,
	MailOpen,
	MoreHorizontal,
	Pencil,
	ScrollText,
	Settings2,
	Tag,
	Trash2,
	Undo2,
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
import { useLocale, useTranslations } from "next-intl";
import {
	type ChatHeaderProject,
	useChatHeaderStore,
} from "@/stores/chat-header-store";
import { useModelsStore } from "@/stores/models-store";
import { useCodebasesStore } from "@/stores/codebases-store";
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
import { CodebaseGlyph } from "@/components/codebases/codebase-glyph";
import { TagDot } from "@/components/threads/thread-tag";
import { useThreadTagItems } from "@/hooks/use-thread-tag-menu";
import { useThreadTagsStore } from "@/stores/thread-tags-store";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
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
import { ProjectGlyph } from "@/components/ui/project-glyph";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	agentEditorForbiddenMessage,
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

function HeaderTipContent({ label, hint }: { label: ReactNode; hint?: ReactNode }) {
	return (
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
	);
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
			<HeaderTipContent label={label} hint={hint} />
		</Tooltip>
	);
}

/** Pill amount: two decimals, or less than one cent. */
export function formatPillCost(amount: string, locale: string): string {
	const value = Number(amount);
	const format = (number: number) =>
		number.toLocaleString(locale, {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
		});
	return value > 0 && value < 0.01
		? `<\u2009${format(0.01)}$`
		: `${format(value)}$`;
}

/** Hover amount: retain useful precision for small per-token totals. */
export function formatExactCost(amount: string, locale: string): string {
	return `${Number(amount).toLocaleString(locale, {
		maximumFractionDigits: 10,
	})}$`;
}

function CostBreakdown({ cost }: { cost: ThreadCost }) {
	const t = useTranslations("layout.chatHeader.cost");
	const locale = useLocale();
	if (cost.unpricedCallCount === cost.callCount) {
		return (
			<div className="text-[12px]">
				<p className="font-semibold text-foreground">{t("unavailableTitle")}</p>
				<p className="mt-1 leading-5 text-meta">
					{t("unavailableDescription")}
				</p>
			</div>
		);
	}
	const rows = [
		["input", cost.usageDetails.input, cost.costDetails.input],
		[
			"cachedInput",
			cost.usageDetails.inputCacheRead,
			cost.costDetails.inputCacheRead,
		],
		[
			"cacheWrite",
			cost.usageDetails.inputCacheCreation,
			cost.costDetails.inputCacheCreation,
		],
		["output", cost.usageDetails.output, cost.costDetails.output],
	] as const;
	return (
		<div className="text-[12px]">
			<table className="w-full tabular-nums">
				<thead>
					<tr className="text-meta">
						<th className="pb-1 text-left font-medium" />
						<th className="pb-1 text-right font-medium">{t("tokens")}</th>
						<th className="pb-1 pl-4 text-right font-medium">{t("cost")}</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(([labelKey, tokens, amount]) => (
						<tr key={labelKey}>
							<td className="py-0.5 text-subtle">{t(labelKey)}</td>
							<td className="py-0.5 text-right">
								{tokens.toLocaleString(locale)}
							</td>
							<td className="py-0.5 pl-4 text-right font-mono">
								{formatExactCost(amount, locale)}
							</td>
						</tr>
					))}
					<tr className="border-t border-border font-semibold">
						<td className="pt-1.5">{t("total")}</td>
						<td className="pt-1.5 text-right">
							{cost.usageDetails.total.toLocaleString(locale)}
						</td>
						<td className="pt-1.5 pl-4 text-right font-mono">
							{formatExactCost(cost.costDetails.total, locale)}
						</td>
					</tr>
				</tbody>
			</table>
			{!cost.complete && (
				<p className="mt-2 text-meta">
					{t("partial", {
						unpriced: cost.unpricedCallCount,
						total: cost.callCount,
					})}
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

function formatQuotaPercent(value: number, locale: string): string {
	const format = (percent: number) =>
		new Intl.NumberFormat(locale, {
			style: "percent",
			maximumFractionDigits: 0,
		}).format(percent / 100);
	if (value > 0 && value < 1) return `<${format(1)}`;
	if (value > 99 && value < 100) return `>${format(99)}`;
	return format(Math.round(value));
}

type QuotaT = ReturnType<typeof useTranslations<"layout.chatHeader.quota">>;

function formatQuotaReset(
	iso: string,
	t: QuotaT,
	locale: string,
	now = Date.now(),
): string {
	const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
	if (minutes <= 0) return t("resetsNow");
	if (minutes < 60) return t("resetsInMinutes", { minutes });
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return t("resetsInHours", { hours, minutes: minutes % 60 });
	}
	return t("resetsAt", {
		date: new Date(iso).toLocaleString(locale, {
			weekday: "short",
			hour: "numeric",
			minute: "2-digit",
		}),
	});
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
	const locale = useLocale();
	return (
		<span className="flex flex-none items-center gap-1.5 tabular-nums">
			<QuotaRings windows={windows} />
			<span>
				{windows.map((window, index) => (
					<span key={window.label}>
						{index > 0 && <span className="text-meta"> / </span>}
						<span className={quotaTone(window.usedPercent).text}>
							{formatQuotaPercent(window.usedPercent, locale)}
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
	/** The provider refuses the thread's model until a window resets. */
	limitReached: boolean;
}

function isLimitReached(usage: SubscriptionUsage, modelId: string | null): boolean {
	if (usage.limitReached) return true;
	if (usage.extraUsage || !modelId) return false;
	return usage.windows.some(
		(window) =>
			window.modelFamily !== null &&
			window.usedPercent >= 100 &&
			modelId.toLowerCase().includes(window.modelFamily),
	);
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
	modelId: string | null,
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
			limitReached: usage?.available ? isLimitReached(usage, modelId) : false,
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
	const t = useTranslations("layout.chatHeader.cost");
	const locale = useLocale();
	// Quotas belong to the viewer's own subscription: never shown on
	// someone else's thread.
	const provider =
		ownerId !== null && ownerId === userId
			? billedSubscription(model, credentialSource)
			: null;
	const { quota, refresh: refreshQuota } = useHeaderQuota(
		provider,
		modelId,
		cost?.callCount,
	);
	const showCost = cost !== null && cost.callCount > 0;
	const costLabel = !showCost
		? null
		: cost.unpricedCallCount === cost.callCount
			? t("unavailableLabel")
			: `${cost.complete ? "" : "≥"}${formatPillCost(cost.knownCost, locale)}`;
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
	const t = useTranslations("layout.chatHeader.quota");
	const locale = useLocale();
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
				<p className="font-semibold text-foreground">{t("unavailableTitle")}</p>
				<p className="mt-1 leading-5 text-meta">
					{t("unavailableDescription", { name })}
				</p>
			</div>
		);
	}
	const plan = usage.planType
		? t("plan", {
				plan: `${usage.planType.charAt(0).toUpperCase()}${usage.planType.slice(1).replaceAll("_", " ")}`,
			})
		: t("subscription");
	return (
		<div className="text-[12px]">
			<p className="text-meta">
				{name} / {plan}
			</p>
			{usage.windows.length === 0 ? (
				<p className="mt-2 leading-5 text-meta">
					{t("noLimit")}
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
										{formatQuotaPercent(window.usedPercent, locale)}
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
										{formatQuotaReset(window.resetsAt, t, locale)}
									</p>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{quota.limitReached && (
				<p className="mt-3 rounded-[8px] bg-warning-bg px-3 py-2 leading-[1.5] text-warning">
					{t("limitReached", { name })}
				</p>
			)}
		</div>
	);
}

const USAGE_VIEWS = ["cost", "quota"] as const;

/** Cost alone on an API key; Cost and Quota side by side on a subscription. */
function ModelUsageDetails({
	cost,
	quota,
}: {
	cost: ThreadCost | null;
	quota: HeaderQuota | null;
}) {
	const t = useTranslations("layout.chatHeader");
	const [view, setView] = useState<"cost" | "quota">("quota");
	const costView = cost ? (
		<>
			<CostBreakdown cost={cost} />
			{quota && (
				<p className="mt-2 text-[12px] leading-5 text-meta">
					{t("cost.estimated", { name: SUBSCRIPTION_NAMES[quota.provider] })}
				</p>
			)}
		</>
	) : (
		<p className="text-[12px] leading-5 text-meta">{t("cost.noCalls")}</p>
	);
	if (!quota) return costView;
	return (
		<>
			<div
				role="tablist"
				aria-label={t("usage.viewLabel")}
				className="mb-3 grid grid-cols-2 rounded-[6px] bg-hover p-0.5 dark:bg-white/5"
			>
				{USAGE_VIEWS.map((key) => (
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
						{t(`usage.${key}`)}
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
	const t = useTranslations("layout.chatHeader.usage");
	const locale = useLocale();
	if (!modelId) return null;

	const showCost = cost !== null;
	const rings = quota?.rings ?? [];
	// On a subscription the rings say enough; percentages and cost are in the
	// hover card.
	const showPillCost = showCost && !quota;
	const showDetails = showPillCost || rings.length > 0;
	const name = model?.name ?? modelId;
	const ariaParts = [
		t("modelAria", { name }),
		...rings.map((window) =>
			t("quotaAria", {
				window: window.label,
				percent: formatQuotaPercent(window.usedPercent, locale),
			}),
		),
		showCost && t("costAria", { cost: costLabel ?? "" }),
	].filter(Boolean);
	const pill = (
		<span
			tabIndex={0}
			aria-label={ariaParts.join(", ")}
			className={`hidden h-[30px] shrink-0 cursor-pointer items-center gap-2 rounded-full border border-border bg-white text-[13px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-brand/40 md:flex dark:bg-white/5 ${
				showDetails
					? showPillCost
						? "pl-2 pr-3"
						: "px-2"
					: "w-[30px] justify-center"
			}`}
		>
			{model?.chefSlug ? (
				<ModelSelectorLogo provider={model.chefSlug} />
			) : (
				<Cpu className="size-3.5 text-meta" />
			)}
			{rings.length > 0 && (
				<span className="flex-none border-l border-border pl-2 text-subtle">
					<QuotaRings windows={rings} />
				</span>
			)}
			{showPillCost && (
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
		<HeaderTip label={name} hint={t("modelHint")}>
			{pill}
		</HeaderTip>
	);
}

function ChatMobileModelCost() {
	const { modelId, model, cost, costLabel, quota } = useHeaderModelCost();
	const t = useTranslations("layout.chatHeader.usage");
	if (!modelId) return null;
	const rings = quota?.rings ?? [];
	return (
		<section className="mb-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					{quota ? t("mobileTitleWithQuota") : t("mobileTitle")}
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
			color: match.color,
			imageRevision: match.imageRevision,
			folderId: folder?.id ?? null,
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

/** Publishes the codebase the conversation works on to the header. */
export function useChatHeaderCodebase(codebaseId: string | null) {
	const setCodebaseId = useChatHeaderStore((state) => state.setCodebaseId);
	useEffect(() => {
		setCodebaseId(codebaseId);
	}, [codebaseId, setCodebaseId]);
	useEffect(
		() => () => {
			setCodebaseId(null);
		},
		[setCodebaseId],
	);
}

/**
 * Breadcrumb leading the header title: project, then folder. Desktop only
 * beside a title; `standalone` (no title yet) shows it everywhere.
 */
function ProjectCrumb({ standalone = false }: { standalone?: boolean }) {
	const t = useTranslations("layout.chatHeader.project");
	const project = useChatHeaderStore((state) => state.project);
	const openPanel = useChatHeaderStore((state) => state.openProjectPanel);
	const detachProject = useChatHeaderStore((state) => state.detachProject);
	if (!project) return null;
	const label = project.folderPath
		? `${project.name} / ${project.folderPath}`
		: project.name;
	const chipClass =
		"flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12.5px] font-semibold text-subtle transition-colors hover:border-border hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 data-[state=open]:text-brand dark:bg-white/5 dark:text-muted-foreground dark:hover:text-panel-terminal dark:data-[state=open]:text-panel-terminal";
	const chipContent = (
		<>
			<ProjectGlyph
				project={project}
				className="size-3.5"
				folderClassName="text-foreground dark:text-foreground"
			/>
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
							aria-label={t("ariaLabel", { label })}
							className={chipClass}
						>
							{chipContent}
						</button>
					}
					items={[
						{
							label: t("openPage"),
							icon: <ArrowUpRight />,
							href: project.href,
						},
						{ separator: true },
						{
							label: t("openContext"),
							icon: <Files />,
							onClick: () => {
								openPanel("context");
							},
						},
						{
							label: t("openInstructions"),
							icon: <ScrollText />,
							onClick: () => {
								openPanel("instructions");
							},
						},
						...(detachProject
							? [
									{ separator: true as const },
									{
										label: t("detach"),
										icon: <FolderMinus />,
										onClick: detachProject,
									},
								]
							: []),
					]}
				/>
			) : (
				<Tooltip>
					<TooltipTrigger asChild>
						<Link
							href={project.href}
							aria-label={t("openAria", { label })}
							className={chipClass}
						>
							{chipContent}
						</Link>
					</TooltipTrigger>
					<TooltipContent side="bottom" sideOffset={7}>
						{t("open")}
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

/** The codebase the conversation works on, beside the project crumb. */
function CodebaseCrumb({ standalone = false }: { standalone?: boolean }) {
	const t = useTranslations("layout.chatHeader.codebase");
	const codebaseId = useChatHeaderStore((state) => state.codebaseId);
	const codebase = useCodebasesStore((state) =>
		codebaseId ? state.codebases.find((candidate) => candidate.id === codebaseId) : undefined,
	);
	const fetchCodebases = useCodebasesStore((state) => state.fetchCodebases);
	useEffect(() => {
		if (codebaseId) void fetchCodebases();
	}, [codebaseId, fetchCodebases]);
	if (!codebase) return null;
	return (
		<span
			className={
				standalone
					? "flex min-w-0 max-w-72 items-center"
					: "hidden min-w-0 max-w-64 shrink items-center gap-2 md:flex"
			}
		>
			<Tooltip>
				<TooltipTrigger asChild>
					<Link
						href={`/code/${codebase.id}`}
						aria-label={t("openAria", { name: codebase.name })}
						className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12.5px] font-semibold text-subtle transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 dark:bg-white/5 dark:text-muted-foreground dark:hover:text-panel-terminal"
					>
						<CodebaseGlyph codebase={codebase} className="size-3.5" iconClassName="size-3.5" />
						<span className="truncate">{codebase.name}</span>
					</Link>
				</TooltipTrigger>
				<TooltipContent side="bottom" sideOffset={7}>
					{t("open")}
				</TooltipContent>
			</Tooltip>
			{!standalone && (
				<span aria-hidden className="text-ghost dark:text-panel-dim">
					/
				</span>
			)}
		</span>
	);
}

type TaggedThread = { id: string; tagId?: string | null };

function useThreadTag(thread: TaggedThread) {
	return useThreadTagsStore((state) =>
		state.tags.find((tag) => tag.id === thread.tagId),
	);
}

/** The conversation's tag, and the menu that changes it. */
export function ChatTagButton({
	thread,
	onTagged,
}: {
	thread: TaggedThread;
	onTagged: () => void;
}) {
	const t = useTranslations("layout.threadTags");
	const tag = useThreadTag(thread);
	const itemsFor = useThreadTagItems(onTagged);
	// The tip sits on the button itself, so that opening the menu closes it.
	return (
		<Tooltip delayDuration={120}>
			<DropdownMenu
				align="start"
				onCloseAutoFocus={(event) => {
					event.preventDefault();
				}}
				trigger={
					<TooltipTrigger asChild>
						<button
							type="button"
							aria-label={tag ? t("tagged", { name: tag.name }) : t("tagAria")}
							className={cn(
								headerIconButtonClass(),
								tag &&
									"w-auto gap-1.5 px-2.5 text-[11.5px] font-medium text-foreground max-xl:w-[30px] max-xl:px-0",
							)}
						>
							{tag ? (
								<>
									<TagDot color={tag.color} className="size-2.5" />
									<span className="max-w-[120px] truncate max-xl:hidden">
										{tag.name}
									</span>
								</>
							) : (
								<Tag className="size-3.5" />
							)}
						</button>
					</TooltipTrigger>
				}
				items={itemsFor([thread])}
			/>
			<HeaderTipContent label={tag?.name ?? t("tag")} hint={t("hint")} />
		</Tooltip>
	);
}

export function ChatMobileTagRow({
	thread,
	onTagged,
}: {
	thread: TaggedThread;
	onTagged: () => void;
}) {
	const t = useTranslations("layout.threadTags");
	const tag = useThreadTag(thread);
	const itemsFor = useThreadTagItems(onTagged);
	return (
		<section className="mt-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					{t("tag")}
				</h2>
			</div>
			<DropdownMenu
				align="start"
				trigger={
					<button
						type="button"
						aria-label={tag ? t("tagged", { name: tag.name }) : t("tagAria")}
						className="flex min-h-14 w-full touch-manipulation cursor-pointer items-center gap-2.5 rounded-[12px] border border-sidebar-border bg-card px-4 py-2.5 text-left text-[15px] font-semibold text-sidebar-foreground"
					>
						{tag ? (
							<TagDot color={tag.color} className="mx-1 size-2.5" />
						) : (
							<Tag className="size-[18px] shrink-0 text-sidebar-muted" />
						)}
						<span className={cn("min-w-0 truncate", !tag && "text-sidebar-muted")}>
							{tag?.name ?? t("filter.none")}
						</span>
					</button>
				}
				items={itemsFor([thread])}
			/>
		</section>
	);
}

const MobileActionsCloseContext = createContext<() => void>(() => {});

export function ChatMobileTitleRow({
	title,
	onRename,
	archived = false,
	onToggleArchive,
	onDelete,
}: {
	title: string;
	onRename?: () => void;
	archived?: boolean;
	/** Unset when the viewer may not archive this conversation. */
	onToggleArchive?: () => void;
	/** Unset when the viewer may not delete this conversation. */
	onDelete?: () => void;
}) {
	const t = useTranslations("layout");
	const tc = useTranslations("common");
	const close = useContext(MobileActionsCloseContext);
	return (
		<section className="mt-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					{t("chatHeader.mobile.title")}
				</h2>
			</div>
			<div className="flex min-h-14 items-center justify-between gap-4 rounded-[12px] border border-sidebar-border bg-card px-4 py-2.5">
				<span className="min-w-0 truncate text-[15px] font-semibold text-sidebar-foreground">
					{title}
				</span>
				<div className="flex shrink-0 items-center gap-2">
					{onToggleArchive && (
						<button
							type="button"
							aria-label={
								archived
									? t("thread.unarchiveConversation")
									: t("thread.archiveConversation")
							}
							aria-pressed={archived}
							onClick={() => {
								close();
								onToggleArchive();
							}}
							className="flex size-10 touch-manipulation cursor-pointer items-center justify-center rounded-[8px] border border-sidebar-border text-sidebar-foreground transition-[background-color,transform] hover:bg-sidebar-accent active:scale-[0.98]"
						>
							{archived ? (
								<ArchiveRestore className="size-4" />
							) : (
								<Archive className="size-4" />
							)}
						</button>
					)}
					{onDelete && (
						<button
							type="button"
							aria-label={t("thread.delete")}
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
							className="flex h-10 shrink-0 touch-manipulation cursor-pointer items-center whitespace-nowrap rounded-[8px] bg-foreground px-3.5 text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] hover:bg-foreground/90 active:scale-[0.98]"
						>
							{tc("rename")}
						</button>
					)}
				</div>
			</div>
		</section>
	);
}

export function ChatMobileProjectRow({ onMove }: { onMove: () => void }) {
	const t = useTranslations("layout.chatHeader.mobile");
	const close = useContext(MobileActionsCloseContext);
	const project = useChatHeaderStore((state) => state.project);
	return (
		<section className="mt-6">
			<div className="mb-2 px-1">
				<h2 className="font-display text-[15px] font-semibold text-sidebar-foreground">
					{t("project")}
				</h2>
			</div>
			<div className="flex min-h-14 items-center justify-between gap-4 rounded-[12px] border border-sidebar-border bg-card px-4 py-2.5">
				{project ? (
					<Link
						href={project.href}
						onClick={close}
						className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold text-sidebar-foreground transition-colors hover:text-sidebar-active-icon"
					>
						<ProjectGlyph
							project={project}
							className="size-[18px]"
							folderClassName="text-foreground dark:text-foreground"
						/>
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
						{t("noProject")}
					</span>
				)}
				<button
					type="button"
					onClick={() => {
						close();
						onMove();
					}}
					className="flex h-10 shrink-0 touch-manipulation cursor-pointer items-center whitespace-nowrap rounded-[8px] bg-foreground px-3.5 text-[14px] font-semibold text-background shadow-raised transition-[background-color,transform] hover:bg-foreground/90 active:scale-[0.98]"
				>
					{t("move")}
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

/** The conversation's actions other than its tag, behind one "more" button. */
export function ChatActionsMenu({
	completion,
	read,
	onMove,
	onRename,
	archive,
	onDelete,
	busy,
}: {
	completion: {
		completed: boolean;
		/** Why it cannot be changed now, if it cannot. */
		disabledReason?: string;
		onToggle: () => void;
	};
	/** Omitted once completed: a completed conversation is never unread. */
	read?: { unread: boolean; onToggle: () => void };
	onMove?: () => void;
	onRename?: () => void;
	archive?: { archived: boolean; onToggle: () => void };
	onDelete?: () => void;
	/** One of the actions is being saved. */
	busy: boolean;
}) {
	const t = useTranslations("layout");
	const tc = useTranslations("common");
	const tMenu = useTranslations("ui.dropdown");
	const inProject = useChatHeaderStore((state) => state.project !== null);

	const items: DropdownItem[] = [];
	if (read) {
		items.push({
			label: t(read.unread ? "thread.markRead" : "thread.markUnread"),
			icon: read.unread ? <MailOpen /> : <Mail />,
			disabled: busy,
			onClick: read.onToggle,
		});
	}
	items.push({
		label: t(completion.completed ? "thread.reopen" : "thread.markComplete"),
		icon: completion.completed ? <Undo2 /> : <CircleCheck />,
		disabled: busy || completion.disabledReason !== undefined,
		title: completion.disabledReason,
		onClick: completion.onToggle,
	});
	if (onMove) {
		items.push({
			label: t(
				inProject
					? "chatHeader.actions.moveToAnother"
					: "chatHeader.actions.moveToProject",
			),
			icon: <FolderInput />,
			onClick: onMove,
		});
	}
	if (onRename) {
		items.push({ label: tc("rename"), icon: <Pencil />, onClick: onRename });
	}
	if (archive || onDelete) items.push({ separator: true });
	if (archive) {
		items.push({
			label: t(archive.archived ? "thread.unarchive" : "thread.archive"),
			icon: archive.archived ? <ArchiveRestore /> : <Archive />,
			disabled: busy,
			onClick: archive.onToggle,
		});
	}
	if (onDelete) {
		items.push({
			label: tc("delete"),
			icon: <Trash2 />,
			destructive: true,
			disabled: busy,
			onClick: onDelete,
		});
	}

	return (
		<Tooltip delayDuration={120}>
			<DropdownMenu
				align="start"
				onCloseAutoFocus={(event) => {
					event.preventDefault();
				}}
				trigger={
					<TooltipTrigger asChild>
						<button
							type="button"
							aria-label={tMenu("moreActions")}
							aria-busy={busy}
							className={cn(
								headerIconButtonClass(),
								"data-[state=open]:bg-hover data-[state=open]:text-foreground",
							)}
						>
							{busy ? (
								<LoaderCircle className="size-3.5 animate-spin" />
							) : (
								<MoreHorizontal className="size-3.5" />
							)}
						</button>
					</TooltipTrigger>
				}
				items={items}
			/>
			<HeaderTipContent label={tMenu("moreActions")} />
		</Tooltip>
	);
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
	const t = useTranslations("layout.chatHeader.mobile");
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
					aria-label={t("openOptions")}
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
					<SheetTitle className="text-[18px]">{t("optionsTitle")}</SheetTitle>
					<SheetDescription className="text-[14px] leading-5">
						{t("optionsDescription")}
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
	const t = useTranslations("layout.chatHeader.memory");
	const label = enabled ? t("enabledAria") : t("disabledAria");
	return (
		<div
			className={`flex h-[30px] items-center overflow-hidden rounded-full border text-[11.5px] font-semibold transition-colors ${
				enabled
					? "border-primary bg-primary text-primary-foreground dark:border-white/15 dark:bg-white/[0.14] dark:text-foreground"
					: "border-border bg-card text-meta dark:bg-white/5"
			}`}
		>
			<HeaderTip
				label={enabled ? t("on") : t("off")}
				hint={enabled ? t("onHint") : t("offHint")}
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
			<HeaderTip label={t("settings")} hint={t("settingsHint")}>
				<Link
					href="/settings?tab=profile&section=memories"
					aria-label={t("settingsAria")}
					className="flex h-full w-6 items-center justify-center border-l border-current/15 opacity-65 transition-colors hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
				>
					<Settings2 className="size-3" />
				</Link>
			</HeaderTip>
		</div>
	);
}

type NotificationsT = ReturnType<
	typeof useTranslations<"layout.chatHeader.notifications">
>;

function threadNotificationsLabel(
	t: NotificationsT,
	enabled: boolean,
	webPushState: WebPushState,
): string {
	if (!enabled) return t("off");
	if (webPushState === "denied") return t("blocked");
	if (webPushState === "disabled" || webPushState === "unsupported") {
		return t("browserOff");
	}
	if (webPushState === "not-configured") return t("notConfigured");
	return t("on");
}

export function ChatMobileNotificationsRow({
	notifications: { enabled, saving, webPushState, setEnabled },
}: {
	notifications: ThreadNotifications;
}) {
	const t = useTranslations("layout.chatHeader");
	const tNotifications = useTranslations("layout.chatHeader.notifications");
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
					{t("mobile.notifications")}
				</span>
				<Switch
					className="h-6 w-11 [&_[data-slot=switch-thumb]]:size-5 [&[data-state=checked]_[data-slot=switch-thumb]]:translate-x-5"
					checked={enabled}
					disabled={saving}
					aria-label={t("notifications.switchAria")}
					onCheckedChange={(checked) => {
						void setEnabled(checked);
					}}
				/>
			</div>
			<p className="mt-1 text-[13px] leading-5 text-sidebar-muted">
				{threadNotificationsLabel(tNotifications, enabled, webPushState)}.
			</p>
		</div>
	);
}

export function ChatNotificationsToggle({
	notifications: { enabled, saving, webPushState, setEnabled },
}: {
	notifications: ThreadNotifications;
}) {
	const t = useTranslations("layout.chatHeader.notifications");
	const label = threadNotificationsLabel(t, enabled, webPushState);
	return (
		<div
			className={`flex h-[30px] items-center overflow-hidden rounded-full border text-[11.5px] font-semibold transition-colors ${
				enabled
					? "border-primary bg-primary text-primary-foreground dark:border-white/15 dark:bg-white/[0.14] dark:text-foreground"
					: "border-border bg-card text-meta dark:bg-white/5"
			}`}
		>
			<HeaderTip label={enabled ? t("toggleOn") : t("toggleOff")} hint={label}>
				<button
					type="button"
					role="switch"
					aria-label={t("switchAria")}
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
			<HeaderTip label={t("settings")} hint={t("settingsHint")}>
				<Link
					href="/settings?tab=profile&section=preferences"
					aria-label={t("settingsHint")}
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
			className="col-start-1 hidden min-w-0 items-center gap-2 md:flex md:not-empty:pr-6"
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
	const t = useTranslations("layout.chatHeader");
	const { openAgentEditor, forbiddenOpen, setForbiddenOpen } =
		useOpenAgentEditor();
	const chipClass =
		"hidden h-[30px] min-w-0 max-w-52 shrink cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card pl-1 pr-3 text-[12.5px] font-semibold text-foreground transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 lg:flex dark:bg-white/5";

	return (
		<div className="flex min-w-0 flex-1 items-center gap-1.5">
			<HeaderLeadingActionsSlot />
			<span className="hidden lg:contents">
				<ProjectCrumb standalone />
				<CodebaseCrumb standalone />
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
					<HeaderTip label={agentName} hint={t("agentHint")}>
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
				title={t("noAccess")}
				message={agentEditorForbiddenMessage()}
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
	const t = useTranslations("layout.chatHeader");
	const { openAgentEditor, forbiddenOpen, setForbiddenOpen } =
		useOpenAgentEditor();

	if (triggerName) {
		return (
			<HeaderBar className="text-[14px]">
				<ProjectCrumb />
				<CodebaseCrumb />
				{agentName ? (
					<span
						title={t("startedByTrigger", { agent: agentName })}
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
				<CodebaseCrumb standalone />
			</HeaderBar>
		);
	}

	return (
		<HeaderBar>
			<ProjectCrumb />
			<CodebaseCrumb />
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
				title={t("noAccess")}
				message={agentEditorForbiddenMessage()}
			/>
		</HeaderBar>
	);
}
