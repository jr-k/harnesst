import { getTranslator } from "@/i18n/translator";
import type { ServiceCredentialProvider } from "@/types/mcp-servers";

export type ServiceIdentityProvider = Exclude<
	ServiceCredentialProvider,
	"custom_http_headers"
>;

export interface ServiceCredentialFields {
	tokenUrl: string;
	clientId: string;
	clientSecret: string;
	tokenEndpointAuthMethod: "client_secret_basic" | "client_secret_post";
	audience: string;
	resource: string;
	githubAppId: string;
	githubInstallationId: string;
	githubPrivateKey: string;
	awsRegion: string;
	awsService: string;
	awsAccessKeyId: string;
	awsSecretAccessKey: string;
	awsSessionToken: string;
	azureResource: string;
	azureClientId: string;
}

export const EMPTY_SERVICE_CREDENTIAL_FIELDS: ServiceCredentialFields = {
	tokenUrl: "",
	clientId: "",
	clientSecret: "",
	tokenEndpointAuthMethod: "client_secret_basic",
	audience: "",
	resource: "",
	githubAppId: "",
	githubInstallationId: "",
	githubPrivateKey: "",
	awsRegion: "",
	awsService: "execute-api",
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsSessionToken: "",
	azureResource: "",
	azureClientId: "",
};

export const SERVICE_IDENTITY_PROVIDERS = [
	{
		value: "google_service_account",
		labelKey: "googleServiceAccount",
		descriptionKey: "googleServiceAccountDescription",
	},
	{
		value: "oauth_client_credentials",
		labelKey: "oauthClientCredentials",
		descriptionKey: "oauthClientCredentialsDescription",
	},
	{
		value: "github_app",
		labelKey: "githubApp",
		descriptionKey: "githubAppDescription",
	},
	{
		value: "aws_iam",
		labelKey: "awsIam",
		descriptionKey: "awsIamDescription",
	},
	{
		value: "azure_managed_identity",
		labelKey: "azureManagedIdentity",
		descriptionKey: "azureManagedIdentityDescription",
	},
] as const satisfies readonly {
	value: ServiceIdentityProvider;
	labelKey: string;
	descriptionKey: string;
}[];

export type ServiceProviderLabelKey =
	| (typeof SERVICE_IDENTITY_PROVIDERS)[number]["labelKey"]
	| "customHttp";

const KNOWN_SERVICE_PROVIDERS_BY_URL: Record<
	string,
	ServiceIdentityProvider[]
> = {
	"https://bigquery.googleapis.com/mcp": ["google_service_account"],
	"https://logging.googleapis.com/mcp": ["google_service_account"],
	"https://compute.googleapis.com/mcp": ["google_service_account"],
	"https://api.githubcopilot.com/mcp": ["github_app"],
};

export function knownServiceProvidersForUrl(
	url: string,
): ServiceIdentityProvider[] | undefined {
	return KNOWN_SERVICE_PROVIDERS_BY_URL[url];
}

export function providerLabelKey(
	provider: ServiceCredentialProvider,
): ServiceProviderLabelKey | undefined {
	if (provider === "custom_http_headers") return "customHttp";
	return SERVICE_IDENTITY_PROVIDERS.find((entry) => entry.value === provider)
		?.labelKey;
}

export function buildProviderCredentialsJson(
	provider: ServiceIdentityProvider,
	fields: ServiceCredentialFields,
	googleCredentialsJson: string | undefined,
): string | undefined {
	switch (provider) {
		case "google_service_account":
			return googleCredentialsJson;
		case "oauth_client_credentials":
			return JSON.stringify({
				token_url: fields.tokenUrl.trim(),
				client_id: fields.clientId.trim(),
				client_secret: fields.clientSecret,
				token_endpoint_auth_method: fields.tokenEndpointAuthMethod,
				...(fields.audience.trim() ? { audience: fields.audience.trim() } : {}),
				...(fields.resource.trim() ? { resource: fields.resource.trim() } : {}),
			});
		case "github_app":
			return JSON.stringify({
				app_id: fields.githubAppId.trim(),
				installation_id: fields.githubInstallationId.trim(),
				private_key: fields.githubPrivateKey,
			});
		case "aws_iam":
			return JSON.stringify({
				region: fields.awsRegion.trim(),
				service: fields.awsService.trim(),
				...(fields.awsAccessKeyId.trim()
					? { access_key_id: fields.awsAccessKeyId.trim() }
					: {}),
				...(fields.awsSecretAccessKey
					? { secret_access_key: fields.awsSecretAccessKey }
					: {}),
				...(fields.awsSessionToken
					? { session_token: fields.awsSessionToken }
					: {}),
			});
		case "azure_managed_identity":
			return JSON.stringify({
				resource: fields.azureResource.trim(),
				...(fields.azureClientId.trim()
					? { client_id: fields.azureClientId.trim() }
					: {}),
			});
	}
}

export function hasProviderCredentialInput(
	provider: ServiceIdentityProvider,
	fields: ServiceCredentialFields,
	googleCredentialsJson: string | undefined,
): boolean {
	switch (provider) {
		case "google_service_account":
			return Boolean(googleCredentialsJson?.trim());
		case "oauth_client_credentials":
			return Boolean(
				fields.tokenUrl.trim() || fields.clientId.trim() || fields.clientSecret,
			);
		case "github_app":
			return Boolean(
				fields.githubAppId.trim() ||
				fields.githubInstallationId.trim() ||
				fields.githubPrivateKey,
			);
		case "aws_iam":
			return Boolean(fields.awsRegion.trim() && fields.awsService.trim());
		case "azure_managed_identity":
			return Boolean(fields.azureResource.trim());
	}
}

export function validateProviderCredentials(
	provider: ServiceIdentityProvider,
	fields: ServiceCredentialFields,
	googleCredentialsJson: string | undefined,
): string | undefined {
	const t = getTranslator("mcpServers.validation");
	switch (provider) {
		case "google_service_account":
			return googleCredentialsJson?.trim()
				? undefined
				: t("googleFileRequired");
		case "oauth_client_credentials":
			if (!fields.tokenUrl.trim()) return t("tokenUrlRequired");
			if (!fields.clientId.trim()) return t("clientIdRequired");
			if (!fields.clientSecret) return t("clientSecretRequired");
			return undefined;
		case "github_app":
			if (!fields.githubAppId.trim()) return t("githubAppIdRequired");
			if (!fields.githubInstallationId.trim()) {
				return t("githubInstallationIdRequired");
			}
			if (!fields.githubPrivateKey) {
				return t("githubPrivateKeyRequired");
			}
			return undefined;
		case "aws_iam":
			if (!fields.awsRegion.trim()) return t("awsRegionRequired");
			if (!fields.awsService.trim()) return t("awsServiceRequired");
			if (
				Boolean(fields.awsAccessKeyId.trim()) !==
				Boolean(fields.awsSecretAccessKey)
			) {
				return t("awsKeysTogether");
			}
			return undefined;
		case "azure_managed_identity":
			return fields.azureResource.trim()
				? undefined
				: t("azureResourceRequired");
	}
}
