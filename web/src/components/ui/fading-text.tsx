"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const FADE = "linear-gradient(to right, black calc(100% - 28px), transparent)";
const EDGE_MARGIN = 12;

/**
 * One line of text that fades out instead of ending in an ellipsis when it
 * does not fit, and shows in full over its neighbors while hovered.
 */
export function FadingText({
	text,
	className,
}: {
	text: string;
	className?: string;
}) {
	const textRef = useRef<HTMLSpanElement>(null);
	const [overflowing, setOverflowing] = useState(false);
	const [placement, setPlacement] = useState<{
		top: number;
		left: number;
		maxWidth: number;
	}>();

	useEffect(() => {
		const element = textRef.current;
		if (!element) return;
		const measure = () => {
			setOverflowing(element.scrollWidth > element.clientWidth + 1);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, [text]);

	// Fixed, so a clipping ancestor cannot cut the overlay; it stops short of
	// the main area's edge and fades there instead.
	const place = () => {
		const element = textRef.current;
		if (!element) return;
		const rect = element.getBoundingClientRect();
		const bounds = (
			element.closest("main") ?? document.documentElement
		).getBoundingClientRect();
		setPlacement({
			top: rect.top + rect.height / 2,
			left: rect.left,
			maxWidth: bounds.right - rect.left - EDGE_MARGIN,
		});
	};

	return (
		<span
			className={cn("group/fading flex min-w-0", className)}
			onPointerEnter={place}
		>
			<span
				ref={textRef}
				className="min-w-0 overflow-hidden whitespace-nowrap"
				style={
					overflowing ? { maskImage: FADE, WebkitMaskImage: FADE } : undefined
				}
			>
				{text}
			</span>
			{overflowing && (
				<span
					aria-hidden
					style={{ ...placement, maskImage: FADE, WebkitMaskImage: FADE }}
					className="pointer-events-none invisible fixed z-30 -translate-y-1/2 overflow-hidden whitespace-nowrap bg-background py-1.5 pr-7 opacity-0 transition-[opacity,visibility] duration-150 group-hover/fading:visible group-hover/fading:opacity-100"
				>
					{text}
				</span>
			)}
		</span>
	);
}
