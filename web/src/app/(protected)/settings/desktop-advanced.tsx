"use client";

import { Plus, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
	type BackendEnv,
	type BackendEnvState,
	sameEnv,
	shellSettings,
} from "@/lib/desktop-settings";
import { cn } from "@/lib/utils";
import {
	SettingsGroup,
	SettingsRow,
	SettingsSection,
	SettingsSelect,
	settingsButtonClass,
	settingsInputClass,
	settingsPrimaryButtonClass,
} from "./settings-ui";

type T = ReturnType<typeof useTranslations<"settings.advanced">>;

interface Field {
	key: string;
	/** Message id of the title and description. */
	id: "stepLimit" | "maxDuration" | "runHistory" | "checkInterval" | "logLevel";
	defaultValue: string;
	/** Whole number of at least `min`, or one of `options`. */
	min?: number;
	options?: string[];
	unit?: "steps" | "seconds" | "days";
}

const SECTIONS: {
	id: "agents" | "runs" | "triggers" | "diagnostics";
	fields: Field[];
}[] = [
	{
		id: "agents",
		fields: [
			{
				key: "AGENT_RECURSION_LIMIT",
				id: "stepLimit",
				defaultValue: "50",
				min: 3,
				unit: "steps",
			},
		],
	},
	{
		id: "runs",
		fields: [
			{
				key: "RUN_MAX_DURATION_SECONDS",
				id: "maxDuration",
				defaultValue: "1800",
				min: 0,
				unit: "seconds",
			},
			{
				key: "RUN_RETENTION_DAYS",
				id: "runHistory",
				defaultValue: "90",
				min: 1,
				unit: "days",
			},
		],
	},
	{
		id: "triggers",
		fields: [
			{
				key: "TRIGGER_SCAN_INTERVAL_SECONDS",
				id: "checkInterval",
				defaultValue: "20",
				min: 1,
				unit: "seconds",
			},
		],
	},
	{
		id: "diagnostics",
		fields: [
			{
				key: "LOG_LEVEL",
				id: "logLevel",
				defaultValue: "INFO",
				options: ["DEBUG", "INFO", "WARNING", "ERROR"],
			},
		],
	},
];

const FIELDS = SECTIONS.flatMap((section) => section.fields);
const KNOWN_KEYS = new Set(FIELDS.map((field) => field.key));
const KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const DEFAULT_CHOICE = "default";
const RETURN_TO = "/settings?tab=profile&section=advanced";

interface CustomRow {
	id: number;
	key: string;
	value: string;
}

let nextRowId = 0;

function fieldError(field: Field, raw: string, t: T): string | null {
	const value = raw.trim();
	if (!value) return null;
	if (field.options) {
		return field.options.includes(value)
			? null
			: t("errors.oneOf", { options: field.options.join(", ") });
	}
	if (!/^\d+$/.test(value)) return t("errors.wholeNumber");
	if (field.min !== undefined && Number(value) < field.min) {
		return t("errors.atLeast", { min: field.min });
	}
	return null;
}

function customKeyError(row: CustomRow, rows: CustomRow[], t: T): string | null {
	const key = row.key.trim();
	if (!key) return row.value.trim() ? t("errors.nameVariable") : null;
	if (!KEY_PATTERN.test(key)) return t("errors.keyPattern");
	if (KNOWN_KEYS.has(key)) return t("errors.knownKey");
	if (rows.some((other) => other.id !== row.id && other.key.trim() === key)) {
		return t("errors.duplicate");
	}
	return null;
}

function split(saved: BackendEnv): { values: BackendEnv; custom: CustomRow[] } {
	const values: BackendEnv = {};
	const custom: CustomRow[] = [];
	for (const [key, value] of Object.entries(saved)) {
		if (KNOWN_KEYS.has(key)) values[key] = value;
		else custom.push({ id: nextRowId++, key, value });
	}
	return { values, custom };
}

function draftEnv(values: BackendEnv, custom: CustomRow[]): BackendEnv {
	const env: BackendEnv = {};
	for (const field of FIELDS) {
		const value = values[field.key]?.trim();
		if (value) env[field.key] = value;
	}
	for (const row of custom) {
		const key = row.key.trim();
		const value = row.value.trim();
		if (key && value) env[key] = value;
	}
	return env;
}

