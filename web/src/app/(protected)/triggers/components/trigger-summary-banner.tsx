import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { Trigger } from "@/types/triggers";
import {
	describeScheduleAt,
	parseCronExpression,
} from "@/lib/triggers/schedule";

interface TriggerSummaryBannerProps {
	trigger: Trigger;
	/** Undefined while the agent is unknown: the recap then says "the agent". */
	agentName?: string;
}

/** Plain-language recap of the trigger — a deterministic template, no LLM. */
export default function TriggerSummaryBanner({
	trigger,
	agentName,
}: TriggerSummaryBannerProps) {
	const t = useTranslations("triggers.summary");
	const agent = agentName ?? t("theAgent");
	const summary =
		trigger.triggerType === "schedule"
			? (() => {
					const schedule = parseCronExpression(trigger.cronExpression);
					return schedule.kind === "raw"
						? t("cron", { cron: schedule.cronExpression, agent })
						: t("schedule", { schedule: describeScheduleAt(schedule), agent });
				})()
			: t("webhook", { agent });

	return (
		<div className="flex flex-col rounded-xl bg-hover px-6 py-5 dark:bg-white/5">
			<div className="mb-3 flex items-center gap-2">
				<Sparkles className="size-3 text-brand dark:text-panel-terminal" />
				<span className="text-[10.5px] font-semibold text-foreground dark:text-foreground">
					{t("title")}
				</span>
			</div>
			<p className="text-[18px] font-semibold leading-[1.5] tracking-[-0.015em] text-foreground">
				{summary}
			</p>
		</div>
	);
}
