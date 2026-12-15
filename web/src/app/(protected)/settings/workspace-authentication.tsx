"use client";

import { useEffect, useState } from "react";
import { Lock, LogIn, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import * as authApi from "@/lib/api/resources/auth";
import { isApiError } from "@/lib/api/errors";
import { useUserStore } from "@/stores/user-store";
import type { WorkspaceAuthenticationSettings } from "@/types/auth";
import {
	SettingsIconTile,
	SettingsRow,
	SettingsSection,
	settingsDangerButtonClass,
	settingsInputClass,
	settingsLabelClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";
import WorkspaceOidcProvider from "./workspace-oidc-provider";

interface Props {
	onForbidden: () => void;
}

export default function WorkspaceAuthentication({ onForbidden }: Props) {
	const t = useTranslations("settings.workspaceAuth");
	const tc = useTranslations("common");
	const confirmDialog = useConfirmDialog();
	const user = useUserStore((state) => state.user);
	const [settings, setSettings] =
		useState<WorkspaceAuthenticationSettings | null>(null);
	const [enabled, setEnabled] = useState(false);
	const [exclusive, setExclusive] = useState(false);
	const [enforceTwoFactor, setEnforceTwoFactor] = useState(false);
	const [clientId, setClientId] = useState("");
	const [clientSecret, setClientSecret] = useState("");
	const [saving, setSaving] = useState(false);
	const [status, setStatus] = useState<string | null>(null);

	useEffect(() => {
		void authApi
			.getWorkspaceAuthentication()
			.then((value) => {
				setSettings(value);
				setEnabled(value.enabled);
				setExclusive(value.ssoExclusive);
				setEnforceTwoFactor(value.enforceTwoFactor);
			})
			.catch((error: unknown) => {
				if (isApiError(error) && error.status === 403) onForbidden();
			});
	}, [onForbidden]);

	if (!settings) {
		return (
			<div className="h-64 animate-pulse rounded-[12px] border border-border bg-card" />
		);
	}

	const ssoActive =
		(settings.enabled && settings.isConfigured) ||
		(settings.oidc.enabled && settings.oidc.isConfigured);

	const save = async () => {
		setSaving(true);
		setStatus(null);
		try {
			const replacing = clientId.trim() || clientSecret.trim();
			const updated = await authApi.updateWorkspaceAuthentication({
				enabled,
				...(replacing
					? {
							clientId: clientId.trim(),
							clientSecret: clientSecret.trim(),
						}
					: {}),
			});
			setSettings(updated);
			setExclusive(updated.ssoExclusive);
			setClientId("");
			setClientSecret("");
			setStatus(t("status.saved"));
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: t("errors.save"),
			);
		} finally {
			setSaving(false);
		}
	};

	const toggleEnabled = async (checked: boolean) => {
		setEnabled(checked);
		setStatus(null);
		if (checked && !settings.isConfigured) return;

		setSaving(true);
		try {
			const updated = await authApi.updateWorkspaceAuthentication({
				enabled: checked,
			});
			setSettings(updated);
			setExclusive(updated.ssoExclusive);
			setStatus(
				checked ? t("status.googleEnabled") : t("status.googleDisabled"),
			);
		} catch (error: unknown) {
			setEnabled(!checked);
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: t("errors.update"),
			);
		} finally {
			setSaving(false);
		}
	};

	const toggleTwoFactorEnforcement = async (checked: boolean) => {
		setEnforceTwoFactor(checked);
		setStatus(null);
		setSaving(true);
		try {
			const updated = await authApi.updateWorkspaceAuthentication({
				enforceTwoFactor: checked,
			});
			setSettings(updated);
			setEnforceTwoFactor(updated.enforceTwoFactor);
			setStatus(
				checked
					? t("status.twoFactorRequired")
					: t("status.twoFactorNotRequired"),
			);
			if (checked && user && !user.twoFactorEnabled) {
				window.location.assign("/two-factor/setup");
			}
		} catch (error: unknown) {
			setEnforceTwoFactor(!checked);
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: t("errors.twoFactor"),
			);
		} finally {
			setSaving(false);
		}
	};

	const toggleExclusive = async (checked: boolean) => {
		setExclusive(checked);
		setStatus(null);
		setSaving(true);
		try {
			const updated = await authApi.updateWorkspaceAuthentication({
				ssoExclusive: checked,
			});
			setSettings(updated);
			setExclusive(updated.ssoExclusive);
			setStatus(t("status.saved"));
		} catch (error: unknown) {
			setExclusive(!checked);
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: t("errors.update"),
			);
		} finally {
			setSaving(false);
		}
	};

	const removeCredentials = async () => {
		if (
			!(await confirmDialog({
				title: t("remove.title"),
				description: t("remove.description"),
				confirmLabel: t("remove.confirm"),
				destructive: true,
			}))
		) {
			return;
		}
		setSaving(true);
		setStatus(null);
		try {
			const updated = await authApi.deleteWorkspaceAuthentication();
			setSettings(updated);
			setEnabled(false);
			setExclusive(updated.ssoExclusive);
			setClientId("");
			setClientSecret("");
			setStatus(t("status.removed"));
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: t("errors.remove"),
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<div>
			<SettingsSection title={t("security")}>
				<SettingsRow
					icon={
						<SettingsIconTile>
							<ShieldCheck className="size-4" />
						</SettingsIconTile>
					}
					title={t("twoFactor.title")}
					description={t("twoFactor.description")}
					control={
						<Switch
							aria-label={t("twoFactor.label")}
							checked={enforceTwoFactor}
							disabled={saving}
							onCheckedChange={(checked) => {
								void toggleTwoFactorEnforcement(checked);
							}}
						/>
					}
				/>
			</SettingsSection>

			<SettingsSection
				title={t("methods.title")}
				description={t("methods.descriptionSso")}
			>
				<SettingsRow
					icon={
						<SettingsIconTile>
							<LogIn className="size-4" />
						</SettingsIconTile>
					}
					title="Google"
					description={
						settings.isConfigured
							? t("google.configured", { last4: settings.clientIdLast4 ?? "" })
							: t("google.notConfigured")
					}
					control={
						<Switch
							aria-label={t("google.label")}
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
							<span className={settingsLabelClass}>{t("google.clientId")}</span>
							<input
								value={clientId}
								onChange={(event) => {
									setClientId(event.target.value);
								}}
								placeholder={
									settings.isConfigured ? t("google.keepCurrent") : ""
								}
								className={settingsInputClass}
							/>
						</label>
						<label className="block">
							<span className={settingsLabelClass}>{t("google.clientSecret")}</span>
							<input
								type="password"
								value={clientSecret}
								onChange={(event) => {
									setClientSecret(event.target.value);
								}}
								placeholder={
									settings.isConfigured ? t("google.keepCurrent") : ""
								}
								className={settingsInputClass}
							/>
						</label>
						<label className="block sm:col-span-2">
							<span className={settingsLabelClass}>{t("google.redirectUri")}</span>
							<input
								readOnly
								value={settings.callbackUrl}
								className={`font-mono text-[12px] ${settingsInputClass}`}
							/>
						</label>
					</div>
				)}
				{(enabled || settings.isConfigured) && (
					<div className="flex flex-wrap items-center gap-2 px-4 py-3">
						<span className="min-w-0 flex-1 text-[12px] text-subtle dark:text-panel-body">
							{status}
						</span>
						{settings.isConfigured && (
							<button
								type="button"
								disabled={saving}
								onClick={() => {
									void removeCredentials();
								}}
								className={settingsDangerButtonClass}
							>
								{t("remove.confirm")}
							</button>
						)}
						{enabled && (
							<button
								type="button"
								disabled={saving}
								onClick={() => {
									void save();
								}}
								className={settingsPrimaryButtonClass}
							>
								{saving ? tc("saving") : tc("saveChanges")}
							</button>
						)}
					</div>
				)}
				<WorkspaceOidcProvider
					settings={settings}
					onUpdated={(updated) => {
						setSettings(updated);
						setExclusive(updated.ssoExclusive);
					}}
					onForbidden={onForbidden}
				/>
				{ssoActive && (
					<SettingsRow
						icon={
							<SettingsIconTile>
								<Lock className="size-4" />
							</SettingsIconTile>
						}
						title={t("ssoExclusive.title")}
						description={t("ssoExclusive.description")}
						control={
							<Switch
								aria-label={t("ssoExclusive.label")}
								checked={exclusive}
								disabled={saving}
								onCheckedChange={(checked) => {
									void toggleExclusive(checked);
								}}
							/>
						}
					/>
				)}
			</SettingsSection>
			{status && !enabled && !settings.isConfigured && (
				<p className="mt-3 text-[12px] text-subtle dark:text-panel-body">{status}</p>
			)}
		</div>
	);
}
