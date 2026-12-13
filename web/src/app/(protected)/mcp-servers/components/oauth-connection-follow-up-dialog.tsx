"use client";

import { RefreshCw } from "lucide-react";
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

interface OAuthConnectionFollowUpDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onVerify: () => void;
	isVerifying: boolean;
	message?: string | null;
}

export function OAuthConnectionFollowUpDialog({
	open,
	onOpenChange,
	onVerify,
	isVerifying,
	message,
}: OAuthConnectionFollowUpDialogProps) {
	const t = useTranslations("mcpServers.oauthFollowUp");
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>
				{message && (
					<p
						className="rounded-[8px] bg-hover px-3 py-2.5 text-[12px] leading-[1.5] text-subtle dark:bg-white/5 dark:text-panel-body"
						aria-live="polite"
					>
						{message}
					</p>
				)}
				<DialogFooter className="flex-col-reverse sm:flex-row">
					<DialogButton
						variant="outline"
						className="w-full sm:w-auto"
						onClick={() => {
							onOpenChange(false);
						}}
						disabled={isVerifying}
					>
						{t("notYet")}
					</DialogButton>
					<DialogButton
						className="w-full sm:w-auto"
						onClick={onVerify}
						disabled={isVerifying}
					>
						<RefreshCw
							className={`size-3.5 ${isVerifying ? "animate-spin" : ""}`}
						/>
						{isVerifying ? t("verifying") : t("verify")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
