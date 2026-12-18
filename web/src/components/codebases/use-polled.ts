import { useCallback, useEffect, useState } from "react";

import { getApiErrorMessage } from "@/lib/api/errors";

const POLL_MS = 4_000;
// Outside a run the files only change from elsewhere (an editor on the same
// folder, a push): check now and then, and whenever the window comes back.
const IDLE_POLL_MS = 20_000;

/** Polls while `running`, and once more when it stops. */
export function usePolled<T>(
	load: () => Promise<T>,
	running: boolean,
	deps: unknown[],
	intervals: { busy: number; idle: number } = {
		busy: POLL_MS,
		idle: IDLE_POLL_MS,
	},
): {
	data: T | undefined;
	error: string | undefined;
	reload: () => void;
	loading: boolean;
} {
	const [data, setData] = useState<T>();
	const [error, setError] = useState<string>();
	const [loading, setLoading] = useState(true);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let cancelled = false;
		const refresh = async () => {
			try {
				const next = await load();
				if (cancelled) return;
				setData(next);
				setError(undefined);
			} catch (cause) {
				if (!cancelled) setError(getApiErrorMessage(cause, ""));
			} finally {
				if (!cancelled) setLoading(false);
			}
		};
		void refresh();
		const timer = setInterval(
			() => {
				if (document.visibilityState === "visible") void refresh();
			},
			running ? intervals.busy : intervals.idle,
		);
		const onFocus = () => {
			void refresh();
		};
		window.addEventListener("focus", onFocus);
		return () => {
			cancelled = true;
			clearInterval(timer);
			window.removeEventListener("focus", onFocus);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [running, attempt, ...deps]);
	const reload = useCallback(() => {
		setAttempt((value) => value + 1);
	}, []);
	return { data, error, reload, loading };
}

