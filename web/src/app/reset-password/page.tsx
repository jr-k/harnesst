"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
} from "@/components/auth/form";
import { getApiErrorMessage } from "@/lib/api/errors";
import { resetPassword } from "@/lib/api/resources/auth";


function ResetPasswordContent() {
	const t = useTranslations("auth.resetPassword");
	const searchParams = useSearchParams();
	const token = searchParams.get("token");
	const [password, setPassword] = useState("");
	const [confirmation, setConfirmation] = useState("");
	const [error, setError] = useState<string | null>(
		token ? null : t("incompleteLink"),
	);
	const [isLoading, setIsLoading] = useState(false);
	const [isComplete, setIsComplete] = useState(false);

	const handleSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!token) return;
		if (password !== confirmation) {
			setError(t("mismatch"));
			return;
		}
		setError(null);
		setIsLoading(true);
		try {
			await resetPassword(token, password);
			setIsComplete(true);
		} catch (err: unknown) {
			setError(
				getApiErrorMessage(err, t("expiredLink")),
			);
		} finally {
			setIsLoading(false);
		}
	};

	return (
		<AuthShell
			title={isComplete ? t("doneTitle") : t("title")}
			description={
				isComplete
					? t("doneDescription")
					: t("description")
			}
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

			{isComplete ? (
				<Link
					href="/auth"
					className="flex whitespace-nowrap rounded-md bg-foreground p-3.5 text-center text-[15px] font-semibold text-background transition-opacity hover:opacity-90"
				>
					<span className="w-full">{t("signInWithNew")}</span>
				</Link>
			) : (
				<form
					className="flex flex-col gap-4"
					onSubmit={(event) => {
						void handleSubmit(event);
					}}
				>
					<AuthField
						id="password"
						label={t("newPassword")}
						type="password"
						autoComplete="new-password"
						placeholder="••••••••••••"
						minLength={8}
						value={password}
						onChange={(event) => {
							setPassword(event.target.value);
						}}
						required
					/>
					<AuthField
						id="password-confirmation"
						label={t("confirmPassword")}
						type="password"
						autoComplete="new-password"
						placeholder="••••••••••••"
						minLength={8}
						value={confirmation}
						onChange={(event) => {
							setConfirmation(event.target.value);
						}}
						required
					/>
					<AuthSubmitButton disabled={isLoading || !token}>
						{isLoading ? t("updating") : t("update")}
					</AuthSubmitButton>
				</form>
			)}
		</AuthShell>
	);
}

export default function ResetPasswordPage() {
	return (
		<Suspense>
			<ResetPasswordContent />
		</Suspense>
	);
}
