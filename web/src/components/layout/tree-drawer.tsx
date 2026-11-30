"use client";

import type { ReactNode } from "react";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { useEdgeSwipe } from "@/hooks/use-edge-swipe";
import { useMediaQuery } from "@/hooks/use-media-query";

const BREAKPOINT_PX = { md: 768, lg: 1024 } as const;

/**
 * Right-hand drawer holding a tree that sits inline on wider screens. Below
 * `below` it opens from its trigger or by swiping in from the right edge.
 */
export function TreeDrawer({
	open,
	onOpenChange,
	below,
	active = true,
	title,
	description,
	actions,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	below: keyof typeof BREAKPOINT_PX;
	/** False while the host is mounted but hidden, so its edge swipe stays off. */
	active?: boolean;
	title: string;
	description: string;
	actions?: ReactNode;
	children: ReactNode;
}) {
	const narrow = useMediaQuery(`(max-width: ${BREAKPOINT_PX[below] - 1}px)`);
	const enabled = narrow && active;
	const {
		contentRef,
		contentStyle,
		gestureControlled,
		handleSheetOpenChange,
		overlayStyle,
	} = useEdgeSwipe({
		edge: "right",
		enabled,
		open,
		onOpenChange,
	});

	return (
		<Sheet open={open && enabled} onOpenChange={handleSheetOpenChange}>
			<SheetContent
				ref={contentRef}
				side="right"
				data-gesture-controlled={gestureControlled || undefined}
				className="w-72 max-w-72 gap-0 border-sidebar-border bg-sidebar p-0 sm:max-w-72"
				overlayStyle={overlayStyle}
				style={contentStyle}
			>
				<SheetHeader className="border-b border-sidebar-border px-4 py-4 pr-12">
					<SheetTitle className="text-[16px]">{title}</SheetTitle>
					<SheetDescription className="text-[13px] leading-5">
						{description}
					</SheetDescription>
				</SheetHeader>
				{actions && (
					<div className="flex h-10 shrink-0 items-center justify-end gap-0.5 border-b border-sidebar-border px-3">
						{actions}
					</div>
				)}
				<div className="min-h-0 flex-1 overflow-y-auto p-2">{children}</div>
			</SheetContent>
		</Sheet>
	);
}
