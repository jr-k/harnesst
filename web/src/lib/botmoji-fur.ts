/**
 * Botmoji fur geometry: each shape is a signed distance field, its outline is
 * found by ray marching from the shape's center, and fine hairs grow along
 * the outline normals and over the body. Hairs are grouped by tone so a
 * Botmoji renders as a few dozen paths whatever its hair count. Pure and deterministic per
 * (shape, seed), so server and client render the same fur.
 */
import { type BotmojiShape, hashSeed, mixColor } from "@/lib/botmoji";

type Point = [number, number];
type Sdf = (x: number, y: number) => number;

/** The highlight the body tone radiates from, in the 100×100 box. */
const FUR_LIGHT: Point = [34, 26];
const FUR_LIGHT_RADIUS = 78;

const TONE_STEPS = 6;

function rotate(x: number, y: number, angle: number): Point {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return [x * cos - y * sin, x * sin + y * cos];
}

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, value));

function circle(cx: number, cy: number, r: number): Sdf {
	return (x, y) => Math.hypot(x - cx, y - cy) - r;
}

function roundBox(
	cx: number,
	cy: number,
	width: number,
	height: number,
	radius: number,
	degrees = 0,
): Sdf {
	const angle = (-degrees * Math.PI) / 180;
	return (x, y) => {
		const [px, py] = rotate(x - cx, y - cy, angle);
		const qx = Math.abs(px) - width / 2 + radius;
		const qy = Math.abs(py) - height / 2 + radius;
		return (
			Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
			Math.min(Math.max(qx, qy), 0) -
			radius
		);
	};
}

function ellipse(
	cx: number,
	cy: number,
	rx: number,
	ry: number,
	degrees = 0,
): Sdf {
	const angle = (-degrees * Math.PI) / 180;
	return (x, y) => {
		const [px, py] = rotate(x - cx, y - cy, angle);
		return (Math.hypot(px / rx, py / ry) - 1) * Math.min(rx, ry);
	};
}

/** A polygon grown by `inflate`: what a round-joined stroke of twice that
 * width draws around it. */
function polygon(points: Point[], inflate: number): Sdf {
	return (x, y) => {
		let distance = Infinity;
		let sign = 1;
		for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
			const [ax, ay] = points[i];
			const [bx, by] = points[j];
			const ex = bx - ax;
			const ey = by - ay;
			const wx = x - ax;
			const wy = y - ay;
			const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
			distance = Math.min(distance, Math.hypot(wx - ex * h, wy - ey * h));
			const below = y >= ay;
			const above = y < by;
			const side = ex * wy > ey * wx;
			if ((below && above && side) || (!below && !above && !side)) {
				sign = -sign;
			}
		}
		return sign * distance - inflate;
	};
}

function blend(sdfs: Sdf[], k: number): Sdf {
	return (x, y) =>
		sdfs.reduce((a, sdf) => {
			const b = sdf(x, y);
			const h = Math.max(k - Math.abs(a - b), 0) / k;
			return Math.min(a, b) - h * h * k * 0.25;
		}, Infinity);
}

const SHAPES: Record<BotmojiShape, { sdf: Sdf; center: Point }> = {
	orb: { sdf: circle(50, 52, 38), center: [50, 52] },
	cube: { sdf: roundBox(50, 51, 70, 68, 21), center: [50, 51] },
	peak: {
		sdf: polygon(
			[
				[50, 25],
				[82, 77],
				[18, 77],
			],
			10,
		),
		center: [50, 60],
	},
	hex: {
		sdf: polygon(
			[
				[50, 22],
				[76.4, 37],
				[76.4, 67],
				[50, 82],
				[23.6, 67],
				[23.6, 37],
			],
			7,
		),
		center: [50, 52],
	},
	box: { sdf: roundBox(50, 51, 66, 66, 12), center: [50, 51] },
	blob: { sdf: ellipse(50, 55, 40, 31, -8), center: [50, 55] },
	penta: {
		sdf: polygon(
			[
				[50, 23],
				[79, 44.5],
				[68, 78],
				[32, 78],
				[21, 44.5],
			],
			7,
		),
		center: [50, 54],
	},
	pill: { sdf: roundBox(50, 51, 78, 38, 19), center: [50, 51] },
	gem: { sdf: roundBox(50, 50, 50, 50, 13, 45), center: [50, 50] },
	cloud: {
		sdf: blend(
			[
				circle(33, 58, 20),
				circle(67, 58, 20),
				circle(50, 43, 24),
				circle(50, 63, 18),
			],
			6,
		),
		center: [50, 55],
	},
	peek: { sdf: roundBox(50, 50, 64, 72, 17), center: [50, 50] },
	bean: {
		sdf: blend(
			[circle(53, 47, 32), circle(31, 63, 18), circle(55, 66, 20)],
			12,
		),
		center: [50, 54],
	},
};

