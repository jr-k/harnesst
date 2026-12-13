"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
} from "@/components/auth/form";

export default function SetupPage() {
	const t = useTranslations("auth.setup");
	const tf = useTranslations("auth.fields");
	const router = useRouter();
	const [isLoading, setIsLoading] = useState(false);
	const [isChecking, setIsChecking] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [name, setName] = useState("");

	useEffect(() => {
		const checkSetup = async () => {
			try {
				const { setupRequired } = await authApi.getSetupStatus();
				if (!setupRequired) {
					router.replace("/auth");
				} else {
					setIsChecking(false);
				}
			} catch {
				setIsChecking(false);
			}
		};
		checkSetup();
	}, [router]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			await authApi.completeSetup({ email, password, name });
			router.push("/onboarding/models");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("genericError")));
		} finally {
			setIsLoading(false);
		}
	};

	if (isChecking) {
		return null;
	}

	return (
		<AuthShell
			title={t("title")}
			description={t("description")}
			footer={
				t.rich("footer", {
					strong: (chunks) => (
						<span className="font-semibold text-foreground">{chunks}</span>
					),
				})
			}
		>
			<AuthErrorAlert error={error} />

			<form
				className="flex flex-col gap-4"
				onSubmit={(e) => {
					void handleSubmit(e);
				}}
			>
				<AuthField
					id="name"
					label={tf("name")}
					type="text"
					placeholder={tf("namePlaceholder")}
					value={name}
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>

				<AuthField
					id="email"
					label={tf("email")}
					type="email"
					placeholder={tf("emailPlaceholder")}
					value={email}
					onChange={(e) => {
						setEmail(e.target.value);
					}}
					required
				/>

				<AuthField
					id="password"
					label={tf("password")}
					type="password"
					placeholder="••••••••••••"
					value={password}
					onChange={(e) => {
						setPassword(e.target.value);
					}}
					required
				>
					<div className="mt-[7px] h-4">
						<p
							className={`text-xs text-label transition-all duration-300 ease-in-out ${
								password.length > 0 && password.length < 8
									? "opacity-100 translate-y-0"
									: "opacity-0 -translate-y-1 pointer-events-none"
							}`}
						>
							{tf("passwordMinLength")}
						</p>
					</div>
				</AuthField>

				<AuthSubmitButton disabled={isLoading}>
					{isLoading ? t("creating") : t("create")}
				</AuthSubmitButton>
			</form>
		</AuthShell>
	);
}
