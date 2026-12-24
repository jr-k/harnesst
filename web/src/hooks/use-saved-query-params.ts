"use client";

import { useCallback, useEffect } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Remembers a group of `useQueryParamState` params across visits: a page opened
 * with none of them in its URL gets the saved ones back. A URL that carries any
 * of them wins, so shared links and browser navigation are left alone.
 *
 * Call the returned function after changing the params, clearing included.
 * Nothing is saved or restored while `storageKey` is null. `keys` must be a
 * stable reference.
 */
export function useSavedQueryParams(
	storageKey: string | null,
	keys: readonly string[],
): () => void {
	const searchParams = useSearchParams();
	const hasParams = keys.some((key) => searchParams.has(key));

	useEffect(() => {
		if (storageKey === null || hasParams) return;
		let cancelled = false;
		// Next only follows history.replaceState once its own mount effects,
		// which run after this one, are done.
		queueMicrotask(() => {
			if (cancelled) return;
			let saved: URLSearchParams;
			try {
				saved = new URLSearchParams(localStorage.getItem(storageKey) ?? "");
			} catch {
				return;
			}
			const url = new URL(window.location.href);
			let restored = false;
			for (const key of keys) {
				const value = saved.get(key);
				if (!value) continue;
				url.searchParams.set(key, value);
				restored = true;
			}
			if (restored) window.history.replaceState(null, "", url);
		});
		return () => {
			cancelled = true;
		};
	}, [hasParams, keys, storageKey]);

	return useCallback(() => {
		if (storageKey === null) return;
		const current = new URL(window.location.href).searchParams;
		const saved = new URLSearchParams();
		for (const key of keys) {
			const value = current.get(key);
			if (value) saved.set(key, value);
		}
		try {
			if (saved.size > 0) localStorage.setItem(storageKey, saved.toString());
			else localStorage.removeItem(storageKey);
		} catch {
			// Persistence failed; the URL still holds the params for this visit.
		}
	}, [keys, storageKey]);
}
