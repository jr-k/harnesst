import { api } from "@/lib/api/client";
import { browserTimeZone } from "@/lib/usage/format";
import type {
	UsageBudgetScope,
	UsageBudgets,
	UsageBudgetTarget,
	UsageBudgetWrite,
	UsageDimension,
	UsageFilterOption,
	UsageReport,
	UsageReportParams,
	UsageScope,
	UsageSettings,
	UsageSettingsUpdate,
	UsageSummariesResponse,
	UsageSummaryParams,
	UsageSummaryResponse,
} from "@/types/usage";

export async function getUsageReport(
	params: UsageReportParams,
): Promise<UsageReport> {
	const response = await api.get<UsageReport>("/usage/report", {
		params: { ...params, tz: browserTimeZone() },
	});
	return response.data;
}

export async function searchUsageFilterOptions(
	query: string,
	scope: UsageScope | undefined,
	signal: AbortSignal,
): Promise<UsageFilterOption[]> {
	const response = await api.get<{ options: UsageFilterOption[] }>(
		"/usage/filter-options",
		{ params: { q: query, scope }, signal },
	);
	return response.data.options;
}

export async function getUsageSummary(
	params: UsageSummaryParams,
): Promise<UsageSummaryResponse> {
	const response = await api.get<UsageSummaryResponse>("/usage/summary", {
		params: { ...params, tz: browserTimeZone() },
	});
	return response.data;
}

export async function getUsageSummaries(
	dimension: UsageDimension,
	scope?: UsageScope,
): Promise<UsageSummariesResponse> {
	const response = await api.get<UsageSummariesResponse>("/usage/summaries", {
		params: { dimension, scope, tz: browserTimeZone() },
	});
	return response.data;
}

export async function getUsageSettings(): Promise<UsageSettings> {
	return (await api.get<UsageSettings>("/usage/settings")).data;
}

export async function updateUsageSettings(
	update: UsageSettingsUpdate,
): Promise<UsageSettings> {
	return (await api.put<UsageSettings>("/usage/settings", update)).data;
}

export async function getUsageBudgets(): Promise<UsageBudgets> {
	const response = await api.get<UsageBudgets>("/usage/budgets", {
		params: { tz: browserTimeZone() },
	});
	return response.data;
}

export async function searchUsageBudgetTargets(
	scope: UsageBudgetScope,
	query: string,
	signal: AbortSignal,
): Promise<UsageBudgetTarget[]> {
	const response = await api.get<{ options: UsageBudgetTarget[] }>(
		"/usage/budgets/targets",
		{ params: { scope, q: query }, signal },
	);
	return response.data.options;
}

export async function createUsageBudget(
	budget: UsageBudgetWrite,
): Promise<UsageBudgets> {
	const response = await api.post<UsageBudgets>("/usage/budgets", budget, {
		params: { tz: browserTimeZone() },
	});
	return response.data;
}

export async function updateUsageBudget(
	id: string,
	budget: UsageBudgetWrite,
): Promise<UsageBudgets> {
	const response = await api.put<UsageBudgets>(`/usage/budgets/${id}`, budget, {
		params: { tz: browserTimeZone() },
	});
	return response.data;
}

export async function deleteUsageBudget(id: string): Promise<void> {
	await api.delete(`/usage/budgets/${id}`);
}
