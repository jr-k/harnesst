"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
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
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { MCPAuthType } from "@/types/mcp-servers";

export interface PersonalCredentialsServer {
	id: string;
	name: string;
	authType: MCPAuthType;
	personalHeaderNames?: string[];
}

interface PersonalCredentialsDialogProps {
	server: PersonalCredentialsServer | null;
	onOpenChange: (open: boolean) => void;
	onSaved: (serverId: string) => void;
}

const INPUT_CLASS =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] font-mono text-[12.5px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]";

/**
 * Asks the signed-in user for their own API key or header values on a
 * personal server. The backend verifies them with a handshake before saving.
 */
export function PersonalCredentialsDialog({
	server,
	onOpenChange,
	onSaved,
}: PersonalCredentialsDialogProps) {
	return (
		<Dialog open={server !== null} onOpenChange={onOpenChange}>
			<DialogContent>
				{server && (
					<PersonalCredentialsForm
						key={server.id}
						server={server}
						onCancel={() => {
							onOpenChange(false);
						}}
						onSaved={onSaved}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function PersonalCredentialsForm({
	server,
	onCancel,
	onSaved,
}: {
	server: PersonalCredentialsServer;
	onCancel: () => void;
	onSaved: (serverId: string) => void;
}) {
	const t = useTranslations("mcpServers.personalCredentials");
	const tc = useTranslations("common");
	const isApiKey = server.authType === "api_key";
	const headerNames = server.personalHeaderNames ?? [];
	const [apiKey, setApiKey] = useState("");
	const [headerValues, setHeaderValues] = useState<string[]>(() =>
		headerNames.map(() => ""),
	);
	const [error, setError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	const isComplete = isApiKey
		? apiKey.trim().length > 0
		: headerValues.every((value) => value.trim().length > 0);

	const handleSave = async () => {
		if (!isComplete) return;
		setError(null);
		setIsSaving(true);
		try {
			await mcpServersApi.setMyMcpCredentials(
				server.id,
				isApiKey
					? { apiKey: apiKey.trim() }
					: {
							headers: headerNames.map((name, index) => ({
								name,
								value: headerValues[index] ?? "",
							})),
						},
			);
			onSaved(server.id);
		} catch (err: unknown) {
			setError(
				getApiErrorMessage(err, t("connectError", { name: server.name })),
			);
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<form
			className="contents"
			onSubmit={(event) => {
				event.preventDefault();
				void handleSave();
			}}
		>
			<DialogHeader>
				<DialogTitle>{t("title", { name: server.name })}</DialogTitle>
				<DialogDescription>
					{isApiKey ? t("apiKeyDescription") : t("headersDescription")}
				</DialogDescription>
			</DialogHeader>

			<div className="flex flex-col gap-3">
				{isApiKey ? (
					<label className="flex flex-col gap-[7px]">
						<span className="text-[13px] font-semibold text-foreground">
							{t("apiKeyLabel")}
						</span>
						<input
							type="password"
							autoFocus
							autoComplete="off"
							placeholder={t("apiKeyPlaceholder")}
							value={apiKey}
							onChange={(event) => {
								setApiKey(event.target.value);
								setError(null);
							}}
							className={INPUT_CLASS}
						/>
					</label>
				) : (
					headerNames.map((name, index) => (
						<label key={name} className="flex flex-col gap-[7px]">
							<span className="font-mono text-[12.5px] font-semibold text-foreground">
								{name}
							</span>
							<input
								type="password"
								autoFocus={index === 0}
								autoComplete="off"
								placeholder={t("valuePlaceholder")}
								value={headerValues[index] ?? ""}
								onChange={(event) => {
									const next = event.target.value;
									setHeaderValues((current) =>
										current.map((value, position) =>
											position === index ? next : value,
										),
									);
									setError(null);
								}}
								className={INPUT_CLASS}
							/>
						</label>
					))
				)}
				{error && (
					<p
						className="rounded-[8px] bg-destructive/10 px-3 py-2.5 text-[12px] leading-[1.5] text-destructive"
						aria-live="polite"
					>
						{error}
					</p>
				)}
			</div>

			<DialogFooter className="flex-col-reverse sm:flex-row">
				<DialogButton
					type="button"
					variant="outline"
					className="w-full sm:w-auto"
					onClick={onCancel}
					disabled={isSaving}
				>
					{tc("cancel")}
				</DialogButton>
				<DialogButton
					type="submit"
					className="w-full sm:w-auto"
					disabled={!isComplete || isSaving}
				>
					<KeyRound className="size-3.5" />
					{isSaving ? t("checking") : t("connect")}
				</DialogButton>
			</DialogFooter>
		</form>
	);
}
