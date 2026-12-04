const EMOJI =
	/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u20E3]/gu;

const collator = new Intl.Collator(undefined, {
	numeric: true,
	sensitivity: "base",
});

const withoutEmoji = (label: string) =>
	label.replace(EMOJI, "").replace(/\s+/g, " ").trim();

/** Alphabetical order that ignores emojis, so "🚀 Launch" sorts under L. */
export function compareLabels(left: string, right: string): number {
	return (
		collator.compare(withoutEmoji(left), withoutEmoji(right)) ||
		collator.compare(left, right)
	);
}