/**
 * Settings › Advanced, desktop app only: environment variables for the local
 * server, grouped by what they tune, plus any other variable by name.
 */
export default function DesktopAdvancedSettings() {
	const t = useTranslations("settings.advanced");
	const tc = useTranslations("common");
	const shell = useMemo(() => shellSettings(), []);
	const [state, setState] = useState<BackendEnvState | null | undefined>(undefined);
	const [values, setValues] = useState<BackendEnv>({});
	const [custom, setCustom] = useState<CustomRow[]>([]);
	const [saving, setSaving] = useState(false);
	const [restarting, setRestarting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const load = (saved: BackendEnv) => {
		const next = split(saved);
		setValues(next.values);
		setCustom(next.custom);
	};

	useEffect(() => {
		if (!shell) {
			setState(null);
			return;
		}
		let cancelled = false;
		shell
			.get()
			.then((loaded) => {
				if (cancelled) return;
				setState(loaded);
				if (!loaded) return;
				const next = split(loaded.saved);
				setValues(next.values);
				setCustom(next.custom);
			})
			.catch(() => {
				if (!cancelled) setState(null);
			});
		return () => {
			cancelled = true;
		};
	}, [shell]);

	if (state === undefined) {
		return <div className="h-40 animate-pulse rounded-[12px] border border-border bg-card" />;
	}
	if (state === null || !shell) {
		return (
			<div className="rounded-[12px] border border-dashed border-input px-5 py-8 text-center text-[13px] font-medium text-meta dark:border-white/15 dark:text-panel-dim">
				{t("updateRequired")}
			</div>
		);
	}

	const draft = draftEnv(values, custom);
	const dirty = !sameEnv(draft, state.saved);
	const pendingRestart = !sameEnv(state.saved, state.applied);
	const invalid =
		FIELDS.some((field) => fieldError(field, values[field.key] ?? "", t)) ||
		custom.some((row) => customKeyError(row, custom, t));

	const save = async () => {
		setSaving(true);
		setError(null);
		try {
			const result = await shell.save(draft);
			if (!result) setError(t("saveError"));
			else if ("error" in result) setError(result.error);
			else {
				setState({ ...state, saved: result.saved });
				load(result.saved);
			}
		} catch {
			setError(t("saveError"));
		} finally {
			setSaving(false);
		}
	};

	const restart = async () => {
		setRestarting(true);
		setError(null);
		try {
			if (!(await shell.restart(RETURN_TO))) {
				setError(t("restartError"));
				setRestarting(false);
			}
		} catch {
			setError(t("restartError"));
			setRestarting(false);
		}
	};

	const setValue = (key: string, value: string) => {
		setValues((current) => ({ ...current, [key]: value }));
	};
	const updateRow = (id: number, patch: Partial<CustomRow>) => {
		setCustom((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	};

	return (
		<>
			{(dirty || pendingRestart || error) && (
				<SettingsGroup className="mb-8">
					<SettingsRow
						title={
							dirty
								? t("banner.unsaved")
								: pendingRestart
									? t("banner.restartTitle")
									: t("banner.notSaved")
						}
						description={
							error ??
							(dirty
								? t("banner.unsavedDescription")
								: pendingRestart
									? t("banner.restartDescription")
									: undefined)
						}
						descriptionTone={error ? "error" : "default"}
						control={
							dirty ? (
								<>
									<button
										type="button"
										className={settingsButtonClass}
										disabled={saving}
										onClick={() => {
											load(state.saved);
											setError(null);
										}}
									>
										{t("banner.discard")}
									</button>
									<button
										type="button"
										className={settingsPrimaryButtonClass}
										disabled={saving || invalid}
										onClick={() => {
											void save();
										}}
									>
										{saving ? tc("saving") : tc("save")}
									</button>
								</>
							) : pendingRestart ? (
								<button
									type="button"
									className={settingsPrimaryButtonClass}
									disabled={restarting}
									onClick={() => {
										void restart();
									}}
								>
									<RotateCw className={cn(restarting && "animate-spin")} />
									{restarting ? t("banner.restarting") : t("banner.restart")}
								</button>
							) : undefined
						}
					/>
				</SettingsGroup>
			)}

			{SECTIONS.map((section) => (
				<SettingsSection key={section.id} title={t(`sections.${section.id}`)}>
					{section.fields.map((field) => {
						const id = `advanced-${field.key}`;
						const value = values[field.key] ?? "";
						const problem = fieldError(field, value, t);
						const title = t(`fields.${field.id}.title`);
						return (
							<SettingsRow
								key={field.key}
								htmlFor={field.options ? undefined : id}
								title={title}
								descriptionTone={problem ? "error" : "default"}
								description={
									<>
										{problem ?? t(`fields.${field.id}.description`)}
										<span className="mt-1 block font-mono text-[11px] text-meta dark:text-panel-dim">
											{field.key}
										</span>
									</>
								}
								control={
									field.options ? (
										<SettingsSelect
											id={id}
											aria-label={title}
											value={value || DEFAULT_CHOICE}
											onChange={(next) => {
												setValue(field.key, next === DEFAULT_CHOICE ? "" : next);
											}}
											options={[
												{
													value: DEFAULT_CHOICE,
													label: t("defaultOption", { value: field.defaultValue }),
												},
												...field.options.map((option) => ({
													value: option,
													label: option,
												})),
											]}
											className="w-[160px]"
										/>
									) : (
										<>
											<input
												id={id}
												inputMode="numeric"
												value={value}
												placeholder={field.defaultValue}
												aria-invalid={problem ? true : undefined}
												onChange={(event) => {
													setValue(field.key, event.target.value);
												}}
												className={cn(
													settingsInputClass,
													"w-[110px] text-right font-mono",
													problem && "border-destructive",
												)}
											/>
											{field.unit && (
												<span className="min-w-9 whitespace-nowrap text-[12px] text-meta dark:text-panel-dim">
													{t(`units.${field.unit}`)}
												</span>
											)}
										</>
									)
								}
							/>
						);
					})}
				</SettingsSection>
			))}

			<SettingsSection
				title={t("other.title")}
				description={t("other.description")}
				actions={
					<button
						type="button"
						className={settingsButtonClass}
						onClick={() => {
							setCustom((rows) => [...rows, { id: nextRowId++, key: "", value: "" }]);
						}}
					>
						<Plus />
						{t("other.add")}
					</button>
				}
				bare={custom.length === 0}
			>
				{custom.length === 0 ? (
					<div className="rounded-[12px] border border-dashed border-input px-5 py-6 text-center text-[12.5px] text-meta dark:border-white/15 dark:text-panel-dim">
						{t("other.empty")}
					</div>
				) : (
					custom.map((row) => {
						const problem = customKeyError(row, custom, t);
						return (
							<div key={row.id} className="px-4 py-3">
								<div className="flex items-center gap-2">
									<input
										value={row.key}
										placeholder={t("other.namePlaceholder")}
										aria-label={t("other.nameLabel")}
										aria-invalid={problem ? true : undefined}
										spellCheck={false}
										onChange={(event) => {
											updateRow(row.id, { key: event.target.value.toUpperCase() });
										}}
										className={cn(
											settingsInputClass,
											"w-[40%] font-mono",
											problem && "border-destructive",
										)}
									/>
									<input
										value={row.value}
										placeholder={t("other.valuePlaceholder")}
										aria-label={
											row.key
												? t("other.valueOf", { name: row.key })
												: t("other.valueOfVariable")
										}
										spellCheck={false}
										onChange={(event) => {
											updateRow(row.id, { value: event.target.value });
										}}
										className={cn(settingsInputClass, "min-w-0 flex-1 font-mono")}
									/>
									<button
										type="button"
										aria-label={
											row.key
												? t("other.remove", { name: row.key })
												: t("other.removeVariable")
										}
										onClick={() => {
											setCustom((rows) => rows.filter((other) => other.id !== row.id));
										}}
										className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-meta transition-colors hover:bg-hover hover:text-destructive"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
								{problem && (
									<p className="mt-1.5 text-[12px] text-destructive">{problem}</p>
								)}
							</div>
						);
					})
				)}
			</SettingsSection>
		</>
	);
}
