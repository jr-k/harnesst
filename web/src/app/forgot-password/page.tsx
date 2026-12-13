"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
} from "@/components/auth/form";
import { getApiErrorMessage } from "@/lib/api/errors";
import { requestPasswordReset } from "@/lib/api/resources/auth";


export default function ForgotPasswordPage() {
	const t = useTranslations("auth.forgotPassword");
	const tf = useTranslations("auth.fields");
	const [email, setEmail] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [isSent, setIsSent] = useState(false);

	const handleSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		setError(null);
		setIsLoading(true);
		try {
			await requestPasswordReset(email);
			setIsSent(true);
		} catch (err: unknown) {
			setError(
				getApiErrorMessage(err, t("sendError")),
			);
		} finally {
			setIsLoading(false);
		}
	};

	return (
		<AuthShell
			title={t("title")}
			description={t("description")}
			footer={
				<Link
					href="/auth"
					className="whitespace-nowrap font-semibold text-brand hover:text-foreground"
				>
					{t("backToSignIn")}
				</Link>
			}
		>
			<AuthErrorAlert error={error} />

			{isSent ? (
				<div
					role="status"
					className="rounded-md border border-border bg-hover p-4 text-sm leading-6 text-ink"
				>
					{t.rich("sent", {
						email,
						strong: (chunks) => <strong>{chunks}</strong>,
					})}
				</div>
			) : (
				<form
					className="flex flex-col gap-4"
					onSubmit={(event) => {
						void handleSubmit(event);
					}}
				>
					<AuthField
						id="email"
						label={tf("email")}
						type="email"
						autoComplete="email"
						placeholder={tf("emailPlaceholder")}
						value={email}
						onChange={(event) => {
							setEmail(event.target.value);
						}}
						required
					/>
					<AuthSubmitButton disabled={isLoading}>
						{isLoading ? t("sending") : t("send")}
					</AuthSubmitButton>
				</form>
			)}
		</AuthShell>
	);
}
