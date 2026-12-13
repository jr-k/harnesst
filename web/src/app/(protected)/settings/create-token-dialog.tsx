"use client";

import { useState } from "react";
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
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { PersonalAccessToken } from "@/types/auth";

export type { PersonalAccessToken };

interface CreateTokenDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Fires once on success with the one-time plaintext — the page shows the
	 * reveal banner (design 18a); the dialog closes immediately. */
	onTokenCreated?: (token: PersonalAccessToken, plaintext: string) => void;
}

export default function CreateTokenDialog({
	open,
	onOpenChange,
	onTokenCreated,
}: CreateTokenDialogProps) {
	const t = useTranslations("settings.createToken");
	const tc = useTranslations("common");
	const [name, setName] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			const { token, ...created } = await authApi.createToken(name);
			onTokenCreated?.(created, token);
			handleClose(false);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("error")));
		} finally {
			setIsLoading(false);
		}
	};

	const handleClose = (isOpen: boolean) => {
		if (!isOpen) {
			setName("");
			setError(null);
		}
		onOpenChange(isOpen);
	};

	return (
		<Dialog open={open} onOpenChange={handleClose}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>

				<form
					onSubmit={(e) => {
						void handleSubmit(e);
					}}
					className="flex flex-col gap-5"
				>
					{error && (
						<div className="rounded-[10px] bg-[#FBEFED] px-3.5 py-2.5 text-[13px] font-medium text-[#B04A3A] dark:bg-[#B04A3A]/10">
							{error}
						</div>
					)}

					<div className="flex flex-col gap-[7px]">
						<label
							htmlFor="token-name"
							className="text-[13px] font-semibold text-ink dark:text-panel-button"
						>
							{tc("name")}
						</label>
						<input
							id="token-name"
							type="text"
							placeholder={t("namePlaceholder")}
							value={name}
							onChange={(e) => {
								setName(e.target.value);
							}}
							required
							className="w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-foreground/40 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.05)]"
						/>
					</div>

					<DialogFooter>
						<DialogButton
							variant="outline"
							onClick={() => {
								handleClose(false);
							}}
						>
							{tc("cancel")}
						</DialogButton>
						<DialogButton type="submit" disabled={isLoading || !name.trim()}>
							{isLoading ? tc("creating") : t("submit")}
						</DialogButton>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
