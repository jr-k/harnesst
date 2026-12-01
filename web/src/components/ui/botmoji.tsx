"use client";

import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";

import {
	type BotmojiShape,
	botmojiColor,
	botmojiShape,
	hashSeed,
	mixColor,
	seededBotmojiShape,
} from "@/lib/botmoji";
import { cn } from "@/lib/utils";

interface ShapeSpec {
	body: (fill: string) => ReactNode;
	/** Eye centers, in the 100×100 box. */
	eyes: [[number, number], [number, number]];
	eye: "pill" | "round";
	/** Pill height or round diameter, in box units. */
	eyeSize: number;
	tilt?: number;
}

function roundedPolygon(points: string, radius: number) {
	return function RoundedPolygon(fill: string) {
		return (
			<polygon
				points={points}
				fill={fill}
				stroke={fill}
				strokeWidth={radius}
				strokeLinejoin="round"
			/>
		);
	};
}

const SHAPES: Record<BotmojiShape, ShapeSpec> = {
	orb: {
		body: (fill) => <circle cx="50" cy="52" r="38" fill={fill} />,
		eyes: [
			[41, 50],
			[59, 50],
		],
		eye: "pill",
		eyeSize: 17,
	},
	cube: {
		body: (fill) => (
			<rect x="15" y="17" width="70" height="68" rx="21" fill={fill} />
		),
		eyes: [
			[41, 51],
			[59, 51],
		],
		eye: "pill",
		eyeSize: 16,
	},
	peak: {
		body: roundedPolygon("50,25 82,77 18,77", 20),
		eyes: [
			[44, 63],
			[56, 63],
		],
		eye: "pill",
		eyeSize: 13,
		tilt: -8,
	},
	hex: {
		body: roundedPolygon(
			"50,22 76.4,37 76.4,67 50,82 23.6,67 23.6,37",
			14,
		),
		eyes: [
			[40, 51],
			[60, 51],
		],
		eye: "round",
		eyeSize: 17,
	},
	box: {
		body: (fill) => (
			<rect x="17" y="18" width="66" height="66" rx="12" fill={fill} />
		),
		eyes: [
			[42, 49],
			[58, 49],
		],
		eye: "pill",
		eyeSize: 16,
	},
	blob: {
		body: (fill) => (
			<ellipse
				cx="50"
				cy="55"
				rx="40"
				ry="31"
				transform="rotate(-8 50 55)"
				fill={fill}
			/>
		),
		eyes: [
			[42, 55],
			[58, 52],
		],
		eye: "pill",
		eyeSize: 15,
		tilt: -10,
	},
	penta: {
		body: roundedPolygon("50,23 79,44.5 68,78 32,78 21,44.5", 14),
		eyes: [
			[42, 55],
			[58, 55],
		],
		eye: "pill",
		eyeSize: 15,
	},
	pill: {
		body: (fill) => (
			<rect x="11" y="32" width="78" height="38" rx="19" fill={fill} />
		),
		eyes: [
			[43, 51],
			[57, 51],
		],
		eye: "pill",
		eyeSize: 13,
	},
	gem: {
		body: (fill) => (
			<rect
				x="25"
				y="25"
				width="50"
				height="50"
				rx="13"
				transform="rotate(45 50 50)"
				fill={fill}
			/>
		),
		eyes: [
			[44, 56],
			[57, 52],
		],
		eye: "pill",
		eyeSize: 15,
		tilt: -14,
	},
	cloud: {
		body: (fill) => (
			<g fill={fill}>
				<circle cx="33" cy="58" r="20" />
				<circle cx="67" cy="58" r="20" />
				<circle cx="50" cy="43" r="24" />
				<circle cx="50" cy="63" r="18" />
			</g>
		),
		eyes: [
			[41, 54],
			[59, 54],
		],
		eye: "round",
		eyeSize: 16,
	},
	peek: {
		body: (fill) => (
			<rect x="18" y="14" width="64" height="72" rx="17" fill={fill} />
		),
		eyes: [
			[57, 33],
			[69, 33],
		],
		eye: "pill",
		eyeSize: 11,
	},
	bean: {
		body: (fill) => (
			<path
				d="M50 15c21 0 37 16 37 37s-15 34-36 34c-11 0-17-5-24-5S12 72 12 56c0-22 17-41 38-41z"
				fill={fill}
			/>
		),
		eyes: [
			[40, 50],
			[57, 50],
		],
		eye: "pill",
		eyeSize: 16,
		tilt: 6,
	},
};

