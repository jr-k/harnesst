"use client";

import {
	memo,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { BaseMessage } from "@langchain/core/messages";
import { isHumanMessage } from "@langchain/core/messages";
import { CalendarIcon, Clock3Icon } from "lucide-react";
import { useTranslations } from "next-intl";

import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
	formatDuration,
	formatPromptSentAt,
	type PromptTiming,
} from "@/lib/transcript/prompt-timing";
import { presentSideChannelMessage } from "@/lib/transcript/side-channel-context";
import { cn } from "@/lib/utils";

type ThreadMapProps = {
	messages: BaseMessage[];
	/** Keyed by the index of the prompt in `messages`. */
	timings?: ReadonlyMap<number, PromptTiming>;
};

type PromptMarker = {
	anchorId: string;
	index: number;
	text: string;
	timing?: PromptTiming;
};

function PromptPreviewRank({ rank, total }: { rank: number; total: number }) {
	const t = useTranslations("aiElements.threadMap");
	return (
		<div className="text-[10.5px] font-medium leading-4 tabular-nums text-meta">
			{t.rich("rank", {
				rank,
				total,
				n: (chunks) => <span className="text-foreground/80">{chunks}</span>,
			})}
		</div>
	);
}

function PromptPreviewTiming({ timing }: { timing?: PromptTiming }) {
	const t = useTranslations("aiElements.threadMap");
	const sentAt = timing ? formatPromptSentAt(timing.promptedAt) : null;
	const responseTime =
		timing?.durationMs != null ? formatDuration(timing.durationMs) : null;
	if (!sentAt && !responseTime) return null;
	return (
		<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] font-medium leading-4 tabular-nums text-meta">
			{sentAt && (
				<span className="inline-flex items-center gap-1">
					<CalendarIcon aria-hidden="true" className="size-2.5" />
					<time dateTime={timing?.promptedAt}>{sentAt}</time>
				</span>
			)}
			{responseTime && (
				<span
					className="inline-flex items-center gap-1"
					title={t("responseTime", { duration: responseTime })}
				>
					<Clock3Icon aria-hidden="true" className="size-2.5" />
					{responseTime}
				</span>
			)}
		</div>
	);
}

export const threadMapAnchor = (messageIndex: number) =>
	`thread-prompt-${messageIndex}`;

function scrollContainerFor(element: HTMLElement): HTMLElement | null {
	let parent = element.parentElement;
	while (parent) {
		const overflowY = window.getComputedStyle(parent).overflowY;
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			parent.scrollHeight > parent.clientHeight
		) {
			return parent;
		}
		parent = parent.parentElement;
	}
	return null;
}

function jumpToPrompt(anchorId: string) {
	const target = document.getElementById(anchorId);
	if (!target) return;
	const scrollContainer = scrollContainerFor(target);
	if (!scrollContainer) {
		target.scrollIntoView({ behavior: "instant", block: "center" });
		return;
	}
	const containerRect = scrollContainer.getBoundingClientRect();
	const targetTop =
		target.getBoundingClientRect().top -
		containerRect.top +
		scrollContainer.scrollTop;
	const activationOffset = Math.min(180, scrollContainer.clientHeight * 0.3);
	scrollContainer.scrollTo({
		top: Math.max(0, targetTop - activationOffset + 1),
		behavior: "instant",
	});
}

const DRAG_THRESHOLD_PX = 6;
/** A miniature of the map, not one tick per prompt. */
const KNOB_TICKS = 5;

type PromptScrubberProps = {
	prompts: PromptMarker[];
	activeAnchorId: string | null;
};

/** Counterpart of the marker list when the conversation column is too narrow
 *  for it to sit beside the messages (mobile, or a split with the artifact
 *  panel): a discreet edge knob that opens the whole map, fitted to the
 *  available height so a finger can scrub through every prompt without
 *  scrolling the map itself. */
