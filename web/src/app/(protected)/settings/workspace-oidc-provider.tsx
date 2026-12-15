"use client";

import { useState } from "react";
import { KeyRound, MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import * as authApi from "@/lib/api/resources/auth";
import { isApiError } from "@/lib/api/errors";
import type {
	OidcAuthenticationUpdate,
	WorkspaceAuthenticationSettings,
} from "@/types/auth";
import {
	SettingsIconTile,
	SettingsRow,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsLabelClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

interface Props {
	settings: WorkspaceAuthenticationSettings;
	onUpdated: (settings: WorkspaceAuthenticationSettings) => void;
	onForbidden: () => void;
}

/** Generic OpenID Connect provider: Authentik, Zitadel, Keycloak, Okta… */
export default function WorkspaceOidcProvider({
	settings,
	onUpdated,
	onForbidden,
}: Props) {
	const t = useTranslations("settings.workspaceAuth");
	const tc = useTranslations("common");
	const confirmDialog = useConfirmDialog();
	const oidc = settings.oidc;
	const [enabled, setEnabled] = useState(oidc.enabled);
	const [displayName, setDisplayName] = useState(oidc.displayName ?? "");
	const [issuer, setIssuer] = useState(oidc.issuer ?? "");
	const [scopes, setScopes] = useState(oidc.scopes);
	const [allowUnverifiedEmail, setAllowUnverifiedEmail] = useState(
		oidc.allowUnverifiedEmail,
	);
	const [clientId, setClientId] = useState("");
	const [clientSecret, setClientSecret] = useState("");
	const [saving, setSaving] = useState(false);
	const [status, setStatus] = useState<string | null>(null);

	const apply = (updated: WorkspaceAuthenticationSettings) => {
		onUpdated(updated);
		setEnabled(updated.oidc.enabled);
		setDisplayName(updated.oidc.displayName ?? "");
		setIssuer(updated.oidc.issuer ?? "");
		setScopes(updated.oidc.scopes);
		setAllowUnverifiedEmail(updated.oidc.allowUnverifiedEmail);
		setClientId("");
		setClientSecret("");
	};

	const fail = (error: unknown, fallback: string) => {
		if (isApiError(error) && error.status === 403) onForbidden();
		setStatus(isApiError(error) && error.detail ? error.detail : fallback);
	};

	const save = async () => {
		setSaving(true);
		setStatus(null);
		const update: OidcAuthenticationUpdate = {
			enabled,
			displayName: displayName.trim(),
			scopes: scopes.trim(),
			allowUnverifiedEmail,
		};
		// The issuer is checked against its discovery document on every write.
		if (issuer.trim() !== (oidc.issuer ?? "")) update.issuer = issuer.trim();
		if (clientId.trim() || clientSecret.trim()) {
			update.clientId = clientId.trim();
			update.clientSecret = clientSecret.trim();
		}
		try {
			apply(await authApi.updateWorkspaceAuthentication({ oidc: update }));
			setStatus(t("status.saved"));
		} catch (error: unknown) {
			fail(error, t("errors.save"));
		} finally {
			setSaving(false);
		}
	};

	const toggleEnabled = async (checked: boolean) => {
		setEnabled(checked);
		setStatus(null);
		if (checked && !oidc.isConfigured) return;

		setSaving(true);
		try {
			apply(
				await authApi.updateWorkspaceAuthentication({
					oidc: { enabled: checked },
				}),
			);
			setStatus(checked ? t("status.oidcEnabled") : t("status.oidcDisabled"));
		} catch (error: unknown) {
			setEnabled(!checked);
			fail(error, t("errors.update"));
		} finally {
			setSaving(false);
		}
	};

	const remove = async () => {
		if (
			!(await confirmDialog({
				title: t("removeOidc.title"),
				description: t("removeOidc.description"),
				confirmLabel: t("removeOidc.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		setSaving(true);
		setStatus(null);
		try {
			apply(await authApi.deleteWorkspaceOidcAuthentication());
			setStatus(t("status.oidcRemoved"));
		} catch (error: unknown) {
			fail(error, t("errors.removeOidc"));
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			<SettingsRow
				icon={
					<SettingsIconTile>
						<KeyRound className="size-4" />
					</SettingsIconTile>
				}
				title={t("oidc.title")}
				description={
					oidc.isConfigured && oidc.issuer
						? t("oidc.configured", { issuer: oidc.issuer })
						: t("oidc.notConfigured")
				}
				control={
					<Switch
						aria-label={t("oidc.label")}
						checked={enabled}
						disabled={saving}
						onCheckedChange={(checked) => {
							void toggleEnabled(checked);
						}}
					/>
				}
			/>
			{enabled && (
				<div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.displayName")}</span>
						<input
							value={displayName}
							onChange={(event) => {
								setDisplayName(event.target.value);
							}}
							placeholder={t("oidc.displayNamePlaceholder")}
							maxLength={80}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.issuer")}</span>
						<input
							value={issuer}
							onChange={(event) => {
								setIssuer(event.target.value);
							}}
							placeholder="https://auth.example.com/application/o/harnesst/"
							inputMode="url"
							spellCheck={false}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.clientId")}</span>
						<input
							value={clientId}
							onChange={(event) => {
								setClientId(event.target.value);
							}}
							placeholder={oidc.isConfigured ? t("google.keepCurrent") : ""}
							spellCheck={false}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.clientSecret")}</span>
						<input
							type="password"
							value={clientSecret}
							onChange={(event) => {
								setClientSecret(event.target.value);
							}}
							placeholder={oidc.isConfigured ? t("google.keepCurrent") : ""}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.scopes")}</span>
						<input
							value={scopes}
							onChange={(event) => {
								setScopes(event.target.value);
							}}
							placeholder="openid email profile"
							spellCheck={false}
							className={`font-mono text-[12px] ${settingsInputClass}`}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("oidc.redirectUri")}</span>
						<input
							readOnly
							value={oidc.callbackUrl}
							className={`font-mono text-[12px] ${settingsInputClass}`}
						/>
					</label>
					<p className="text-[12px] leading-[1.45] text-subtle sm:col-span-2 dark:text-panel-body">
						{t("oidc.hint")}
					</p>
				</div>
			)}
			{enabled && (
				<SettingsRow
					icon={
						<SettingsIconTile>
							<MailCheck className="size-4" />
						</SettingsIconTile>
					}
					title={t("oidc.unverified.title")}
					description={t("oidc.unverified.description")}
					control={
						<Switch
							aria-label={t("oidc.unverified.label")}
							checked={allowUnverifiedEmail}
							onCheckedChange={setAllowUnverifiedEmail}
						/>
					}
				/>
			)}
			{(enabled || oidc.isConfigured || status) && (
				<div className="flex flex-wrap items-center gap-2 px-4 py-3">
					<span className="min-w-0 flex-1 text-[12px] text-subtle dark:text-panel-body">
						{status}
					</span>
					{oidc.isConfigured && (
						<button
							type="button"
							disabled={saving}
							onClick={() => {
								void remove();
							}}
							className={`shrink-0 whitespace-nowrap ${settingsDangerButtonClass}`}
						>
							{t("removeOidc.confirm")}
						</button>
					)}
					{enabled && (
						<button
							type="button"
							disabled={saving}
							onClick={() => {
								void save();
							}}
							className={`shrink-0 whitespace-nowrap ${settingsPrimaryButtonClass}`}
						>
							{saving ? tc("saving") : tc("saveChanges")}
						</button>
					)}
				</div>
			)}
		</>
	);
}
