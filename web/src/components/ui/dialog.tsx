"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { XIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import {
	ActionButton,
	type ActionButtonProps,
} from "@/components/ui/action-button";

function Dialog({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
	return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
	...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogOverlay({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
	return (
		<DialogPrimitive.Overlay
			data-slot="dialog-overlay"
			className={cn(
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/40 dark:bg-black/60",
				className
			)}
			{...props}
		/>
	);
}

function DialogContent({
	className,
	children,
	showCloseButton = true,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
	showCloseButton?: boolean;
}) {
	const tc = useTranslations("common");
	return (
		<DialogPortal data-slot="dialog-portal">
			<DialogOverlay />
			<DialogPrimitive.Content
				data-slot="dialog-content"
				className={cn(
					"bg-popover data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-5 overflow-x-hidden! overflow-y-auto! overscroll-contain rounded-xl border border-border p-6 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.25)] duration-200 sm:max-w-[480px] [&>*]:min-w-0",
					className
				)}
				{...props}
			>
				{children}
				{showCloseButton && (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						className="absolute top-4 right-4 flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-meta transition-colors hover:bg-hover hover:text-ink focus:outline-hidden dark:hover:bg-white/10 dark:hover:text-panel-button [&_svg]:pointer-events-none [&_svg]:shrink-0"
					>
						<XIcon className="size-4" />
						<span className="sr-only">{tc("close")}</span>
					</DialogPrimitive.Close>
				)}
			</DialogPrimitive.Content>
		</DialogPortal>
	);
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-header"
			// `min-w-0`: a grid item's automatic minimum width is its content's
			// min-content, so one unbreakable line in a description widened the
			// whole dialog instead of truncating.
			className={cn("flex min-w-0 flex-col gap-1.5 text-left", className)}
			{...props}
		/>
	);
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn("flex flex-row justify-end gap-2", className)}
			{...props}
		/>
	);
}

function DialogTitle({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={cn(
				"text-[15px] leading-snug font-semibold text-ink dark:text-panel-button",
				className
			)}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={cn(
				"text-[13px] leading-[1.5] text-label dark:text-panel-dim",
				className
			)}
			{...props}
		/>
	);
}

const dialogButtonVariants = cva(
	"inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50",
	{
		variants: {
			variant: {
				primary:
					"bg-foreground text-background hover:bg-foreground/90",
				outline:
					"border border-input bg-card text-ink shadow-raised hover:bg-hover dark:bg-white/[0.03] dark:text-panel-button dark:hover:bg-white/[0.06]",
				destructive:
					"bg-[#B04A3A] text-white hover:bg-[#B04A3A]/90",
			},
		},
		defaultVariants: {
			variant: "primary",
		},
	},
);

/** Footer action for dialogs: outline Cancel + brand primary; destructive
 * confirms are a #B04A3A fill (spec: never a bare red text button). */
function DialogButton({
	className,
	variant,
	type = "button",
	...props
}: ActionButtonProps & VariantProps<typeof dialogButtonVariants>) {
	return (
		<ActionButton
			data-slot="dialog-button"
			type={type}
			className={cn(dialogButtonVariants({ variant }), className)}
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
};