function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function boundary(sdf: Sdf, [cx, cy]: Point, theta: number): Point {
	const dx = Math.cos(theta);
	const dy = Math.sin(theta);
	let inside = 0;
	let outside = 75;
	for (let step = 0; step < 26; step++) {
		const middle = (inside + outside) / 2;
		if (sdf(cx + dx * middle, cy + dy * middle) < 0) inside = middle;
		else outside = middle;
	}
	return [cx + dx * inside, cy + dy * inside];
}

function normal(sdf: Sdf, x: number, y: number): Point {
	const e = 0.3;
	const gx = sdf(x + e, y) - sdf(x - e, y);
	const gy = sdf(x, y + e) - sdf(x, y - e);
	const length = Math.hypot(gx, gy) || 1;
	return [gx / length, gy / length];
}

const fmt = (value: number) =>
	(Math.round(value * 10) / 10).toString().replace(/^(-?)0\./, "$1.");
const pt = ([x, y]: Point) => `${fmt(x)} ${fmt(y)}`;

function smoothPath(points: Point[]): string {
	const n = points.length;
	let d = `M${pt(points[0])}`;
	for (let i = 0; i < n; i++) {
		const p0 = points[(i - 1 + n) % n];
		const p1 = points[i];
		const p2 = points[(i + 1) % n];
		const p3 = points[(i + 2) % n];
		const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
		const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
		d += `C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
	}
	return `${d}Z`;
}

/** A fine, slightly curved hair from `root` along `dir`, as a stroke. */
function hair(root: Point, dir: Point, length: number, curl: number): string {
	const control: Point = [
		dir[0] * length * 0.5 - dir[1] * curl * length,
		dir[1] * length * 0.5 + dir[0] * curl * length,
	];
	return `M${pt(root)}q${pt(control)} ${pt([dir[0] * length, dir[1] * length])}`;
}

function turn([x, y]: Point, angle: number): Point {
	return rotate(x, y, angle);
}

/** Lighting position of a point: 0 at the highlight, 1 in the far shadow. */
function toneAt([x, y]: Point): number {
	return clamp(
		Math.hypot(x - FUR_LIGHT[0], y - FUR_LIGHT[1]) / FUR_LIGHT_RADIUS,
		0,
		1,
	);
}

interface FurLayer {
	/** One path per (tone step, shade) bucket. */
	paths: { d: string; tone: number; shade: number }[];
	width: number;
	opacity: number;
}

interface FurGeometry {
	/** The body, inset under the hair roots. */
	body: string;
	layers: FurLayer[];
}

interface Hair {
	d: string;
	tone: number;
	shade: number;
}

function group(hairs: Hair[], width: number, opacity: number): FurLayer {
	const buckets = new Map<string, { d: string[]; tone: number; shade: number }>();
	for (const item of hairs) {
		const tone = Math.round(item.tone * TONE_STEPS) / TONE_STEPS;
		const key = `${tone}:${item.shade}`;
		const bucket = buckets.get(key) ?? { d: [], tone, shade: item.shade };
		bucket.d.push(item.d);
		buckets.set(key, bucket);
	}
	return {
		width,
		opacity,
		paths: [...buckets.values()].map((bucket) => ({
			d: bucket.d.join(""),
			tone: bucket.tone,
			shade: bucket.shade,
		})),
	};
}

const cache = new Map<string, FurGeometry>();

function furGeometry(shape: BotmojiShape, seed: string): FurGeometry {
	const key = `${shape}:${seed}`;
	const cached = cache.get(key);
	if (cached) return cached;

	const { sdf, center } = SHAPES[shape];
	const rand = random(hashSeed(key));
	const pick = <T>(values: readonly T[]) =>
		values[Math.floor(rand() * values.length)];

	// Dense outline, then resampled by arc length so hair density does not
	// depend on how far the outline is from the center.
	const samples = 360;
	const outline: { point: Point; normal: Point }[] = [];
	for (let i = 0; i < samples; i++) {
		const point = boundary(sdf, center, (i / samples) * Math.PI * 2);
		outline.push({ point, normal: normal(sdf, point[0], point[1]) });
	}
	const lengths = [0];
	for (let i = 1; i <= samples; i++) {
		const a = outline[i - 1].point;
		const b = outline[i % samples].point;
		lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
	}
	const perimeter = lengths[samples];
	const at = (distance: number) => {
		const s = ((distance % perimeter) + perimeter) % perimeter;
		let index = 1;
		while (lengths[index] < s) index++;
		const from = outline[index - 1];
		const to = outline[index % samples];
		const t = (s - lengths[index - 1]) / (lengths[index] - lengths[index - 1] || 1);
		const point: Point = [
			from.point[0] + (to.point[0] - from.point[0]) * t,
			from.point[1] + (to.point[1] - from.point[1]) * t,
		];
		return { point, normal: normal(sdf, point[0], point[1]) };
	};

	// A gentle combing along the outline, so the fuzz flows instead of
	// bristling.
	const harmonics = [2, 3, 5].map((frequency) => ({
		frequency,
		phase: rand() * Math.PI * 2,
		lean: (rand() - 0.5) * (0.5 / Math.sqrt(frequency)),
		size: rand() * (0.3 / Math.sqrt(frequency)),
	}));
	const comb = (distance: number) => {
		const u = (distance / perimeter) * Math.PI * 2;
		let lean = 0;
		let size = 0;
		for (const h of harmonics) {
			lean += h.lean * Math.sin(h.frequency * u + h.phase);
			size += h.size * Math.sin(h.frequency * u + h.phase * 1.7);
		}
		return { lean, size: clamp(1 + size, 0.8, 1.25) };
	};

	const fringe = (
		spacing: number,
		options: {
			depth: [number, number];
			length: [number, number];
			spread: number;
			shades: readonly number[];
		},
	): Hair[] => {
		const count = Math.round(perimeter / spacing);
		return Array.from({ length: count }, (_, i) => {
			const distance = ((i + rand()) / count) * perimeter;
			const { point, normal: n } = at(distance);
			const { lean, size } = comb(distance);
			const depth =
				options.depth[0] + rand() * (options.depth[1] - options.depth[0]);
			const out =
				(options.length[0] + rand() * (options.length[1] - options.length[0])) *
				size;
			const dir = turn(n, lean + (rand() - 0.5) * options.spread);
			return {
				d: hair(
					[point[0] - n[0] * depth, point[1] - n[1] * depth],
					dir,
					depth + out,
					(rand() - 0.5) * 0.25,
				),
				tone: toneAt(point),
				shade: pick(options.shades),
			};
		});
	};

	// The pile: short hairs all over the body, combed outward and a little
	// down, foreshortened toward the center as on a plush seen from the front.
	let area = 0;
	for (let i = 0; i < samples; i++) {
		const [ax, ay] = outline[i].point;
		const [bx, by] = outline[(i + 1) % samples].point;
		area += ax * by - bx * ay;
	}
	area = Math.abs(area) / 2;

	const pile = (density: number, shades: readonly number[]): Hair[] => {
		const hairs: Hair[] = [];
		const count = Math.round(area / density);
		for (let attempts = 0; hairs.length < count && attempts < count * 20; attempts++) {
			const p: Point = [6 + rand() * 88, 6 + rand() * 88];
			if (sdf(p[0], p[1]) > -0.6) continue;
			const theta = Math.atan2(p[1] - center[1], p[0] - center[0]);
			const edge = boundary(sdf, center, theta);
			const ratio = clamp(
				Math.hypot(p[0] - center[0], p[1] - center[1]) /
					(Math.hypot(edge[0] - center[0], edge[1] - center[1]) || 1),
				0,
				1,
			);
			const flow: Point = [Math.cos(theta) * 0.8, Math.sin(theta) * 0.8 + 0.45];
			const flowLength = Math.hypot(flow[0], flow[1]) || 1;
			const dir = turn(
				[flow[0] / flowLength, flow[1] / flowLength],
				(rand() - 0.5) * 0.5,
			);
			hairs.push({
				d: hair(p, dir, (0.7 + 1.9 * ratio) * (0.75 + rand() * 0.5), (rand() - 0.5) * 0.3),
				tone: toneAt(p),
				shade: pick(shades),
			});
		}
		return hairs;
	};

	const geometry: FurGeometry = {
		body: smoothPath(
			Array.from({ length: 96 }, (_, i) => {
				const { point, normal: n } = at((i / 96) * perimeter);
				return [point[0] - n[0] * 1, point[1] - n[1] * 1] as Point;
			}),
		),
		layers: [
			group(pile(2.2, [-0.12, -0.06]), 0.55, 0.55),
			group(pile(2.6, [0.06, 0.12, 0.18]), 0.4, 0.5),
			group(
				fringe(0.32, {
					depth: [1.5, 3],
					length: [0.8, 2],
					spread: 0.35,
					shades: [0.04, 0.1],
				}),
				0.6,
				0.9,
			),
			group(
				fringe(0.45, {
					depth: [0.8, 2.6],
					length: [1.4, 3],
					spread: 0.4,
					shades: [0.22, 0.32, 0.42],
				}),
				0.38,
				0.75,
			),
		],
	};
	cache.set(key, geometry);
	return geometry;
}

/** The fur as SVG markup (defs and paths) in the 100×100 box, bleeding 10
 * units past it; ids are prefixed with `id`. */
export function furMarkup(
	shape: BotmojiShape,
	seed: string,
	color: string,
	id: string,
): string {
	const { body, layers } = furGeometry(shape, seed);
	const light = mixColor(color, "#FFFFFF", 0.3);
	const dark = mixColor(color, "#000000", 0.24);
	const rim = mixColor(color, "#FFFFFF", 0.55);
	const tint = (tone: number, shade: number) => {
		const base =
			tone < 0.5
				? mixColor(light, color, tone / 0.5)
				: mixColor(color, dark, (tone - 0.5) / 0.5);
		return shade >= 0
			? mixColor(base, "#FFFFFF", shade)
			: mixColor(base, "#000000", -shade);
	};
	const coats = layers
		.map((layer) => {
			const paths = layer.paths
				.map((path) => `<path d="${path.d}" stroke="${tint(path.tone, path.shade)}"/>`)
				.join("");
			return `<g fill="none" stroke-linecap="round" stroke-width="${layer.width}" opacity="${layer.opacity}">${paths}</g>`;
		})
		.join("");
	return (
		`<defs><radialGradient id="${id}-tone" gradientUnits="userSpaceOnUse" cx="${FUR_LIGHT[0]}" cy="${FUR_LIGHT[1]}" r="${FUR_LIGHT_RADIUS}">` +
		`<stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${color}"/><stop offset="1" stop-color="${dark}"/></radialGradient>` +
		`<clipPath id="${id}-clip"><path d="${body}"/></clipPath>` +
		`<filter id="${id}-soft" filterUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120"><feGaussianBlur stdDeviation="2.2"/></filter>` +
		`<filter id="${id}-rim" filterUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120"><feGaussianBlur stdDeviation="4.5"/></filter></defs>` +
		`<path d="${body}" fill="none" stroke="${rim}" stroke-width="5" opacity="0.4" filter="url(#${id}-soft)"/>` +
		`<path d="${body}" fill="url(#${id}-tone)"/>` +
		`<g clip-path="url(#${id}-clip)"><path d="${body}" fill="none" stroke="${rim}" stroke-width="12" opacity="0.5" filter="url(#${id}-rim)"/></g>` +
		coats
	);
}

const images = new Map<string, string>();

/** The fur as an SVG data URI of the 120×120 box centered on the 100×100 one. */
export function furImage(shape: BotmojiShape, seed: string, color: string): string {
	const key = `${shape}:${seed}:${color}`;
	let image = images.get(key);
	if (!image) {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 120 120">${furMarkup(shape, seed, color, "f")}</svg>`;
		image = `data:image/svg+xml,${svg
			.replace(/"/g, "'")
			.replace(/%/g, "%25")
			.replace(/#/g, "%23")
			.replace(/</g, "%3C")
			.replace(/>/g, "%3E")}`;
		images.set(key, image);
	}
	return image;
}
