"use client";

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

interface ForbiddenErrorDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	message: string;
}

export default function ForbiddenErrorDialog({
	open,
	onOpenChange,
	title,
	message,
}: ForbiddenErrorDialogProps) {
	const tc = useTranslations("common");
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{message}</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogButton
						variant="outline"
						onClick={() => {
							onOpenChange(false);
						}}
					>
						{tc("close")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
