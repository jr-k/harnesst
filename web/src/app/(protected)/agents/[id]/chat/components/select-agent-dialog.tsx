import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { SearchBar } from "@/components/ui/search-bar";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { handleKeyboardListNavigation } from "@/lib/keyboard-list-navigation";
import type { Agent } from "@/types/agents";
import { useAgentsStore } from "@/stores/agents-store";

interface SelectAgentDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onAgentSelect?: (agent: Agent) => void;
}

export function SelectAgentDialog({
	open,
	onOpenChange,
	onAgentSelect,
}: SelectAgentDialogProps) {
	const t = useTranslations("chat.selectAgent");
	const router = useRouter();
	const [searchQuery, setSearchQuery] = useState("");
	const agents = useAgentsStore((state) => state.agents);

	const handleSelectAgent = (agent: Agent) => {
		onAgentSelect?.(agent);
		onOpenChange(false);
		router.push(`/agents/${agent.id}/chat`);
	};

	const filteredAgents = agents
		.filter((agent) => agent.currentUserPermission !== null)
		.filter((agent) =>
			agent.name.toLowerCase().includes(searchQuery.toLowerCase()),
		);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="gap-0 p-0"
				onKeyDown={handleKeyboardListNavigation}
			>
				{/* Header */}
				<div className="px-6 pt-6">
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription className="mt-1.5">
						{t("description")}
					</DialogDescription>
				</div>

				{/* Search */}
				<div className="px-6 pt-4 pb-1">
					<SearchBar
						placeholder={t("searchPlaceholder")}
						value={searchQuery}
						onChange={setSearchQuery}
					/>
				</div>

				{/* Agent list */}
				<div
					role="listbox"
					className="px-3 pt-2 pb-4 max-h-[340px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
				>
					{filteredAgents.map((agent) => (
						<button
							key={agent.id}
							type="button"
							role="option"
							aria-selected={false}
							data-keyboard-option="true"
							className="flex w-full items-center gap-3.5 px-3 py-2.5 rounded-[8px] hover:bg-hover focus-visible:bg-hover dark:hover:bg-white/5 dark:focus-visible:bg-white/5 cursor-pointer text-left outline-none transition-colors group focus-visible:ring-2 focus-visible:ring-brand/35"
							onClick={() => { handleSelectAgent(agent); }}
						>
							<AgentAvatar
								agentId={agent.id}
								name={agent.name}
								imageRevision={agent.imageRevision}
								color={agent.color}
								emoji={agent.emoji}
								size="md"
								className="transition-transform duration-300 group-hover:scale-105"
							/>
							<span className="text-[13.5px] font-semibold text-ink dark:text-panel-button truncate">
								{agent.name}
							</span>
						</button>
					))}
					{filteredAgents.length === 0 && (
						<p className="text-center text-[13px] text-meta dark:text-panel-dim font-medium py-8">
							{t("empty")}
						</p>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
