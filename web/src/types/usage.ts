/** What usage numbers cover: the caller's own, a workspace, or every workspace. */
export type UsageScope = "personal" | "workspace" | "instance";

export type UsageGranularity = "day" | "week" | "month";

export type UsageDimension =
	| "channel"
	| "agent"
	| "project"
	| "trigger"
	| "user"
	| "model"
	| "vendor"
	| "workspace"
	| "mcp"
	| "skill";

export type UsageChannel =
	| "web"
	| "api"
	| "slack"
	| "telegram"
	| "whatsapp"
	| "schedule"
	| "webhook"
	| "trigger";

export interface UsageTokens {
	input: number;
	cacheRead: number;
	cacheCreation: number;
	output: number;
	total: number;
}

/** Amounts are in the workspace display currency. */
export interface UsageTotals {
	cost: number;
	calls: number;
	unpricedCalls: number;
	tokens: UsageTokens;
}

export interface UsageCurrency {
	code: string;
	usdRate: number;
}

export interface UsageSummary {
	month: UsageTotals;
	previousMonth: UsageTotals;
	year: UsageTotals;
	allTime: UsageTotals;
}

/** One model or vendor's share of an entity's usage. */
export interface UsageSplit {
	/** Model id or vendor slug; null for models outside the catalog. */
	key: string | null;
	label: string;
	/** Vendor slug, for its logo. */
	vendor: string | null;
	summary: UsageSummary;
}

export interface UsageSummaryResponse extends UsageSummary {
	scope: UsageScope;
	currency: UsageCurrency;
	/** Ranked by all-time cost. */
	vendors: UsageSplit[];
	models: UsageSplit[];
}

export interface UsageSummariesResponse {
	scope: UsageScope;
	currency: UsageCurrency;
	dimension: UsageDimension;
	items: Record<string, UsageSummary>;
}

export interface UsageSeriesPoint {
	start: string;
	cost: number;
	tokens: number;
	calls: number;
	costByChannel: Partial<Record<UsageChannel, number>>;
}

export interface UsageBreakdownRow {
	key: string | null;
	label: string;
	cost: number;
	previousCost: number;
	calls: number;
	unpricedCalls: number;
	tokens: number;
	share: number;
	/** Vendor slug of model and vendor rows, for their logo. */
	vendor?: string | null;
	/**
	 * MCP server and skill rows: their tool calls. Cost and tokens are the
	 * calls' shares, `calls` the model calls they were part of.
	 */
	toolCalls?: number | null;
}

export interface UsageReport {
	scope: UsageScope;
	currency: UsageCurrency;
	start: string;
	end: string;
	previousStart: string;
	previousEnd: string;
	granularity: UsageGranularity;
	totals: UsageTotals;
	previousTotals: UsageTotals;
	series: UsageSeriesPoint[];
	breakdowns: Partial<Record<UsageDimension, UsageBreakdownRow[]>>;
	trackingStartedAt: string | null;
	backfillCompleted: boolean;
	/** Display names of the active filters, even those without usage in range. */
	filterLabels: Partial<Record<UsageDimension, string>>;
}

export interface UsageReportParams {
	start?: string;
	end?: string;
	granularity: UsageGranularity;
	scope?: UsageScope;
	agentId?: string;
	projectId?: string;
	triggerId?: string;
	userId?: string;
	channel?: UsageChannel;
	modelId?: string;
	vendor?: string;
}

/** Something the usage report can be focused on. */
export interface UsageFilterOption {
	dimension: UsageDimension;
	key: string;
	label: string;
	/** Vendor slug of model and vendor options, for their logo. */
	vendor: string | null;
	/** All-time spend in the scope. */
	cost: number;
}

export interface UsageSummaryParams {
	scope?: UsageScope;
	agentId?: string;
	projectId?: string;
	triggerId?: string;
	userId?: string;
}

export interface UsageSettings {
	currency: string;
	usdRate: number;
	supportedCurrencies: string[];
}

export interface UsageSettingsUpdate {
	currency: string;
	usdRate: number;
}

/** What a budget caps. `per_user` applies the amount to each user apart. */
export type UsageBudgetScope =
	| "workspace"
	| "per_user"
	| "team"
	| "user"
	| "agent"
	| "project"
	| "trigger"
	| "model"
	| "vendor"
	| "mcp"
	| "skill";

/** Calendar periods in the budget's timezone; weeks start on Monday. */
export type UsageBudgetPeriod = "day" | "week" | "month" | "quarter" | "year";

export interface UsageBudgetWrite {
	name: string | null;
	scope: UsageBudgetScope;
	/** Entity id, model id or vendor slug; null for workspace and per-user budgets. */
	target: string | null;
	period: UsageBudgetPeriod;
	amount: number;
	/** Refuse new runs the budget covers once it is used up for the period. */
	blocking: boolean;
}

export interface UsageBudgetMember {
	key: string;
	label: string;
	spent: number;
}

export interface UsageBudgetStatus extends UsageBudgetWrite {
	id: string;
	/** Null for workspace and per-user budgets, and for a deleted target. */
	targetLabel: string | null;
	targetMissing: boolean;
	/** Vendor slug of model and vendor budgets, for their logo. */
	vendor: string | null;
	/** What the target's avatar is drawn from; null without an entity target. */
	targetAppearance: UsageBudgetTargetAppearance | null;
	/** IANA zone of the admin who last saved it; where its periods start. */
	timezone: string;
	periodStart: string;
	/** Inclusive. */
	periodEnd: string;
	/** Per-user budgets: the highest spender's spend and projection. */
	spent: number;
	projected: number;
	/** Per-user budgets: the biggest spenders of the period. */
	members: UsageBudgetMember[];
	membersOver: number;
}

export interface UsageBudgets {
	currency: UsageCurrency;
	budgets: UsageBudgetStatus[];
}

/** Only the columns the target's scope has are set. */
export interface UsageBudgetTargetAppearance {
	emoji: string | null;
	color: string | null;
	imageRevision: string | null;
	pictureUrl: string | null;
	iconUrl: string | null;
}

export interface UsageBudgetTarget extends UsageBudgetTargetAppearance {
	key: string;
	label: string;
	vendor: string | null;
}
