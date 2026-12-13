"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	AddToAgentsDialog,
	type AttachedResource,
} from "@/components/editor/add-to-agents-dialog";
import { Alert } from "@/components/ui/alert";
import { GroupPicker } from "@/components/ui/group-picker";
import { VisibilityPicker } from "@/components/ui/visibility-picker";
import { ImageUpload } from "@/components/ui/image-upload";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import {
	isPersonalAuth,
	MCPAuthType,
	MCPCredentialScope,
	OfficialMCPServer,
	usesUserCredentials,
} from "@/types/mcp-servers";
import { groupOptions } from "@/lib/groups";
import { ConnectionTestDialog } from "../../components/connection-test-dialog";
import { MCPServerUrlField } from "../../components/mcp-server-url-field";
import { ServiceIdentityFields } from "../../components/service-identity-fields";
import { OAuthCallbackUrl } from "../../components/oauth-callback-url";
import {
	HeaderButton,
	HeaderPrimaryButton,
	SubpageHeader,
} from "@/components/layout/subpage-header";
import {
	buildMCPServerCreatePayload,
	buildServiceCredentialsPayload,
	MCPServerCreateFormErrors,
	MCPServerCreateFormValues,
	parseServiceCredentialScopes,
	requiresStaticOAuthCredentials,
	validateMCPServerCreateForm,
} from "../../lib/mcp-server-create-form";
import { useConnectionTest } from "../../lib/use-connection-test";
import {
	EMPTY_SERVICE_CREDENTIAL_FIELDS,
	ServiceIdentityProvider,
} from "../../lib/service-credential-providers";

const emptyForm: MCPServerCreateFormValues = {
	name: "",
	url: "",
	description: "",
	group: "",
	visibility: "workspace",
	teamIds: [],
	authType: "none",
	credentialScope: "shared",
	apiKey: "",
	oauthClientId: "",
	oauthClientSecret: "",
	serviceCredentialProvider: "google_service_account",
	serviceCredentialsJson: "",
	serviceCredentialScopes: "https://www.googleapis.com/auth/cloud-platform",
	serviceCredentialFields: { ...EMPTY_SERVICE_CREDENTIAL_FIELDS },
	serviceHeaders: [{ name: "", value: "" }],
	iconUrl: "",
};

const LABEL_CLASS = "text-[13px] font-semibold text-foreground";
function OptionalHint() {
	const t = useTranslations("mcpServers.custom");
	return (
		<span className="font-normal text-meta dark:text-panel-dim">
			{" "}
			{t("optional")}
		</span>
	);
}
const INPUT_CLASS =
	"w-full rounded-lg border border-input bg-card px-3 py-[9px] text-[13.5px] font-medium text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-meta dark:placeholder:text-panel-dim focus:border-brand focus:shadow-[0_0_0_3px_rgba(227,143,87,0.10)]";
