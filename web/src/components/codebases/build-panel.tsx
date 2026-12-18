"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ArrowLeft,
	ArrowUpRight,
	CheckCircle2,
	Container,
	Download,
	Ellipsis,
	Loader2,
	MonitorPlay,
	Package,
	Play,
	RotateCw,
	ScrollText,
	Settings2,
	Sparkles,
	Square,
	TriangleAlert,
	Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { relativeTime } from "@/app/(protected)/skills/lib/relative-time";
import { GitHubLogo } from "@/components/github-logo";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, type DropdownItem } from "@/components/ui/dropdown-menu";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	codebaseBuildOutputUrl,
	codebaseReleaseAssetUrl,
	getCodebaseBuild,
	getCodebaseReleases,
	runCodebaseBuildAction,
	type CodebaseBuildAction,
} from "@/lib/api/resources/codebases";
import { cn } from "@/lib/utils";
import type {
	CodebaseBuildConfig,
	CodebaseBuildState,
	CodebaseComposeService,
	CodebaseDockerStatus,
	CodebaseRelease,
	CodebaseReleases,
} from "@/types/codebases";
import { BuildConfigDialog } from "./build-config-dialog";
import { usePolled } from "./use-polled";

const BUSY_POLL_MS = 3_000;
const IDLE_POLL_MS = 15_000;
const RELEASES_POLL_MS = 120_000;
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
// What a "fix it" request quotes of a failed preview's log.
const FIX_LOG_LINES = 60;

/** Where the browser loads a preview: its own origin, `p--{token}.<host>`,
 * so the code it runs never reaches the app's session. `*.localhost` always
 * resolves to this computer; another host needs a wildcard DNS entry. */
function previewUrl(token: string): string {
	const { protocol, hostname, port } = window.location;
	const loopback = hostname === "127.0.0.1" || hostname === "[::1]";
	const base = loopback ? "localhost" : hostname;
	return `${protocol}//p--${token}.${base}${port ? `:${port}` : ""}/`;
}

