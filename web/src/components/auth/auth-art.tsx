import type { CSSProperties } from "react";

const WIDTH = 1200;
const HEIGHT = 800;
const STEP = 12;
const LINES = 40;

type Layer = {
	/** Wavelengths must divide WIDTH so a path spanning two widths tiles seamlessly. */
	wavelengths: [number, number];
	amplitude: number;
	twist: number;
	spread: number;
	offsetY: number;
};

function wavePath(index: number, layer: Layer): string {
	const t = index / (LINES - 1);
	const envelope = Math.sin(Math.PI * t);
	const baseY = HEIGHT / 2 + layer.offsetY + (t - 0.5) * layer.spread;
	const amplitude = layer.amplitude * (0.35 + 0.65 * envelope);
	const [long, short] = layer.wavelengths;
	const phase = index * layer.twist;

	let d = "";
	for (let x = 0; x <= WIDTH * 2; x += STEP) {
		const y =
			baseY +
			amplitude * Math.sin((2 * Math.PI * x) / long + phase) +
			amplitude * 0.35 * Math.sin((2 * Math.PI * x) / short - phase * 1.6);
		d += `${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)}`;
	}
	return d;
}

const FRONT: Layer = { wavelengths: [1200, 400], amplitude: 90, twist: 0.1, spread: 720, offsetY: -10 };
const BACK: Layer = { wavelengths: [600, 300], amplitude: 60, twist: -0.07, spread: 860, offsetY: 30 };

const FRONT_PATHS = Array.from({ length: LINES }, (_, index) => wavePath(index, FRONT));
const BACK_PATHS = Array.from({ length: LINES }, (_, index) => wavePath(index, BACK));

/**
 * Full-bleed animated wave field for the auth side panel. Two counter-drifting
 * layers of thin lines in currentColor, with a few brand-gradient strands
 * (the same field as the desktop launcher's side panel); motion
 * stops under prefers-reduced-motion.
 */
export function AuthArt() {
	return (
		<div
			aria-hidden="true"
			className="absolute inset-0 text-foreground [mask-image:linear-gradient(to_bottom,transparent,black_10%,black_90%,transparent)]"
		>
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				preserveAspectRatio="xMidYMid slice"
				className="absolute inset-0 h-full w-full"
				fill="none"
			>
				<defs>
					<linearGradient
						id="auth-wave-spectrum"
						gradientUnits="userSpaceOnUse"
						x1="0"
						x2={WIDTH}
						y1="0"
						y2="0"
						spreadMethod="repeat"
					>
						<stop offset="0" stopColor="#f3d97b" />
						<stop offset="0.25" stopColor="#e38f57" />
						<stop offset="0.5" stopColor="#ca4f71" />
						<stop offset="0.75" stopColor="#e38f57" />
						<stop offset="1" stopColor="#f3d97b" />
					</linearGradient>
				</defs>
				<g
					className="auth-wave"
					style={{ "--auth-wave-duration": "90s", animationDirection: "reverse" } as CSSProperties}
					stroke="currentColor"
					strokeOpacity="0.07"
					strokeWidth="1"
				>
					{BACK_PATHS.map((d, index) => (
						<path key={index} d={d} />
					))}
				</g>
				<g
					className="auth-wave"
					style={{ "--auth-wave-duration": "60s" } as CSSProperties}
					strokeWidth="1.25"
				>
					{FRONT_PATHS.map((d, index) => (
						<path
							key={index}
							d={d}
							stroke={index % 6 === 3 ? "url(#auth-wave-spectrum)" : "currentColor"}
							strokeOpacity={index % 6 === 3 ? 0.85 : 0.13}
						/>
					))}
				</g>
			</svg>
		</div>
	);
}
