import { getTranslator } from "@/i18n/translator";

// The canonical effort ladder ("none" reads as Off).
const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const isKnownEffort = (effort: string): effort is (typeof EFFORTS)[number] =>
	(EFFORTS as readonly string[]).includes(effort);

export const effortLabel = (effort: string) =>
	isKnownEffort(effort)
		? getTranslator("lib.reasoningEffort")(effort)
		: effort;
