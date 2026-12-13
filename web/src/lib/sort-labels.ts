import { getActiveLocale } from "@/i18n/translator";

const EMOJI =
	/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u20E3]/gu;

let cachedCollator: { locale: string; collator: Intl.Collator } | null = null;

function activeCollator(): Intl.Collator {
	const locale = getActiveLocale();
	if (cachedCollator?.locale !== locale) {
		cachedCollator = {
			locale,
			collator: new Intl.Collator(locale, { numeric: true, sensitivity: "base" }),
		};
	}
	return cachedCollator.collator;
}

const withoutEmoji = (label: string) =>
	label.replace(EMOJI, "").replace(/\s+/g, " ").trim();

/** Alphabetical order that ignores emojis, so "🚀 Launch" sorts under L. */
export function compareLabels(left: string, right: string): number {
	const collator = activeCollator();
	return (
		collator.compare(withoutEmoji(left), withoutEmoji(right)) ||
		collator.compare(left, right)
	);
}