function formatSize(bytes: number | null): string | null {
	if (bytes === null) return null;
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function logTail(log: string): string {
	return log.replace(ANSI, "").trimEnd().split("\n").slice(-FIX_LOG_LINES).join("\n");
}

/** What the simple view tells someone who does not care how it runs. */
type Phase = "live" | "starting" | "failed" | "stopped" | "empty" | "docker";

export function BuildPanel({
	codebaseId,
	threadId,
	running,
	revision,
	canAct,
	canConfigure,
	onAskAgent,
	className,
}: {
	codebaseId: string;
	threadId?: string | null;
	/** The agent is working: the panel polls faster. */
	running: boolean;
	/** Changes when the working copy does: a run that changed it restarts
	 * the preview once it is over. */
	revision?: string;
	/** The viewer may run builds and previews in this working copy. */
	canAct: boolean;
	/** The viewer may change the codebase's build settings. */
	canConfigure: boolean;
	/** Puts a request in the conversation's composer. */
	onAskAgent?: (text: string) => void;
	className?: string;
}) {
	const t = useTranslations("code.build");
	const [pending, setPending] = useState<CodebaseBuildAction | null>(null);
	const [technical, setTechnical] = useState(false);
	const [configuring, setConfiguring] = useState(false);
	const [releasesOpen, setReleasesOpen] = useState(false);
	const [frameKey, setFrameKey] = useState(0);

	const [busy, setBusy] = useState(false);
	const state = usePolled<CodebaseBuildState>(
		() => getCodebaseBuild(codebaseId, threadId),
		busy || running,
		[codebaseId, threadId],
		{ busy: BUSY_POLL_MS, idle: IDLE_POLL_MS },
	);
	const data = state.data;
	const build = data?.build;
	const preview = data?.preview;
	useEffect(() => {
		setBusy(build?.status === "running" || preview?.status === "starting");
	}, [build?.status, preview?.status]);

	const url = useMemo(() => (preview?.token ? previewUrl(preview.token) : null), [preview?.token]);
	const reload = state.reload;
	// Why the last start was refused (a missing file, a bad setting): the
	// simple view shows it as a failed preview the agent can fix.
	const [startError, setStartError] = useState<string | null>(null);

	const act = useCallback(
		async (action: CodebaseBuildAction, { quiet = false } = {}) => {
			setPending(action);
			try {
				await runCodebaseBuildAction(codebaseId, action, threadId);
				if (action.startsWith("preview")) setStartError(null);
				reload();
			} catch (error) {
				const message = getApiErrorMessage(error, t("actionFailed"));
				if (action === "preview") setStartError(message);
				if (quiet) reload();
				else toast.error(message);
			} finally {
				setPending(null);
			}
		},
		[codebaseId, threadId, reload, t],
	);

	// The user stopped the preview: nothing starts it again behind their back.
	const userStopped = useRef(false);
	const autoStarted = useRef(false);
	const config = data?.available ? data.config : null;
	const docker = config !== null && config.runtime !== "commands";
	const dockerDown = docker && data?.docker?.available === false;
	const canPreview = config
		? docker
			? config.containerPort !== null
			: Boolean(config.previewCommand)
		: false;

	useEffect(() => {
		if (autoStarted.current || !data?.available || !canAct) return;
		autoStarted.current = true;
		if (preview?.status === "stopped" && canPreview && !dockerDown) {
			void act("preview", { quiet: true });
		}
	}, [data?.available, canAct, preview?.status, canPreview, dockerDown, act]);

	// The working copy as a run found it; once the run is over and the copy
	// differs, the preview restarts on the new code.
	const runStart = useRef<string | null>(running ? (revision ?? null) : null);
	const wasRunning = useRef(running);
	const [restartUnless, setRestartUnless] = useState<string | null>(null);
	useEffect(() => {
		if (running && !wasRunning.current) {
			runStart.current = revision ?? null;
			setRestartUnless(null);
		} else if (!running && wasRunning.current && runStart.current !== null) {
			setRestartUnless(runStart.current);
			runStart.current = null;
		}
		wasRunning.current = running;
	}, [running, revision]);
	useEffect(() => {
		if (restartUnless === null || running || revision === restartUnless) return;
		setRestartUnless(null);
		if (canAct && !userStopped.current) void act("preview", { quiet: true });
	}, [restartUnless, running, revision, canAct, act]);

	if (state.loading && !data) {
		return (
			<div className={cn("flex flex-1 items-center justify-center", className)}>
				<Loader2 className="size-4 animate-spin text-meta" />
			</div>
		);
	}
	if (!data?.available || !config) {
		return (
			<div className={cn("flex flex-1 items-center justify-center px-6 py-10", className)}>
				<p className="max-w-80 text-center text-[12.5px] leading-5 text-meta">
					{state.error ?? data?.reason ?? t("unavailable")}
				</p>
			</div>
		);
	}

	const previewActive = preview?.status === "running" || preview?.status === "starting";
	const phase: Phase =
		dockerDown && !previewActive
			? "docker"
			: preview?.status === "running" && url
				? "live"
				: preview?.status === "starting" || pending === "preview"
					? "starting"
					: preview?.status === "failed" || (startError && canPreview)
						? "failed"
						: canPreview
							? "stopped"
							: "empty";

	const start = () => {
		userStopped.current = false;
		void act("preview");
	};
	const stop = () => {
		userStopped.current = true;
		void act("preview/stop");
	};

	const menu: DropdownItem[] = [
		...(canAct && (canPreview || previewActive)
			? [
					{
						label: previewActive ? t("simple.restart") : t("simple.start"),
						icon: previewActive ? <RotateCw /> : <Play />,
						onClick: start,
					},
				]
			: []),
		...(canAct && previewActive
			? [{ label: t("simple.stop"), icon: <Square />, onClick: stop }]
			: []),
		{
			label: t("simple.details"),
			icon: <ScrollText />,
			onClick: () => {
				setTechnical(true);
			},
		},
		{
			label: t("releases"),
			icon: <Package />,
			onClick: () => {
				setReleasesOpen(true);
			},
		},
		...(canConfigure
			? [
					{
						label: t("simple.settings"),
						icon: <Settings2 />,
						onClick: () => {
							setConfiguring(true);
						},
					},
				]
			: []),
	];

	return (
		<div className={cn("flex min-h-0 flex-1 flex-col", className)}>
			{technical ? (
				<DetailsView
					codebaseId={codebaseId}
					threadId={threadId}
					data={data}
					config={config}
					phase={phase}
					log={preview?.status === "failed" ? preview.log : (startError ?? "")}
					canAct={canAct}
					canConfigure={canConfigure}
					onStart={start}
					onStop={stop}
					onAskAgent={onAskAgent}
					onConfigure={() => {
						setConfiguring(true);
					}}
					onBack={() => {
						setTechnical(false);
					}}
				/>
			) : (
				<div className="flex h-11 shrink-0 items-center gap-1 border-b border-hairline pl-3 pr-2">
					<p className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-meta">
						{phase === "starting" && <Loader2 className="size-3 shrink-0 animate-spin" />}
						<span className="truncate">
							{phase === "live"
								? running
									? t("simple.updatingAfterRun")
									: t("simple.live")
								: t(`simple.status.${phase}`)}
						</span>
					</p>
					{phase === "live" && url && (
						<>
							<IconButton
								label={t("reload")}
								icon={RotateCw}
								onClick={() => {
									setFrameKey((value) => value + 1);
								}}
							/>
							<a
								href={url}
								target="_blank"
								rel="noreferrer"
								aria-label={t("openPreview")}
								title={t("openPreview")}
								className="flex size-7 items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground"
							>
								<ArrowUpRight className="size-3.5" />
							</a>
						</>
					)}
					<DropdownMenu
						align="end"
						trigger={
							<button
								type="button"
								aria-label={t("simple.more")}
								title={t("simple.more")}
								className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground"
							>
								<Ellipsis className="size-3.5" />
							</button>
						}
						items={menu}
					/>
				</div>
			)}

			{phase === "live"
				? url && (
						<iframe
							key={`${preview?.token}:${frameKey}`}
							src={url}
							title={t("previewTitle")}
							sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
							className={cn("min-h-0 w-full flex-1 bg-white", technical && "hidden")}
						/>
					)
				: !technical && (
						<PreviewState
							phase={phase}
							docker={data.docker}
							log={preview?.status === "failed" ? preview.log : (startError ?? "")}
							canAct={canAct}
							onStart={start}
							onAskAgent={onAskAgent}
							onDetails={() => {
								setTechnical(true);
							}}
						/>
					)}

			<BuildConfigDialog
				open={configuring}
				onOpenChange={setConfiguring}
				codebaseId={codebaseId}
				threadId={threadId}
				config={config}
				detected={data.detected}
				onSaved={state.reload}
			/>
			<ReleasesDialog codebaseId={codebaseId} open={releasesOpen} onOpenChange={setReleasesOpen} />
		</div>
	);
}

function PreviewState({
	phase,
	docker,
	log,
	canAct,
	onStart,
	onAskAgent,
	onDetails,
}: {
	phase: Exclude<Phase, "live">;
	docker: CodebaseDockerStatus | null | undefined;
	log: string;
	canAct: boolean;
	onStart: () => void;
	onAskAgent?: (text: string) => void;
	onDetails: () => void;
}) {
	const t = useTranslations("code.build");
	const Icon = {
		starting: Loader2,
		failed: TriangleAlert,
		stopped: MonitorPlay,
		empty: Sparkles,
		docker: Container,
	}[phase];
	const text =
		phase === "docker"
			? t(docker?.problem === "sandbox_disabled" ? "docker.sandboxDisabled" : "docker.notRunning")
			: phase === "failed"
				? explainFailure(log, t)
				: t(`simple.hint.${phase}`);
	const tail = phase === "failed" ? logTail(log) : "";
	return (
		<div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 py-10 text-center">
			<Icon
				className={cn(
					"size-5 text-meta",
					phase === "starting" && "animate-spin",
					phase === "failed" && "text-amber-600 dark:text-amber-400",
				)}
			/>
			<h3 className="mt-3 text-[14px] font-semibold text-foreground">
				{t(`simple.title.${phase}`)}
			</h3>
			<p className="mt-1.5 max-w-80 text-[12.5px] leading-5 text-meta">{text}</p>
			<div className="mt-4 flex flex-wrap items-center justify-center gap-2">
				{phase === "failed" && onAskAgent && (
					<ToolbarButton
						primary
						icon={Wrench}
						label={t("simple.askFix")}
						onClick={() => {
							onAskAgent(tail ? t("simple.fixPrompt", { log: tail }) : t("simple.fixPromptNoLog"));
						}}
					/>
				)}
				{phase === "empty" && onAskAgent && (
					<ToolbarButton
						primary
						icon={Sparkles}
						label={t("simple.askSetup")}
						onClick={() => {
							onAskAgent(t("simple.setupPrompt"));
						}}
					/>
				)}
				{canAct && (phase === "stopped" || phase === "failed" || phase === "docker") && (
					<ToolbarButton
						primary={phase === "stopped"}
						icon={phase === "stopped" ? Play : RotateCw}
						label={phase === "stopped" ? t("simple.start") : t("simple.retry")}
						onClick={onStart}
					/>
				)}
			</div>
			{(phase === "starting" || phase === "failed") && (
				<button
					type="button"
					onClick={onDetails}
					className="mt-3 cursor-pointer text-[12px] text-meta underline-offset-2 transition-colors hover:text-foreground hover:underline"
				>
					{t("simple.seeDetails")}
				</button>
			)}
		</div>
	);
}

/** Why the preview is not there, in words: the cause when the log shows a
 * common one, otherwise a general hint. */
function explainFailure(log: string, t: ReturnType<typeof useTranslations<"code.build">>): string {
	const clean = log.replace(ANSI, "");
	const missing = /open ([^\s:]+): no such file or directory/i.exec(clean);
	if (missing) {
		const file = missing[1].slice(missing[1].lastIndexOf("/") + 1);
		return t("explain.missingFile", { file });
	}
	const service = /no such service:\s*([\w.-]+)/i.exec(clean);
	if (service) return t("explain.noService", { service: service[1] });
	if (/cannot connect to the docker daemon|is the docker daemon running/i.test(clean)) {
		return t("docker.notRunning");
	}
	if (/port is already allocated|address already in use|EADDRINUSE/i.test(clean)) {
		return t("explain.portBusy");
	}
	if (/command not found|: not found\b/i.test(clean)) return t("explain.commandMissing");
	return t("simple.hint.failed");
}

/** What the preview does and how it runs, in sentences rather than commands. */
function DetailsView({
	codebaseId,
	threadId,
	data,
	config,
	phase,
	log,
	canAct,
	canConfigure,
	onStart,
	onStop,
	onAskAgent,
	onConfigure,
	onBack,
}: {
	codebaseId: string;
	threadId?: string | null;
	data: CodebaseBuildState;
	config: CodebaseBuildConfig;
	phase: Phase;
	/** The failed preview's log, or why its start was refused. */
	log: string;
	canAct: boolean;
	canConfigure: boolean;
	onStart: () => void;
	onStop: () => void;
	onAskAgent?: (text: string) => void;
	onConfigure: () => void;
	onBack: () => void;
}) {
	const t = useTranslations("code.build");
	const [showLog, setShowLog] = useState(false);
	const { preview } = data;
	const shownLog = phase === "failed" ? log : preview.log;
	const tail = phase === "failed" ? logTail(log) : "";
	const Icon = PHASE_ICON[phase];
	const port = config.containerPort ?? config.previewPort;

	const how =
		config.runtime === "compose"
			? t("how.compose", {
					file: config.composeFile ?? "compose.yaml",
					service: config.composeService ?? "?",
					port: port ?? "?",
				})
			: config.runtime === "dockerfile"
				? t("how.dockerfile", { file: config.dockerfile ?? "Dockerfile", port: port ?? "?" })
				: config.previewCommand
					? data.framework
						? t("how.commandsFramework", { framework: data.framework })
						: t("how.commands")
					: t("how.nothing");

	return (
		<>
			<div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-hairline px-2">
				<IconButton label={t("simple.back")} icon={ArrowLeft} onClick={onBack} />
				<p className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground">
					{t("details.title")}
				</p>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex max-w-[640px] flex-col gap-7 px-5 py-6">
					<section>
						<div className="flex items-start gap-2.5">
							<Icon
								className={cn(
									"mt-0.5 size-4 shrink-0",
									phase === "live" ? "text-emerald-600 dark:text-emerald-400" : "text-meta",
									phase === "starting" && "animate-spin",
									phase === "failed" && "text-amber-600 dark:text-amber-400",
								)}
							/>
							<div className="min-w-0 flex-1">
								<h3 className="text-[14px] font-semibold text-foreground">
									{t(`details.state.${phase}`)}
								</h3>
								<p className="mt-1 text-[13px] leading-5 text-meta">
									{phase === "failed"
										? explainFailure(log, t)
										: phase === "docker"
											? t(
													data.docker?.problem === "sandbox_disabled"
														? "docker.sandboxDisabled"
														: "docker.notRunning",
												)
											: phase === "live"
												? preview.startedAt
													? t("details.liveSince", { time: relativeTime(preview.startedAt) })
													: t("simple.live")
												: t(`simple.hint.${phase}`)}
								</p>
								<div className="mt-3 flex flex-wrap items-center gap-2">
									{phase === "failed" && onAskAgent && (
										<ToolbarButton
											primary
											icon={Wrench}
											label={t("simple.askFix")}
											onClick={() => {
												onAskAgent(
													tail ? t("simple.fixPrompt", { log: tail }) : t("simple.fixPromptNoLog"),
												);
											}}
										/>
									)}
									{phase === "empty" && onAskAgent && (
										<ToolbarButton
											primary
											icon={Sparkles}
											label={t("simple.askSetup")}
											onClick={() => {
												onAskAgent(t("simple.setupPrompt"));
											}}
										/>
									)}
									{canAct && (phase === "stopped" || phase === "failed" || phase === "docker") && (
										<ToolbarButton
											primary={phase === "stopped"}
											icon={phase === "stopped" ? Play : RotateCw}
											label={phase === "stopped" ? t("simple.start") : t("simple.retry")}
											onClick={onStart}
										/>
									)}
									{canAct && (phase === "live" || phase === "starting") && (
										<ToolbarButton icon={Square} label={t("simple.stop")} onClick={onStop} />
									)}
									{shownLog && (
										<button
											type="button"
											onClick={() => {
												setShowLog((value) => !value);
											}}
											className="cursor-pointer px-1 text-[12.5px] text-meta underline-offset-2 transition-colors hover:text-foreground hover:underline"
										>
											{showLog ? t("details.hideLog") : t("details.showLog")}
										</button>
									)}
								</div>
								{showLog && shownLog && (
									<LogView log={shownLog} follow={phase === "starting" || phase === "live"} />
								)}
							</div>
						</div>
					</section>

					<section>
						<h3 className="text-[13px] font-semibold text-foreground">{t("details.howTitle")}</h3>
						<p className="mt-1.5 text-[13px] leading-5 text-body dark:text-panel-body">{how}</p>
						{config.runtime === "commands" && config.previewCommand && (
							<dl className="mt-3 flex flex-col gap-2 text-[12.5px]">
								{config.buildCommand && (
									<div>
										<dt className="text-meta">{t("details.prepare")}</dt>
										<dd className="mt-0.5 break-all font-mono text-[12px] text-foreground">
											{config.buildCommand}
										</dd>
									</div>
								)}
								<div>
									<dt className="text-meta">{t("details.launch")}</dt>
									<dd className="mt-0.5 break-all font-mono text-[12px] text-foreground">
										{config.previewCommand}
									</dd>
								</div>
							</dl>
						)}
						{(config.runtime !== "commands" || config.previewCommand) && (
							<p className="mt-3 text-[12px] text-meta">
								{data.detected ? t("details.sourceDetected") : t("details.sourceManual")}
							</p>
						)}
						{canConfigure && (
							<div className="mt-3">
								<ToolbarButton icon={Settings2} label={t("details.change")} onClick={onConfigure} />
							</div>
						)}
					</section>

					{config.runtime === "compose" && data.services.length > 0 && (
						<ServicesSection services={data.services} />
					)}

					{data.output?.exists && (
						<section>
							<h3 className="text-[13px] font-semibold text-foreground">
								{t("details.outputTitle")}
							</h3>
							<p className="mt-1.5 text-[13px] leading-5 text-meta">
								{t("details.outputHint", { path: data.output.path })}
							</p>
							<a
								href={codebaseBuildOutputUrl(codebaseId, threadId)}
								download
								className="mt-3 inline-flex h-7 items-center gap-1.5 rounded-md border border-input bg-card px-2.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-hover dark:bg-white/[0.03] dark:text-panel-button dark:hover:bg-white/[0.06]"
							>
								<Download className="size-3.5" />
								{t("downloadOutput")}
							</a>
						</section>
					)}
				</div>
			</div>
		</>
	);
}

const PHASE_ICON = {
	live: CheckCircle2,
	starting: Loader2,
	failed: TriangleAlert,
	stopped: MonitorPlay,
	empty: Sparkles,
	docker: Container,
} as const;

function ToolbarButton({
	icon: Icon,
	label,
	onClick,
	disabled,
	loading,
	primary,
}: {
	icon: typeof Play;
	label: string;
	onClick: () => void;
	disabled?: boolean;
	loading?: boolean;
	primary?: boolean;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			className={cn(
				"inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
				primary
					? "bg-foreground text-background hover:bg-foreground/90"
					: "border border-input bg-card text-ink hover:bg-hover dark:bg-white/[0.03] dark:text-panel-button dark:hover:bg-white/[0.06]",
			)}
		>
			{loading ? <Loader2 className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />}
			{label}
		</button>
	);
}

function IconButton({
	icon: Icon,
	label,
	onClick,
}: {
	icon: typeof Play;
	label: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			onClick={onClick}
			className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-meta transition-colors hover:bg-hover hover:text-foreground"
		>
			<Icon className="size-3.5" />
		</button>
	);
}

const SERVICE_STATES = ["running", "exited", "created", "restarting", "paused", "dead"] as const;
type ServiceState = (typeof SERVICE_STATES)[number];

function isServiceState(value: string): value is ServiceState {
	return (SERVICE_STATES as readonly string[]).includes(value);
}

function ServicesSection({ services }: { services: CodebaseComposeService[] }) {
	const t = useTranslations("code.build");
	return (
		<section>
			<h3 className="text-[13px] font-semibold text-foreground">{t("services")}</h3>
			<p className="mt-1.5 text-[13px] leading-5 text-meta">{t("details.servicesHint")}</p>
			<ul className="mt-2 flex flex-col">
				{services.map((service) => (
					<li key={service.name} className="flex h-7 items-center gap-2 text-[12px]">
						<span className="min-w-0 truncate font-mono text-foreground">{service.name}</span>
						{service.previewed && (
							<span className="shrink-0 text-meta">{t("details.servicePreviewed")}</span>
						)}
						<span
							className={cn(
								"ml-auto shrink-0",
								service.state === "running"
									? "text-foreground"
									: service.state === "exited" || service.state === "dead"
										? "text-red-600 dark:text-red-400"
										: "text-meta",
							)}
							title={service.status}
						>
							{isServiceState(service.state)
								? t(`serviceState.${service.state}`)
								: service.state || service.status}
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}

function LogView({ log, follow }: { log: string; follow: boolean }) {
	const ref = useRef<HTMLPreElement>(null);
	const clean = useMemo(() => log.replace(ANSI, ""), [log]);
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
		if (follow || nearBottom) element.scrollTop = element.scrollHeight;
	}, [clean, follow]);
	return (
		<pre
			ref={ref}
			className="mt-2.5 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-hairline bg-muted/40 px-2.5 py-2 font-mono text-[11.5px] leading-[17px] text-foreground"
		>
			{clean}
		</pre>
	);
}

/** The codebase's published versions, read from GitHub or GitLab when opened. */
function ReleasesDialog({
	codebaseId,
	open,
	onOpenChange,
}: {
	codebaseId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const t = useTranslations("code.build");
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader>
					<DialogTitle>{t("releases")}</DialogTitle>
					<DialogDescription>{t("releasesDescription")}</DialogDescription>
				</DialogHeader>
				{open && <ReleasesList codebaseId={codebaseId} />}
			</DialogContent>
		</Dialog>
	);
}

function ReleasesList({ codebaseId }: { codebaseId: string }) {
	const t = useTranslations("code.build");
	const { data: releases, loading } = usePolled<CodebaseReleases>(
		() => getCodebaseReleases(codebaseId),
		false,
		[codebaseId],
		{ busy: RELEASES_POLL_MS, idle: RELEASES_POLL_MS },
	);
	const items = releases?.items ?? [];
	if (loading && !releases) {
		return (
			<div className="flex h-20 items-center justify-center">
				<Loader2 className="size-4 animate-spin text-meta" />
			</div>
		);
	}
	return (
		<div className="flex max-h-[60dvh] flex-col gap-3 overflow-y-auto">
			{releases && !releases.available && (
				<p className="text-[13px] leading-5 text-meta">{t("releasesUnavailable")}</p>
			)}
			{releases?.error && (
				<p className="text-[13px] leading-5 text-meta">
					{t("releasesError", { error: releases.error })}
				</p>
			)}
			{releases?.available && !releases.error && items.length === 0 && (
				<p className="text-[13px] leading-5 text-meta">{t("noReleases")}</p>
			)}
			{items.length > 0 && (
				<ul className="flex flex-col gap-4">
					{items.map((release) => (
						<li key={release.tag || release.url}>
							<ReleaseItem codebaseId={codebaseId} release={release} />
						</li>
					))}
				</ul>
			)}
			{releases?.forge === "github" && releases.repository && (
				<a
					href={`https://github.com/${releases.repository}/releases`}
					target="_blank"
					rel="noreferrer"
					className="flex items-center gap-1.5 text-[12.5px] text-meta transition-colors hover:text-foreground"
				>
					<GitHubLogo className="size-3.5" />
					{t("allReleases")}
				</a>
			)}
		</div>
	);
}

function ReleaseItem({ codebaseId, release }: { codebaseId: string; release: CodebaseRelease }) {
	const t = useTranslations("code.build");
	const meta = [
		release.tag !== release.name ? release.tag : null,
		release.draft ? t("draft") : release.prerelease ? t("prerelease") : null,
		release.publishedAt ? relativeTime(release.publishedAt) : null,
		release.author,
	].filter(Boolean);
	return (
		<div>
			<a
				href={release.url}
				target="_blank"
				rel="noreferrer"
				className="group flex items-center gap-1.5"
			>
				<span className="min-w-0 truncate text-[13px] font-medium text-foreground group-hover:underline">
					{release.name || release.tag}
				</span>
				<ArrowUpRight className="size-3 shrink-0 text-meta" />
			</a>
			{meta.length > 0 && <p className="mt-0.5 text-[11.5px] text-meta">{meta.join(" / ")}</p>}
			{release.assets.length > 0 ? (
				<ul className="mt-1.5 flex flex-col">
					{release.assets.map((asset) => {
						const size = formatSize(asset.size);
						return (
							<li key={asset.id}>
								<a
									href={asset.proxied ? codebaseReleaseAssetUrl(codebaseId, asset.id) : asset.url}
									{...(asset.proxied
										? { download: asset.name }
										: { target: "_blank", rel: "noreferrer" })}
									className="flex h-7 items-center gap-2 rounded-[5px] px-1.5 text-[12px] transition-colors hover:bg-hover"
								>
									<Download className="size-3.5 shrink-0 text-meta" />
									<span className="min-w-0 flex-1 truncate font-mono text-foreground">
										{asset.name}
									</span>
									{size && <span className="shrink-0 text-[11px] text-meta">{size}</span>}
								</a>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="mt-1 text-[11.5px] text-meta">{t("noAssets")}</p>
			)}
		</div>
	);
}
