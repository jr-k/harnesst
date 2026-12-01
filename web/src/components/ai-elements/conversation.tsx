"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowDownIcon } from "lucide-react";
import type { ComponentProps, FC } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";
import {
	StickToBottom as _StickToBottom,
	useStickToBottomContext,
	type StickToBottomProps,
} from "use-stick-to-bottom";

// React 19 compat: use-stick-to-bottom declares ReactNode return but JSX requires ReactElement | null
const StickToBottom = _StickToBottom as unknown as FC<StickToBottomProps> & {
	Content: FC<_StickToBottom.ContentProps>;
};

export type ConversationProps = StickToBottomProps & {
	showScrollbar?: boolean;
};

export const Conversation = ({
	className,
	showScrollbar = false,
	...props
}: ConversationProps) => (
	<StickToBottom
		className={cn(
			"relative min-h-0 flex-1",
			showScrollbar
				? "[&>div]:[scrollbar-width:thin] [&>div::-webkit-scrollbar]:w-2 [&>div::-webkit-scrollbar-track]:bg-hover/40 [&>div::-webkit-scrollbar-thumb]:rounded-full [&>div::-webkit-scrollbar-thumb]:bg-meta/70 hover:[&>div::-webkit-scrollbar-thumb]:bg-meta"
				: "[&>div]:[scrollbar-width:none] [&>div::-webkit-scrollbar]:hidden",
			className
		)}
		initial="instant"
		resize="instant"
		role="log"
		{...props}
	/>
);

export type ConversationContentProps = _StickToBottom.ContentProps;

export const ConversationContent = ({
	className,
	...props
}: ConversationContentProps) => (
	<StickToBottom.Content
		className={cn("flex flex-col gap-4 p-4", className)}
		{...props}
	/>
);

type SavedScroll = { top: number; atBottom: boolean };

const savedScrolls = new Map<string, SavedScroll>();

const AT_BOTTOM_THRESHOLD_PX = 70;
const RESTORE_MAX_FRAMES = 60;

export type ConversationScrollMemoryProps = {
	/** Identity of the conversation whose position is remembered. */
	storageKey: string;
	/** Whether the transcript is rendered, so the saved offset can land. */
	ready: boolean;
};

/** Remembers the scroll offset of each conversation for the session and puts
 *  it back, without animation, when that conversation is shown again. A
 *  conversation left at the bottom keeps following new output. */
export const ConversationScrollMemory = ({
	storageKey,
	ready,
}: ConversationScrollMemoryProps) => {
	const { scrollRef, scrollToBottom, stopScroll } = useStickToBottomContext();
	const restoredKey = useRef<string | null>(null);

	useLayoutEffect(() => {
		const element = scrollRef.current;
		if (!ready || !element || restoredKey.current === storageKey) return;
		restoredKey.current = storageKey;

		const saved = savedScrolls.get(storageKey);
		if (!saved || saved.atBottom) {
			void scrollToBottom("instant");
			return;
		}

		stopScroll();
		element.scrollTop = saved.top;

		// Late layout (markdown, code blocks, images) can clamp the first
		// assignment; keep re-applying until it holds or the user takes over.
		let frame = 0;
		let handle = 0;
		const cancel = () => {
			cancelAnimationFrame(handle);
			element.removeEventListener("wheel", cancel);
			element.removeEventListener("touchstart", cancel);
			element.removeEventListener("pointerdown", cancel);
			window.removeEventListener("keydown", cancel);
		};
		const reapply = () => {
			frame += 1;
			if (Math.abs(element.scrollTop - saved.top) > 1) {
				element.scrollTop = saved.top;
			}
			if (frame < RESTORE_MAX_FRAMES) handle = requestAnimationFrame(reapply);
			else cancel();
		};
		element.addEventListener("wheel", cancel, { passive: true });
		element.addEventListener("touchstart", cancel, { passive: true });
		element.addEventListener("pointerdown", cancel);
		window.addEventListener("keydown", cancel);
		handle = requestAnimationFrame(reapply);
		return cancel;
	}, [ready, storageKey, scrollRef, scrollToBottom, stopScroll]);

	useLayoutEffect(() => {
		const element = scrollRef.current;
		if (!ready || !element) return;
		const save = () => {
			if (restoredKey.current !== storageKey) return;
			const distance =
				element.scrollHeight - element.scrollTop - element.clientHeight;
			savedScrolls.set(storageKey, {
				top: element.scrollTop,
				atBottom: distance <= AT_BOTTOM_THRESHOLD_PX,
			});
		};
		element.addEventListener("scroll", save, { passive: true });
		return () => {
			element.removeEventListener("scroll", save);
		};
	}, [ready, storageKey, scrollRef]);

	return null;
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
	className,
	...props
}: ConversationScrollButtonProps) => {
	const { isAtBottom, scrollToBottom } = useStickToBottomContext();

	const handleScrollToBottom = useCallback(() => {
		void scrollToBottom("instant");
	}, [scrollToBottom]);

	if (isAtBottom) return null;

	return (
		<Button
			className={cn(
				"absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full",
				className
			)}
			onClick={handleScrollToBottom}
			size="icon"
			type="button"
			variant="outline"
			{...props}
		>
			<ArrowDownIcon className="size-4" />
		</Button>
	);
};
