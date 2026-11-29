"use client";

import { useEffect, useId, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";

const LINK_BUTTON_CLASS =
	"self-start cursor-pointer whitespace-nowrap text-[12.5px] font-medium text-brand underline-offset-2 hover:underline";

interface OAuthCallbackUrlProps {
	showLabel?: boolean;
	/** The server's saved custom callback URL, shown instead of the default. */
	customUrl?: string | null;
	/** Editable mode: the form's custom URL, `""` meaning the default one. */
	override?: string;
	onOverrideChange?: (value: string) => void;
	error?: string;
}

export function OAuthCallbackUrl({
	showLabel = true,
	customUrl,
	override,
	onOverrideChange,
	error,
}: OAuthCallbackUrlProps) {
	const inputId = useId();
	const [defaultUrl, setDefaultUrl] = useState("");
	const editable = onOverrideChange !== undefined;
	const [customizing, setCustomizing] = useState(Boolean(override));

	useEffect(() => {
		const controller = new AbortController();

		void mcpServersApi
			.getOAuthCallbackInfo({ signal: controller.signal })
			.then((result) => {
				setDefaultUrl(result.callbackUrl);
			})
			.catch(() => {
				if (!controller.signal.aborted) setDefaultUrl("");
			});

		return () => {
			controller.abort();
		};
	}, []);

	const isCustom = editable ? customizing : Boolean(customUrl);
	const callbackUrl = editable
		? customizing
			? (override ?? "")
			: defaultUrl
		: customUrl || defaultUrl;

	const handleCopy = () => {
		if (!callbackUrl) return;
		void navigator.clipboard
			.writeText(callbackUrl)
			.then(() => {
				toast.success("Callback URL copied");
			})
			.catch(() => {
				toast.error("Could not copy the callback URL");
			});
	};

	const startCustomizing = () => {
		setCustomizing(true);
		onOverrideChange?.(override || defaultUrl);
	};

	const useDefault = () => {
		setCustomizing(false);
		onOverrideChange?.("");
	};

	const isEditingCustom = editable && customizing;

	return (
		<div className="flex flex-col gap-[7px]">
			{showLabel && (
				<label
					htmlFor={inputId}
					className="text-[13px] font-semibold text-foreground"
				>
					Callback URL
				</label>
			)}
			<div className="relative">
				<input
					id={inputId}
					readOnly={!isEditingCustom}
					aria-busy={!isEditingCustom && !callbackUrl}
					aria-invalid={isEditingCustom && !!error}
					value={callbackUrl}
					onChange={(event) => {
						onOverrideChange?.(event.target.value);
					}}
					placeholder={
						isEditingCustom
							? "https://example.com/api/backend/mcp-servers/oauth/callback"
							: "Loading callback URL…"
					}
					className={`h-10 w-full rounded-lg border bg-background px-3 pr-10 font-mono text-[12px] text-foreground outline-none dark:bg-white/5 ${
						isEditingCustom
							? "border-input transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] aria-invalid:border-destructive"
							: "border-border"
					}`}
				/>
				<button
					type="button"
					disabled={!callbackUrl}
					onClick={handleCopy}
					aria-label="Copy callback URL"
					title="Copy callback URL"
					className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
				>
					<Copy className="size-3.5" />
				</button>
			</div>
			{isEditingCustom && error && (
				<span className="text-[12.5px] text-destructive">{error}</span>
			)}
			<p className="text-[12px] leading-[1.5] text-meta dark:text-panel-dim">
				{isEditingCustom
					? "Use a hostname that reaches this instance, keeping the OAuth callback path. Register this exact URL as an authorized redirect URI in the provider's OAuth application."
					: isCustom
						? "Custom callback URL for this server. Register this exact URL as an authorized redirect URI in the provider's OAuth application."
						: "Register this exact URL as an authorized redirect URI in the provider's OAuth application."}
			</p>
			{editable &&
				(customizing ? (
					<button type="button" onClick={useDefault} className={LINK_BUTTON_CLASS}>
						Use the default URL
					</button>
				) : (
					<button
						type="button"
						onClick={startCustomizing}
						disabled={!defaultUrl}
						className={`${LINK_BUTTON_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
					>
						Customize URL
					</button>
				))}
		</div>
	);
}
