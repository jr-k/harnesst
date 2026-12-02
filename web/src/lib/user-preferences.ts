"use client";

import { useSyncExternalStore } from "react";

/**
 * A preference saved in this browser's localStorage, readable from React and
 * from plain code, and kept in sync across tabs.
 */
function createPreference<T extends string | boolean>(
	key: string,
	defaultValue: T,
	parse: (raw: string) => T | null,
) {
	const listeners = new Set<() => void>();
	let fallback = defaultValue;

	const read = (): T => {
		if (typeof window === "undefined") return fallback;
		try {
			const raw = window.localStorage.getItem(key);
			fallback = raw === null ? fallback : (parse(raw) ?? defaultValue);
		} catch {
			// Keep the in-memory preference when storage is unavailable.
		}
		return fallback;
	};

	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		const handleStorage = (event: StorageEvent) => {
			if (event.key === null || event.key === key) listener();
		};
		window.addEventListener("storage", handleStorage);
		return () => {
			listeners.delete(listener);
			window.removeEventListener("storage", handleStorage);
		};
	};

	const write = (value: T) => {
		fallback = value;
		try {
			window.localStorage.setItem(key, String(value));
		} catch {
			// Keep the in-memory preference when storage is unavailable.
		}
		listeners.forEach((listener) => {
			listener();
		});
	};

	const useValue = (): T =>
		useSyncExternalStore(subscribe, read, () => defaultValue);

	return { read, write, useValue };
}

const parseBoolean = (raw: string) => raw !== "false";

const responseSound = createPreference(
	"harnesst:play-response-sound",
	true,
	parseBoolean,
);
const confirmExternalLinks = createPreference(
	"harnesst:confirm-external-links",
	true,
	parseBoolean,
);
const agentStepsExpanded = createPreference(
	"harnesst:agent-steps-expanded",
	true,
	parseBoolean,
);

export type SendShortcut = "enter" | "mod-enter";

const sendShortcut = createPreference<SendShortcut>(
	"harnesst:send-shortcut",
	"enter",
	(raw) => (raw === "enter" || raw === "mod-enter" ? raw : null),
);

export const useResponseSoundEnabled = responseSound.useValue;
export const isResponseSoundEnabled = responseSound.read;
export const setResponseSoundEnabled = responseSound.write;

export const useConfirmExternalLinks = confirmExternalLinks.useValue;
export const setConfirmExternalLinks = confirmExternalLinks.write;

export const useAgentStepsExpanded = agentStepsExpanded.useValue;
export const setAgentStepsExpanded = agentStepsExpanded.write;

export const useSendShortcut = sendShortcut.useValue;
export const setSendShortcut = sendShortcut.write;
