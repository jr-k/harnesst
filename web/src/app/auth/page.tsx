"use client";

import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound } from "lucide-react";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import type { AuthProviders } from "@/types/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
} from "@/components/auth/form";


function GoogleIcon() {
	return (
		<svg className="h-4 w-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
				fill="#4285F4"
			/>
			<path
				d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
				fill="#34A853"
			/>
			<path
				d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
				fill="#FBBC05"
			/>
			<path
				d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
				fill="#EA4335"
			/>
		</svg>
	);
}

function RememberMeField({
	checked,
	onCheckedChange,
}: {
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	const t = useTranslations("auth.signIn");
	return (
		<label className="flex cursor-pointer items-start gap-2.5">
			<input
				type="checkbox"
				checked={checked}
				onChange={(event) => {
					onCheckedChange(event.target.checked);
				}}
				className="mt-0.5 size-4 shrink-0 cursor-pointer accent-brand"
			/>
			<span className="text-[12.5px] leading-5 text-meta">
				{t("rememberMe")}
			</span>
		</label>
	);
}

function oauthReturnTo(value: string | null): string | null {
	if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
	try {
		const target = new URL(value, "http://harnesst.local");
		if (
			target.origin !== "http://harnesst.local" ||
			target.pathname !== "/mcp/authorize"
		) {
			return null;
		}
		return `${target.pathname}${target.search}`;
	} catch {
		return null;
	}
}

function safeNext(value: string | null): string | null {
	return value && /^\/(?![/\\])[^\t\n\r]*$/.test(value) ? value : null;
}

function AuthPageContent() {
	const t = useTranslations("auth.signIn");
	const tf = useTranslations("auth.fields");
	const router = useRouter();
	const searchParams = useSearchParams();
	const returnTo = oauthReturnTo(searchParams.get("returnTo"));
	const next = safeNext(searchParams.get("next"));
	const destination = returnTo ?? next ?? "/";
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(() =>
		searchParams.get("error") === "no_invite"
			? searchParams.get("provider") === "oidc"
				? t("noInviteSso")
				: t("noInvite")
			: null,
	);
	const [providers, setProviders] = useState<AuthProviders | null>(null);

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [rememberMe, setRememberMe] = useState(false);
	const [twoFactorRequired, setTwoFactorRequired] = useState(
		() => searchParams.get("two_factor") === "required",
	);
	const [twoFactorCode, setTwoFactorCode] = useState("");

	useEffect(() => {
		const fetchProviders = async () => {
			try {
				const data = await authApi.getAuthProviders();
				setProviders(data);
				if (data.setupRequired) {
					router.replace("/setup");
				}
			} catch {
				setProviders({
					password: true,
					passwordReset: false,
					google: false,
					oidc: false,
					oidcName: null,
					setupRequired: false,
				});
			}
		};
		fetchProviders();
	}, [router]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			const result = await authApi.signIn(email, password, rememberMe);
			if (result.twoFactorRequired) {
				setTwoFactorRequired(true);
				return;
			}
			router.push(destination);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("genericError")));
		} finally {
			setIsLoading(false);
		}
	};

	const returnToPasswordStep = () => {
		setTwoFactorRequired(false);
		setTwoFactorCode("");
		setError(null);
		router.replace(
			returnTo
				? `/auth?returnTo=${encodeURIComponent(returnTo)}`
				: next
					? `/auth?next=${encodeURIComponent(next)}`
					: "/auth",
		);
	};

	const handleTwoFactorSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!twoFactorRequired) return;
		setError(null);
		setIsLoading(true);
		try {
			await authApi.verifyTwoFactorSignIn(twoFactorCode);
			router.push(destination);
		} catch (err: unknown) {
			// A 429 means this verification step is spent: further codes would
			// be refused even when valid, so the password step has to run again.
			if (toApiError(err).status === 429) returnToPasswordStep();
			setError(getApiErrorMessage(err, t("invalidCode")));
		} finally {
			setIsLoading(false);
		}
	};

	const signInWith = (provider: "google" | "oidc") => {
		const target = new URL(`/api/backend/auth/${provider}`, window.location.origin);
		if (returnTo) target.searchParams.set("return_to", returnTo);
		else if (next) target.searchParams.set("next", next);
		if (rememberMe) target.searchParams.set("remember_me", "true");
		window.location.href = `${target.pathname}${target.search}`;
	};

	if (providers?.setupRequired) {
		return null;
	}

	const hasSso = Boolean(providers?.google || providers?.oidc);
	const ssoButtonClass =
		"flex cursor-pointer items-center justify-center gap-2.5 whitespace-nowrap rounded-md border border-input bg-canvas p-3 text-[14.5px] font-semibold text-ink transition-colors hover:border-border-hover dark:bg-card dark:text-lin";

	return (
		<AuthShell
			title={
				twoFactorRequired
					? t("verifyTitle")
					: t("title")
			}
			description={
				twoFactorRequired
					? t("verifyDescription")
					: t("description")
			}
			footer={
				t.rich("footer", {
					strong: (chunks) => (
						<span className="font-semibold text-foreground">{chunks}</span>
					),
				})
			}
		>
			<AuthErrorAlert error={error} />

			{twoFactorRequired ? (
				<form
					className="flex flex-col gap-4"
					onSubmit={(event) => {
						void handleTwoFactorSubmit(event);
					}}
				>
					<AuthField
						id="two-factor-code"
						label={t("codeLabel")}
						type="text"
						placeholder="000000"
						value={twoFactorCode}
						onChange={(event) => {
							setTwoFactorCode(event.target.value);
						}}
						required
					/>
					<AuthSubmitButton disabled={isLoading}>
						{isLoading ? t("verifying") : t("verify")}
					</AuthSubmitButton>
					<button
						type="button"
						onClick={returnToPasswordStep}
						className="cursor-pointer text-[12.5px] font-semibold text-meta hover:text-foreground"
					>
						{t("backToSignIn")}
					</button>
				</form>
			) : providers?.password && (
				<form
					className="flex flex-col gap-4"
					onSubmit={(e) => {
						void handleSubmit(e);
					}}
				>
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
					/>

					{providers.passwordReset && (
						<div className="-mt-2 flex justify-end">
							<Link
								href="/forgot-password"
								className="whitespace-nowrap text-[12.5px] font-semibold text-brand hover:text-foreground"
							>
								{t("forgotPassword")}
							</Link>
						</div>
					)}

					<RememberMeField
						checked={rememberMe}
						onCheckedChange={setRememberMe}
					/>

					<AuthSubmitButton disabled={isLoading}>
						{isLoading ? t("signingIn") : t("signIn")}
					</AuthSubmitButton>
				</form>
			)}

			{!twoFactorRequired && providers?.password && hasSso && (
				<div className="my-1 flex items-center gap-3">
					<span className="h-px flex-1 bg-rail" />
					<span className="text-[10.5px] text-meta">{t("or")}</span>
					<span className="h-px flex-1 bg-rail" />
				</div>
			)}

			{!twoFactorRequired && !providers?.password && hasSso && (
				<RememberMeField
					checked={rememberMe}
					onCheckedChange={setRememberMe}
				/>
			)}

			{!twoFactorRequired && providers?.oidc && (
				<button
					type="button"
					onClick={() => {
						signInWith("oidc");
					}}
					className={ssoButtonClass}
				>
					<KeyRound className="size-4 text-meta" aria-hidden="true" />
					{t("continueWith", { provider: providers.oidcName ?? "SSO" })}
				</button>
			)}

			{!twoFactorRequired && providers?.google && (
				<button
					type="button"
					onClick={() => {
						signInWith("google");
					}}
					className={ssoButtonClass}
				>
					<GoogleIcon />
					{t("continueWithGoogle")}
				</button>
			)}
		</AuthShell>
	);
}

export default function AuthPage() {
	return (
		<Suspense>
			<AuthPageContent />
		</Suspense>
	);
}