const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono text-[12.5px] font-normal`;
const ERROR_CLASS = "text-[12.5px] text-destructive";

interface AuthChoice {
	authType: MCPAuthType;
	credentialScope: MCPCredentialScope;
}

const AUTH_SECTIONS = [
	{
		key: "personal",
		titleKey: "personal",
		descriptionKey: "personalDescription",
		options: [
			{
				authType: "oauth2",
				credentialScope: "personal",
				labelKey: "oauth",
				descriptionKey: "oauthDescription",
			},
			{
				authType: "api_key",
				credentialScope: "personal",
				labelKey: "personalApiKey",
				descriptionKey: "personalApiKeyDescription",
			},
			{
				authType: "custom_http",
				credentialScope: "personal",
				labelKey: "personalHeaders",
				descriptionKey: "personalHeadersDescription",
			},
		],
	},
	{
		key: "shared",
		titleKey: "shared",
		descriptionKey: "sharedDescription",
		options: [
			{
				authType: "none",
				credentialScope: "shared",
				labelKey: "none",
				descriptionKey: "noneDescription",
			},
			{
				authType: "api_key",
				credentialScope: "shared",
				labelKey: "sharedApiKey",
				descriptionKey: "sharedApiKeyDescription",
			},
			{
				authType: "service_identity",
				credentialScope: "shared",
				labelKey: "serviceIdentity",
				descriptionKey: "serviceIdentityDescription",
			},
			{
				authType: "custom_http",
				credentialScope: "shared",
				labelKey: "sharedHeaders",
				descriptionKey: "sharedHeadersDescription",
			},
		],
	},
] as const satisfies readonly {
	key: MCPCredentialScope;
	titleKey: string;
	descriptionKey: string;
	options: readonly (AuthChoice & { labelKey: string; descriptionKey: string })[];
}[];

type AuthOption = (typeof AUTH_SECTIONS)[number]["options"][number];

function AuthMethodCards({
	value,
	onChange,
	allowServiceIdentity,
}: {
	value: AuthChoice;
	onChange: (value: AuthChoice) => void;
	allowServiceIdentity: boolean;
}) {
	const t = useTranslations("mcpServers.custom.authMethods");
	const selectedPersonal = isPersonalAuth(value);
	return (
		<div
			role="radiogroup"
			aria-label={t("label")}
			className="flex flex-col gap-4"
		>
			{AUTH_SECTIONS.map((section) => (
				<div key={section.key} className="flex flex-col gap-2">
					<div>
						<div className="text-[12.5px] font-semibold text-foreground">
							{t(section.titleKey)}
						</div>
						<div className="text-[12px] text-meta dark:text-panel-dim">
							{t(section.descriptionKey)}
						</div>
					</div>
					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
						{section.options
							.filter(
								(option) =>
									option.authType !== "service_identity" ||
									allowServiceIdentity,
							)
							.map((option) => (
								<AuthMethodCard
									key={`${option.authType}:${option.credentialScope}`}
									option={option}
									selected={
										option.authType === value.authType &&
										isPersonalAuth(option) === selectedPersonal
									}
									onSelect={() => {
										onChange({
											authType: option.authType,
											credentialScope: option.credentialScope,
										});
									}}
								/>
							))}
					</div>
				</div>
			))}
		</div>
	);
}

function AuthMethodCard({
	option,
	selected,
	onSelect,
}: {
	option: AuthOption;
	selected: boolean;
	onSelect: () => void;
}) {
	const t = useTranslations("mcpServers.custom.authMethods");
	return (
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			onClick={onSelect}
			className={`flex cursor-pointer flex-col gap-[5px] rounded-[10px] border p-[13px] text-left transition-[border-color,box-shadow] ${
				selected
					? "border-brand bg-hover dark:bg-white/[0.06]"
					: "border-border hover:border-input"
			}`}
		>
			<span className="flex items-center gap-2">
				<span
					className={`flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px] ${
						selected ? "border-brand" : "border-faint"
					}`}
				>
					{selected && <span className="size-[7px] rounded-full bg-primary" />}
				</span>
				<span className="text-[13px] font-semibold text-foreground">
					{t(option.labelKey)}
				</span>
			</span>
			<span
				className={`text-[11.5px] leading-[1.45] ${
					selected
						? "text-body dark:text-panel-body"
						: "text-meta dark:text-panel-dim"
				}`}
			>
				{t(option.descriptionKey)}
			</span>
		</button>
	);
}

export default function CustomMCPServerPage() {
	const t = useTranslations("mcpServers.custom");
	const tc = useTranslations("common");
	const router = useRouter();
	const searchParams = useSearchParams();
	const appName = useAppearanceStore((state) => state.appearance.appName);
	// The catalog has no ids — the `official` param carries the entry's url.
	const officialUrl = searchParams.get("official");
	const createMcpServer = useMcpServersStore((state) => state.createMcpServer);
	const applyMcpServer = useMcpServersStore((state) => state.applyMcpServer);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);

	const [form, setForm] = useState<MCPServerCreateFormValues>(emptyForm);
	const [errors, setErrors] = useState<MCPServerCreateFormErrors>({});
	const [selectedOfficial, setSelectedOfficial] =
		useState<OfficialMCPServer | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [created, setCreated] = useState<AttachedResource | null>(null);
	const [showSecret, setShowSecret] = useState(false);
	const [credentialFileName, setCredentialFileName] = useState<string | null>(
		null,
	);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);
	const [imageFile, setImageFile] = useState<File | null>(null);

	const {
		status: testStatus,
		message: testMessage,
		reset: resetTest,
		runCandidateTest,
	} = useConnectionTest();

	// Arriving from a catalog card that needs credentials: prefill the form with
	// the official entry, including any vendor-defined custom header names.
	useEffect(() => {
		if (!officialUrl) return;
		const controller = new AbortController();
		void (async () => {
			try {
				const catalog = await mcpServersApi.listOfficialMcpServers({
					signal: controller.signal,
				});
				const official = catalog.find((server) => server.url === officialUrl);
				if (!official) return;
				setSelectedOfficial(official);
				setForm({
					name: official.name,
					url: official.url,
					description: official.description ?? "",
					group: "",
					visibility: "workspace",
					teamIds: [],
					authType: official.authType,
					credentialScope:
						official.authType === "oauth2" ? "personal" : "shared",
					apiKey: "",
					oauthClientId: "",
					oauthClientSecret: "",
					serviceCredentialProvider:
						official.serviceCredentialProviders?.[0] ??
						"google_service_account",
					serviceCredentialsJson: "",
					serviceCredentialScopes:
						official.url === "https://bigquery.googleapis.com/mcp"
							? "https://www.googleapis.com/auth/bigquery"
							: "https://www.googleapis.com/auth/cloud-platform",
					serviceCredentialFields: {
						...EMPTY_SERVICE_CREDENTIAL_FIELDS,
					},
					serviceHeaders:
						official.customHttpHeaders?.map((name) => ({
							name,
							value: "",
						})) ?? [{ name: "", value: "" }],
					iconUrl: official.iconUrl ?? "",
				});
			} catch {
				// Aborted or catalog unavailable — the blank form still works.
			}
		})();
		return () => {
			controller.abort();
		};
	}, [officialUrl]);

	const isNonDcrOAuth = requiresStaticOAuthCredentials(selectedOfficial);
	const userEntered = usesUserCredentials({
		authType: form.authType,
		credentialScope: form.credentialScope,
	});
	const isPersonalApiKey = userEntered && form.authType === "api_key";
	const isPersonalHeaders = userEntered && form.authType === "custom_http";

	const handleFormChange = (
		field: keyof MCPServerCreateFormValues,
		value: string,
	) => {
		setForm((prev) => ({ ...prev, [field]: value }));
		// Editing a field clears its error (rebuild without the key — no
		// dynamic access/delete, which static analysis flags as injection).
		setErrors(
			(prev) =>
				Object.fromEntries(
					Object.entries(prev).filter(([key]) => key !== field),
				) as MCPServerCreateFormErrors,
		);
		// A prior test result no longer reflects the edited config.
		if (testStatus !== "idle") resetTest();
	};

	const handleCreate = async () => {
		const newErrors = validateMCPServerCreateForm(form, selectedOfficial);
		setErrors(newErrors);
		if (Object.keys(newErrors).length > 0) return;

		setSubmitError(null);
		setIsSubmitting(true);
		try {
			const created = await createMcpServer(buildMCPServerCreatePayload(form));
			if (imageFile) {
				try {
					const revision = await mcpServersApi.uploadMcpServerImage(
						created.id,
						imageFile,
					);
					applyMcpServer({ ...created, imageRevision: revision });
				} catch {
					toast.warning(t("imageUploadFailed", { name: form.name.trim() }));
				}
			}
			toast.success(t("added", { name: form.name.trim() }));
			setCreated({
				id: created.id,
				name: created.name,
				visibility: created.visibility ?? "workspace",
				ownerId: created.ownerId,
				teamIds: created.teamIds,
			});
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setForbiddenOpen(true);
			} else {
				setSubmitError(getApiErrorMessage(error, t("createError")));
			}
		} finally {
			setIsSubmitting(false);
		}
	};

	const updateServiceHeader = (
		index: number,
		field: "name" | "value",
		value: string,
	) => {
		setForm((current) => ({
			...current,
			serviceHeaders: (current.serviceHeaders ?? []).map((header, position) =>
				position === index ? { ...header, [field]: value } : header,
			),
		}));
		setErrors(
			(current) =>
				Object.fromEntries(
					Object.entries(current).filter(([key]) => key !== "serviceHeaders"),
				) as MCPServerCreateFormErrors,
		);
		if (testStatus !== "idle") resetTest();
	};

	const handleTest = () => {
		if (!form.url.trim()) {
			setErrors((prev) => ({ ...prev, url: t("urlRequired") }));
			return;
		}
		void runCandidateTest({
			url: form.url,
			authType: form.authType,
			apiKey: form.apiKey,
			serviceCredentialProvider:
				form.authType === "custom_http"
					? "custom_http_headers"
					: form.serviceCredentialProvider,
			serviceCredentialsJson: buildServiceCredentialsPayload(form),
			serviceCredentialScopes: parseServiceCredentialScopes(
				form.serviceCredentialScopes ?? "",
			),
		});
	};

	const canSubmit = Boolean(form.url.trim() && form.name.trim());

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background animate-in fade-in duration-300">
			<SubpageHeader
				trail={[
					{ label: "workspace" },
					{ label: "mcp-servers", href: "/mcp-servers" },
					{ label: "add", href: "/mcp-servers/add" },
					{ label: "custom" },
				]}
			>
				<HeaderButton
					disabled={isSubmitting}
					href="/mcp-servers/add"
				>
					{tc("cancel")}
				</HeaderButton>
				<HeaderPrimaryButton
					disabled={!canSubmit || isSubmitting || created !== null}
					onClick={() => {
						void handleCreate();
					}}
				>
					{isSubmitting ? t("adding") : t("submit")}
				</HeaderPrimaryButton>
			</SubpageHeader>

			<div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-9 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				<div className="mx-auto max-w-[640px]">
					<Link
						href="/mcp-servers/add"
						className="text-[13px] font-semibold text-brand hover:underline dark:text-panel-terminal"
					>
						{t("backToCatalog")}
					</Link>
					<h1 className="mt-3.5 font-display text-[26px] font-semibold tracking-[-0.025em] text-foreground">
						{selectedOfficial
							? t("titleOfficial", { name: selectedOfficial.name })
							: t("title")}
					</h1>
					<p className="mt-2 text-[14px] leading-[1.6] text-body dark:text-panel-body text-pretty">
						{/* Gate on the ACTIVE auth method — the catalog hint must not
						    outlive a switch to another method. */}
						{(selectedOfficial?.urlOptions?.length ?? 0) > 0
							? t("introRegion", { name: selectedOfficial?.name ?? "" })
							: selectedOfficial?.requiresUrlConfiguration
							? t("introUrl", { name: selectedOfficial.name })
							: isNonDcrOAuth && form.authType === "oauth2"
								? t("introOAuth")
								: selectedOfficial?.authType === "api_key" &&
								  form.authType === "api_key" &&
								  !isPersonalApiKey
								? t("introApiKey")
								: t("intro")}
					</p>

					<div className="mt-7 flex flex-col gap-[18px]">
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="mcp-name" className={LABEL_CLASS}>
								{tc("name")} <span className="text-destructive">*</span>
							</label>
							<input
								id="mcp-name"
								placeholder={t("namePlaceholder")}
								value={form.name}
								onChange={(e) => {
									handleFormChange("name", e.target.value);
								}}
								aria-required="true"
								aria-invalid={!!errors.name}
								aria-describedby={errors.name ? "mcp-name-error" : undefined}
								className={INPUT_CLASS}
							/>
							{errors.name && (
								<span id="mcp-name-error" className={ERROR_CLASS}>
									{errors.name}
								</span>
							)}
						</div>

						{/* Remote server address */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="mcp-url" className={LABEL_CLASS}>
								{t("url")}{" "}
								<span className="text-destructive">*</span>
							</label>
							<MCPServerUrlField
								id="mcp-url"
								placeholder="https://mcp.example.com/v1"
								value={form.url}
								options={selectedOfficial?.urlOptions ?? []}
								onChange={(value) => {
									handleFormChange("url", value);
								}}
								invalid={Boolean(errors.url)}
								inputClassName={MONO_INPUT_CLASS}
							/>
							{errors.url ? (
								<span id="mcp-url-error" className={ERROR_CLASS}>
									{errors.url}
								</span>
							) : (
								<span className="text-[12px] text-meta dark:text-panel-dim">
									{t("urlHint", { appName })}
								</span>
							)}
						</div>

						<ImageUpload
							file={imageFile}
							disabled={isSubmitting}
							onFileChange={setImageFile}
							onRemove={() => {
								setImageFile(null);
							}}
							label={t("uploadedLogo")}
							className="rounded-[12px] border border-hairline bg-sidebar p-3 dark:border-white/5"
						/>

						{/* Description */}
						<div className="flex flex-col gap-[7px]">
							<label htmlFor="mcp-description" className={LABEL_CLASS}>
								{tc("description")}
								<OptionalHint />
							</label>
							<textarea
								id="mcp-description"
								rows={3}
								placeholder={t("descriptionPlaceholder")}
								value={form.description}
								onChange={(e) => {
									handleFormChange("description", e.target.value);
								}}
								className={`${INPUT_CLASS} resize-none leading-[1.55]`}
							/>
						</div>

						<GroupPicker
							value={form.group}
							groups={groupOptions(mcpServers)}
							onChange={(group) => {
								handleFormChange("group", group);
							}}
						/>
						<VisibilityPicker
							visibility={form.visibility ?? "workspace"}
							teamIds={form.teamIds ?? []}
							onChange={(visibility, teamIds) => {
								setForm((current) => ({
									...current,
									visibility,
									teamIds,
								}));
							}}
						/>

						{/* Authentication method */}
						<div className="flex flex-col gap-2.5">
							<span className={LABEL_CLASS}>{t("authMethods.label")}</span>
							<AuthMethodCards
								value={{
									authType: form.authType,
									credentialScope: form.credentialScope ?? "shared",
								}}
								allowServiceIdentity={
									!selectedOfficial ||
									(selectedOfficial.serviceCredentialProviders?.length ?? 0) > 0
								}
								onChange={(choice) => {
									setForm((current) => ({ ...current, ...choice }));
									setErrors(
										(current) =>
											Object.fromEntries(
												Object.entries(current).filter(
													([key]) =>
														key !== "authType" &&
														key !== "apiKey" &&
														key !== "serviceHeaders",
												),
											) as MCPServerCreateFormErrors,
									);
									if (testStatus !== "idle") resetTest();
								}}
							/>
						</div>

						{/* API key panel */}
						{form.authType === "api_key" && (
							<div className="flex flex-col gap-[18px] rounded-xl border border-border bg-sidebar p-[18px] dark:bg-white/5">
								<div className="text-[12.5px] leading-[1.55] text-subtle dark:text-panel-body">
									{isPersonalApiKey
										? t("personalApiKeyHint")
										: t("sharedApiKeyHint")}
								</div>
								<div className="flex flex-col gap-[7px]">
									<label htmlFor="mcp-api-key" className={LABEL_CLASS}>
										{isPersonalApiKey ? (
											<>
												{t("yourApiKey")}
												<OptionalHint />
											</>
										) : (
											<>
												{t("apiKeyBearer")}{" "}
												<span className="text-destructive">*</span>
											</>
										)}
									</label>
									<input
										id="mcp-api-key"
										type="password"
										placeholder={t("apiKeyPlaceholder")}
										value={form.apiKey}
										onChange={(e) => {
											handleFormChange("apiKey", e.target.value);
										}}
										aria-required={!isPersonalApiKey}
										aria-invalid={!!errors.apiKey}
										aria-describedby={
											errors.apiKey ? "mcp-api-key-error" : undefined
										}
										className={MONO_INPUT_CLASS}
									/>
									{errors.apiKey && (
										<span id="mcp-api-key-error" className={ERROR_CLASS}>
											{errors.apiKey}
										</span>
									)}
								</div>
							</div>
						)}

						{/* OAuth panel */}
						{form.authType === "oauth2" && (
							<div className="flex flex-col gap-[18px] rounded-xl border border-border bg-sidebar p-[18px] dark:bg-white/5">
								<div className="text-[12.5px] leading-[1.55] text-subtle dark:text-panel-body">
									{isNonDcrOAuth ? (
										t("oauthStaticHint")
									) : (
										t.rich("oauthDcrHint", {
											strong: (chunks) => (
												<strong className="text-body dark:text-panel-body">
													{chunks}
												</strong>
											),
										})
									)}
								</div>
								<OAuthCallbackUrl />
								<div className="flex flex-col gap-[7px]">
									<label htmlFor="mcp-oauth-client-id" className={LABEL_CLASS}>
										{t("clientId")}
										{isNonDcrOAuth ? "" : <OptionalHint />}
									</label>
									<input
										id="mcp-oauth-client-id"
										placeholder="client_xxxxxxxx"
										value={form.oauthClientId}
										onChange={(e) => {
											handleFormChange("oauthClientId", e.target.value);
										}}
										aria-required={isNonDcrOAuth}
										aria-invalid={!!errors.oauthClientId}
										aria-describedby={
											errors.oauthClientId
												? "mcp-oauth-client-id-error"
												: undefined
										}
										className={MONO_INPUT_CLASS}
									/>
									{errors.oauthClientId && (
										<span
											id="mcp-oauth-client-id-error"
											className={ERROR_CLASS}
										>
											{errors.oauthClientId}
										</span>
									)}
								</div>
								<div className="flex flex-col gap-[7px]">
									<label
										htmlFor="mcp-oauth-client-secret"
										className={LABEL_CLASS}
									>
										{t("clientSecret")}
										{isNonDcrOAuth ? (
											""
										) : (
											<span className="font-normal text-meta dark:text-panel-dim">
												{" "}
												{t("optionalWriteOnly")}
											</span>
										)}
									</label>
									<div className="relative">
										<input
											id="mcp-oauth-client-secret"
											type={showSecret ? "text" : "password"}
											placeholder="••••••••••••"
											value={form.oauthClientSecret}
											onChange={(e) => {
												handleFormChange("oauthClientSecret", e.target.value);
											}}
											aria-required={isNonDcrOAuth}
											aria-invalid={!!errors.oauthClientSecret}
											aria-describedby={
												errors.oauthClientSecret
													? "mcp-oauth-client-secret-error"
													: undefined
											}
											className={`${MONO_INPUT_CLASS} pr-10`}
										/>
										<button
											type="button"
											onClick={() => {
												setShowSecret((v) => !v);
											}}
											aria-label={showSecret ? t("hideSecret") : t("showSecret")}
											className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-meta transition-colors hover:text-subtle dark:text-panel-dim dark:hover:text-foreground"
										>
											{showSecret ? (
												<EyeOff className="size-[15px]" />
											) : (
												<Eye className="size-[15px]" />
											)}
										</button>
									</div>
									{errors.oauthClientSecret && (
										<span
											id="mcp-oauth-client-secret-error"
											className={ERROR_CLASS}
										>
											{errors.oauthClientSecret}
										</span>
									)}
								</div>
							</div>
						)}

						{/* Service identity panel */}
						{(form.authType === "service_identity" ||
							form.authType === "custom_http") && (
							<div className="flex flex-col gap-[18px] rounded-xl border border-border bg-sidebar p-[18px] dark:bg-white/5">
								<div className="flex items-start gap-3">
									<div className="text-[12.5px] leading-[1.55] text-subtle dark:text-panel-body">
										{isPersonalHeaders
											? t("personalHeadersHint")
											: form.authType === "custom_http"
												? t("sharedHeadersHint")
												: t("serviceIdentityHint")}
									</div>
								</div>

								{form.authType === "service_identity" && (
									<ServiceIdentityFields
										provider={
											(form.serviceCredentialProvider ??
												"google_service_account") as ServiceIdentityProvider
										}
										allowedProviders={
											selectedOfficial?.serviceCredentialProviders
										}
										fields={
											form.serviceCredentialFields ??
											EMPTY_SERVICE_CREDENTIAL_FIELDS
										}
										scopes={form.serviceCredentialScopes ?? ""}
										credentialFileName={credentialFileName}
										error={errors.serviceCredentialsJson}
										onProviderChange={(provider) => {
											setCredentialFileName(null);
											setForm((current) => ({
												...current,
												serviceCredentialProvider: provider,
												serviceCredentialsJson: "",
												serviceCredentialFields: {
													...EMPTY_SERVICE_CREDENTIAL_FIELDS,
												},
												serviceCredentialScopes:
													provider === "google_service_account"
														? "https://www.googleapis.com/auth/cloud-platform"
														: "",
											}));
											setErrors((current) => ({
												...current,
												serviceCredentialsJson: undefined,
											}));
											if (testStatus !== "idle") resetTest();
										}}
										onFieldsChange={(fields) => {
											setForm((current) => ({
												...current,
												serviceCredentialFields: fields,
											}));
											setErrors((current) => ({
												...current,
												serviceCredentialsJson: undefined,
											}));
											if (testStatus !== "idle") resetTest();
										}}
										onScopesChange={(scopes) => {
											handleFormChange("serviceCredentialScopes", scopes);
										}}
										onGoogleCredentialsChange={(contents, fileName) => {
											handleFormChange("serviceCredentialsJson", contents);
											setCredentialFileName(fileName);
										}}
										onError={(message) => {
											setErrors((current) => ({
												...current,
												serviceCredentialsJson: message,
											}));
										}}
									/>
								)}

								{form.authType === "custom_http" && (
									<div className="flex flex-col gap-3">
										<div className="flex items-center justify-between gap-3">
											<span className={LABEL_CLASS}>{t("headers")}</span>
											<button
												type="button"
												onClick={() => {
													setForm((current) => ({
														...current,
														serviceHeaders: [
															...(current.serviceHeaders ?? []),
															{ name: "", value: "" },
														],
													}));
												}}
												className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-brand hover:underline dark:text-panel-terminal"
											>
												<Plus className="size-3.5" />
												{t("addHeader")}
											</button>
										</div>
										{(form.serviceHeaders ?? []).map((header, index) => (
											<div
												key={index}
												className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_32px] gap-2"
											>
												<input
													aria-label={t("headerName", { index: index + 1 })}
													placeholder="Authorization"
													value={header.name}
													onChange={(e) => {
														updateServiceHeader(index, "name", e.target.value);
													}}
													className={MONO_INPUT_CLASS}
												/>
												<input
													aria-label={
														isPersonalHeaders
															? t("headerYourValue", { index: index + 1 })
															: t("headerValue", { index: index + 1 })
													}
													type="password"
													placeholder={
														isPersonalHeaders
															? t("headerYourValuePlaceholder")
															: "Bearer ••••••••"
													}
													value={header.value}
													onChange={(e) => {
														updateServiceHeader(index, "value", e.target.value);
													}}
													className={MONO_INPUT_CLASS}
												/>
												<button
													type="button"
													aria-label={t("removeHeader", { index: index + 1 })}
													onClick={() => {
														setForm((current) => ({
															...current,
															serviceHeaders: (
																current.serviceHeaders ?? []
															).filter((_, position) => position !== index),
														}));
													}}
													className="flex cursor-pointer items-center justify-center rounded-lg text-meta transition-colors hover:bg-destructive/10 hover:text-destructive"
												>
													<Trash2 className="size-4" />
												</button>
											</div>
										))}
										{errors.serviceHeaders && (
											<span className={ERROR_CLASS}>
												{errors.serviceHeaders}
											</span>
										)}
										<span className="text-[12px] text-meta dark:text-panel-dim">
											{isPersonalHeaders
												? t("personalHeadersFooter")
												: t("sharedHeadersFooter")}
										</span>
									</div>
								)}
							</div>
						)}

						{/* Test before adding */}
						<div className="flex items-center gap-3 rounded-xl border border-border p-[15px] pl-[18px]">
							<span className="min-w-0 flex-1">
								<span className="block text-[13.5px] font-semibold text-foreground">
									{t("testTitle")}
								</span>
								<span className="mt-px block text-[12px] text-subtle dark:text-panel-dim">
									{t("testDescription")}
								</span>
							</span>
							<HeaderButton
								accent
								disabled={testStatus === "testing" || !form.url.trim()}
								onClick={handleTest}
							>
								{testStatus === "testing" ? t("testing") : t("test")}
							</HeaderButton>
						</div>

						{submitError && (
							<Alert key={submitError} variant="error" message={submitError} />
						)}
					</div>
				</div>
			</div>

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title={t("forbiddenTitle")}
				message={t("forbiddenMessage")}
			/>
			<ConnectionTestDialog
				status={testStatus}
				message={testMessage}
				onClose={resetTest}
			/>
			{created && (
				<AddToAgentsDialog
					key={created.id}
					kind="mcpServer"
					resource={created}
					onDone={() => {
						router.push(`/mcp-servers/${created.id}?edit=1`);
					}}
				/>
			)}
		</div>
	);
}
