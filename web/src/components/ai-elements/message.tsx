"use client";

import { Button } from "@/components/ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import {
	STREAMDOWN_PLUGINS,
	STREAMDOWN_SHIKI_THEME,
} from "@/lib/streamdown";
import {
	InternalMessageLink,
	isInternalHref,
	useContextFileRemarkPlugins,
} from "@/components/ai-elements/context-file-links";
import {
	MarkdownTable,
	useStreamdownTranslations,
} from "@/components/ai-elements/markdown-table";
import { selectionClipboard } from "@/lib/rich-clipboard";
import { useConfirmExternalLinks } from "@/lib/user-preferences";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { ComponentProps, HTMLAttributes } from "react";
import { memo, useCallback, useContext, useState } from "react";
import {
	Streamdown,
	StreamdownContext,
	type ExtraProps,
} from "streamdown";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
	from: "user" | "assistant";
};

export const Message = ({ className, from, ...props }: MessageProps) => (
	<div
		className={cn(
			"group flex w-full flex-col gap-2",
			from === "user" ? "is-user ml-auto justify-end" : "is-assistant",
			className,
		)}
		{...props}
	/>
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({
	children,
	className,
	...props
}: MessageContentProps) => {
	const handleCopy = (e: React.ClipboardEvent) => {
		const selection = document.getSelection();
		const copied = selection ? selectionClipboard(selection) : null;
		if (copied) {
			e.clipboardData.setData("text/html", copied.html);
			e.clipboardData.setData("text/plain", copied.text);
			e.preventDefault();
		}
	};
	return (
		<div
			onCopy={handleCopy}
			className={cn(
				"flex min-w-0 w-fit flex-col gap-2 overflow-hidden wrap-anywhere text-[14.5px] leading-[1.7]",
				"group-[.is-user]:ml-auto group-[.is-user]:rounded-[12px_12px_3px_12px] group-[.is-user]:bg-hover dark:group-[.is-user]:bg-secondary group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:leading-[1.6] group-[.is-user]:text-foreground group-[.is-user]:max-w-[78%]",
				"group-[.is-assistant]:overflow-visible group-[.is-assistant]:text-foreground group-[.is-assistant]:w-full",
				className,
			)}
			{...props}
		>
			{children}
		</div>
	);
};

export type MessageActionsProps = ComponentProps<"div">;

export const MessageActions = ({
	className,
	children,
	...props
}: MessageActionsProps) => (
	<div className={cn("flex items-center gap-1", className)} {...props}>
		{children}
	</div>
);

export type MessageActionProps = ComponentProps<typeof Button> & {
	tooltip?: string;
	label?: string;
};

export const MessageAction = ({
	tooltip,
	children,
	label,
	variant = "ghost",
	size = "icon-sm",
	...props
}: MessageActionProps) => {
	const button = (
		<Button
			className="cursor-pointer"
			size={size}
			type="button"
			variant={variant}
			{...props}
		>
			{children}
			<span className="sr-only">{label || tooltip}</span>
		</Button>
	);

	if (tooltip) {
		return (
			<TooltipProvider>
				<Tooltip>
					<TooltipTrigger asChild>{button}</TooltipTrigger>
					<TooltipContent>
						<p>{tooltip}</p>
					</TooltipContent>
				</Tooltip>
			</TooltipProvider>
		);
	}

	return button;
};

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

type MessageLinkProps = ComponentProps<"a"> & ExtraProps;

function MessageLink(props: MessageLinkProps) {
	return isInternalHref(props.href) ? (
		<InternalMessageLink {...props} href={props.href} />
	) : (
		<ExternalMessageLink {...props} />
	);
}

function ExternalMessageLink({
	children,
	className,
	href,
	onClick,
	...props
}: MessageLinkProps) {
	const t = useTranslations("aiElements.message.externalLink");
	const { linkSafety } = useContext(StreamdownContext);
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const isIncomplete = href === "streamdown:incomplete-link";
	const linkProps = { ...props };
	delete linkProps.node;

	const openLink = useCallback(() => {
		if (href && !isIncomplete) {
			window.open(href, "_blank", "noopener,noreferrer");
		}
	}, [href, isIncomplete]);

	const requestConfirmation = useCallback(async () => {
		if (href && linkSafety?.onLinkCheck) {
			const isSafe = await linkSafety.onLinkCheck(href);
			if (isSafe) {
				openLink();
				return;
			}
		}
		setConfirmationOpen(true);
	}, [href, linkSafety, openLink]);

	const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
		onClick?.(event);
		if (event.defaultPrevented) return;
		if (isIncomplete) {
			event.preventDefault();
			return;
		}
		if (
			!linkSafety?.enabled ||
			event.ctrlKey ||
			event.metaKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}
		event.preventDefault();
		void requestConfirmation();
	};

	const modalProps = {
		isOpen: confirmationOpen,
		onClose: () => {
			setConfirmationOpen(false);
		},
		onConfirm: openLink,
		url: href ?? "",
	};

	return (
		<>
			<a
				className={cn(
					"wrap-anywhere font-medium text-brand underline",
					className,
				)}
				{...linkProps}
				data-incomplete={isIncomplete}
				data-streamdown="link"
				href={isIncomplete ? undefined : href}
				rel="noopener noreferrer"
				target="_blank"
				onClick={handleClick}
			>
				{children}
			</a>
			{linkSafety?.enabled &&
				(linkSafety.renderModal ? (
					linkSafety.renderModal(modalProps)
				) : (
					<ConfirmDialog
						open={confirmationOpen}
						onOpenChange={setConfirmationOpen}
						title={t("title")}
						description={
							<>
								{t("description")}
								<span className="mt-2 block break-all font-medium text-foreground">
									{href}
								</span>
							</>
						}
						confirmLabel={t("confirm")}
						onConfirm={openLink}
					/>
				))}
		</>
	);
}

export const MessageResponse = memo(
	({
		className,
		components,
		linkSafety,
		...props
	}: MessageResponseProps) => {
		const confirmExternalLinks = useConfirmExternalLinks();
		const { remarkPlugins, key } = useContextFileRemarkPlugins();
		const translations = useStreamdownTranslations();

		return (
			<Streamdown
				key={key}
				translations={translations}
				className={cn(
					"size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
					className,
				)}
				components={{ table: MarkdownTable, ...components, a: MessageLink }}
				plugins={STREAMDOWN_PLUGINS}
				remarkPlugins={remarkPlugins}
				shikiTheme={STREAMDOWN_SHIKI_THEME}
				linkSafety={{
					...linkSafety,
					enabled: confirmExternalLinks,
				}}
				{...props}
			/>
		);
	},
	(prevProps, nextProps) => prevProps.children === nextProps.children,
);

MessageResponse.displayName = "MessageResponse";
