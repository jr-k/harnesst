import { create } from "zustand";
import { TriggerThread } from "@/types/triggers";
import { RunTerminalStatus } from "@/types/runs";
import * as triggersApi from "@/lib/api/resources/triggers";
import { getWorkspaceGeneration, isCurrentWorkspaceGeneration } from "@/lib/workspace-generation";

interface TriggerRunsState {
	/** Past firings (threads) per trigger id; undefined = not fetched yet. */
	runsByTrigger: Record<string, TriggerThread[]>;
	fetchRuns: (triggerId: string) => Promise<void>;
	addRun: (triggerId: string, run: TriggerThread) => void;
	removeRun: (threadId: string) => void;
	removeTriggers: (triggerIds: string[]) => void;
	/** Stamp a run outcome observed by the active-runs poll (Failed marker). */
	setRunStatus: (threadId: string, status: RunTerminalStatus) => void;
	setRunTag: (threadId: string, tagId: string | null) => void;
}

function patchRun(
	state: TriggerRunsState,
	threadId: string,
	patch: Partial<Pick<TriggerThread, "lastRunStatus" | "tagId">>,
): TriggerRunsState | Pick<TriggerRunsState, "runsByTrigger"> {
	// A firing belongs to exactly one trigger — rebuild only that entry so
	// unrelated run-history cards keep their references.
	for (const [triggerId, runs] of Object.entries(state.runsByTrigger)) {
		const index = runs.findIndex((run) => run.id === threadId);
		if (index === -1) continue;
		const next = runs.slice();
		next[index] = { ...runs[index], ...patch };
		if (
			next[index].lastRunStatus === runs[index].lastRunStatus &&
			next[index].tagId === runs[index].tagId
		) {
			return state;
		}
		return { runsByTrigger: { ...state.runsByTrigger, [triggerId]: next } };
	}
	return state;
}

const fetchSequence = new Map<string, number>();

export const useTriggerRunsStore = create<TriggerRunsState>((set) => ({
	runsByTrigger: {},
	fetchRuns: async (triggerId) => {
		const generation = getWorkspaceGeneration();
		const sequence = (fetchSequence.get(triggerId) ?? 0) + 1;
		fetchSequence.set(triggerId, sequence);
		try {
			const runs = await triggersApi.listTriggerThreads(triggerId);
			if (
				!isCurrentWorkspaceGeneration(generation) ||
				fetchSequence.get(triggerId) !== sequence
			) {
				return;
			}
			set((state) => ({
				runsByTrigger: { ...state.runsByTrigger, [triggerId]: runs },
			}));
		} catch (error) {
			console.error("Error fetching trigger runs:", error);
			throw error;
		}
	},
	addRun: (triggerId, run) => {
		set((state) => ({
			runsByTrigger: {
				...state.runsByTrigger,
				[triggerId]: [run, ...(state.runsByTrigger[triggerId] ?? [])],
			},
		}));
	},
	removeRun: (threadId) => {
		set((state) => ({
			runsByTrigger: Object.fromEntries(
				Object.entries(state.runsByTrigger).map(([triggerId, runs]) => [
					triggerId,
					runs.filter((run) => run.id !== threadId),
				]),
			),
		}));
	},
	removeTriggers: (triggerIds) => {
		const removed = new Set(triggerIds);
		set((state) => ({
			runsByTrigger: Object.fromEntries(
				Object.entries(state.runsByTrigger).filter(
					([triggerId]) => !removed.has(triggerId),
				),
			),
		}));
	},
	setRunStatus: (threadId, status) => {
		set((state) => patchRun(state, threadId, { lastRunStatus: status }));
	},
	setRunTag: (threadId, tagId) => {
		set((state) => patchRun(state, threadId, { tagId }));
	},
}));
