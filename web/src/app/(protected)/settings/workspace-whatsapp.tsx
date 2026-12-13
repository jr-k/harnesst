"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { WhatsAppLogo } from "@/components/whatsapp-logo";
import { Switch } from "@/components/ui/switch";
import { SettingsIconTile, SettingsRow } from "./settings-ui";
import { getApiErrorMessage, isApiError } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import * as notificationsApi from "@/lib/api/resources/notifications";

export default function WorkspaceWhatsApp({
	onForbidden,
}: {
	onForbidden: () => void;
}) {
	const t = useTranslations("settings.workspaceChannels");
	const [enabled, setEnabled] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const load = useCallback(async () => {
		setError(null);
		try {
			const settings = await notificationsApi.getWhatsAppSettings();
			setEnabled(settings.enabled);
			setLoaded(true);
		} catch (loadError: unknown) {
			if (isApiError(loadError) && loadError.status === 403) {
				onForbidden();
				return;
			}
			setError(getApiErrorMessage(
					loadError,
					getTranslator("settings.workspaceChannels")("loadError", {
						channel: "WhatsApp",
					}),
				));
		}
	}, [onForbidden]);

	useEffect(() => {
		const timeout = window.setTimeout(() => {
			void load();
		}, 0);
		return () => {
			window.clearTimeout(timeout);
		};
	}, [load]);

	const toggle = async (checked: boolean) => {
		setEnabled(checked);
		setSaving(true);
		setError(null);
		try {
			const updated = await notificationsApi.updateWhatsAppSettings(checked);
			setEnabled(updated.enabled);
		} catch (updateError: unknown) {
			setEnabled(!checked);
			setError(
				getApiErrorMessage(updateError, t("updateError", { channel: "WhatsApp" })),
			);
		} finally {
			setSaving(false);
		}
	};

	if (!loaded) {
		return <div className="h-[61px] animate-pulse" />;
	}

	return (
		<SettingsRow
			icon={
				<SettingsIconTile>
					<WhatsAppLogo className="size-4" />
				</SettingsIconTile>
			}
			title="WhatsApp"
			description={error ?? (enabled ? t("numbersEnabled") : t("numbersDisabled"))}
			descriptionTone={error ? "error" : "default"}
			control={
				<Switch
					aria-label={t("enableWhatsApp")}
					checked={enabled}
					disabled={saving}
					onCheckedChange={(checked) => {
						void toggle(checked);
					}}
				/>
			}
		/>
	);
}
