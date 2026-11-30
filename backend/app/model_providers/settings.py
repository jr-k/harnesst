from pydantic_settings import BaseSettings

from app.settings import settings_config


class ModelProviderSettings(BaseSettings):
    openai_api_key: str | None = None
    deepseek_api_key: str | None = None
    anthropic_api_key: str | None = None
    google_api_key: str | None = None
    xiaomi_api_key: str | None = None
    openrouter_api_key: str | None = None
    metaai_api_key: str | None = None
    # ChatGPT subscriptions (see chatgpt.py): the public OAuth client used by
    # Codex, the `originator` header identifying this deployment to OpenAI,
    # and the client version the Codex model listing is filtered against.
    chatgpt_oauth_client_id: str = "app_EMoamEEZ73f0CkXaXp7hrann"
    chatgpt_originator: str = "harnesst"
    chatgpt_codex_client_version: str = "99.0.0"
    # The project's canonical model catalog (see whitelist.py). Defaults to
    # harnesst's hosted file so every installation picks up new models without
    # upgrading — the LiteLLM cost-map pattern. Opt out by setting
    # MODEL_WHITELIST_URL= (empty) to use only the bundled snapshot, or point
    # it at your own file. Fetch failures always fall back to the bundled
    # snapshot, so this is never on the availability path.
    model_whitelist_url: str | None = (
        "https://pub-fee562950db945e0af49322d187f2a02.r2.dev/models/whitelist.yaml"
    )

    model_config = settings_config()


model_provider_settings = ModelProviderSettings()
