import Image from "next/image";
import { AlarmClock, Globe, Plug } from "lucide-react";
import { TelegramLogo } from "@/components/telegram-logo";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import type { ThreadSource } from "@/types/threads";

const SLACK_ICON_SRC =
	"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/slack.png";

function getLabel(source: ThreadSource): string {
	switch (source) {
		case "web":
			return "In-app";
		case "slack":
			return "Slack";
		case "telegram":
			return "Telegram";
		case "whatsapp":
			return "WhatsApp";
		case "api":
			return "External";
		case "trigger":
			return "Trigger";
	}
}

interface ThreadSourceBadgeProps {
	source: ThreadSource;
	withLabel?: boolean;
	className?: string;
}

export function ThreadSourceBadge({
	source,
	withLabel = true,
	className = "",
}: ThreadSourceBadgeProps) {
	const label = getLabel(source);
	const icon =
		source === "slack" ? (
			<Image
				src={SLACK_ICON_SRC}
				alt="Slack"
				height={14}
				width={14}
				className="h-3.5 w-3.5 shrink-0"
			/>
		) : source === "telegram" ? (
			<TelegramLogo className="size-3.5" />
		) : source === "whatsapp" ? (
			<WhatsAppLogo className="size-3.5" />
		) : source === "web" ? (
			<Globe className="h-3.5 w-3.5 shrink-0 text-meta dark:text-muted-foreground" />
		) : source === "trigger" ? (
			<AlarmClock className="h-3.5 w-3.5 shrink-0 text-corail" />
		) : (
			<Plug className="h-3.5 w-3.5 shrink-0 text-meta dark:text-muted-foreground" />
		);
	return (
		<span
			className={`inline-flex items-center gap-1.5 text-[12px] font-medium text-label dark:text-muted-foreground ${className}`}
			title={`Thread initiated from ${label}`}
		>
			{icon}
			{withLabel && <span>{label}</span>}
		</span>
	);
}
