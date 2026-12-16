"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogButton,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getUsageSettings, updateUsageSettings } from "@/lib/api/resources/usage";
import type { UsageSettings } from "@/types/usage";

export function UsageSettingsDialog({
	open,
	onOpenChange,
	onSaved,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSaved: (settings: UsageSettings) => void;
}) {
	const t = useTranslations("usage.settings");
	const tc = useTranslations("common");
	const [settings, setSettings] = useState<UsageSettings | null>(null);
	const [currency, setCurrency] = useState("EUR");
	const [rate, setRate] = useState("");
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		getUsageSettings()
			.then((loaded) => {
				if (cancelled) return;
				setSettings(loaded);
				setCurrency(loaded.currency);
				setRate(String(loaded.usdRate));
			})
			.catch((error: unknown) => {
				toast.error(getApiErrorMessage(error, t("loadFailed")));
			});
		return () => {
			cancelled = true;
		};
	}, [open, t]);

	const isUsd = currency === "USD";
	const parsedRate = isUsd ? 1 : Number(rate.replace(",", "."));
	const rateValid = Number.isFinite(parsedRate) && parsedRate > 0;

	const handleSave = async () => {
		setSaving(true);
		try {
			const saved = await updateUsageSettings({
				currency,
				usdRate: parsedRate,
			});
			toast.success(t("saved"));
			onSaved(saved);
			onOpenChange(false);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>

				<form
					className="grid gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						void handleSave();
					}}
				>
					<div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
						<div className="grid gap-1.5">
							<Label htmlFor="usage-currency">{t("currency")}</Label>
							<Select
								id="usage-currency"
								value={currency}
								disabled={!settings}
								options={(settings?.supportedCurrencies ?? [currency]).map((code) => ({
									value: code,
									label: code,
								}))}
								onChange={setCurrency}
								className="h-9"
							/>
						</div>
						<div className="grid gap-1.5">
							<Label htmlFor="usage-rate">{t("rate", { currency })}</Label>
							<Input
								id="usage-rate"
								inputMode="decimal"
								value={isUsd ? "1" : rate}
								disabled={isUsd || !settings}
								aria-invalid={!rateValid}
								onChange={(event) => {
									setRate(event.target.value);
								}}
							/>
						</div>
					</div>

					<DialogFooter>
						<DialogButton
							variant="outline"
							onClick={() => {
								onOpenChange(false);
							}}
						>
							{tc("cancel")}
						</DialogButton>
						<DialogButton type="submit" disabled={!settings || saving || !rateValid}>
							{saving ? tc("saving") : tc("save")}
						</DialogButton>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
