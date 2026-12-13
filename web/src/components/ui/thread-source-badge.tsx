import Image from "next/image";
import { AlarmClock, Globe, Plug } from "lucide-react";
import { useTranslations } from "next-intl";
import { TelegramLogo } from "@/components/telegram-logo";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import type { ThreadSource } from "@/types/threads";

const SLACK_ICON_SRC =
	"https://cdn.harnesst.run/assets/icons/slack.png";

type T = ReturnType<typeof useTranslations<"ui.threadSource">>;

function getLabel(source: ThreadSource, t: T): string {
	switch (source) {
		case "web":
			return t("web");
		case "slack":
			return "Slack";
		case "telegram":
			return "Telegram";
		case "whatsapp":
			return "WhatsApp";
		case "api":
			return t("api");
		case "trigger":
			return t("trigger");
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
	const t = useTranslations("ui.threadSource");
	const label = getLabel(source, t);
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
			title={t("initiatedFrom", { source: label })}
		>
			{icon}
			{withLabel && <span>{label}</span>}
		</span>
	);
}
