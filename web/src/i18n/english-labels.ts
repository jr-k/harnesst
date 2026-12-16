"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useLocale, useMessages } from "next-intl";

type MessageTree = { [key: string]: string | MessageTree };

let english: MessageTree | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const reverseMaps = new WeakMap<object, Map<string, string>>();

/** Fetches the English messages in the background, once; `IntlBridge` starts it. */
export function preloadEnglishMessages() {
	loading ??= import("./messages/en").then((module) => {
		english = module.default as MessageTree;
		for (const listener of listeners) listener();
	});
	return loading;
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function collect(
	translated: MessageTree,
	source: MessageTree,
	counts: Map<string, Map<string, number>>,
) {
	for (const [key, value] of Object.entries(translated)) {
		const base = source[key];
		if (typeof value === "object") {
			if (typeof base === "object") collect(value, base, counts);
			continue;
		}
		if (typeof base !== "string" || base === value) continue;
		const candidates = counts.get(value) ?? new Map<string, number>();
		candidates.set(base, (candidates.get(base) ?? 0) + 1);
		counts.set(value, candidates);
	}
}

/** Translated text to its English source; a text used for several sources maps to the most common one. */
function reverseMap(messages: MessageTree, source: MessageTree) {
	const cached = reverseMaps.get(messages);
	if (cached) return cached;
	const counts = new Map<string, Map<string, number>>();
	collect(messages, source, counts);
	const map = new Map<string, string>();
	for (const [text, candidates] of counts) {
		const [best] = [...candidates].sort((a, b) => b[1] - a[1]);
		map.set(text, best[0]);
	}
	reverseMaps.set(messages, map);
	return map;
}

/** Maps a translated label back to its English text, or returns it unchanged. */
export function useEnglishLabel(): (label: string) => string {
	const locale = useLocale();
	const messages = useMessages() as MessageTree;
	const source = useSyncExternalStore(
		subscribe,
		() => english,
		() => null,
	);
	return useCallback(
		(label: string) => {
			if (locale === "en" || !source) return label;
			return reverseMap(messages, source).get(label) ?? label;
		},
		[locale, messages, source],
	);
}