function PromptScrubber({ prompts, activeAnchorId }: PromptScrubberProps) {
	const t = useTranslations("aiElements.threadMap");
	const [open, setOpen] = useState(false);
	const [scrubIndex, setScrubIndex] = useState<number | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const trackRef = useRef<HTMLDivElement | null>(null);
	const gestureRef = useRef<{
		startY: number;
		dragged: boolean;
		wasOpen: boolean;
	} | null>(null);
	const lastJumpRef = useRef<number | null>(null);

	useEffect(() => {
		if (!open) return;
		const closeOnOutsidePointer = (event: PointerEvent) => {
			if (rootRef.current?.contains(event.target as Node)) return;
			setOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsidePointer);
		return () => {
			document.removeEventListener("pointerdown", closeOnOutsidePointer);
		};
	}, [open]);

	const activeIndex = Math.max(
		0,
		prompts.findIndex((prompt) => prompt.anchorId === activeAnchorId),
	);
	const highlightedIndex = scrubIndex ?? activeIndex;
	const activeTick =
		prompts.length > 1
			? Math.round((activeIndex / (prompts.length - 1)) * (KNOB_TICKS - 1))
			: 0;
	const scrubbed = scrubIndex === null ? null : prompts[scrubIndex];

	const close = () => {
		setOpen(false);
		setScrubIndex(null);
		gestureRef.current = null;
	};

	const scrubTo = (clientY: number) => {
		const track = trackRef.current;
		if (!track) return;
		const rect = track.getBoundingClientRect();
		if (rect.height === 0) return;
		const index = Math.min(
			prompts.length - 1,
			Math.max(
				0,
				Math.floor(((clientY - rect.top) / rect.height) * prompts.length),
			),
		);
		setScrubIndex(index);
		if (lastJumpRef.current === index) return;
		lastJumpRef.current = index;
		jumpToPrompt(prompts[index].anchorId);
	};

	return (
		<div
			ref={rootRef}
			className="pointer-events-none absolute inset-y-0 right-0 z-20 select-none @min-[66rem]/thread:hidden"
			onPointerDown={(event) => {
				// Keeps a mouse drag from selecting the conversation's text.
				if (event.pointerType === "mouse") event.preventDefault();
				const pointerId = event.pointerId;
				const gesture = {
					startY: event.clientY,
					dragged: false,
					wasOpen: open,
				};
				gestureRef.current = gesture;
				lastJumpRef.current = null;
				if (open) scrubTo(event.clientY);
				else setOpen(true);

				const handleMove = (moveEvent: PointerEvent) => {
					if (moveEvent.pointerId !== pointerId) return;
					if (
						!gesture.dragged &&
						Math.abs(moveEvent.clientY - gesture.startY) < DRAG_THRESHOLD_PX
					) {
						return;
					}
					gesture.dragged = true;
					scrubTo(moveEvent.clientY);
				};
				const handleEnd = (endEvent: PointerEvent) => {
					if (endEvent.pointerId !== pointerId) return;
					window.removeEventListener("pointermove", handleMove);
					window.removeEventListener("pointerup", handleEnd);
					window.removeEventListener("pointercancel", handleEnd);
					if (gestureRef.current !== gesture) return;
					gestureRef.current = null;
					if (
						endEvent.type === "pointercancel" ||
						gesture.dragged ||
						gesture.wasOpen
					) {
						close();
					}
				};
				window.addEventListener("pointermove", handleMove);
				window.addEventListener("pointerup", handleEnd);
				window.addEventListener("pointercancel", handleEnd);
			}}
		>
			<button
				type="button"
				aria-label={t("showMap")}
				aria-expanded={open}
				onClick={(event) => {
					// Pointer gestures are handled above; only keyboard clicks land here.
					if (event.detail === 0) setOpen((value) => !value);
				}}
				className={cn(
					"group absolute right-0 top-1/2 flex h-20 w-8 -translate-y-1/2 touch-none items-center justify-end pr-2 outline-none transition-opacity duration-150",
					open ? "pointer-events-none opacity-0" : "pointer-events-auto",
				)}
			>
				<span aria-hidden="true" className="flex flex-col items-end gap-1.5">
					{Array.from({ length: KNOB_TICKS }, (_, tick) => (
						<span
							key={tick}
							className={cn(
								"block rounded-full transition-[width,background-color] duration-75",
								tick === activeTick
									? "h-0.5 w-3.5 bg-primary"
									: "h-px w-2 bg-meta/55 group-hover:w-2.5 group-hover:bg-meta group-focus-visible:bg-meta",
							)}
						/>
					))}
				</span>
			</button>
			<nav
				aria-label={t("mapLabel")}
				aria-hidden={!open}
				className={cn(
					"absolute right-2 top-1/2 -translate-y-1/2 rounded-lg border border-hairline bg-card/95 px-1.5 py-3 shadow-raised backdrop-blur-md transition-[opacity,translate] duration-150 ease-out",
					open
						? "pointer-events-auto opacity-100"
						: "pointer-events-none translate-x-2 opacity-0",
				)}
				style={{
					height: `min(${prompts.length * 18 + 24}px, calc(100% - 3rem))`,
				}}
			>
				<div
					ref={trackRef}
					className="relative flex h-full w-12 touch-none flex-col"
				>
					<div
						aria-hidden="true"
						className="absolute bottom-0 right-4 top-0 w-px bg-gradient-to-b from-transparent via-border to-transparent"
					/>
					{prompts.map((prompt, promptIndex) => {
						const isHighlighted = promptIndex === highlightedIndex;
						const isEdge =
							promptIndex === 0 || promptIndex === prompts.length - 1;
						return (
							<button
								key={`${prompt.anchorId}-${prompt.index}`}
								type="button"
								tabIndex={open ? 0 : -1}
								aria-label={t("goToPrompt", {
									number: promptIndex + 1,
									text: prompt.text,
								})}
								aria-current={
									promptIndex === activeIndex ? "location" : undefined
								}
								onClick={(event) => {
									if (event.detail !== 0) return;
									jumpToPrompt(prompt.anchorId);
									close();
								}}
								className="relative z-10 flex min-h-0 flex-1 items-center justify-end pr-4 outline-none"
							>
								<span
									aria-hidden="true"
									className={cn(
										"block origin-right rounded-full transition-[width,height,background-color] duration-75 ease-out",
										isHighlighted
											? "h-0.5 w-6 bg-primary"
											: cn("h-px bg-meta/55", isEdge ? "w-3.5" : "w-2"),
									)}
								/>
								{isEdge && (
									<span
										aria-hidden="true"
										className={cn(
											"absolute right-0 w-3 text-right font-mono text-[9px] font-medium tabular-nums",
											isHighlighted ? "text-brand" : "text-meta/65",
										)}
									>
										{promptIndex + 1}
									</span>
								)}
							</button>
						);
					})}
					{scrubbed && scrubIndex !== null && (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute right-full mr-4 w-64 max-w-[calc(100vw-6rem)] -translate-y-1/2 rounded-md border border-hairline bg-card/95 p-2.5 shadow-raised backdrop-blur-md"
							style={{
								top: `${((scrubIndex + 0.5) / prompts.length) * 100}%`,
							}}
						>
							<PromptPreviewRank rank={scrubIndex + 1} total={prompts.length} />
							<p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12.5px] font-medium leading-[1.5] text-foreground">
								{scrubbed.text}
							</p>
							<PromptPreviewTiming timing={scrubbed.timing} />
						</div>
					)}
				</div>
			</nav>
		</div>
	);
}

