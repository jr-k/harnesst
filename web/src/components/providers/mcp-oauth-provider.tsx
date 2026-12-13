"use client";

import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ClipboardPaste,
	ExternalLink,
	Loader2,
	LockKeyhole,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import type {
	OAuthManualCallbackResponse,
	OAuthRedirectMode,
} from "@/types/mcp-servers";

interface OAuthAuthorizationRequest {
	authUrl: string;
	redirectMode?: OAuthRedirectMode;
	signInUrl?: string | null;
	serverId?: string;
	serverName?: string;
	popup?: Window | null;
	onSuccess?: (result: OAuthManualCallbackResponse) => void | Promise<void>;
}

interface ManualAttempt extends Omit<OAuthAuthorizationRequest, "signInUrl"> {
	signInUrl: string;
	popup: Window | null;
}

interface McpOAuthContextValue {
	startAuthorization: (request: OAuthAuthorizationRequest) => boolean;
}

const McpOAuthContext = createContext<McpOAuthContextValue | null>(null);

function safeAuthorizationUrl(value: string): string | null {
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.href
			: null;
	} catch {
		return null;
	}
}

const MANUAL_STEPS = ["signIn", "redirect", "callback"] as const;

export function McpOAuthProvider({ children }: { children: React.ReactNode }) {
	const t = useTranslations("providers.mcpOAuth");
	const tc = useTranslations("common");
	const [manualAttempt, setManualAttempt] = useState<ManualAttempt | null>(null);
	const [manualStep, setManualStep] = useState(0);
	const [callbackUrl, setCallbackUrl] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);
	const manualPopupRef = useRef<Window | null>(null);

	const closeManualAttempt = useCallback(() => {
		if (manualPopupRef.current && !manualPopupRef.current.closed) {
			manualPopupRef.current.close();
		}
		manualPopupRef.current = null;
		setManualAttempt(null);
		setManualStep(0);
		setCallbackUrl("");
		setError(null);
		setSubmitting(false);
	}, []);

	const startAuthorization = useCallback(
		(request: OAuthAuthorizationRequest): boolean => {
			const authUrl = safeAuthorizationUrl(request.authUrl);
			if (!authUrl) {
				request.popup?.close();
				toast.error(t("invalidUrl"));
				return false;
			}

			if (request.redirectMode === "loopback_manual") {
				const signInUrl = request.signInUrl
					? safeAuthorizationUrl(request.signInUrl)
					: null;
				if (!signInUrl) {
					request.popup?.close();
					toast.error(t("missingSignIn"));
					return false;
				}
				request.popup?.close();
				if (manualPopupRef.current && !manualPopupRef.current.closed) {
					manualPopupRef.current.close();
				}
				manualPopupRef.current = null;
				setCallbackUrl("");
				setError(null);
				setSubmitting(false);
				setManualStep(0);
				setManualAttempt({ ...request, authUrl, signInUrl, popup: null });
				return true;
			}

			const popup =
				request.popup ??
				window.open("", "_blank", "width=600,height=700");
			if (!popup) {
				toast.error(t("allowPopups"));
				return false;
			}
			popup.location.href = authUrl;
			return true;
		},
		[t],
	);

	const openServiceSignIn = useCallback(() => {
		if (!manualAttempt) return;
		const popup = window.open(manualAttempt.signInUrl, "_blank");
		if (!popup) {
			setError(t("allowPopups"));
			return;
		}
		if (manualPopupRef.current && !manualPopupRef.current.closed) {
			manualPopupRef.current.close();
		}
		manualPopupRef.current = popup;
		setError(null);
	}, [manualAttempt, t]);

	const openManualAuthorization = useCallback(() => {
		if (!manualAttempt) return;
		const popup = window.open(manualAttempt.authUrl, "_blank");
		if (!popup) {
			setError(t("allowPopups"));
			return;
		}
		if (manualPopupRef.current && !manualPopupRef.current.closed) {
			manualPopupRef.current.close();
		}
		manualPopupRef.current = popup;
		setManualAttempt((current) => (current ? { ...current, popup } : null));
		setError(null);
	}, [manualAttempt, t]);

	const pasteManualCallback = useCallback(async () => {
		try {
			const value = (await navigator.clipboard.readText()).trim();
			if (!value) {
				setError(t("clipboardEmpty"));
				return;
			}
			setCallbackUrl(value);
			setError(null);
		} catch {
			setError(t("clipboardFailed"));
		}
	}, [t]);

	const finishManualConnection = useCallback(async () => {
		if (!manualAttempt || submitting) return;
		const value = callbackUrl.trim();
		if (!value) {
			setError(t("pasteAddress"));
			return;
		}
		setSubmitting(true);
		setError(null);
		let result: OAuthManualCallbackResponse;
		try {
			result = await mcpServersApi.completeManualOAuth(value);
		} catch (caught: unknown) {
			setError(getApiErrorMessage(caught, t("finishFailed")));
			setSubmitting(false);
			return;
		}
		const onSuccess = manualAttempt.onSuccess;
		if (manualAttempt.popup && !manualAttempt.popup.closed) {
			manualAttempt.popup.close();
		}
		manualPopupRef.current = null;
		setManualAttempt(null);
		setCallbackUrl("");
		setSubmitting(false);
		toast.success(t("connected", { name: result.serverName }));
		try {
			await onSuccess?.(result);
		} catch {
			toast.error(t("refreshFailed"));
		}
	}, [callbackUrl, manualAttempt, submitting, t]);

	const value = useMemo(
		() => ({ startAuthorization }),
		[startAuthorization],
	);

	return (
		<McpOAuthContext.Provider value={value}>
			{children}
			<Dialog
				open={manualAttempt !== null}
				onOpenChange={(open) => {
					if (!open && !submitting) closeManualAttempt();
				}}
			>
				<DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[880px]">
					<DialogHeader className="border-b border-border px-7 py-6 pr-14 dark:border-white/10">
						<DialogTitle>
							{manualAttempt?.serverName
								? t("title", { name: manualAttempt.serverName })
								: t("titleFallback")}
						</DialogTitle>
						<DialogDescription>{t("description")}</DialogDescription>
					</DialogHeader>

					<div className="grid min-h-[420px] grid-cols-[160px_minmax(0,1fr)] sm:grid-cols-[220px_minmax(0,1fr)]">
						<nav
							aria-label={t("stepsLabel")}
							className="border-r border-border bg-card/45 py-4 dark:border-white/10 dark:bg-white/[0.025]"
						>
							<p className="mb-2 px-4 text-[10.5px] font-semibold text-meta sm:px-5">
								{t("stepsTitle")}
							</p>
							<ol>
								{MANUAL_STEPS.map((stepKey, index) => (
									<li key={stepKey}>
										<button
											type="button"
											aria-current={manualStep === index ? "step" : undefined}
											onClick={() => {
												setManualStep(index);
												setError(null);
											}}
											className={`group flex w-full cursor-pointer items-center gap-2.5 px-3 py-3 text-left transition-colors sm:px-4 ${
												manualStep === index
													? "bg-hover"
													: "hover:bg-hover"
											}`}
										>
											<span
												className={`flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[10.5px] font-semibold transition-colors ${
													manualStep === index
														? "border-primary bg-primary text-primary-foreground"
														: "border-border bg-card text-meta group-hover:text-foreground dark:border-white/10"
												}`}
											>
												{index + 1}
											</span>
											<span
												className={`min-w-0 text-[12.5px] leading-[1.3] font-semibold ${
													manualStep === index
														? "text-foreground"
														: "text-subtle"
												}`}
											>
												{t(`steps.${stepKey}`)}
											</span>
										</button>
									</li>
								))}
							</ol>
						</nav>

						<section className="flex min-w-0 flex-col">
							<div className="flex-1 p-6">
								{manualStep === 0 && (
									<div className="space-y-3">
										<h3 className="text-[15px] font-semibold text-foreground">
											{manualAttempt?.serverName
												? t("signIn.title", { name: manualAttempt.serverName })
												: t("signIn.titleFallback")}
										</h3>
										<p className="text-[12.5px] leading-[1.6] text-meta dark:text-panel-dim">
											{t("signIn.body")}
										</p>
										{manualAttempt && (
											<DialogButton
												variant="outline"
												onClick={openServiceSignIn}
												disabled={submitting}
											>
												<ExternalLink className="size-3.5" />
												{manualAttempt.serverName
													? t("signIn.open", { name: manualAttempt.serverName })
													: t("signIn.openFallback")}
											</DialogButton>
										)}
									</div>
								)}

								{manualStep === 1 && (
									<div className="space-y-3">
										<h3 className="text-[15px] font-semibold text-foreground">
											{t("redirect.title")}
										</h3>
										<p className="text-[12.5px] leading-[1.6] text-meta dark:text-panel-dim">
											{t("redirect.body")}
										</p>
										<p className="text-[12px] leading-[1.55] text-meta dark:text-panel-dim">
											{t("redirect.note")}
										</p>
										<DialogButton
											variant="outline"
											onClick={openManualAuthorization}
											disabled={submitting}
										>
											<ExternalLink className="size-3.5" />
											{t("redirect.button")}
										</DialogButton>
									</div>
								)}

								{manualStep === 2 && (
									<div className="space-y-4">
										<div>
											<h3 className="text-[15px] font-semibold text-foreground">
												{t("callback.title")}
											</h3>
											<p className="mt-2 text-[12.5px] leading-[1.6] text-meta dark:text-panel-dim">
												{t("callback.body")}
											</p>
										</div>
										<DialogButton
											variant="outline"
											onClick={() => {
												void pasteManualCallback();
											}}
											disabled={submitting}
										>
											<ClipboardPaste className="size-3.5" />
											{t("callback.paste")}
										</DialogButton>
										<div>
											<label
												htmlFor="manual-oauth-callback-url"
												className="text-[12px] font-semibold text-foreground"
											>
												{t("callback.label")}
											</label>
											<Textarea
												id="manual-oauth-callback-url"
												value={callbackUrl}
												onChange={(event) => {
													setCallbackUrl(event.target.value);
													if (error) setError(null);
												}}
												placeholder="http://127.0.0.1:4789/oauth/callback?code=…&state=…"
												autoComplete="off"
												autoCapitalize="none"
												spellCheck={false}
												disabled={submitting}
												aria-invalid={Boolean(error)}
												className="mt-1.5 min-h-24 resize-y font-mono text-[11px] leading-[1.5] md:text-[11px]"
											/>
										</div>
										<div className="flex gap-2.5 text-[11.5px] leading-[1.5] text-meta dark:text-panel-dim">
											<LockKeyhole className="mt-0.5 size-3.5 shrink-0" />
											<p>{t("callback.sensitive")}</p>
										</div>
									</div>
								)}

								{error && (
									<p
										className="mt-4 rounded-[8px] bg-destructive/8 px-3 py-2.5 text-[12px] leading-[1.5] text-destructive"
										role="alert"
									>
										{error}
									</p>
								)}
							</div>

							<DialogFooter className="flex-nowrap border-t border-border px-7 py-5 dark:border-white/10">
								<DialogButton
									variant="outline"
									onClick={closeManualAttempt}
									disabled={submitting}
								>
									{tc("cancel")}
								</DialogButton>
								<DialogButton
									onClick={() => {
										if (manualStep < 2) {
											setManualStep((current) => current + 1);
											setError(null);
											return;
										}
										void finishManualConnection();
									}}
									disabled={
										submitting || (manualStep === 2 && !callbackUrl.trim())
									}
								>
									{submitting && (
										<Loader2 className="size-3.5 animate-spin" />
									)}
									{tc("continue")}
								</DialogButton>
							</DialogFooter>
						</section>
					</div>
				</DialogContent>
			</Dialog>
		</McpOAuthContext.Provider>
	);
}

export function useMcpOAuth() {
	const context = useContext(McpOAuthContext);
	if (!context) {
		throw new Error("useMcpOAuth must be used within McpOAuthProvider");
	}
	return context;
}
