/**
 * Botmoji: furry agent mascots. An agent stores one as `bm:<shape>` in its
 * `emoji` field (10 characters at most) and its fur color in `color`, so
 * every surface that already carries the agent's emoji and color shows it.
 */

export const BOTMOJI_PREFIX = "bm:";

export const BOTMOJI_SHAPES = [
	"orb",
	"cube",
	"peak",
	"hex",
	"box",
	"blob",
	"penta",
	"pill",
	"gem",
	"cloud",
	"peek",
	"bean",
] as const;

export type BotmojiShape = (typeof BOTMOJI_SHAPES)[number];

export const BOTMOJI_COLORS = [
	"#F0553F",
	"#F7931E",
	"#F5BB2E",
	"#7CC243",
	"#2DBE8C",
	"#17B3A3",
	"#2DB7F0",
	"#2F8CEB",
	"#2D4FA6",
	"#5568F0",
	"#8B6CF6",
	"#E25DB4",
	"#F28AA6",
	"#B83B50",
	"#9A6A45",
	"#D9B98A",
	"#A3A3A3",
];

const SHAPES = new Set<string>(BOTMOJI_SHAPES);

function isShape(value: string): value is BotmojiShape {
	return SHAPES.has(value);
}

export function hashSeed(seed: string): number {
	let hash = 2166136261;
	for (const character of seed) {
		hash ^= character.codePointAt(0) ?? 0;
		hash = Math.imul(hash, 16777619) >>> 0;
	}
	return hash;
}

export function botmojiCode(shape: BotmojiShape): string {
	return `${BOTMOJI_PREFIX}${shape}`;
}

/** The shape an `emoji` value encodes, or null for a plain emoji. */
export function botmojiShape(emoji: string | null | undefined): BotmojiShape | null {
	if (!emoji?.startsWith(BOTMOJI_PREFIX)) return null;
	const shape = emoji.slice(BOTMOJI_PREFIX.length);
	return isShape(shape) ? shape : null;
}

/** Stable shape for an agent that has no glyph of its own. */
export function seededBotmojiShape(seed: string): BotmojiShape {
	return BOTMOJI_SHAPES[hashSeed(seed) % BOTMOJI_SHAPES.length];
}

export function botmojiColor(color: string | null | undefined, seed: string): string {
	const normalized = color?.toUpperCase();
	if (normalized && /^#[0-9A-F]{6}$/.test(normalized)) return normalized;
	return BOTMOJI_COLORS[hashSeed(`${seed}:color`) % BOTMOJI_COLORS.length];
}

export function randomBotmoji(): { emoji: string; color: string } {
	const shape = BOTMOJI_SHAPES[Math.floor(Math.random() * BOTMOJI_SHAPES.length)];
	const color = BOTMOJI_COLORS[Math.floor(Math.random() * BOTMOJI_COLORS.length)];
	return { emoji: botmojiCode(shape), color };
}

function channels(hex: string): [number, number, number] {
	return [1, 3, 5].map((start) =>
		Number.parseInt(hex.slice(start, start + 2), 16),
	) as [number, number, number];
}

/** Mix a hex color toward another one; `amount` 0 keeps it, 1 replaces it. */
export function mixColor(hex: string, target: string, amount: number): string {
	const from = channels(hex);
	const to = channels(target);
	return `#${from
		.map((value, index) =>
			Math.round(value + (to[index] - value) * amount)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}
