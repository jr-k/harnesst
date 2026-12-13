"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { TelegramLogo } from "@/components/telegram-logo";
import { Switch } from "@/components/ui/switch";
import { SettingsIconTile, SettingsRow } from "./settings-ui";
import { getApiErrorMessage, isApiError } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import * as notificationsApi from "@/lib/api/resources/notifications";

export default function WorkspaceTelegram({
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
		try {
			const settings = await notificationsApi.getTelegramSettings();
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
						channel: "Telegram",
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
			const updated = await notificationsApi.updateTelegramSettings(checked);
			setEnabled(updated.enabled);
		} catch (updateError: unknown) {
			setEnabled(!checked);
			setError(
				getApiErrorMessage(updateError, t("updateError", { channel: "Telegram" })),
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
					<TelegramLogo className="size-4" />
				</SettingsIconTile>
			}
			title="Telegram"
			description={error ?? (enabled ? t("botsEnabled") : t("botsDisabled"))}
			descriptionTone={error ? "error" : "default"}
			control={
				<Switch
					aria-label={t("enableTelegram")}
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
