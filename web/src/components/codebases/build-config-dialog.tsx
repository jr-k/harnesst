"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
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
import { Select } from "@/components/ui/select";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getCodebaseDetectedBuild } from "@/lib/api/resources/codebases";
import { cn } from "@/lib/utils";
import { useCodebasesStore } from "@/stores/codebases-store";
import type {
	BuildRuntime,
	CodebaseBuildConfig,
	CodebaseBuildSuggestions,
} from "@/types/codebases";

const LABEL = "mb-1.5 block text-[11px] font-semibold text-label dark:text-muted-foreground";
const INPUT =
	"w-full min-w-0 rounded-[9px] border border-input bg-card px-3 font-mono text-[12.5px] text-foreground outline-none placeholder:font-sans placeholder:text-meta focus:border-brand";
const HINT = "mt-1.5 text-[11.5px] leading-[17px] text-meta";

const RUNTIMES: BuildRuntime[] = ["dockerfile", "compose", "commands"];

interface Form {
	runtime: BuildRuntime;
	buildCommand: string;
	previewCommand: string;
	previewPort: string;
	outputDir: string;
	dockerfile: string;
	dockerContext: string;
	composeFile: string;
	composeService: string;
	containerPort: string;
}

const text = (value: string | number | null | undefined) =>
	value === null || value === undefined ? "" : String(value);

function formFrom(config: CodebaseBuildConfig): Form {
	return {
		runtime: config.runtime,
		buildCommand: text(config.buildCommand),
		previewCommand: text(config.previewCommand),
		previewPort: text(config.previewPort),
		outputDir: text(config.outputDir),
		dockerfile: text(config.dockerfile),
		dockerContext: text(config.dockerContext),
		composeFile: text(config.composeFile),
		composeService: text(config.composeService),
		containerPort: text(config.containerPort),
	};
}

/** Fill the Docker fields left empty with what the repository suggests. */
function withSuggestions(form: Form, suggestions: CodebaseBuildSuggestions): Form {
	const docker = suggestions.dockerfile;
	const compose = suggestions.compose;
	const port = form.runtime === "compose" ? compose?.containerPort : docker?.containerPort;
	return {
		...form,
		dockerfile: form.dockerfile || text(docker?.dockerfile),
		dockerContext: form.dockerContext || text(docker?.dockerContext),
		composeFile: form.composeFile || text(compose?.composeFile),
		composeService: form.composeService || text(compose?.composeService),
		containerPort: form.containerPort || text(port),
	};
}

function parsePort(value: string): number | null | undefined {
	if (!value.trim()) return null;
	const port = Number(value);
	return Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined;
}

