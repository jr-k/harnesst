"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Agent } from "@/types/agents";
import { useAgentsStore } from "@/stores/agents-store";
import AgentDialogShell from "@/app/(protected)/agents/components/agent-dialog-shell";
import { DialogButton } from "@/components/ui/dialog";

interface ArchivedAgentDialogProps {
	agent: Agent;
	onClose: () => void;
	// Called after the agent leaves the archived list (restored or deleted).
	onRemoved: (agentId: string) => void;
}

export default function ArchivedAgentDialog({
	agent,
	onClose,
	onRemoved,
}: ArchivedAgentDialogProps) {
	const t = useTranslations("agents.archivedDialog");
	const tc = useTranslations("common");
	const [confirmingDelete, setConfirmingDelete] = useState(false);
	const [busy, setBusy] = useState(false);
	const restoreAgent = useAgentsStore((state) => state.restoreAgent);
	const permanentlyDeleteAgent = useAgentsStore(
		(state) => state.permanentlyDeleteAgent,
	);

	const handleRestore = async () => {
		setBusy(true);
		try {
			await restoreAgent(agent.id);
			onRemoved(agent.id);
			onClose();
		} catch (error) {
			console.error("Error restoring agent:", error);
			toast.error(t("restoreError"));
			setBusy(false);
		}
	};

	const handleDelete = async () => {
		setBusy(true);
		try {
			await permanentlyDeleteAgent(agent.id);
			onRemoved(agent.id);
			onClose();
		} catch (error) {
			console.error("Error deleting agent:", error);
			toast.error(t("deleteError"));
			setBusy(false);
		}
	};

	return (
		<AgentDialogShell
			agent={agent}
			subtitle={t("subtitle")}
			onClose={onClose}
			closeDisabled={busy}
		>
			{confirmingDelete ? (
				<>
					<div className="mb-5 flex items-start gap-2.5 rounded-[10px] bg-[#FBEFED] px-4 py-3 text-[13px] leading-[1.55] text-[#B04A3A] dark:bg-[#B04A3A]/10">
						<TriangleAlert className="mt-0.5 size-4 shrink-0" />
						<span>{t("deleteWarning")}</span>
					</div>
					<div className="flex justify-end gap-2">
						<DialogButton
							variant="outline"
							disabled={busy}
							onClick={() => {
								setConfirmingDelete(false);
							}}
						>
							{tc("cancel")}
						</DialogButton>
						<DialogButton
							variant="destructive"
							disabled={busy}
							onClick={() => {
								void handleDelete();
							}}
						>
							{busy ? tc("deleting") : t("deletePermanently")}
						</DialogButton>
					</div>
				</>
			) : (
				<>
					<p className="mb-5 text-[13.5px] leading-[1.6] text-body dark:text-panel-body">
						{t("intro")}
					</p>
					<div className="flex justify-end gap-2">
						<button
							disabled={busy}
							className="cursor-pointer whitespace-nowrap rounded-[7px] border border-input px-[18px] py-2 text-[13px] font-semibold text-[#B04A3A] transition-colors hover:bg-[#FBEFED] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-[#B04A3A]/10"
							onClick={() => {
								setConfirmingDelete(true);
							}}
						>
							{t("deletePermanently")}
						</button>
						<DialogButton
							disabled={busy}
							onClick={() => {
								void handleRestore();
							}}
						>
							{busy ? t("restoring") : t("restore")}
						</DialogButton>
					</div>
				</>
			)}
		</AgentDialogShell>
	);
}
