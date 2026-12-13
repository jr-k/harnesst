"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

export interface BulkConfirmItem {
	id: string;
	name: string;
	blockedReason?: string;
	note?: string;
}

export interface BulkFailure {
	id: string;
	name: string;
	message: string;
}

interface BulkConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: React.ReactNode;
	items: BulkConfirmItem[];
	confirmLabel: string;
	busyLabel?: string;
	acknowledgement?: React.ReactNode;
	onConfirm: (actionableItems: BulkConfirmItem[]) => Promise<BulkFailure[]>;
}

export function BulkConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	items,
	confirmLabel,
	busyLabel,
	acknowledgement,
	onConfirm,
}: BulkConfirmDialogProps) {
	const t = useTranslations("ui.bulkConfirm");
	const tu = useTranslations("ui");
	const tc = useTranslations("common");
	const [isBusy, setIsBusy] = useState(false);
	const [failures, setFailures] = useState<BulkFailure[]>([]);
	const [acknowledged, setAcknowledged] = useState(false);
	const actionable = useMemo(
		() => items.filter((item) => !item.blockedReason),
		[items],
	);
	const blocked = items.filter((item) => item.blockedReason);

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) {
			setIsBusy(false);
			setFailures([]);
			setAcknowledged(false);
		}
		onOpenChange(nextOpen);
	};

	const handleConfirm = async () => {
		if (acknowledgement && !acknowledged) return;
		setIsBusy(true);
		setFailures([]);
		try {
			const nextFailures = await onConfirm(actionable);
			if (nextFailures.length === 0) {
				handleOpenChange(false);
			} else {
				setFailures(nextFailures);
			}
		} catch {
			setFailures(
				actionable.map((item) => ({
					id: item.id,
					name: item.name,
					message: t("actionFailed"),
				})),
			);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={isBusy ? undefined : handleOpenChange}>
			<DialogContent className="overflow-hidden p-0 sm:max-w-[520px]">
				<div className="border-b border-border bg-gradient-to-b from-hover to-card px-6 pb-5 pt-6 dark:border-white/10 dark:from-white/[0.04] dark:to-card">
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
				</div>

				<div className="space-y-3 px-6 py-4">
					<div className="max-h-48 overflow-y-auto rounded-[9px] border border-border dark:border-white/10">
						{items.map((item) => (
							<div
								key={item.id}
								className="flex items-start gap-2.5 border-b border-hairline px-3 py-2.5 last:border-b-0 dark:border-white/5"
							>
								{item.blockedReason ? (
									<AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
								) : (
									<Check className="mt-0.5 size-3.5 shrink-0 text-success" />
								)}
								<div className="min-w-0 flex-1">
									<p className="truncate text-[12.5px] font-semibold text-foreground">
										{item.name}
									</p>
									{(item.blockedReason || item.note) && (
										<p className="mt-0.5 text-[11px] leading-[1.4] text-meta dark:text-panel-dim">
											{item.blockedReason ?? item.note}
										</p>
									)}
								</div>
							</div>
						))}
					</div>

					{blocked.length > 0 && (
						<div className="rounded-[9px] bg-warning-bg px-3.5 py-2.5 text-[12px] leading-[1.45] text-warning">
							{t("protected", { count: blocked.length })}
						</div>
					)}
					{acknowledgement && failures.length === 0 && (
						<div className="flex items-start gap-3 rounded-[9px] border border-[#B04A3A]/20 bg-[#FBEFED]/70 px-3.5 py-3 dark:border-[#B04A3A]/25 dark:bg-[#B04A3A]/10">
							<Checkbox
								checked={acknowledged}
								aria-label={t("acknowledge")}
								onCheckedChange={setAcknowledged}
								className="mt-0.5 border-[#B04A3A]/45"
							/>
							<button
								type="button"
								onClick={() => {
									setAcknowledged((current) => !current);
								}}
								className="cursor-pointer text-left text-[12px] leading-[1.5] text-[#86392F] dark:text-[#E7A69D]"
							>
								{acknowledgement}
							</button>
						</div>
					)}
					{failures.length > 0 && (
						<div className="rounded-[9px] bg-[#FBEFED] px-3.5 py-2.5 text-[12px] leading-[1.45] text-[#B04A3A] dark:bg-[#B04A3A]/10">
							<p className="font-semibold">
								{t("failures", { count: failures.length })}
							</p>
							<ul className="mt-1 space-y-1">
								{failures.map((failure) => (
									<li key={failure.id}>
										<span className="font-semibold">{failure.name}:</span>{" "}
										{failure.message}
									</li>
								))}
							</ul>
						</div>
					)}
				</div>

				<DialogFooter className="border-t border-border px-6 py-4 dark:border-white/10">
					<DialogButton
						variant="outline"
						disabled={isBusy}
						onClick={() => {
							handleOpenChange(false);
						}}
					>
						{failures.length > 0 ? tc("close") : tc("cancel")}
					</DialogButton>
					{failures.length === 0 && actionable.length > 0 && (
						<DialogButton
							variant="destructive"
							disabled={isBusy || (!!acknowledgement && !acknowledged)}
							onClick={() => {
								void handleConfirm();
							}}
						>
							{isBusy
								? (busyLabel ?? tu("working"))
								: t("confirmWithCount", {
										label: confirmLabel,
										count: actionable.length,
									})}
						</DialogButton>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