export const ThreadMap = memo(function ThreadMap({
	messages,
	timings,
}: ThreadMapProps) {
	const t = useTranslations("aiElements.threadMap");
	const [activeAnchorId, setActiveAnchorId] = useState<string | null>(null);
	const activeAnchorIdRef = useRef<string | null>(null);
	const markerListRef = useRef<HTMLDivElement | null>(null);
	const prompts = useMemo<PromptMarker[]>(
		() =>
			messages.flatMap((message, messageIndex) => {
				if (!isHumanMessage(message) || message.name === "host") return [];
				const displayText = message.additional_kwargs?.display_text;
				const source =
					typeof displayText === "string" ? displayText : message.text;
				const text = presentSideChannelMessage(source).text;
				return [
					{
						anchorId: threadMapAnchor(messageIndex),
						index: messageIndex,
						text: text.trim() || t("withAttachments"),
						timing: timings?.get(messageIndex),
					},
				];
			}),
		[messages, timings, t],
	);
	const promptSignature = prompts.map((prompt) => prompt.anchorId).join("\0");
	const [canScrollUp, setCanScrollUp] = useState(false);
	const [canScrollDown, setCanScrollDown] = useState(false);
	const [dragging, setDragging] = useState(false);
	const suppressClickRef = useRef(false);
	const hasMarkerList = prompts.length >= 2;

	// Past the list's visible edges this picks the edge marker; jumping to it
	// scrolls the list, so holding the pointer there keeps advancing.
	const markerAnchorAt = (clientY: number): string | null => {
		const markerList = markerListRef.current;
		if (!markerList) return null;
		const markers = markerList.querySelectorAll<HTMLElement>(
			"[data-prompt-anchor]",
		);
		const last = markers.item(markers.length - 1);
		if (!last) return null;
		const listRect = markerList.getBoundingClientRect();
		const y = Math.min(listRect.bottom - 1, Math.max(listRect.top + 1, clientY));
		const hit = Array.from(markers).find(
			(marker) => y < marker.getBoundingClientRect().bottom,
		);
		return (hit ?? last).dataset.promptAnchor ?? null;
	};

	const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		// Keeps a mouse drag from selecting the conversation's text.
		event.preventDefault();
		const pointerId = event.pointerId;
		const startY = event.clientY;
		let dragged = false;
		let lastAnchor: string | null = null;
		const handleMove = (moveEvent: PointerEvent) => {
			if (moveEvent.pointerId !== pointerId) return;
			if (!dragged) {
				if (Math.abs(moveEvent.clientY - startY) < DRAG_THRESHOLD_PX) return;
				dragged = true;
				setDragging(true);
			}
			const anchor = markerAnchorAt(moveEvent.clientY);
			if (!anchor || anchor === lastAnchor) return;
			lastAnchor = anchor;
			jumpToPrompt(anchor);
		};
		const handleEnd = (endEvent: PointerEvent) => {
			if (endEvent.pointerId !== pointerId) return;
			window.removeEventListener("pointermove", handleMove);
			window.removeEventListener("pointerup", handleEnd);
			window.removeEventListener("pointercancel", handleEnd);
			if (!dragged) return;
			setDragging(false);
			// The click that follows a drag must not jump back to where it began.
			suppressClickRef.current = true;
			window.setTimeout(() => {
				suppressClickRef.current = false;
			}, 0);
		};
		window.addEventListener("pointermove", handleMove);
		window.addEventListener("pointerup", handleEnd);
		window.addEventListener("pointercancel", handleEnd);
	};

	useEffect(() => {
		const markerList = markerListRef.current;
		if (!hasMarkerList || !markerList) return;
		const updateOverflow = () => {
			const { scrollTop, scrollHeight, clientHeight } = markerList;
			setCanScrollUp(scrollTop > 1);
			setCanScrollDown(scrollTop + clientHeight < scrollHeight - 1);
		};
		updateOverflow();
		markerList.addEventListener("scroll", updateOverflow, { passive: true });
		const resizeObserver = new ResizeObserver(updateOverflow);
		resizeObserver.observe(markerList);
		const content = markerList.firstElementChild;
		if (content instanceof HTMLElement) resizeObserver.observe(content);
		return () => {
			markerList.removeEventListener("scroll", updateOverflow);
			resizeObserver.disconnect();
		};
	}, [hasMarkerList]);

	useEffect(() => {
		if (prompts.length === 0) return;

		const anchors = prompts.flatMap((prompt) => {
			const element = document.getElementById(prompt.anchorId);
			return element ? [{ prompt, element }] : [];
		});
		if (anchors.length === 0) return;
		const activatePrompt = (active: PromptMarker) => {
			if (activeAnchorIdRef.current === active.anchorId) return;
			const markerList = markerListRef.current;
			if (activeAnchorIdRef.current) {
				const previous = markerList?.querySelector<HTMLElement>(
					`[data-prompt-anchor="${CSS.escape(activeAnchorIdRef.current)}"]`,
				);
				previous?.setAttribute("data-active", "false");
				previous?.removeAttribute("aria-current");
			}
			const next = markerList?.querySelector<HTMLElement>(
				`[data-prompt-anchor="${CSS.escape(active.anchorId)}"]`,
			);
			next?.setAttribute("data-active", "true");
			next?.setAttribute("aria-current", "location");
			activeAnchorIdRef.current = active.anchorId;
			setActiveAnchorId(active.anchorId);
			if (!markerList || !next) return;
			const markerTop = next.offsetTop;
			const markerBottom = markerTop + next.offsetHeight;
			const visibleTop = markerList.scrollTop;
			const visibleBottom = visibleTop + markerList.clientHeight;
			if (markerTop < visibleTop || markerBottom > visibleBottom) {
				markerList.scrollTop =
					markerTop - markerList.clientHeight / 2 + next.offsetHeight / 2;
			}
		};
		const scrollContainer = scrollContainerFor(anchors[0].element);
		if (!scrollContainer) {
			const frame = window.requestAnimationFrame(() => {
				activatePrompt(anchors[0].prompt);
			});
			return () => {
				window.cancelAnimationFrame(frame);
			};
		}

		let measureFrame: number | null = null;
		let positions: Array<{ prompt: PromptMarker; top: number }> = [];
		const updateActivePrompt = () => {
			if (positions.length === 0) return;
			const atTop = scrollContainer.scrollTop <= 2;
			const atBottom =
				scrollContainer.scrollTop + scrollContainer.clientHeight >=
				scrollContainer.scrollHeight - 2;
			let active = positions[0].prompt;
			if (atTop) {
				active = positions[0].prompt;
			} else if (atBottom) {
				active = positions.at(-1)?.prompt ?? active;
			} else {
				const activationOffset =
					scrollContainer.scrollTop +
					Math.min(180, scrollContainer.clientHeight * 0.3);
				let low = 0;
				let high = positions.length - 1;
				while (low <= high) {
					const middle = Math.floor((low + high) / 2);
					const candidate = positions[middle];
					if (candidate.top <= activationOffset) {
						active = candidate.prompt;
						low = middle + 1;
					} else {
						high = middle - 1;
					}
				}
			}
			activatePrompt(active);
		};
		const measurePositions = () => {
			measureFrame = null;
			const containerRect = scrollContainer.getBoundingClientRect();
			positions = anchors.map(({ prompt, element }) => ({
				prompt,
				top:
					element.getBoundingClientRect().top -
					containerRect.top +
					scrollContainer.scrollTop,
			}));
			updateActivePrompt();
		};
		const scheduleMeasure = () => {
			if (measureFrame !== null) return;
			measureFrame = window.requestAnimationFrame(measurePositions);
		};
		const handleScroll = () => {
			// Positions are measured only when layout changes. Scroll events can
			// then update the active marker synchronously with a binary search,
			// avoiding both layout reads and a one-frame React delay.
			updateActivePrompt();
		};

		scheduleMeasure();
		scrollContainer.addEventListener("scroll", handleScroll, {
			passive: true,
		});
		window.addEventListener("resize", scheduleMeasure);
		const resizeObserver = new ResizeObserver(scheduleMeasure);
		resizeObserver.observe(scrollContainer);
		const content = scrollContainer.firstElementChild;
		if (content instanceof HTMLElement) resizeObserver.observe(content);

		return () => {
			if (measureFrame !== null) {
				window.cancelAnimationFrame(measureFrame);
			}
			scrollContainer.removeEventListener("scroll", handleScroll);
			window.removeEventListener("resize", scheduleMeasure);
			resizeObserver.disconnect();
		};
	}, [promptSignature, prompts]);

	if (prompts.length < 2) return null;

	const fadeStart = canScrollUp ? "transparent 0, #000 36px" : "#000 0";
	const fadeEnd = canScrollDown
		? "#000 calc(100% - 36px), transparent 100%"
		: "#000 100%";
	const overflowMask = `linear-gradient(to bottom, ${fadeStart}, ${fadeEnd})`;

	return (
		<>
			<PromptScrubber prompts={prompts} activeAnchorId={activeAnchorId} />
			<nav
				aria-label={t("mapLabel")}
				className="pointer-events-none absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 @min-[66rem]/thread:block @min-[70rem]/thread:right-5"
			>
				<div
					ref={markerListRef}
					onPointerDown={startDrag}
					onClickCapture={(event) => {
						if (!suppressClickRef.current) return;
						suppressClickRef.current = false;
						event.preventDefault();
						event.stopPropagation();
					}}
					className={cn(
						"pointer-events-auto max-h-[56vh] touch-none select-none overflow-y-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
						dragging && "cursor-grabbing [&_*]:cursor-grabbing",
					)}
					style={{ maskImage: overflowMask, WebkitMaskImage: overflowMask }}
				>
					<div className="relative flex min-h-10 w-16 flex-col items-end py-1">
						<div
							aria-hidden="true"
							className="absolute bottom-0 right-5 top-0 w-px bg-gradient-to-b from-transparent via-border to-transparent"
						/>
						{prompts.map((prompt, promptIndex) => {
							const isActive =
								prompt.anchorId === (activeAnchorId ?? prompts[0]?.anchorId);
							const rank = promptIndex + 1;
							const showRank = rank === 1 || rank % 5 === 0;
							const isMajor =
								promptIndex === 0 ||
								promptIndex === prompts.length - 1 ||
								rank % 5 === 0;

							return (
								<HoverCard
									key={`${prompt.anchorId}-${prompt.index}`}
									openDelay={100}
									closeDelay={60}
								>
									<HoverCardTrigger asChild>
										<button
											type="button"
											data-prompt-anchor={prompt.anchorId}
											data-active={isActive ? "true" : "false"}
											aria-current={isActive ? "location" : undefined}
											aria-label={t("goToPrompt", {
												number: rank,
												text: prompt.text,
											})}
											onClick={() => {
												jumpToPrompt(prompt.anchorId);
											}}
											className="group relative z-10 flex h-[18px] w-16 cursor-pointer items-center justify-end pr-5 outline-none"
										>
											<span
												aria-hidden="true"
												className={cn(
													"block h-px origin-right rounded-full bg-meta/55 transition-[width,height,background-color] duration-75 ease-out group-data-[active=true]:h-0.5 group-data-[active=true]:w-8 group-data-[active=true]:bg-primary",
													isMajor ? "w-4" : "w-2.5",
													"group-hover:h-0.5 group-hover:w-7 group-hover:bg-primary",
													"group-focus-visible:h-0.5 group-focus-visible:w-7 group-focus-visible:bg-primary",
												)}
											/>
											{showRank && (
												<span
													aria-hidden="true"
													className={cn(
														"absolute right-0 w-4 text-right font-mono text-[9px] font-medium tabular-nums text-meta/65 transition-colors duration-75 group-data-[active=true]:font-semibold group-data-[active=true]:text-brand",
														"group-hover:text-brand group-focus-visible:text-brand",
													)}
												>
													{rank}
												</span>
											)}
										</button>
									</HoverCardTrigger>
									<HoverCardContent
										side="left"
										align="center"
										sideOffset={12}
										className="pointer-events-none w-80 rounded-md border-hairline bg-card/95 p-3 shadow-raised backdrop-blur-md"
									>
										<PromptPreviewRank rank={rank} total={prompts.length} />
										<p className="mt-1.5 line-clamp-6 whitespace-pre-wrap text-[12.5px] font-medium leading-[1.55] text-foreground">
											{prompt.text}
										</p>
										<PromptPreviewTiming timing={prompt.timing} />
									</HoverCardContent>
								</HoverCard>
							);
						})}
					</div>
				</div>
			</nav>
		</>
	);
});