// --- Shared life scheduler -------------------------------------------------
// One timer drives every mounted Botmoji: each one looks around, blinks and
// hops on its own random schedule. Everything moves through transforms only,
// so the furry (filtered) body is never repainted.

interface Life {
	root: HTMLElement;
	gaze: HTMLElement;
	lids: HTMLElement;
	/** Motion multiplier so small avatars still move a few visible pixels. */
	reach: number;
	nextGaze: number;
	nextBlink: number;
	nextHop: number;
}

const lives = new Map<HTMLElement, Life>();
let timer: ReturnType<typeof setInterval> | null = null;

const between = (min: number, max: number) => min + Math.random() * (max - min);

function prefersReducedMotion(): boolean {
	return (
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function look(life: Life, center = Math.random() < 0.35) {
	const x = center ? 0 : between(-7, 7) * life.reach;
	const y = center ? 0 : between(-4.5, 4) * life.reach;
	const pupil = (value: number) => Math.max(-45, Math.min(45, value * 4));
	life.gaze.style.transform = `translate(${x}%, ${y}%)`;
	life.gaze.style.setProperty("--bm-px", `${pupil(x)}%`);
	life.gaze.style.setProperty("--bm-py", `${pupil(y)}%`);
}

function blink(life: Life) {
	const close = () =>
		life.lids.animate(
			[
				{ transform: "scaleY(1)" },
				{ transform: "scaleY(0.1)", offset: 0.45 },
				{ transform: "scaleY(1)" },
			],
			{ duration: between(140, 200), easing: "ease-in-out" },
		);
	close();
	if (Math.random() < 0.18) setTimeout(close, 230);
}

function hop(life: Life, height = between(5, 10) * life.reach) {
	life.root.animate(
		[
			{ transform: "translateY(0) scale(1, 1)" },
			{ transform: "translateY(0) scale(1.07, 0.92)", offset: 0.16 },
			{ transform: `translateY(-${height}%) scale(0.96, 1.05)`, offset: 0.45 },
			{ transform: "translateY(0) scale(1.05, 0.94)", offset: 0.74 },
			{ transform: "translateY(0) scale(1, 1)" },
		],
		{ duration: between(560, 720), easing: "ease-in-out" },
	);
}

function tick() {
	if (document.hidden) return;
	const now = performance.now();
	for (const life of lives.values()) {
		if (now >= life.nextGaze) {
			look(life);
			life.nextGaze = now + between(900, 3800);
		}
		if (now >= life.nextBlink) {
			blink(life);
			life.nextBlink = now + between(1500, 5500);
		}
		if (now >= life.nextHop) {
			hop(life);
			life.nextHop = now + between(6000, 18000);
		}
	}
}

function bringToLife(root: HTMLElement, gaze: HTMLElement, lids: HTMLElement) {
	if (prefersReducedMotion()) return () => {};
	const now = performance.now();
	const size = root.getBoundingClientRect().width || 40;
	lives.set(root, {
		root,
		gaze,
		lids,
		reach: Math.min(2.2, Math.max(1, 36 / size)),
		nextGaze: now + between(300, 2500),
		nextBlink: now + between(600, 4000),
		nextHop: now + between(1500, 14000),
	});
	timer ??= setInterval(tick, 180);
	return () => {
		lives.delete(root);
		if (lives.size === 0 && timer) {
			clearInterval(timer);
			timer = null;
		}
	};
}

function poke(root: HTMLElement) {
	const life = lives.get(root);
	if (!life) return;
	hop(life, 7);
	blink(life);
	look(life, false);
}

// --- Rendering --------------------------------------------------------------

function Eyes({ spec }: { spec: ShapeSpec }) {
	return spec.eyes.map(([x, y], index) => {
		if (spec.eye === "round") {
			const size = spec.eyeSize;
			return (
				<span
					key={index}
					className="absolute flex items-center justify-center rounded-full bg-[#FFFDF8] shadow-[inset_0_-1px_1px_rgba(0,0,0,0.18)]"
					style={{
						left: `${x - size / 2}%`,
						top: `${y - size / 2}%`,
						width: `${size}%`,
						height: `${size}%`,
					}}
				>
					<span
						className="size-1/2 rounded-full bg-[#1E1A26] transition-transform duration-300 ease-out"
						style={{
							transform: "translate(var(--bm-px, 0), var(--bm-py, 0))",
						}}
					/>
				</span>
			);
		}
		const height = spec.eyeSize;
		const width = height * 0.48;
		return (
			<span
				key={index}
				className="absolute rounded-full bg-[linear-gradient(180deg,#FFFDF8_0%,#F1E8D8_100%)] shadow-[0_0.5px_1px_rgba(0,0,0,0.25)]"
				style={{
					left: `${x - width / 2}%`,
					top: `${y - height / 2}%`,
					width: `${width}%`,
					height: `${height}%`,
					transform: spec.tilt ? `rotate(${spec.tilt}deg)` : undefined,
				}}
			/>
		);
	});
}

/** The furry body, in the 100×100 box; ids are prefixed with `id`. */
function Fur({
	id,
	shape,
	color,
	seed,
}: {
	id: string;
	shape: BotmojiShape;
	color: string;
	seed: string;
}) {
	const tones = useMemo(
		() => ({
			light: mixColor(color, "#FFFFFF", 0.42),
			base: color,
			dark: mixColor(color, "#000000", 0.38),
		}),
		[color],
	);
	const grain = hashSeed(`${seed}:${shape}`) % 200;
	return (
		<>
			<defs>
				<radialGradient id={`${id}-tone`} cx="36%" cy="28%" r="78%">
					<stop offset="0" stopColor={tones.light} />
					<stop offset="0.55" stopColor={tones.base} />
					<stop offset="1" stopColor={tones.dark} />
				</radialGradient>
				<filter
					id={`${id}-fur`}
					filterUnits="userSpaceOnUse"
					x="-4"
					y="-4"
					width="108"
					height="108"
					colorInterpolationFilters="sRGB"
				>
					<feTurbulence
						type="fractalNoise"
						baseFrequency="0.6"
						numOctaves="3"
						seed={grain}
						result="tufts"
					/>
					<feDisplacementMap
						in="SourceGraphic"
						in2="tufts"
						scale="9"
						xChannelSelector="R"
						yChannelSelector="G"
						result="tufted"
					/>
					<feGaussianBlur in="tufted" stdDeviation="0.5" result="fuzzy" />
					<feTurbulence
						type="fractalNoise"
						baseFrequency="0.9"
						numOctaves="2"
						seed={grain + 11}
						result="strands"
					/>
					<feDiffuseLighting
						in="strands"
						surfaceScale="1.4"
						lightingColor="#FFFFFF"
						result="sheen"
					>
						<feDistantLight azimuth="235" elevation="58" />
					</feDiffuseLighting>
					<feComposite
						in="sheen"
						in2="fuzzy"
						operator="arithmetic"
						k1="0.45"
						k2="0"
						k3="0.65"
						k4="0"
						result="fur"
					/>
					<feComposite in="fur" in2="fuzzy" operator="in" />
				</filter>
			</defs>
			<g filter={`url(#${id}-fur)`}>
				{SHAPES[shape].body(`url(#${id}-tone)`)}
			</g>
		</>
	);
}

export function Botmoji({
	shape,
	color,
	seed = "",
	animated = true,
	className,
}: {
	shape: BotmojiShape;
	color: string;
	/** Varies the fur grain between agents sharing a shape and color. */
	seed?: string;
	animated?: boolean;
	className?: string;
}) {
	const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const rootRef = useRef<HTMLSpanElement>(null);
	const gazeRef = useRef<HTMLSpanElement>(null);
	const lidsRef = useRef<HTMLSpanElement>(null);
	const spec = SHAPES[shape];
	const eyeLine =
		spec.eyes.reduce((total, [, y]) => total + y, 0) / spec.eyes.length;

	useEffect(() => {
		if (!animated) return;
		const root = rootRef.current;
		const gaze = gazeRef.current;
		const lids = lidsRef.current;
		if (!root || !gaze || !lids) return;
		return bringToLife(root, gaze, lids);
	}, [animated]);

	return (
		<span
			ref={rootRef}
			aria-hidden
			onPointerEnter={() => {
				if (rootRef.current) poke(rootRef.current);
			}}
			className={cn("relative inline-block shrink-0", className)}
			style={{ transformOrigin: "50% 90%" }}
		>
			<svg
				viewBox="0 0 100 100"
				className="absolute inset-0 size-full overflow-visible"
			>
				<Fur id={id} shape={shape} color={color} seed={seed} />
			</svg>
			<span
				ref={gazeRef}
				className="absolute inset-0 transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.3,1)]"
			>
				<span
					ref={lidsRef}
					className="absolute inset-0"
					style={{ transformOrigin: `50% ${eyeLine}%` }}
				>
					<Eyes spec={spec} />
				</span>
			</span>
		</span>
	);
}

/** A resting Botmoji as one self-contained SVG, eyes included, for export. */
export function BotmojiStill({
	shape,
	color,
	seed = "",
	size,
}: {
	shape: BotmojiShape;
	color: string;
	seed?: string;
	size: number;
}) {
	const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const spec = SHAPES[shape];
	const pillWidth = spec.eyeSize * 0.48;
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 100 100"
			width={size}
			height={size}
		>
			<Fur id={id} shape={shape} color={color} seed={seed} />
			<defs>
				<linearGradient id={`${id}-eye`} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#FFFDF8" />
					<stop offset="1" stopColor="#F1E8D8" />
				</linearGradient>
				<filter
					id={`${id}-eye-shadow`}
					x="-50%"
					y="-50%"
					width="200%"
					height="200%"
				>
					<feDropShadow
						dx="0"
						dy="0.4"
						stdDeviation="0.4"
						floodColor="#000000"
						floodOpacity="0.25"
					/>
				</filter>
			</defs>
			<g filter={`url(#${id}-eye-shadow)`}>
				{spec.eyes.map(([x, y], index) =>
					spec.eye === "round" ? (
						<g key={index}>
							<circle cx={x} cy={y} r={spec.eyeSize / 2} fill="#FFFDF8" />
							<circle cx={x} cy={y} r={spec.eyeSize / 4} fill="#1E1A26" />
						</g>
					) : (
						<rect
							key={index}
							x={x - pillWidth / 2}
							y={y - spec.eyeSize / 2}
							width={pillWidth}
							height={spec.eyeSize}
							rx={pillWidth / 2}
							fill={`url(#${id}-eye)`}
							transform={
								spec.tilt ? `rotate(${spec.tilt} ${x} ${y})` : undefined
							}
						/>
					),
				)}
			</g>
		</svg>
	);
}

/**
 * An agent's glyph where it renders as bare text: its emoji, or its Botmoji
 * (a seeded one when the agent has no glyph).
 */
export function AgentGlyph({
	emoji,
	color,
	seed,
	className,
}: {
	emoji: string | null | undefined;
	color?: string | null;
	seed: string;
	className?: string;
}) {
	const shape = emoji ? botmojiShape(emoji) : seededBotmojiShape(seed);
	if (!shape) return <>{emoji}</>;
	return (
		<Botmoji
			shape={shape}
			color={botmojiColor(color, seed)}
			seed={seed}
			className={cn("size-[1.25em]", className)}
		/>
	);
}
