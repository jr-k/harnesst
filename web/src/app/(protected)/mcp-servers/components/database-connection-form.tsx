"use client";

import {
	AlertCircle,
	CheckCircle2,
	Database,
	Download,
	Loader2,
	RefreshCw,
	Trash2,
	Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { AddToAgentsDialog } from "@/components/editor/add-to-agents-dialog";
import { EditorSection } from "@/components/editor/editor-section";
import {
	HeaderButton,
	HeaderPrimaryButton,
	SubpageHeader,
} from "@/components/layout/subpage-header";
import { useConfirmDialog } from "@/components/providers/dialog-provider";
import { GroupPicker } from "@/components/ui/group-picker";
import { ImageUpload } from "@/components/ui/image-upload";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { VisibilityPicker } from "@/components/ui/visibility-picker";
import { getApiErrorMessage, toApiError } from "@/lib/api/errors";
import { getTranslator } from "@/i18n/translator";
import { groupOptions } from "@/lib/groups";
import {
	createDatabaseConnection,
	deleteDatabaseConnection,
	getDatabaseConnection,
	reconcileDatabaseConnection,
	sqliteFileDownloadUrl,
	uploadSQLiteFile,
	updateDatabaseConnection,
} from "@/lib/api/resources/database-connections";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import type {
	DatabaseConnection,
	DatabaseConnectionCreate,
	DatabaseEngine,
	DatabaseConnectionUpdate,
} from "@/types/database-connections";
import { ServerIconTile } from "./server-icon-tile";

const ENGINE_OPTIONS: Array<{
	value: DatabaseEngine;
	label: string;
	defaultPort?: number;
	iconUrl: string;
}> = [
	{
		value: "sqlite",
		label: "SQLite",
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/sqlite/sqlite-original.svg",
	},
	{
		value: "postgres",
		label: "PostgreSQL",
		defaultPort: 5432,
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/postgresql/postgresql-original.svg",
	},
	{
		value: "mysql",
		label: "MySQL",
		defaultPort: 3306,
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/mysql/mysql-original.svg",
	},
	{
		value: "mariadb",
		label: "MariaDB",
		defaultPort: 3306,
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/mariadb/mariadb-original.svg",
	},
	{
		value: "sqlserver",
		label: "SQL Server",
		defaultPort: 1433,
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/microsoftsqlserver/microsoftsqlserver-original.svg",
	},
	{
		value: "oracle",
		label: "Oracle",
		defaultPort: 1521,
		iconUrl:
			"https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/oracle/oracle-original.svg",
	},
];

const LABEL_CLASS =
	"text-[11px] font-semibold text-label dark:text-muted-foreground";
const INPUT_CLASS =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] disabled:cursor-not-allowed disabled:opacity-60";
const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono text-[12.5px] font-normal`;

type T = ReturnType<typeof useTranslations<"mcpServers.database">>;

function formatFileSize(size: number, locale: string): string {
	if (size < 1024 * 1024) {
		return new Intl.NumberFormat(locale, {
			style: "unit",
			unit: "kilobyte",
			maximumFractionDigits: 0,
		}).format(Math.max(1, Math.round(size / 1024)));
	}
	return new Intl.NumberFormat(locale, {
		style: "unit",
		unit: "megabyte",
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	}).format(size / (1024 * 1024));
}

const STATUS_STYLES = {
	pending: {
		labelKey: "statusPending",
		icon: RefreshCw,
		className:
			"bg-warning-bg text-warning dark:bg-warning/10",
	},
	ready: {
		labelKey: "statusReady",
		icon: CheckCircle2,
		className:
			"bg-success-bg text-success dark:bg-success/10",
	},
	error: {
		labelKey: "statusError",
		icon: AlertCircle,
		className:
			"bg-destructive/10 text-destructive",
	},
} as const;

interface FormState {
	name: string;
	description: string;
	group: string;
	engine: DatabaseEngine;
	host: string;
	port: string;
	database: string;
	username: string;
	password: string;
	sslMode: string;
	connectionTimeout: string;
	queryTimeout: string;
	readonly: boolean;
	maxRows: string;
	visibility: DatabaseConnection["visibility"];
	teamIds: string[];
}

interface DatabaseConnectionFormProps {
	connection?: DatabaseConnection;
}

function initialState(connection?: DatabaseConnection): FormState {
	return {
		name: connection?.name ?? "",
		description: connection?.description ?? "",
		group: connection?.group ?? "",
		engine: connection?.engine ?? "postgres",
		host: connection?.host ?? "",
		port: String(connection?.port ?? 5432),
		database: connection?.database ?? "",
		username: connection?.username ?? "",
		password: "",
		sslMode: connection?.sslMode ?? "",
		connectionTimeout: String(connection?.connectionTimeout ?? 10),
		queryTimeout: String(connection?.queryTimeout ?? 60),
		readonly: connection?.readonly ?? true,
		maxRows: String(connection?.maxRows ?? 1000),
		visibility: connection?.visibility ?? "workspace",
		teamIds: connection?.teamIds ?? [],
	};
}

function statusPanel(
	connection: DatabaseConnection,
	pollingError: string | null,
	t: T,
) {
	const status = STATUS_STYLES[connection.status];
	const StatusIcon = status.icon;

	return (
		<div
			role={connection.status === "error" || pollingError ? "alert" : "status"}
			className={`rounded-[10px] px-4 py-3.5 ${status.className}`}
		>
			<div className="flex items-center gap-2 text-[13px] font-semibold">
				<StatusIcon
					className={`size-4 ${connection.status === "pending" ? "animate-spin" : ""}`}
				/>
				{t(status.labelKey)}
			</div>
			<p className="mt-1 pl-6 text-[12.5px] leading-5 opacity-80">
				{connection.status === "ready"
					? t("statusReadyDescription")
					: connection.status === "pending"
						? t("statusPendingDescription")
						: (connection.lastError ?? t("statusErrorDescription"))}
			</p>
			{pollingError ? (
				<p className="mt-2 pl-6 text-[12.5px] font-medium">{pollingError}</p>
			) : null}
		</div>
	);
}

export function DatabaseConnectionForm({
	connection: initialConnection,
}: DatabaseConnectionFormProps) {
	const t = useTranslations("mcpServers.database");
	const tTable = useTranslations("mcpServers.table");
	const tc = useTranslations("common");
	const locale = useLocale();
	const router = useRouter();
	const confirmDialog = useConfirmDialog();
	const refreshMcpServers = useMcpServersStore(
		(state) => state.refreshMcpServers,
	);
	const fetchMcpServers = useMcpServersStore(
		(state) => state.fetchMcpServers,
	);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const [connection, setConnection] = useState(initialConnection);
	const [form, setForm] = useState(() => initialState(initialConnection));
	const [saving, setSaving] = useState(false);
	const [created, setCreated] = useState<DatabaseConnection | null>(null);
	const [deleting, setDeleting] = useState(false);
	const [reconciling, setReconciling] = useState(false);
	const [imageFile, setImageFile] = useState<File | null>(null);
	const [sqliteFile, setSQLiteFile] = useState<File | null>(null);
	const [stagedSQLiteFileId, setStagedSQLiteFileId] = useState<string | null>(
		null,
	);
	const [removeImage, setRemoveImage] = useState(false);
	const [pollingError, setPollingError] = useState<string | null>(null);
	const [pollRevision, setPollRevision] = useState(0);
	const isEditing = connection !== undefined;
	const connectionId = connection?.id;
	const connectionStatus = connection?.status;
	const cancelHref = connection
		? `/mcp-servers/${connection.mcpServerId}`
		: "/mcp-servers";
	const invalidTeamSelection =
		form.visibility === "teams" && form.teamIds.length === 0;
	const mutating = saving || deleting || reconciling || created !== null;
	const selectedEngine = ENGINE_OPTIONS.find(
		(option) => option.value === form.engine,
	);
	const engineIconUrl = selectedEngine?.iconUrl;
	const isSQLite = form.engine === "sqlite";
	const sqliteFileName =
		sqliteFile?.name ?? (isSQLite ? connection?.sqliteFileName : null);
	const sqliteFileSize =
		sqliteFile?.size ?? (isSQLite ? connection?.sqliteFileSizeBytes : null);
	const canDownloadSQLite = Boolean(
		isSQLite &&
			connection?.engine === "sqlite" &&
			connection.sqliteFileId,
	);
	const hasReusablePassword =
		connection?.engine !== "sqlite" && Boolean(connection?.hasPassword);

	useEffect(() => {
		void fetchMcpServers().catch(() => undefined);
	}, [fetchMcpServers]);

	useEffect(() => {
		if (!connectionId || connectionStatus !== "pending") return;
		let cancelled = false;
		let attempts = 0;
		let consecutiveFailures = 0;
		let timeout: number | undefined;

		const poll = async () => {
			attempts += 1;
			try {
				const nextConnection = await getDatabaseConnection(connectionId);
				if (cancelled) return;
				consecutiveFailures = 0;
				const stillApplying =
					nextConnection.status === "error" &&
					nextConnection.lastError ===
						"The database connection could not be configured" &&
					attempts < 5;
				if (!stillApplying) {
					setConnection((current) =>
						current?.id === nextConnection.id ? nextConnection : current,
					);
				}
				if (nextConnection.status !== "pending" && !stillApplying) {
					setPollingError(null);
					return;
				}
				if (attempts < 30) {
					setPollingError(null);
				}
			} catch {
				if (cancelled) return;
				consecutiveFailures += 1;
				if (consecutiveFailures >= 3) {
					setPollingError(
						getTranslator("mcpServers.database")("pollingRetry"),
					);
				}
			}

			if (attempts >= 30) {
				setPollingError(getTranslator("mcpServers.database")("pollingSlow"));
			}
			timeout = window.setTimeout(() => {
				void poll();
			}, attempts >= 30 ? 30000 : 2000);
		};

		timeout = window.setTimeout(() => {
			void poll();
		}, 2000);
		return () => {
			cancelled = true;
			if (timeout !== undefined) {
				window.clearTimeout(timeout);
			}
		};
	}, [connectionId, connectionStatus, pollRevision]);

	const updateField = <Key extends keyof FormState>(
		key: Key,
		value: FormState[Key],
	) => {
		setForm((current) => ({ ...current, [key]: value }));
	};

	const selectSQLiteFile = (file: File | undefined) => {
		if (!file) return;
		if (!/\.(db|sqlite|sqlite3)$/i.test(file.name)) {
			toast.error(t("invalidFile"));
			return;
		}
		setSQLiteFile(file);
		setStagedSQLiteFileId(null);
	};

	const handleEngineChange = (engine: DatabaseEngine) => {
		setForm((current) => {
			const previousDefaultPort = ENGINE_OPTIONS.find(
				(option) => option.value === current.engine,
			)?.defaultPort;
			const nextDefaultPort = ENGINE_OPTIONS.find(
				(option) => option.value === engine,
			)?.defaultPort;
			return {
				...current,
				engine,
				database:
					engine !== "sqlite" &&
					connection?.engine === "sqlite" &&
					current.engine === "sqlite"
						? ""
						: current.database,
				port:
					current.engine === "sqlite" ||
					current.port === String(previousDefaultPort)
						? String(nextDefaultPort ?? "")
						: current.port,
			};
		});
	};

	const handleReadonlyChange = async (readonly: boolean) => {
		if (
			!readonly &&
			!(await confirmDialog({
				title: t("enableWritesTitle"),
				description: t("enableWritesDescription"),
				confirmLabel: t("enableWritesConfirm"),
				destructive: true,
			}))
		) {
			return;
		}
		updateField("readonly", readonly);
	};

	const refreshServerList = () => {
		void refreshMcpServers().catch(() => {
			toast.warning(t("listRefreshFailed"));
		});
	};

	const buildPayload = (
		sqliteFileId?: string | null,
	): DatabaseConnectionCreate => ({
		name: form.name.trim(),
		description: form.description.trim() || null,
		group: form.group.trim() || null,
		engine: form.engine,
		...(form.engine === "sqlite"
			? { sqliteFileId }
			: {
					host: form.host.trim(),
					port: Number(form.port),
					database: form.database.trim(),
					username: form.username.trim(),
					password: form.password || null,
					sslMode: form.sslMode.trim() || null,
				}),
		connectionTimeout: Number(form.connectionTimeout),
		queryTimeout: Number(form.queryTimeout),
		readonly: form.readonly,
		maxRows: Number(form.maxRows),
		visibility: form.visibility,
		teamIds: form.teamIds,
	});

	const preparePayload = async (): Promise<DatabaseConnectionCreate> => {
		if (form.engine !== "sqlite") return buildPayload();
		let sqliteFileId = stagedSQLiteFileId ?? connection?.sqliteFileId;
		if (sqliteFile && !stagedSQLiteFileId) {
			const uploaded = await uploadSQLiteFile(sqliteFile);
			sqliteFileId = uploaded.id;
			setStagedSQLiteFileId(uploaded.id);
		}
		return buildPayload(sqliteFileId);
	};

	const saveExistingConnection = async (
		current: DatabaseConnection,
		payload: DatabaseConnectionCreate,
	) => {
		const databaseChanged =
			payload.engine !== current.engine ||
			(payload.engine === "sqlite"
				? payload.sqliteFileId !== current.sqliteFileId
				: Boolean(payload.password) ||
					payload.host !== current.host ||
					payload.port !== current.port ||
					payload.database !== current.database ||
					payload.username !== current.username ||
					payload.sslMode !== current.sslMode) ||
			payload.connectionTimeout !== current.connectionTimeout ||
			payload.queryTimeout !== current.queryTimeout ||
			payload.readonly !== current.readonly ||
			payload.maxRows !== current.maxRows;
		const update: DatabaseConnectionUpdate = {
			name: payload.name,
			description: payload.description,
			group: payload.group,
			visibility: payload.visibility,
			teamIds: payload.teamIds,
			...(payload.password ? { password: payload.password } : {}),
		};
		if (payload.engine !== current.engine) update.engine = payload.engine;
		if (payload.engine === "sqlite") {
			if (payload.sqliteFileId !== current.sqliteFileId) {
				update.sqliteFileId = payload.sqliteFileId;
			}
		} else {
			if (payload.host !== current.host) update.host = payload.host;
			if (payload.port !== current.port) update.port = payload.port;
			if (payload.database !== current.database) {
				update.database = payload.database;
			}
			if (payload.username !== current.username) {
				update.username = payload.username;
			}
			if (payload.sslMode !== current.sslMode) {
				update.sslMode = payload.sslMode;
			}
		}
		if (payload.connectionTimeout !== current.connectionTimeout) {
			update.connectionTimeout = payload.connectionTimeout;
		}
		if (payload.queryTimeout !== current.queryTimeout) {
			update.queryTimeout = payload.queryTimeout;
		}
		if (payload.readonly !== current.readonly) {
			update.readonly = payload.readonly;
		}
		if (payload.maxRows !== current.maxRows) {
			update.maxRows = payload.maxRows;
		}

		let updated = await updateDatabaseConnection(current.id, update);
		if (imageFile) {
			const imageRevision = await mcpServersApi.uploadMcpServerImage(
				current.mcpServerId,
				imageFile,
			);
			updated = { ...updated, imageRevision };
		} else if (removeImage && current.imageRevision) {
			await mcpServersApi.deleteMcpServerImage(current.mcpServerId);
			updated = { ...updated, imageRevision: null };
		}
		setConnection(updated);
		setForm((draft) => ({ ...draft, password: "" }));
		setSQLiteFile(null);
		setStagedSQLiteFileId(null);
		setImageFile(null);
		setRemoveImage(false);
		refreshServerList();
		return { updated, databaseChanged };
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setSaving(true);
		try {
			const payload = await preparePayload();

			if (isEditing) {
				await saveExistingConnection(connection, payload);
				toast.success(t("updated"));
			} else {
				const created = await createDatabaseConnection(payload);
				toast.success(t("added", { name: created.name }));
				refreshServerList();
				setCreated(created);
			}
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("saveError")),
			);
		} finally {
			setSaving(false);
		}
	};

	const handleReconcile = async () => {
		if (!connection) return;
		setReconciling(true);
		try {
			const { updated, databaseChanged } = await saveExistingConnection(
				connection,
				await preparePayload(),
			);
			if (!databaseChanged) {
				await reconcileDatabaseConnection(connection.id);
			}
			setConnection({ ...updated, status: "pending", lastError: null });
			setPollingError(null);
			setPollRevision((current) => current + 1);
			toast.success(
				databaseChanged ? t("retryingAfterSave") : t("reconcileRequested"),
			);
			router.refresh();
		} catch (error) {
			toast.error(
				getApiErrorMessage(error, t("retryError")),
			);
		} finally {
			setReconciling(false);
		}
	};

	const performDelete = async (detachAgents: boolean) => {
		if (!connection) return;
		await deleteDatabaseConnection(connection.id, { detachAgents });
		toast.success(t("deleted"));
		router.push("/mcp-servers");
		refreshServerList();
	};

	const handleDelete = async () => {
		if (!connection) return;
		if (
			!(await confirmDialog({
				title: tTable("deleteDatabaseTitle", { name: connection.name }),
				description: tTable("deleteDatabaseDescription"),
				confirmLabel: tTable("deleteDatabaseConfirm"),
				destructive: true,
			}))
		)
			return;
		setDeleting(true);
		try {
			await performDelete(false);
		} catch (error) {
			if (
				toApiError(error).status === 400 &&
				(await confirmDialog({
					title: tTable("detachTitle"),
					description: t("detachDescription"),
					confirmLabel: tTable("detachConfirm"),
					destructive: true,
				}))
			) {
				try {
					await performDelete(true);
					return;
				} catch {
					toast.error(t("deleteError"));
				}
			} else {
				toast.error(t("deleteError"));
			}
		} finally {
			setDeleting(false);
		}
	};

	const canSave = Boolean(
		form.name.trim() &&
			(isSQLite
				? sqliteFile || connection?.sqliteFileId
				: form.host.trim() &&
					form.port &&
					form.database.trim() &&
					form.username.trim() &&
					(form.password || hasReusablePassword)) &&
			form.maxRows &&
			form.connectionTimeout &&
			form.queryTimeout &&
			!invalidTeamSelection,
	);
	return (
		<div className="flex h-svh min-w-0 flex-1 flex-col bg-background animate-in fade-in duration-300">
			<SubpageHeader
				trail={[
					{ label: "workspace" },
					{ label: "mcp-servers", href: "/mcp-servers" },
					{ label: isEditing ? connection.name : "new" },
				]}
			>
				<HeaderButton disabled={mutating} href={cancelHref}>
					{tc("cancel")}
				</HeaderButton>
				{connection?.status === "error" ? (
					<HeaderButton
						accent
						disabled={mutating || !canSave}
						onClick={() => {
							void handleReconcile();
						}}
					>
						{reconciling ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<RefreshCw className="size-3.5" />
						)}
						{t("retry")}
					</HeaderButton>
				) : null}
				<HeaderPrimaryButton
					type="submit"
					form="database-connection-form"
					disabled={mutating || !canSave}
				>
					{saving
						? tc("saving")
						: isEditing
							? tc("saveChanges")
							: t("submit")}
				</HeaderPrimaryButton>
			</SubpageHeader>

			<form
				id="database-connection-form"
				className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden"
				onSubmit={(event) => void handleSubmit(event)}
			>
				<div className="flex min-w-0 shrink-0 flex-col border-b border-border bg-background p-7 md:min-h-0 md:flex-[1.05] md:shrink md:overflow-y-auto md:border-b-0 md:border-r [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					<div className="flex items-start gap-4">
						<ServerIconTile
							iconUrl={engineIconUrl}
							serverId={connection?.mcpServerId}
							imageRevision={
								connection && !removeImage
									? connection.imageRevision
									: undefined
							}
							name={form.name || t("fallbackName")}
							size={52}
						/>
						<div className="min-w-0 flex-1">
							<h1 className="font-display text-[26px] font-semibold tracking-[-0.025em] text-foreground">
								{isEditing ? connection.name : t("title")}
							</h1>
							<p className="mt-1.5 max-w-2xl text-[13.5px] leading-[1.6] text-body dark:text-panel-body">
								{t("intro")}
							</p>
						</div>
					</div>

					{connection ? (
						<div className="mt-6">
							{statusPanel(connection, pollingError, t)}
						</div>
					) : null}

					<div className="mt-8 flex min-w-0 flex-col gap-7">
								<EditorSection label={t("name")}>
									<input
										id="database-name"
										required
										autoFocus={!isEditing}
										value={form.name}
										onChange={(event) => {
											updateField("name", event.target.value);
										}}
										placeholder={t("namePlaceholder")}
										className="w-full rounded-[10px] border border-input bg-card px-3.5 py-3 text-[15px] font-semibold leading-[1.5] text-foreground outline-none transition-[border-color,box-shadow] placeholder:font-medium placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]"
									/>
								</EditorSection>

								<EditorSection label={tc("description")} hint={tc("optional")}>
									<textarea
										id="database-description"
										rows={3}
										value={form.description}
										onChange={(event) => {
											updateField("description", event.target.value);
										}}
										placeholder={t("descriptionPlaceholder")}
										className={`${INPUT_CLASS} resize-none leading-[1.55]`}
									/>
								</EditorSection>

								{connection ? (
									<EditorSection label={t("logo")}>
										<ImageUpload
											currentUrl={
												connection.imageRevision && !removeImage
													? mcpServersApi.mcpServerImageUrl(
															connection.mcpServerId,
															connection.imageRevision,
														)
													: engineIconUrl
											}
											file={imageFile}
											onFileChange={(file) => {
												setImageFile(file);
												if (file) setRemoveImage(false);
											}}
											onRemove={() => {
												if (imageFile) {
													setImageFile(null);
													return;
												}
												if (connection.imageRevision) {
													setRemoveImage(true);
												}
											}}
											label={t("logoLabel")}
											disabled={mutating}
											removable={
												Boolean(connection.imageRevision) && !removeImage
											}
											className="rounded-[12px] border border-hairline bg-sidebar p-3 dark:border-white/5"
										/>
									</EditorSection>
								) : null}

								<GroupPicker
									value={form.group}
									groups={groupOptions(mcpServers)}
									onChange={(group) => {
										updateField("group", group);
									}}
								/>

								<VisibilityPicker
									visibility={form.visibility}
									teamIds={form.teamIds}
									onChange={(visibility, teamIds) => {
										setForm((current) => ({
											...current,
											visibility,
											teamIds,
										}));
									}}
								/>

								<EditorSection label={t("guardrails")}>
									<div className="overflow-hidden rounded-[10px] border border-border bg-card">
										<div className="flex items-center justify-between gap-4 p-5">
											<div className="flex min-w-0 gap-3">
												<div>
													<label
														htmlFor="database-readonly"
														className="text-[13px] font-semibold text-foreground"
													>
														{t("readonly")}
													</label>
													<p className="mt-0.5 text-[11.5px] leading-5 text-meta dark:text-panel-dim">
														{t("readonlyDescription")}
													</p>
												</div>
											</div>
											<Switch
												id="database-readonly"
												checked={form.readonly}
												onCheckedChange={(readonly) => {
													void handleReadonlyChange(readonly);
												}}
											/>
										</div>
										<div
											className={`grid gap-[18px] border-t border-hairline bg-sidebar/60 p-5 dark:border-white/5 dark:bg-white/3 ${
												isSQLite
													? "sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
													: "sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3"
											}`}
										>
											<div className="flex flex-col gap-[7px]">
												<label
													htmlFor="database-max-rows"
													className={LABEL_CLASS}
												>
													{t("maxRows")}
												</label>
												<input
													id="database-max-rows"
													type="number"
													min={1}
													max={10000}
													required
													value={form.maxRows}
													onChange={(event) => {
														updateField("maxRows", event.target.value);
													}}
													className={MONO_INPUT_CLASS}
												/>
											</div>
											{!isSQLite ? (
											<div className="flex flex-col gap-[7px]">
												<label
													htmlFor="database-connect-timeout"
													className={LABEL_CLASS}
												>
													{t("connectTimeout")}
												</label>
												<input
													id="database-connect-timeout"
													type="number"
													min={1}
													max={300}
													required
													value={form.connectionTimeout}
													onChange={(event) => {
														updateField(
															"connectionTimeout",
															event.target.value,
														);
													}}
													className={MONO_INPUT_CLASS}
												/>
											</div>
											) : null}
											<div className="flex flex-col gap-[7px]">
												<label
													htmlFor="database-query-timeout"
													className={LABEL_CLASS}
												>
													{t("queryTimeout")}
												</label>
												<input
													id="database-query-timeout"
													type="number"
													min={1}
													max={3600}
													required
													value={form.queryTimeout}
													onChange={(event) => {
														updateField("queryTimeout", event.target.value);
													}}
													className={MONO_INPUT_CLASS}
												/>
											</div>
										</div>
									</div>
								</EditorSection>

								{connection ? (
									<div className="flex items-center justify-between gap-4 border-t border-hairline pt-5 dark:border-white/5">
										<div>
											<p className="text-[12.5px] font-semibold text-foreground">
												{tTable("deleteDatabaseConfirm")}
											</p>
											<p className="mt-0.5 text-[11.5px] leading-5 text-meta dark:text-panel-dim">
												{t("deleteDescription")}
											</p>
										</div>
										<button
											type="button"
											disabled={mutating}
											onClick={() => {
												void handleDelete();
											}}
											className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-destructive/25 bg-card px-3.5 py-2 text-[12.5px] font-semibold text-destructive transition-colors hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-50"
										>
											{deleting ? (
												<Loader2 className="size-3.5 animate-spin" />
											) : (
												<Trash2 className="size-3.5" />
											)}
											{tc("delete")}
										</button>
									</div>
								) : null}
							</div>
				</div>

				<div className="flex min-w-0 shrink-0 flex-col gap-7 bg-sidebar p-7 md:min-h-0 md:flex-1 md:shrink md:overflow-y-auto dark:bg-white/[0.02] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
								<EditorSection label={t("details")}>
									<div className="grid gap-[18px] rounded-[10px] border border-border bg-card p-5 sm:grid-cols-2">
										<div
											className={`flex flex-col gap-[7px] ${isSQLite ? "sm:col-span-2" : ""}`}
										>
											<label htmlFor="database-engine" className={LABEL_CLASS}>
												{t("engine")}
											</label>
											<Select<DatabaseEngine>
												id="database-engine"
												value={form.engine}
												options={ENGINE_OPTIONS.map((option) => ({
													value: option.value,
													label: option.label,
													icon: (
														// eslint-disable-next-line @next/next/no-img-element
														<img src={option.iconUrl} alt="" className="size-4" />
													),
												}))}
												onChange={handleEngineChange}
											/>
										</div>
										{isSQLite ? (
											<div className="flex flex-col gap-[7px] sm:col-span-2">
												<span className={LABEL_CLASS}>{t("file")}</span>
												<label
													htmlFor="database-sqlite-file"
													onDragOver={(event) => {
														event.preventDefault();
													}}
													onDrop={(event) => {
														event.preventDefault();
														selectSQLiteFile(event.dataTransfer.files[0]);
													}}
													className="group flex cursor-pointer items-center gap-4 rounded-[10px] border border-dashed border-input bg-sidebar/60 p-4 transition-[border-color,background-color,box-shadow] hover:border-brand hover:bg-hover focus-within:border-brand focus-within:shadow-[0_0_0_3px_rgba(227,143,87,0.10)] dark:bg-white/3 dark:hover:bg-white/5"
												>
													<div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-hairline bg-card text-foreground shadow-sm dark:border-white/5 dark:text-foreground">
														{sqliteFileName ? (
															<Database className="size-[18px]" />
														) : (
															<Upload className="size-[18px]" />
														)}
													</div>
													<div className="min-w-0 flex-1">
														<p className="truncate text-[13px] font-semibold text-foreground">
															{sqliteFileName ?? t("dropFile")}
														</p>
														<p className="mt-0.5 text-[11.5px] leading-5 text-meta dark:text-panel-dim">
															{sqliteFileName
																? t("fileReplaceHint", {
																		size: sqliteFileSize
																			? formatFileSize(sqliteFileSize, locale)
																			: t("sqliteDatabase"),
																	})
																: t("fileTypes")}
														</p>
													</div>
													<span className="shrink-0 whitespace-nowrap rounded-md border border-input bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-body transition-colors group-hover:border-border group-hover:text-brand dark:text-panel-body">
														{sqliteFileName ? t("replaceFile") : t("chooseFile")}
													</span>
													<input
														id="database-sqlite-file"
														type="file"
														accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/x-sqlite3"
														className="sr-only"
														onChange={(event) => {
															selectSQLiteFile(event.target.files?.[0]);
															event.currentTarget.value = "";
														}}
													/>
												</label>
												<div className="flex flex-wrap items-center justify-between gap-2">
													<span className="text-[11px] leading-5 text-meta dark:text-panel-dim">
														{t("fileUploadHint")}
													</span>
													{canDownloadSQLite && connection ? (
														<a
															href={sqliteFileDownloadUrl(connection.id)}
															download
															className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-body transition-colors hover:border-border hover:text-brand dark:text-panel-body"
														>
															<Download className="size-3.5" aria-hidden="true" />
															{t("downloadFile")}
														</a>
													) : null}
												</div>
												{!sqliteFile &&
												connection?.sqliteStoredName &&
												connection.sqliteRuntimePath ? (
													<dl className="grid gap-2 rounded-lg border border-hairline bg-sidebar/40 px-3.5 py-3 text-[11px] dark:border-white/5 dark:bg-white/2">
														<div className="grid min-w-0 gap-1 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline">
															<dt className="font-semibold text-meta dark:text-panel-dim">
																{t("storedFilename")}
															</dt>
															<dd className="truncate font-mono text-body dark:text-panel-body">
																{connection.sqliteStoredName}
															</dd>
														</div>
														<div className="grid min-w-0 gap-1 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline">
															<dt className="font-semibold text-meta dark:text-panel-dim">
																{t("connectorPath")}
															</dt>
															<dd className="truncate font-mono text-body dark:text-panel-body">
																{connection.sqliteRuntimePath}
															</dd>
														</div>
													</dl>
												) : null}
											</div>
										) : (
											<>
												<div className="flex flex-col gap-[7px]">
													<label
														htmlFor="database-port"
														className={LABEL_CLASS}
													>
														{t("port")}
													</label>
													<input
														id="database-port"
														type="number"
														min={1}
														max={65535}
														required
														value={form.port}
														placeholder={String(
															selectedEngine?.defaultPort ?? "",
														)}
														onChange={(event) => {
															updateField("port", event.target.value);
														}}
														className={MONO_INPUT_CLASS}
													/>
												</div>
												<div className="flex flex-col gap-[7px] sm:col-span-2">
													<label
														htmlFor="database-host"
														className={LABEL_CLASS}
													>
														{t("host")}
													</label>
													<input
														id="database-host"
														required
														value={form.host}
														onChange={(event) => {
															updateField("host", event.target.value);
														}}
														placeholder="db.internal.example"
														className={MONO_INPUT_CLASS}
													/>
													<span className="text-[11px] leading-5 text-meta dark:text-panel-dim">
														{t("hostHint")}
													</span>
												</div>
												<div className="flex flex-col gap-[7px]">
													<label
														htmlFor="database-database"
														className={LABEL_CLASS}
													>
														{t("database")}
													</label>
													<input
														id="database-database"
														required
														value={form.database}
														onChange={(event) => {
															updateField("database", event.target.value);
														}}
														placeholder="analytics"
														className={MONO_INPUT_CLASS}
													/>
												</div>
												<div className="flex flex-col gap-[7px]">
													<label
														htmlFor="database-ssl"
														className={LABEL_CLASS}
													>
														{t("sslMode")}
													</label>
													<input
														id="database-ssl"
														value={form.sslMode}
														onChange={(event) => {
															updateField("sslMode", event.target.value);
														}}
														placeholder="require"
														className={MONO_INPUT_CLASS}
													/>
												</div>
											</>
										)}
									</div>
								</EditorSection>

								{!isSQLite ? (
								<EditorSection label={t("credentials")}>
									<div className="flex flex-col gap-[18px] rounded-[10px] border border-border bg-card p-5">
										<div className="flex flex-col gap-[7px]">
											<label htmlFor="database-username" className={LABEL_CLASS}>
												{t("username")}
											</label>
											<input
												id="database-username"
												required
												autoComplete="off"
												value={form.username}
												onChange={(event) => {
													updateField("username", event.target.value);
												}}
												className={MONO_INPUT_CLASS}
											/>
										</div>
										<div className="flex flex-col gap-[7px]">
											<label htmlFor="database-password" className={LABEL_CLASS}>
												{t("password")}
												{hasReusablePassword ? (
													<span className="font-normal text-meta dark:text-panel-dim">
														{" "}
														{t("passwordKeep")}
													</span>
												) : null}
											</label>
											<input
												id="database-password"
												type="password"
												required={!hasReusablePassword}
												autoComplete="new-password"
												value={form.password}
												onChange={(event) => {
													updateField("password", event.target.value);
												}}
												className={MONO_INPUT_CLASS}
											/>
										</div>
										<p className="text-[11.5px] leading-5 text-meta dark:text-panel-dim">
											{t("credentialsHint")}
										</p>
									</div>
								</EditorSection>
								) : null}
				</div>
			</form>
			{created && (
				<AddToAgentsDialog
					key={created.id}
					kind="mcpServer"
					resource={{
						id: created.mcpServerId,
						name: created.name,
						visibility: created.visibility,
						teamIds: created.teamIds,
					}}
					onDone={() => {
						router.replace(`/mcp-servers/database/${created.id}`);
					}}
				/>
			)}
		</div>
	);
}