export function BuildConfigDialog({
	open,
	onOpenChange,
	codebaseId,
	threadId,
	config,
	detected,
	onSaved,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	codebaseId: string;
	threadId?: string | null;
	config: CodebaseBuildConfig;
	/** `config` comes from the repository's files, not from a saved setting. */
	detected: boolean;
	onSaved: () => void;
}) {
	const t = useTranslations("code.build.config");
	const tc = useTranslations("common");
	const updateCodebase = useCodebasesStore((state) => state.updateCodebase);
	const [form, setForm] = useState<Form>(() => formFrom(config));
	const [suggestions, setSuggestions] = useState<CodebaseBuildSuggestions | null>(null);
	const [saving, setSaving] = useState(false);
	// The state is polled: a fresh `config` must not wipe what is being typed.
	const configRef = useRef(config);
	useEffect(() => {
		configRef.current = config;
	}, [config]);

	useEffect(() => {
		if (!open) return;
		setForm(formFrom(configRef.current));
		setSuggestions(null);
		let cancelled = false;
		getCodebaseDetectedBuild(codebaseId, threadId).then(
			(found) => {
				if (cancelled) return;
				setSuggestions(found);
				setForm((current) => withSuggestions(current, found));
			},
			() => {
				if (!cancelled) setSuggestions(null);
			},
		);
		return () => {
			cancelled = true;
		};
	}, [open, codebaseId, threadId]);

	const set = <K extends keyof Form>(key: K, value: Form[K]) => {
		setForm((current) => ({ ...current, [key]: value }));
	};

	const chooseRuntime = (runtime: BuildRuntime) => {
		setForm((current) => {
			const next = { ...current, runtime };
			if (!suggestions) return next;
			// The container port belongs to the runtime's own file.
			const port =
				runtime === "compose"
					? suggestions.compose?.containerPort
					: runtime === "dockerfile"
						? suggestions.dockerfile?.containerPort
						: null;
			return withSuggestions(
				{ ...next, containerPort: text(port) || current.containerPort },
				suggestions,
			);
		});
	};

	const previewPort = parsePort(form.previewPort);
	const containerPort = parsePort(form.containerPort);
	const valid = previewPort !== undefined && containerPort !== undefined;
	const commands = suggestions?.commands;

	const save = async (value: CodebaseBuildConfig | null) => {
		setSaving(true);
		try {
			await updateCodebase(codebaseId, { buildConfig: value });
			toast.success(t("saved"));
			onSaved();
			onOpenChange(false);
		} catch (error) {
			toast.error(getApiErrorMessage(error, t("saveFailed")));
		} finally {
			setSaving(false);
		}
	};

	const serviceOptions = (suggestions?.composeServices ?? []).map((name) => ({
		value: name,
		label: name,
	}));

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>
						{detected ? t("descriptionDetected") : t("description")}
					</DialogDescription>
				</DialogHeader>

				<div>
					<span className={LABEL}>{t("runtime")}</span>
					<div className="flex gap-0.5 rounded-[9px] bg-hover/70 p-0.5 dark:bg-white/[0.04]">
						{RUNTIMES.map((runtime) => {
							const missing =
								suggestions !== null && runtime !== "commands" && suggestions[runtime] === null;
							return (
								<button
									key={runtime}
									type="button"
									aria-pressed={form.runtime === runtime}
									onClick={() => {
										chooseRuntime(runtime);
									}}
									className={cn(
										"h-8 flex-1 cursor-pointer rounded-[7px] px-2 text-[12.5px] font-medium transition-colors",
										form.runtime === runtime
											? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:bg-white/[0.12]"
											: "text-meta hover:text-foreground",
										missing && form.runtime !== runtime && "opacity-60",
									)}
								>
									{t(`runtimes.${runtime}`)}
								</button>
							);
						})}
					</div>
					<p className={HINT}>{t(`runtimeHints.${form.runtime}`)}</p>
				</div>

				{form.runtime === "dockerfile" && (
					<div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
						<label className="block">
							<span className={LABEL}>{t("dockerfile")}</span>
							<input
								value={form.dockerfile}
								onChange={(event) => {
									set("dockerfile", event.target.value);
								}}
								placeholder="Dockerfile"
								className={`${INPUT} h-10`}
							/>
						</label>
						<label className="block">
							<span className={LABEL}>{t("dockerContext")}</span>
							<input
								value={form.dockerContext}
								onChange={(event) => {
									set("dockerContext", event.target.value);
								}}
								placeholder="."
								className={`${INPUT} h-10`}
							/>
						</label>
					</div>
				)}

				{form.runtime === "compose" && (
					<div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
						<label className="block">
							<span className={LABEL}>{t("composeFile")}</span>
							<input
								value={form.composeFile}
								onChange={(event) => {
									set("composeFile", event.target.value);
								}}
								placeholder="compose.yaml"
								className={`${INPUT} h-10`}
							/>
						</label>
						<div>
							<span className={LABEL}>{t("composeService")}</span>
							{serviceOptions.length > 0 ? (
								<Select
									value={form.composeService}
									options={serviceOptions}
									placeholder={t("composeServicePlaceholder")}
									aria-label={t("composeService")}
									onChange={(value) => {
										set("composeService", value);
									}}
								/>
							) : (
								<input
									value={form.composeService}
									onChange={(event) => {
										set("composeService", event.target.value);
									}}
									placeholder="web"
									className={`${INPUT} h-10`}
								/>
							)}
						</div>
					</div>
				)}

				{form.runtime !== "commands" && (
					<label className="block">
						<span className={LABEL}>{t("containerPort")}</span>
						<input
							inputMode="numeric"
							value={form.containerPort}
							onChange={(event) => {
								set("containerPort", event.target.value.replace(/[^0-9]/g, ""));
							}}
							placeholder="3000"
							className={`${INPUT} h-10 max-w-40`}
						/>
						<p className={HINT}>{t("containerPortHint")}</p>
					</label>
				)}

				{form.runtime === "commands" && (
					<>
						<label className="block">
							<span className={LABEL}>{t("buildCommand")}</span>
							<textarea
								rows={2}
								value={form.buildCommand}
								onChange={(event) => {
									set("buildCommand", event.target.value);
								}}
								placeholder={commands?.buildCommand ?? "npm ci && npm run build"}
								className={`${INPUT} resize-none py-2 leading-5`}
							/>
						</label>
						<label className="block">
							<span className={LABEL}>{t("previewCommand")}</span>
							<textarea
								rows={2}
								value={form.previewCommand}
								onChange={(event) => {
									set("previewCommand", event.target.value);
								}}
								placeholder={
									commands?.previewCommand ?? "npx vite preview --host 0.0.0.0 --port $PORT"
								}
								className={`${INPUT} resize-none py-2 leading-5`}
							/>
							<p className={HINT}>{t("previewHint")}</p>
						</label>
						<div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
							<label className="block">
								<span className={LABEL}>{t("previewPort")}</span>
								<input
									inputMode="numeric"
									value={form.previewPort}
									onChange={(event) => {
										set("previewPort", event.target.value.replace(/[^0-9]/g, ""));
									}}
									placeholder={t("previewPortPlaceholder")}
									className={`${INPUT} h-10`}
								/>
							</label>
							<label className="block">
								<span className={LABEL}>{t("outputDir")}</span>
								<input
									value={form.outputDir}
									onChange={(event) => {
										set("outputDir", event.target.value);
									}}
									placeholder={commands?.outputDir ?? "dist"}
									className={`${INPUT} h-10`}
								/>
							</label>
						</div>
					</>
				)}

				<DialogFooter className="flex-wrap">
					{!detected && (
						<DialogButton
							variant="outline"
							disabled={saving}
							className="mr-auto"
							onClick={() => {
								void save(null);
							}}
						>
							{t("useDetected")}
						</DialogButton>
					)}
					<DialogButton
						variant="outline"
						onClick={() => {
							onOpenChange(false);
						}}
					>
						{tc("cancel")}
					</DialogButton>
					<DialogButton
						disabled={saving || !valid}
						onClick={() => {
							void save({
								runtime: form.runtime,
								buildCommand: form.buildCommand.trim() || null,
								previewCommand: form.previewCommand.trim() || null,
								previewPort: previewPort ?? null,
								outputDir: form.outputDir.trim() || null,
								dockerfile: form.dockerfile.trim() || null,
								dockerContext: form.dockerContext.trim() || null,
								composeFile: form.composeFile.trim() || null,
								composeService: form.composeService.trim() || null,
								containerPort: containerPort ?? null,
							});
						}}
					>
						{saving ? tc("saving") : tc("saveChanges")}
					</DialogButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
