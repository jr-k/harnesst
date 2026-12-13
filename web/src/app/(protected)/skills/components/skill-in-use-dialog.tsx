"use client";

import { useTranslations } from "next-intl";
import ResourceInUseDialog from "@/components/resource-in-use-dialog";
import type { BoundAgent } from "@/types/agents";

interface SkillInUseDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	skillName: string | null;
	agents: BoundAgent[];
	onConfirm: () => Promise<void>;
}

export default function SkillInUseDialog({
	open,
	onOpenChange,
	skillName,
	agents,
	onConfirm,
}: SkillInUseDialogProps) {
	const t = useTranslations("skills.inUse");
	return (
		<ResourceInUseDialog
			open={open}
			onOpenChange={onOpenChange}
			resourceLabel={t("resource")}
			resourceName={skillName}
			agents={agents}
			consequence={t("consequence")}
			onConfirm={onConfirm}
		/>
	);
}
