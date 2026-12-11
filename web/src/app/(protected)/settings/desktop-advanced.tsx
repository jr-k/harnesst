"use client";

import { Plus, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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

interface Field {
	key: string;
	title: string;
	description: string;
	defaultValue: string;
	/** Whole number of at least `min`, or one of `options`. */
	min?: number;
	options?: string[];
	unit?: string;
}

const SECTIONS: { title: string; description?: string; fields: Field[] }[] = [
	{
		title: "Agents",
		fields: [
			{
				key: "AGENT_RECURSION_LIMIT",
				title: "Step limit",
				description:
					"Steps an agent may take in one turn, about half of them tool calls. Past it, the agent stops and asks you to continue.",
				defaultValue: "50",
				min: 3,
				unit: "steps",
			},
		],
	},
	{
		title: "Runs",
		fields: [
			{
				key: "RUN_MAX_DURATION_SECONDS",
				title: "Maximum run duration",
				description: "A run still going after this is stopped. 0 means no limit.",
				defaultValue: "1800",
				min: 0,
				unit: "s",
			},
			{
				key: "RUN_RETENTION_DAYS",
				title: "Run history",
				description: "How long finished runs are kept.",
				defaultValue: "90",
				min: 1,
				unit: "days",
			},
		],
	},
	{
		title: "Triggers",
		fields: [
			{
				key: "TRIGGER_SCAN_INTERVAL_SECONDS",
				title: "Check interval",
				description: "How often scheduled triggers are checked: one may fire up to this late.",
				defaultValue: "20",
				min: 1,
				unit: "s",
			},
		],
	},
	{
		title: "Diagnostics",
		fields: [
			{
				key: "LOG_LEVEL",
				title: "Server log level",
				description: "How much the local server writes to backend.log.",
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

function fieldError(field: Field, raw: string): string | null {
	const value = raw.trim();
	if (!value) return null;
	if (field.options) {
		return field.options.includes(value) ? null : `One of ${field.options.join(", ")}.`;
	}
	if (!/^\d+$/.test(value)) return "Enter a whole number.";
	if (field.min !== undefined && Number(value) < field.min) return `At least ${field.min}.`;
	return null;
}

function customKeyError(row: CustomRow, rows: CustomRow[]): string | null {
	const key = row.key.trim();
	if (!key) return row.value.trim() ? "Name the variable." : null;
	if (!KEY_PATTERN.test(key)) return "Capital letters, digits and underscores only.";
	if (KNOWN_KEYS.has(key)) return "Set it in its section above.";
	if (rows.some((other) => other.id !== row.id && other.key.trim() === key)) {
		return "Listed twice.";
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
				Update Harnesst to change these settings here.
			</div>
		);
	}

	const draft = draftEnv(values, custom);
	const dirty = !sameEnv(draft, state.saved);
	const pendingRestart = !sameEnv(state.saved, state.applied);
	const invalid =
		FIELDS.some((field) => fieldError(field, values[field.key] ?? "")) ||
		custom.some((row) => customKeyError(row, custom));

	const save = async () => {
		setSaving(true);
		setError(null);
		try {
			const result = await shell.save(draft);
			if (!result) setError("Harnesst could not save these settings.");
			else if ("error" in result) setError(result.error);
			else {
				setState({ ...state, saved: result.saved });
				load(result.saved);
			}
		} catch {
			setError("Harnesst could not save these settings.");
		} finally {
			setSaving(false);
		}
	};

	const restart = async () => {
		setRestarting(true);
		setError(null);
		try {
			if (!(await shell.restart(RETURN_TO))) {
				setError("Harnesst could not restart the local server.");
				setRestarting(false);
			}
		} catch {
			setError("Harnesst could not restart the local server.");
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
								? "Unsaved changes"
								: pendingRestart
									? "Restart the local server to apply your changes"
									: "Not saved"
						}
						description={
							error ??
							(dirty
								? "Saved settings apply the next time the local server starts."
								: pendingRestart
									? "Running conversations are interrupted. The app reopens on this page."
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
										Discard
									</button>
									<button
										type="button"
										className={settingsPrimaryButtonClass}
										disabled={saving || invalid}
										onClick={() => {
											void save();
										}}
									>
										{saving ? "Saving…" : "Save"}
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
									{restarting ? "Restarting…" : "Restart now"}
								</button>
							) : undefined
						}
					/>
				</SettingsGroup>
			)}

			{SECTIONS.map((section) => (
				<SettingsSection
					key={section.title}
					title={section.title}
					description={section.description}
				>
					{section.fields.map((field) => {
						const id = `advanced-${field.key}`;
						const value = values[field.key] ?? "";
						const problem = fieldError(field, value);
						return (
							<SettingsRow
								key={field.key}
								htmlFor={field.options ? undefined : id}
								title={field.title}
								descriptionTone={problem ? "error" : "default"}
								description={
									<>
										{problem ?? field.description}
										<span className="mt-1 block font-mono text-[11px] text-meta dark:text-panel-dim">
											{field.key}
										</span>
									</>
								}
								control={
									field.options ? (
										<SettingsSelect
											id={id}
											aria-label={field.title}
											value={value || DEFAULT_CHOICE}
											onChange={(next) => {
												setValue(field.key, next === DEFAULT_CHOICE ? "" : next);
											}}
											options={[
												{
													value: DEFAULT_CHOICE,
													label: `Default (${field.defaultValue})`,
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
												<span className="w-9 text-[12px] text-meta dark:text-panel-dim">
													{field.unit}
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
				title="Other variables"
				description="Any other setting the server reads from its environment. Empty values are ignored."
				actions={
					<button
						type="button"
						className={settingsButtonClass}
						onClick={() => {
							setCustom((rows) => [...rows, { id: nextRowId++, key: "", value: "" }]);
						}}
					>
						<Plus />
						Add variable
					</button>
				}
				bare={custom.length === 0}
			>
				{custom.length === 0 ? (
					<div className="rounded-[12px] border border-dashed border-input px-5 py-6 text-center text-[12.5px] text-meta dark:border-white/15 dark:text-panel-dim">
						No other variables.
					</div>
				) : (
					custom.map((row) => {
						const problem = customKeyError(row, custom);
						return (
							<div key={row.id} className="px-4 py-3">
								<div className="flex items-center gap-2">
									<input
										value={row.key}
										placeholder="NAME"
										aria-label="Variable name"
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
										placeholder="value"
										aria-label={`Value of ${row.key || "the variable"}`}
										spellCheck={false}
										onChange={(event) => {
											updateRow(row.id, { value: event.target.value });
										}}
										className={cn(settingsInputClass, "min-w-0 flex-1 font-mono")}
									/>
									<button
										type="button"
										aria-label={`Remove ${row.key || "variable"}`}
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
