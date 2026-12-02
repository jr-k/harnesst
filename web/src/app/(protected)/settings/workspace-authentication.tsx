"use client";

import { useEffect, useState } from "react";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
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

interface Props {
	onForbidden: () => void;
}

export default function WorkspaceAuthentication({ onForbidden }: Props) {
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
				setExclusive(value.googleExclusive);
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

	const save = async () => {
		setSaving(true);
		setStatus(null);
		try {
			const replacing = clientId.trim() || clientSecret.trim();
			const updated = await authApi.updateWorkspaceAuthentication({
				enabled,
				googleExclusive: exclusive,
				...(replacing
					? {
							clientId: clientId.trim(),
							clientSecret: clientSecret.trim(),
						}
					: {}),
			});
			setSettings(updated);
			setClientId("");
			setClientSecret("");
			setStatus("Authentication settings saved.");
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: "Could not save authentication settings.",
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
				googleExclusive: checked && exclusive,
			});
			setSettings(updated);
			setExclusive(updated.googleExclusive);
			setStatus(
				checked ? "Google authentication enabled." : "Google authentication disabled.",
			);
		} catch (error: unknown) {
			setEnabled(!checked);
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: "Could not update authentication settings.",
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
					? "Two-factor authentication is now required."
					: "Two-factor authentication is no longer required.",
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
					: "Could not update the two-factor authentication requirement.",
			);
		} finally {
			setSaving(false);
		}
	};

	const removeCredentials = async () => {
		if (
			!(await confirmDialog({
				title: "Remove Google OAuth credentials?",
				description:
					"Google sign-in will be disabled until new credentials are configured.",
				confirmLabel: "Remove credentials",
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
			setExclusive(false);
			setClientId("");
			setClientSecret("");
			setStatus("Google OAuth credentials removed.");
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: "Could not remove Google OAuth credentials.",
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<div>
			<SettingsSection title="Security">
				<SettingsRow
					icon={
						<SettingsIconTile>
							<ShieldCheck className="size-4" />
						</SettingsIconTile>
					}
					title="Require two-factor authentication"
					description="Members without an authenticator app must set one up before they can use this workspace."
					control={
						<Switch
							aria-label="Enforce 2FA for all users"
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
				title="Sign-in methods"
				description="Password sign-in is always available unless Google-only authentication is on."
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
							? `Configured, client ID ending in ${settings.clientIdLast4}`
							: "Not configured"
					}
					control={
						<Switch
							aria-label="Enable Google authentication"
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
							<span className={settingsLabelClass}>Client ID</span>
							<input
								value={clientId}
								onChange={(event) => {
									setClientId(event.target.value);
								}}
								placeholder={
									settings.isConfigured ? "Leave blank to keep current" : ""
								}
								className={settingsInputClass}
							/>
						</label>
						<label className="block">
							<span className={settingsLabelClass}>Client secret</span>
							<input
								type="password"
								value={clientSecret}
								onChange={(event) => {
									setClientSecret(event.target.value);
								}}
								placeholder={
									settings.isConfigured ? "Leave blank to keep current" : ""
								}
								className={settingsInputClass}
							/>
						</label>
						<label className="block sm:col-span-2">
							<span className={settingsLabelClass}>Authorized redirect URI</span>
							<input
								readOnly
								value={settings.callbackUrl}
								className={`font-mono text-[12px] ${settingsInputClass}`}
							/>
						</label>
					</div>
				)}
				{enabled && (
					<SettingsRow
						icon={
							<SettingsIconTile>
								<KeyRound className="size-4" />
							</SettingsIconTile>
						}
						title="Google-only authentication"
						description="Turns off password sign-in and invite acceptance by password."
						control={
							<Switch
								aria-label="Require Google-only authentication"
								checked={exclusive}
								onCheckedChange={setExclusive}
							/>
						}
					/>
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
								Remove credentials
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
								{saving ? "Saving…" : "Save changes"}
							</button>
						)}
					</div>
				)}
			</SettingsSection>
			{status && !enabled && !settings.isConfigured && (
				<p className="mt-3 text-[12px] text-subtle dark:text-panel-body">{status}</p>
			)}
		</div>
	);
}
