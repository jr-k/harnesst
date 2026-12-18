/** Conversations shown per page of a bundled trigger. */
export const TRIGGER_GROUP_PAGE_SIZE = 20;

export interface TriggerGroup<T> {
	/** Unique within `scope`, for expansion and paging state. */
	key: string;
	triggerId: string;
	name: string | null;
	/** In the order they were given. */
	threads: T[];
}

export type TriggerGroupEntry<T, G extends TriggerGroup<T> = TriggerGroup<T>> =
	| { kind: "thread"; thread: T }
	| { kind: "trigger"; group: G };

export const triggerGroupKey = (scope: string, triggerId: string) =>
	`trigger:${scope}:${triggerId}`;

/** Bundles the firings of each trigger at the place of its first one. A
 * trigger that fired once stays a plain conversation, unless it is in
 * `alwaysGroup`. */
export function groupByTrigger<T extends { triggerId?: string | null }>(
	threads: T[],
	scope: string,
	nameOf: (thread: T) => string | null | undefined,
	alwaysGroup?: ReadonlySet<string>,
): TriggerGroupEntry<T>[] {
	const byTrigger = new Map<string, T[]>();
	for (const thread of threads) {
		if (!thread.triggerId) continue;
		const firings = byTrigger.get(thread.triggerId);
		if (firings) firings.push(thread);
		else byTrigger.set(thread.triggerId, [thread]);
	}
	const entries: TriggerGroupEntry<T>[] = [];
	const placed = new Set<string>();
	for (const thread of threads) {
		const triggerId = thread.triggerId;
		const firings = triggerId ? byTrigger.get(triggerId) : undefined;
		if (
			!triggerId ||
			!firings ||
			(firings.length < 2 && !alwaysGroup?.has(triggerId))
		) {
			entries.push({ kind: "thread", thread });
			continue;
		}
		if (placed.has(triggerId)) continue;
		placed.add(triggerId);
		let name: string | null = null;
		for (const firing of firings) {
			name = nameOf(firing) || null;
			if (name) break;
		}
		entries.push({
			kind: "trigger",
			group: { key: triggerGroupKey(scope, triggerId), triggerId, name, threads: firings },
		});
	}
	return entries;
}
