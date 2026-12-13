"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { isApiError } from "@/lib/api/errors";
import * as observabilityApi from "@/lib/api/resources/observability";
import type { WorkspaceObservabilitySettings } from "@/types/observability";
import {
	SettingsIconTile,
	SettingsRow,
	SettingsSection,
	settingsInputClass,
	settingsLabelClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

interface Props {
	onForbidden: () => void;
}

export default function WorkspaceObservability({ onForbidden }: Props) {
	const t = useTranslations("settings.workspaceObservability");
	const tc = useTranslations("common");
	const [settings, setSettings] =
		useState<WorkspaceObservabilitySettings | null>(null);
	const [enabled, setEnabled] = useState(false);
	const [baseUrl, setBaseUrl] = useState("");
	const [timeout, setTimeoutValue] = useState(15);
	const [publicKey, setPublicKey] = useState("");
	const [secretKey, setSecretKey] = useState("");
	const [saving, setSaving] = useState(false);
	const [status, setStatus] = useState<string | null>(null);

	useEffect(() => {
		void observabilityApi
			.getObservabilitySettings()
			.then((value) => {
				setSettings(value);
				setEnabled(value.enabled);
				setBaseUrl(value.baseUrl);
				setTimeoutValue(value.timeoutSeconds);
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
			const replacing = publicKey.trim() || secretKey.trim();
			const updated = await observabilityApi.updateObservabilitySettings({
				enabled,
				baseUrl: baseUrl.trim(),
				timeoutSeconds: timeout,
				...(replacing
					? {
							publicKey: publicKey.trim(),
							secretKey: secretKey.trim(),
						}
					: {}),
			});
			setSettings(updated);
			setPublicKey("");
			setSecretKey("");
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
			const updated = await observabilityApi.updateObservabilitySettings({
				enabled: checked,
				baseUrl: baseUrl.trim(),
				timeoutSeconds: timeout,
			});
			setSettings(updated);
			setStatus(
				checked ? t("status.enabled") : t("status.disabled"),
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

	return (
		<SettingsSection title="Langfuse">
			<SettingsRow
				icon={
					<SettingsIconTile>
						<Activity className="size-4" />
					</SettingsIconTile>
				}
				title={t("sendTraces")}
				description={
					settings.isConfigured
						? t("configured", { last4: settings.publicKeyLast4 ?? "" })
						: t("notConfigured")
				}
				control={
					<Switch
						aria-label={t("sendTraces")}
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
					<label className="block sm:col-span-2">
						<span className={settingsLabelClass}>{t("baseUrl")}</span>
						<input
							type="url"
							value={baseUrl}
							onChange={(event) => {
								setBaseUrl(event.target.value);
							}}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("publicKey")}</span>
						<input
							type="password"
							value={publicKey}
							onChange={(event) => {
								setPublicKey(event.target.value);
							}}
							placeholder={settings.isConfigured ? t("keepCurrent") : ""}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("secretKey")}</span>
						<input
							type="password"
							value={secretKey}
							onChange={(event) => {
								setSecretKey(event.target.value);
							}}
							placeholder={settings.isConfigured ? t("keepCurrent") : ""}
							className={settingsInputClass}
						/>
					</label>
					<label className="block">
						<span className={settingsLabelClass}>{t("timeout")}</span>
						<input
							type="number"
							min={1}
							max={120}
							value={timeout}
							onChange={(event) => {
								setTimeoutValue(Number(event.target.value));
							}}
							className={`max-w-[140px] ${settingsInputClass}`}
						/>
					</label>
				</div>
			)}
			{(enabled || status) && (
				<div className="flex flex-wrap items-center gap-2 px-4 py-3">
					<span className="min-w-0 flex-1 text-[12px] text-subtle dark:text-panel-body">
						{status}
					</span>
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
		</SettingsSection>
	);
}
