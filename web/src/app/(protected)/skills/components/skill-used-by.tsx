"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { UsedByList, agentUsedByItem } from "@/components/editor/used-by-list";
import { ManageAgentsButton } from "@/components/editor/manage-agents-dialog";
import * as skillsApi from "@/lib/api/resources/skills";
import type { BoundAgent } from "@/types/agents";
import type { Skill } from "@/types/skills";

/**
 * The agents a skill is enabled on, as a right-panel block of the skill
 * page. Each row opens the agent — where the skill is disabled, and where
 * code execution is turned on if its scripts need it.
 */
export default function SkillUsedBy({ skill }: { skill: Skill }) {
	const t = useTranslations("skills.usedBy");
	const [reloaded, setReloaded] = useState<BoundAgent[] | null>(null);
	const agents = reloaded ?? skill.agents;

	const reload = () => {
		skillsApi
			.listSkillAgents(skill.id)
			.then(setReloaded)
			.catch((err: unknown) => {
				console.error("Error fetching the skill's agents:", err);
			});
	};

	return (
		<UsedByList
			className="mt-8"
			items={agents.map(agentUsedByItem)}
			emptyText={t("empty")}
			action={
				<ManageAgentsButton
					kind="skill"
					resource={skill}
					boundAgentIds={agents.map((agent) => agent.id)}
					onChanged={reload}
				/>
			}
		/>
	);
}
