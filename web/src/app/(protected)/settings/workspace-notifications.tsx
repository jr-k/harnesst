"use client";

import { useCallback, useEffect, useState } from "react";
import { SlackLogo } from "@/components/slack-logo";
import { Switch } from "@/components/ui/switch";
import { getApiErrorMessage, isApiError } from "@/lib/api/errors";
import * as notificationsApi from "@/lib/api/resources/notifications";
import type { SlackNotificationSettings } from "@/types/notifications";
import {
	SettingsGroup,
	SettingsRow,
	SettingsSection,
	settingsButtonClass,
} from "./settings-ui";
import WorkspaceTelegram from "./workspace-telegram";
import WorkspaceWhatsApp from "./workspace-whatsapp";

interface Props {
	onForbidden: () => void;
}

export default function WorkspaceMessaging({ onForbidden }: Props) {
	const [settings, setSettings] = useState<SlackNotificationSettings | null>(null);
	const [enabled, setEnabled] = useState(false);
	const [saving, setSaving] = useState(false);
	const [status, setStatus] = useState<string | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);

	const load = useCallback(async () => {
		setLoadError(null);
		try {
			const value = await notificationsApi.getSlackSettings();
			setSettings(value);
			setEnabled(value.enabled);
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
				return;
			}
			setLoadError(
				getApiErrorMessage(error, "Could not load Slack settings."),
			);
		}
	}, [onForbidden]);

	useEffect(() => {
		const timeoutId = window.setTimeout(() => {
			void load();
		}, 0);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [load]);

	const toggleEnabled = async (checked: boolean) => {
		setEnabled(checked);
		setStatus(null);
		setSaving(true);
		try {
			const updated = await notificationsApi.updateSlackSettings({
				enabled: checked,
			});
			setSettings(updated);
		} catch (error: unknown) {
			setEnabled(!checked);
			if (isApiError(error) && error.status === 403) onForbidden();
			setStatus(
				isApiError(error) && error.detail
					? error.detail
					: "Could not update Slack settings.",
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection
			title="Side channels"
			description="Turn each channel on for the workspace, then configure its bot from the agent it belongs to."
			bare
		>
			<SettingsGroup>
				{settings ? (
					<SettingsRow
						icon={<SlackLogo className="size-8 shadow-none" />}
						title="Slack"
						description={
							enabled ? "Enabled for agent-specific bots" : "Disabled for all agent bots"
						}
						control={
							<Switch
								aria-label="Enable Slack notifications"
								checked={enabled}
								disabled={saving}
								onCheckedChange={(checked) => {
									void toggleEnabled(checked);
								}}
							/>
						}
					/>
				) : loadError ? (
					<SettingsRow
						title="Slack"
						description={loadError}
						descriptionTone="error"
						control={
							<button
								type="button"
								onClick={() => {
									void load();
								}}
								className={settingsButtonClass}
							>
								Retry
							</button>
						}
					/>
				) : (
					<div className="h-[61px] animate-pulse" />
				)}
				<WorkspaceTelegram onForbidden={onForbidden} />
				<WorkspaceWhatsApp onForbidden={onForbidden} />
				{status && (
					<div className="px-4 py-3 text-[12px] text-subtle dark:text-panel-body">
						{status}
					</div>
				)}
			</SettingsGroup>
		</SettingsSection>
	);
}
