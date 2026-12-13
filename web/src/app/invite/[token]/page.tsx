"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Card,
	CardContent,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import * as authApi from "@/lib/api/resources/auth";
import { appearanceLogoUrl } from "@/lib/api/resources/appearance";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useAppearanceStore } from "@/stores/appearance-store";
import type { InviteInfo } from "@/types/auth";


export default function InviteAcceptPage({
	params,
}: {
	params: Promise<{ token: string }>;
}) {
	const t = useTranslations("auth.invite");
	const tf = useTranslations("auth.fields");
	const { token } = use(params);
	const router = useRouter();
	const appearance = useAppearanceStore((state) => state.appearance);
	const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [isChecking, setIsChecking] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [invalidInvite, setInvalidInvite] = useState(false);

	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		const fetchInviteInfo = async () => {
			try {
				setInviteInfo(await authApi.getInviteInfo(token));
			} catch {
				setInvalidInvite(true);
			} finally {
				setIsChecking(false);
			}
		};
		fetchInviteInfo();
	}, [token]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			const result = await authApi.acceptInvite({
				token,
				password,
				firstName,
				lastName,
			});
			router.push(result.twoFactorRequired ? "/auth?two_factor=required" : "/agents");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, t("genericError")));
			setIsLoading(false);
		}
	};

	if (isChecking) {
		return null;
	}

	if (invalidInvite) {
		return (
			<Card className="w-full max-w-md">
				<CardHeader className="text-center flex flex-col items-center">
					<CardTitle className="text-2xl flex flex-col items-center justify-center">
						{/* Browser-direct request keeps custom logos behind the backend proxy. */}
						{/* eslint-disable-next-line @next/next/no-img-element */}
						<img
							src={
								appearance.logoRevision
									? appearanceLogoUrl(appearance.logoRevision)
									: "/logo.svg"
							}
							alt={t("logoAlt", { appName: appearance.appName })}
							width={48}
							height={48}
							className="mb-2 size-12 object-contain"
						/>
						<span className="text-2xl">{t("invalidTitle")}</span>
					</CardTitle>
				</CardHeader>
				<CardContent>
					<p className="text-sm text-muted-foreground text-center">
						{t("invalidDescription")}
					</p>
				</CardContent>
				<CardFooter>
					<Button
						className="w-full cursor-pointer"
						onClick={() => { router.push("/auth"); }}
					>
						{t("goToSignIn")}
					</Button>
				</CardFooter>
			</Card>
		);
	}

	return (
		<Card className="w-full max-w-md">
			<CardHeader className="text-center flex flex-col items-center">
				<CardTitle className="text-2xl flex flex-col items-center justify-center">
					{/* Browser-direct request keeps custom logos behind the backend proxy. */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={
							appearance.logoRevision
								? appearanceLogoUrl(appearance.logoRevision)
								: "/logo.svg"
						}
						alt={t("logoAlt", { appName: appearance.appName })}
						width={48}
						height={48}
						className="mb-2 size-12 object-contain"
					/>
					<span className="text-2xl">{t("join", { appName: appearance.appName })}</span>
				</CardTitle>
				<p className="text-sm text-muted-foreground mt-2">
					{t.rich("invitedTo", {
						workspace: inviteInfo?.workspaceName ?? "",
						role: inviteInfo?.role ?? "",
						strong: (chunks) => (
							<span className="font-medium text-foreground">{chunks}</span>
						),
					})}
				</p>
			</CardHeader>

			{inviteInfo?.passwordEnabled && (
				<form onSubmit={(e) => { void handleSubmit(e); }}>
					<CardContent className="space-y-4">
						{error && (
							<div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
								{error}
							</div>
						)}

						<div className="space-y-2">
							<Label htmlFor="email">{tf("email")}</Label>
							<Input
								id="email"
								type="email"
								value={inviteInfo.email}
								disabled
								className="bg-muted"
							/>
						</div>

						<div className="grid gap-4 sm:grid-cols-2">
							<div className="space-y-2">
								<Label htmlFor="first-name">{t("firstName")}</Label>
								<Input
									id="first-name"
									type="text"
									autoComplete="given-name"
									placeholder={t("firstNamePlaceholder")}
									value={firstName}
									onChange={(e) => { setFirstName(e.target.value); }}
									required
								/>
							</div>
							<div className="space-y-2">
								<Label htmlFor="last-name">{t("lastName")}</Label>
								<Input
									id="last-name"
									type="text"
									autoComplete="family-name"
									placeholder={t("lastNamePlaceholder")}
									value={lastName}
									onChange={(e) => { setLastName(e.target.value); }}
									required
								/>
							</div>
						</div>

						<div className="space-y-2">
							<Label htmlFor="password">{tf("password")}</Label>
							<Input
								id="password"
								type="password"
								placeholder="••••••••"
								value={password}
								onChange={(e) => { setPassword(e.target.value); }}
								required
							/>
							<div className="h-5">
								<p
									className={`text-xs transition-all duration-300 ease-in-out ${
										password.length > 0 && password.length < 8
											? "opacity-100 translate-y-0"
											: "opacity-0 -translate-y-1 pointer-events-none"
									}`}
								>
									{tf("passwordMinLength")}
								</p>
							</div>
						</div>
					</CardContent>
					<CardFooter className="flex flex-col gap-4">
						<Button
							type="submit"
							className="w-full cursor-pointer"
							disabled={isLoading}
							aria-busy={isLoading}
						>
							{isLoading && (
								<Loader2 className="size-4 animate-spin" aria-hidden="true" />
							)}
							{isLoading ? t("creatingAccount") : t("createAccount")}
						</Button>

						{inviteInfo.googleEnabled && (
							<>
								<div className="relative w-full">
									<div className="absolute inset-0 flex items-center">
										<span className="w-full border-t" />
									</div>
									<div className="relative flex justify-center text-xs ">
										<span className="bg-card px-2 text-muted-foreground">
											{t("orContinueWith")}
										</span>
									</div>
								</div>

								<Button
									type="button"
									variant="outline"
									className="w-full cursor-pointer"
									onClick={() => {
										window.location.href = `/api/backend/auth/google?invite_token=${token}`;
									}}
								>
									<svg
										className="mr-2 h-4 w-4"
										viewBox="0 0 24 24"
										xmlns="http://www.w3.org/2000/svg"
									>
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
									{t("signUpWithGoogle")}
								</Button>
							</>
						)}
					</CardFooter>
				</form>
			)}

			{!inviteInfo?.passwordEnabled && inviteInfo?.googleEnabled && (
				<CardFooter>
					<Button
						type="button"
						variant="outline"
						className="w-full cursor-pointer"
						onClick={() => {
							window.location.href = `/api/backend/auth/google?invite_token=${token}`;
						}}
					>
						<svg
							className="mr-2 h-4 w-4"
							viewBox="0 0 24 24"
							xmlns="http://www.w3.org/2000/svg"
						>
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
						{t("signUpWithGoogle")}
					</Button>
				</CardFooter>
			)}
		</Card>
	);
}
