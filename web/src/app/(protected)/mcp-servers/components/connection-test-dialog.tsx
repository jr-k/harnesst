"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ConnectionTestStatus } from "../lib/use-connection-test";

export function ConnectionTestDialog({
	status,
	message,
	onClose,
}: {
	status: ConnectionTestStatus;
	message: string | null;
	onClose: () => void;
}) {
	const t = useTranslations("mcpServers.connectionTest");
	const tc = useTranslations("common");
	const isOpen =
		message !== null && (status === "success" || status === "error");
	const isSuccess = status === "success";

	return (
		<Dialog
			open={isOpen}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent>
				<div
					className={`flex size-10 items-center justify-center rounded-[10px] ${
						isSuccess
							? "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300"
							: "bg-destructive/10 text-destructive"
					}`}
				>
					{isSuccess ? (
						<CircleCheck className="size-5" />
					) : (
						<CircleAlert className="size-5" />
					)}
				</div>
				<DialogHeader>
					<DialogTitle>
						{isSuccess ? t("successTitle") : t("failureTitle")}
					</DialogTitle>
					<DialogDescription>{message}</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogButton onClick={onClose}>{tc("close")}</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
