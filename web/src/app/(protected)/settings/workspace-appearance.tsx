"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ImageUpload, ImageFilePreview } from "@/components/ui/image-upload";
import * as appearanceApi from "@/lib/api/resources/appearance";
import { isApiError } from "@/lib/api/errors";
import { DEFAULT_APP_NAME, useAppearanceStore } from "@/stores/appearance-store";
import type { InstanceAppearance } from "@/types/appearance";
import {
	SettingsGroup,
	SettingsRow,
	SettingsSection,
	settingsInputClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

interface InstanceAppearanceProps {
	onForbidden: () => void;
}

function AppearanceForm({
	appearance,
	onForbidden,
}: InstanceAppearanceProps & { appearance: InstanceAppearance }) {
	const t = useTranslations("settings.workspaceAppearance");
	const tc = useTranslations("common");
	const setAppearance = useAppearanceStore((state) => state.setAppearance);
	const [appName, setAppName] = useState(appearance.appName);
	const [logoFile, setLogoFile] = useState<File | null>(null);
	const [logoRemoved, setLogoRemoved] = useState(false);
	const [notificationBadgeFile, setNotificationBadgeFile] =
		useState<File | null>(null);
	const [notificationBadgeRemoved, setNotificationBadgeRemoved] =
		useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [status, setStatus] = useState<{
		kind: "success" | "error";
		text: string;
	} | null>(null);

	const currentLogoUrl = appearance.logoRevision
		? appearanceApi.appearanceLogoUrl(appearance.logoRevision)
		: null;
	const currentNotificationBadgeUrl = appearance.notificationBadgeRevision
		? appearanceApi.appearanceNotificationBadgeUrl(
				appearance.notificationBadgeRevision,
			)
		: null;
	const nextAppName = appName.trim() || DEFAULT_APP_NAME;
	const canSave =
		nextAppName !== appearance.appName ||
		logoFile !== null ||
		(logoRemoved && appearance.logoRevision !== null) ||
		notificationBadgeFile !== null ||
		(notificationBadgeRemoved && appearance.notificationBadgeRevision !== null);

	const handleSave = async () => {
		setIsSaving(true);
		setStatus(null);
		try {
			let updated = appearance;
			if (nextAppName !== appearance.appName) {
				updated = await appearanceApi.updateAppearance(appName.trim());
				setAppearance(updated);
			}
			if (logoFile) {
				updated = await appearanceApi.uploadLogo(logoFile);
				setAppearance(updated);
			} else if (logoRemoved && appearance.logoRevision) {
				updated = await appearanceApi.deleteLogo();
				setAppearance(updated);
			}
			if (notificationBadgeFile) {
				updated =
					await appearanceApi.uploadNotificationBadge(notificationBadgeFile);
				setAppearance(updated);
			} else if (
				notificationBadgeRemoved &&
				appearance.notificationBadgeRevision
			) {
				updated = await appearanceApi.deleteNotificationBadge();
				setAppearance(updated);
			}
			setAppName(updated.appName);
			setLogoFile(null);
			setLogoRemoved(false);
			setNotificationBadgeFile(null);
			setNotificationBadgeRemoved(false);
			setStatus({ kind: "success", text: t("saved") });
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						isApiError(error) && error.detail
							? error.detail
							: t("saveError"),
				});
			}
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<div>
			<SettingsSection title={t("preview")} bare>
				<SettingsGroup className="bg-hover/40 p-4 dark:bg-white/[0.02]">
					<div className="flex h-14 items-center gap-3 rounded-[10px] border border-border bg-background px-3.5 dark:border-white/10">
						<div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-[7px]">
							{logoFile ? (
								<ImageFilePreview file={logoFile} />
							) : currentLogoUrl && !logoRemoved ? (
								// eslint-disable-next-line @next/next/no-img-element
								<img
									src={currentLogoUrl}
									alt=""
									className="size-full object-cover"
								/>
							) : (
								// eslint-disable-next-line @next/next/no-img-element
								<img src="/logo.svg" alt="" className="size-7 object-contain" />
							)}
						</div>
						<span className="truncate font-display text-[16px] font-semibold text-foreground">
							{nextAppName}
						</span>
					</div>
				</SettingsGroup>
			</SettingsSection>

			<SettingsSection title={t("identity")}>
				<SettingsRow
					title={t("appName")}
					description={t("appNameDescription", { name: DEFAULT_APP_NAME })}
					htmlFor="instance-app-name"
					control={
						<input
							id="instance-app-name"
							value={appName}
							maxLength={50}
							disabled={isSaving}
							onChange={(event) => {
								setAppName(event.target.value);
							}}
							placeholder={DEFAULT_APP_NAME}
							className={`h-8 w-[240px] max-sm:w-full ${settingsInputClass}`}
						/>
					}
				/>
				<div className="px-4 py-4">
					<ImageUpload
						currentUrl={currentLogoUrl}
						file={logoFile}
						removed={logoRemoved}
						disabled={isSaving}
						label={t("logo")}
						onFileChange={(file) => {
							setLogoFile(file);
							setLogoRemoved(false);
						}}
						onRemove={() => {
							setLogoFile(null);
							setLogoRemoved(true);
						}}
					/>
				</div>
				<div className="px-4 py-4">
					<ImageUpload
						currentUrl={currentNotificationBadgeUrl}
						file={notificationBadgeFile}
						removed={notificationBadgeRemoved}
						disabled={isSaving}
						label={t("badge")}
						accept="image/jpeg,image/png,image/webp"
						hint={t("badgeHint")}
						previewContainerClassName="bg-panel dark:bg-panel"
						previewImageClassName="object-contain p-1 brightness-0 invert"
						onFileChange={(file) => {
							setNotificationBadgeFile(file);
							setNotificationBadgeRemoved(false);
						}}
						onRemove={() => {
							setNotificationBadgeFile(null);
							setNotificationBadgeRemoved(true);
						}}
					/>
				</div>
				<div className="flex flex-wrap items-center gap-2 px-4 py-3">
					<span
						className={`min-w-0 flex-1 text-[12px] font-medium ${
							status?.kind === "error" ? "text-destructive" : "text-success"
						}`}
					>
						{status?.text}
					</span>
					<button
						type="button"
						disabled={!canSave || isSaving}
						onClick={() => {
							void handleSave();
						}}
						className={settingsPrimaryButtonClass}
					>
						{isSaving ? tc("saving") : tc("saveChanges")}
					</button>
				</div>
			</SettingsSection>
		</div>
	);
}

export default function InstanceAppearanceSettings({
	onForbidden,
}: InstanceAppearanceProps) {
	const appearance = useAppearanceStore((state) => state.appearance);
	const isInitialized = useAppearanceStore((state) => state.isInitialized);

	if (!isInitialized) {
		return (
			<div className="h-64 animate-pulse rounded-[12px] border border-border bg-card" />
		);
	}

	return (
		<AppearanceForm
			appearance={appearance}
			onForbidden={onForbidden}
		/>
	);
}
