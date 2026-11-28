CREATE TYPE public.invitestatus AS ENUM (
    'pending',
    'accepted',
    'revoked'
);

CREATE TYPE public.mcp_auth_type AS ENUM (
    'none',
    'api_key',
    'oauth2',
    'service_identity',
    'custom_http'
);

CREATE TYPE public.permissionlevel AS ENUM (
    'member',
    'editor',
    'admin'
);

CREATE TYPE public.sandboxprovidertype AS ENUM (
    'opensandbox',
    'cloudrun',
    'daytona'
);

CREATE TYPE public.skillsourcekind AS ENUM (
    'github',
    'gitlab'
);

CREATE TABLE public.agent_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agent_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.agent_mcp_servers (
    agent_id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tools jsonb,
    enabled_by_default boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_sandboxes (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agent_id uuid NOT NULL,
    sandbox_id uuid NOT NULL,
    tools jsonb,
    enabled_by_default boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_skills (
    agent_id uuid NOT NULL,
    skill_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    enabled_by_default boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_slack_bots (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    bot_token_encrypted text NOT NULL,
    signing_secret_encrypted text NOT NULL,
    slack_team_id character varying(64) NOT NULL,
    slack_team_name character varying(255),
    bot_user_id character varying(64) NOT NULL,
    bot_name character varying(255),
    require_mention_in_threads boolean DEFAULT true NOT NULL,
    show_tool_callouts boolean DEFAULT true NOT NULL,
    tool_discovery_mode character varying(16) DEFAULT 'lazy'::character varying NOT NULL,
    show_harnesst_link boolean DEFAULT true NOT NULL,
    show_thinking_message boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_subagents (
    supervisor_id uuid NOT NULL,
    subagent_id uuid NOT NULL,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    enabled_by_default boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_teams (
    id uuid NOT NULL,
    agent_id uuid NOT NULL,
    team_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.agent_telegram_bots (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    require_mention_in_groups boolean DEFAULT true NOT NULL,
    show_tool_callouts boolean DEFAULT true NOT NULL,
    tool_discovery_mode character varying(24) DEFAULT 'lazy'::character varying NOT NULL,
    bot_id character varying(64) NOT NULL,
    bot_username character varying(255),
    bot_name character varying(255),
    bot_token_encrypted text NOT NULL,
    webhook_secret_encrypted text NOT NULL,
    show_harnesst_link boolean DEFAULT true NOT NULL
);

CREATE TABLE public.agent_user_permissions (
    id uuid NOT NULL,
    agent_id uuid NOT NULL,
    user_id uuid NOT NULL,
    permission public.permissionlevel NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.agent_whatsapp_connections (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    show_typing_indicator boolean DEFAULT true NOT NULL,
    show_tool_callouts boolean DEFAULT true NOT NULL,
    show_harnesst_link boolean DEFAULT true NOT NULL,
    tool_discovery_mode character varying(24) DEFAULT 'lazy'::character varying NOT NULL,
    business_account_id character varying(64) NOT NULL,
    phone_number_id character varying(64) NOT NULL,
    display_phone_number character varying(64),
    verified_name character varying(255),
    access_token_encrypted text NOT NULL,
    app_secret_encrypted text NOT NULL,
    verify_token_encrypted text NOT NULL
);

CREATE TABLE public.agents (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name character varying(255) NOT NULL,
    instructions text NOT NULL,
    owner_id uuid NOT NULL,
    emoji character varying(10),
    description character varying(255),
    is_archived boolean DEFAULT false NOT NULL,
    color character varying(7),
    image_revision uuid,
    "group" character varying(255),
    workspace_id uuid NOT NULL,
    visibility character varying(9) DEFAULT 'personal'::character varying NOT NULL,
    web_search_enabled boolean DEFAULT false NOT NULL,
    default_model_id character varying(255),
    default_reasoning_effort character varying(32),
    tool_discovery_mode character varying(16) DEFAULT 'lazy'::character varying NOT NULL,
    is_default boolean DEFAULT false NOT NULL
);

CREATE TABLE public.artifacts (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    tool_call_id character varying,
    source_path character varying NOT NULL,
    title character varying NOT NULL,
    filename character varying NOT NULL,
    mime_type character varying NOT NULL,
    sha256 character varying NOT NULL,
    storage_kind character varying NOT NULL,
    storage_key character varying NOT NULL,
    size integer NOT NULL,
    storage_bucket character varying,
    storage_endpoint character varying,
    sandbox_source_id uuid,
    sandbox_id character varying,
    origin character varying DEFAULT 'artifact'::character varying NOT NULL
);

CREATE TABLE public.checkpoint_blobs (
    thread_id text NOT NULL,
    checkpoint_ns text DEFAULT ''::text NOT NULL,
    channel text NOT NULL,
    version text NOT NULL,
    type text NOT NULL,
    blob bytea
);

CREATE TABLE public.checkpoint_migrations (
    v integer NOT NULL
);

CREATE TABLE public.checkpoint_writes (
    thread_id text NOT NULL,
    checkpoint_ns text DEFAULT ''::text NOT NULL,
    checkpoint_id text NOT NULL,
    task_id text NOT NULL,
    idx integer NOT NULL,
    channel text NOT NULL,
    type text,
    blob bytea NOT NULL,
    task_path text DEFAULT ''::text NOT NULL
);

CREATE TABLE public.checkpoints (
    thread_id text NOT NULL,
    checkpoint_ns text DEFAULT ''::text NOT NULL,
    checkpoint_id text NOT NULL,
    parent_checkpoint_id text,
    type text,
    checkpoint jsonb NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.conversation_share_artifacts (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    share_id uuid NOT NULL,
    artifact_id uuid NOT NULL,
    sha256 character varying NOT NULL,
    origin character varying NOT NULL,
    tool_call_id character varying,
    title character varying NOT NULL,
    filename character varying NOT NULL,
    mime_type character varying NOT NULL,
    size integer NOT NULL
);

CREATE TABLE public.conversation_shares (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    created_by_id uuid NOT NULL,
    checkpoint_id character varying NOT NULL,
    title character varying,
    agent_name character varying NOT NULL,
    agent_emoji character varying,
    agent_color character varying,
    tool_servers jsonb NOT NULL,
    model_id character varying,
    model_name character varying,
    memories_enabled boolean,
    cost jsonb,
    runs jsonb NOT NULL
);

CREATE TABLE public.database_connection_credentials (
    database_connection_id uuid NOT NULL,
    password_encrypted character varying NOT NULL,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.database_connections (
    workspace_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    source_id character varying(64) NOT NULL,
    engine character varying NOT NULL,
    host character varying(255),
    port integer,
    database character varying(255) NOT NULL,
    username character varying(255),
    ssl_mode character varying(64),
    connection_timeout integer NOT NULL,
    query_timeout integer NOT NULL,
    readonly boolean NOT NULL,
    max_rows integer NOT NULL,
    desired_revision integer NOT NULL,
    applied_revision integer NOT NULL,
    status character varying NOT NULL,
    last_error character varying(1000),
    last_applied_at timestamp with time zone,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sqlite_file_id uuid
);

CREATE TABLE public.database_files (
    workspace_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    original_name character varying(255) NOT NULL,
    stored_name character varying(64) NOT NULL,
    size_bytes bigint NOT NULL,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.dbhub_control_state (
    key character varying(32) NOT NULL,
    desired_revision integer NOT NULL,
    applied_revision integer NOT NULL,
    last_error character varying(1000),
    last_applied_at timestamp with time zone,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_successful_revision integer DEFAULT 0 NOT NULL,
    CONSTRAINT ck_dbhub_control_state_reconcile_fence CHECK (((desired_revision = applied_revision) OR (last_error IS NOT NULL)))
);

CREATE TABLE public.instance_appearance (
    id uuid NOT NULL,
    key character varying NOT NULL,
    app_name character varying(50) NOT NULL,
    logo_data bytea,
    logo_media_type character varying(50),
    logo_sha256 character varying(64),
    logo_revision uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    notification_badge_data bytea,
    notification_badge_media_type character varying(50),
    notification_badge_sha256 character varying(64),
    notification_badge_revision uuid
);

CREATE TABLE public.invites (
    id uuid NOT NULL,
    email character varying(255) NOT NULL,
    role character varying NOT NULL,
    token character varying NOT NULL,
    status public.invitestatus NOT NULL,
    invited_by uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    team_id uuid,
    workspace_id uuid NOT NULL
);

CREATE TABLE public.llm_usage (
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    thread_id character varying,
    message_id character varying,
    user_id uuid,
    agent_id uuid,
    project_id uuid,
    trigger_id uuid,
    channel character varying(32) NOT NULL,
    model_id character varying(255),
    input_tokens bigint DEFAULT '0'::bigint NOT NULL,
    cache_read_tokens bigint DEFAULT '0'::bigint NOT NULL,
    cache_creation_tokens bigint DEFAULT '0'::bigint NOT NULL,
    output_tokens bigint DEFAULT '0'::bigint NOT NULL,
    total_tokens bigint DEFAULT '0'::bigint NOT NULL,
    cost_usd numeric(20,10),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.llm_usage_state (
    id integer NOT NULL,
    tracking_started_at timestamp with time zone NOT NULL,
    backfill_completed_at timestamp with time zone,
    tool_shares_started_at timestamp with time zone DEFAULT now() NOT NULL,
    tool_shares_backfill_completed_at timestamp with time zone
);

CREATE TABLE public.llm_usage_tool_shares (
    id uuid NOT NULL,
    usage_id uuid NOT NULL,
    dimension character varying(16) NOT NULL,
    key uuid,
    weight numeric(12,10) NOT NULL,
    tool_calls integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_oauth_authorization_requests (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    handle_hash character varying(64) NOT NULL,
    client_id character varying(255) NOT NULL,
    state text,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    code_challenge character varying(255) NOT NULL,
    redirect_uri text NOT NULL,
    redirect_uri_provided_explicitly boolean NOT NULL,
    resource text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    user_id uuid,
    workspace_id uuid,
    code_hash character varying(64)
);

CREATE TABLE public.mcp_oauth_clients (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    client_id character varying(255) NOT NULL,
    client_secret_encrypted text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    revoked_at timestamp with time zone
);

CREATE TABLE public.mcp_oauth_grants (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    client_id character varying(255) NOT NULL,
    user_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    resource text NOT NULL,
    access_token_hash character varying(64) NOT NULL,
    access_expires_at timestamp with time zone NOT NULL,
    refresh_token_hash character varying(64) NOT NULL,
    refresh_expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone
);

CREATE TABLE public.mcp_server_api_keys (
    id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    key_encrypted text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_server_image_previews (
    id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    url_template character varying(2048) NOT NULL,
    header_name character varying(255),
    header_value_encrypted text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_server_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    mcp_server_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.mcp_server_oauth_credentials (
    id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    client_id character varying NOT NULL,
    client_secret_encrypted text NOT NULL,
    token_endpoint_auth_method character varying,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_server_service_credentials (
    id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    provider character varying NOT NULL,
    credentials_encrypted text NOT NULL,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    principal character varying,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_server_teams (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    mcp_server_id uuid NOT NULL,
    team_id uuid NOT NULL
);

CREATE TABLE public.mcp_server_user_credentials (
    id uuid NOT NULL,
    mcp_server_id uuid NOT NULL,
    user_id uuid NOT NULL,
    credentials_encrypted text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.mcp_servers (
    name character varying NOT NULL,
    url character varying NOT NULL,
    auth_type public.mcp_auth_type NOT NULL,
    icon_url character varying,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    description character varying,
    image_revision uuid,
    "group" character varying(255),
    workspace_id uuid NOT NULL,
    disabled_tools jsonb DEFAULT '[]'::jsonb NOT NULL,
    owner_id uuid NOT NULL,
    visibility character varying(9) DEFAULT 'workspace'::character varying NOT NULL,
    managed_by character varying(50),
    managed_resource_id uuid,
    credential_scope character varying DEFAULT 'shared'::character varying NOT NULL,
    personal_header_names jsonb DEFAULT '[]'::jsonb NOT NULL
);

CREATE TABLE public.memories (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid NOT NULL,
    category_id uuid NOT NULL,
    key character varying(100) NOT NULL,
    title character varying(200) NOT NULL,
    content text NOT NULL,
    source character varying(16) DEFAULT 'manual'::character varying NOT NULL,
    source_thread_id character varying
);

CREATE TABLE public.memory_categories (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    normalized_name character varying(100) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.memory_preferences (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid NOT NULL,
    auto_capture_enabled boolean DEFAULT false NOT NULL
);

CREATE TABLE public.model_provider_catalog_entries (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    provider character varying NOT NULL,
    model_id character varying NOT NULL,
    runtime_model_id character varying NOT NULL,
    display_name character varying NOT NULL,
    chef character varying NOT NULL,
    chef_slug character varying NOT NULL,
    multimodal boolean DEFAULT false NOT NULL,
    supports_structured_output boolean DEFAULT false NOT NULL,
    supports_tools boolean DEFAULT false NOT NULL,
    is_available boolean DEFAULT true NOT NULL
);

CREATE TABLE public.model_provider_credentials (
    id uuid NOT NULL,
    provider character varying NOT NULL,
    api_key_encrypted text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    base_url text
);

CREATE TABLE public.models (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider character varying NOT NULL,
    model_id character varying NOT NULL,
    is_enabled boolean NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    workspace_id uuid NOT NULL,
    is_quick boolean DEFAULT false NOT NULL
);

CREATE TABLE public.oauth_accounts (
    id uuid NOT NULL,
    provider character varying NOT NULL,
    sub_id character varying NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.password_reset_tokens (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    token_hash character varying(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL
);

CREATE TABLE public.personal_access_tokens (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    name character varying(255) NOT NULL,
    token_hash character varying NOT NULL,
    prefix character varying(12) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.project_context_files (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    path character varying(500) NOT NULL,
    content text NOT NULL,
    revision integer DEFAULT 1 NOT NULL
);

CREATE TABLE public.project_folders (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    parent_id uuid,
    name character varying(255) NOT NULL
);

CREATE TABLE public.project_teams (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid NOT NULL,
    team_id uuid NOT NULL
);

CREATE TABLE public.projects (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    workspace_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    visibility character varying(9) DEFAULT 'personal'::character varying NOT NULL,
    system_prompt text DEFAULT ''::text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    emoji character varying(10)
);

CREATE TABLE public.runs (
    id character varying NOT NULL,
    thread_id character varying NOT NULL,
    user_id uuid NOT NULL,
    status character varying NOT NULL,
    multitask_strategy character varying DEFAULT 'reject'::character varying NOT NULL,
    input jsonb,
    command jsonb,
    trigger character varying,
    config_overrides jsonb,
    output_schema jsonb,
    delivery jsonb,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    queue_position bigint,
    started_at timestamp with time zone,
    workspace_id uuid NOT NULL
);

CREATE TABLE public.sandbox_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sandbox_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.sandboxes (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name character varying(255) NOT NULL,
    description character varying(255),
    provider public.sandboxprovidertype NOT NULL,
    url character varying NOT NULL,
    config jsonb NOT NULL,
    encrypted_secret character varying,
    workspace_id uuid NOT NULL,
    image_revision uuid
);

CREATE TABLE public.skill_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    skill_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.skill_sources (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(120) NOT NULL,
    kind public.skillsourcekind NOT NULL,
    url character varying(500) NOT NULL,
    ref character varying(200) DEFAULT 'main'::character varying NOT NULL,
    subpath character varying(240),
    encrypted_token text,
    last_revision character varying(80),
    last_synced_at timestamp with time zone,
    last_status character varying(20),
    last_error text,
    last_report jsonb DEFAULT '[]'::jsonb NOT NULL,
    skill_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL
);

CREATE TABLE public.skill_teams (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    skill_id uuid NOT NULL,
    team_id uuid NOT NULL
);

CREATE TABLE public.skills (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(64) NOT NULL,
    description character varying(1024) NOT NULL,
    content text NOT NULL,
    files jsonb NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source_id uuid,
    source_url character varying(500),
    source_path text,
    source_revision character varying(80),
    digest character varying(80),
    missing_upstream boolean DEFAULT false NOT NULL,
    "group" character varying(255),
    workspace_id uuid NOT NULL,
    emoji character varying(10),
    color character varying(7),
    image_revision uuid,
    visibility character varying(9) DEFAULT 'workspace'::character varying NOT NULL
);

CREATE TABLE public.slack_identities (
    workspace_id uuid NOT NULL,
    slack_team_id character varying(64) NOT NULL,
    slack_user_id character varying(64) NOT NULL,
    user_id uuid NOT NULL,
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.slack_notification_settings (
    id uuid NOT NULL,
    key character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL
);

CREATE TABLE public.slack_thread_bindings (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    slack_bot_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    channel_id character varying(64) NOT NULL,
    slack_thread_ts character varying(64) NOT NULL,
    slack_user_id character varying(64) NOT NULL,
    last_context_ts character varying(64)
);

CREATE TABLE public.teams (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    color character varying(7),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL
);

CREATE TABLE public.telegram_approval_actions (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    token character varying(32) NOT NULL,
    telegram_bot_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    interrupt_id character varying(255) NOT NULL,
    tool_call_id character varying(255) NOT NULL,
    decision character varying(16),
    message_id bigint
);

CREATE TABLE public.telegram_context_messages (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    telegram_bot_id uuid NOT NULL,
    chat_id character varying(64) NOT NULL,
    message_thread_id character varying(64) DEFAULT ''::character varying NOT NULL,
    message_id bigint NOT NULL,
    telegram_user_id character varying(64),
    display_name character varying(255),
    text text,
    sent_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL
);

CREATE TABLE public.telegram_delivery_cursors (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    run_id character varying NOT NULL,
    telegram_bot_id uuid NOT NULL,
    primary_message_id bigint,
    extra_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    sent_artifact_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    completed boolean DEFAULT false NOT NULL
);

CREATE TABLE public.telegram_identities (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    telegram_user_id character varying(64) NOT NULL,
    user_id uuid NOT NULL,
    username character varying(255),
    display_name character varying(255)
);

CREATE TABLE public.telegram_thread_bindings (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    telegram_bot_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    chat_id character varying(64) NOT NULL,
    message_thread_id character varying(64) DEFAULT ''::character varying NOT NULL,
    telegram_user_id character varying(64) NOT NULL,
    last_context_message_id bigint
);

CREATE TABLE public.telegram_updates (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    telegram_bot_id uuid NOT NULL,
    update_id bigint NOT NULL,
    payload jsonb NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error character varying(128)
);

CREATE TABLE public.telegram_workspace_settings (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    enabled boolean DEFAULT false NOT NULL
);

CREATE TABLE public.thread_read_states (
    thread_id character varying NOT NULL,
    user_id uuid NOT NULL,
    last_read_version bigint DEFAULT '0'::bigint NOT NULL,
    manually_unread boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.threads (
    user_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    first_message_content text,
    id character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    model_id character varying,
    source character varying DEFAULT 'web'::character varying NOT NULL,
    trigger_id uuid,
    last_run_status character varying,
    reasoning_effort character varying,
    sandbox_id character varying,
    sandbox_source_id uuid,
    prompt_queue_counter bigint DEFAULT '0'::bigint NOT NULL,
    awaiting_input boolean DEFAULT false NOT NULL,
    workspace_id uuid NOT NULL,
    queue_edit_run_id character varying,
    queue_edit_expires_at timestamp with time zone,
    disabled_mcp_server_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    disabled_skill_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    disabled_sandbox_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    disabled_subagent_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    disabled_mcp_tools jsonb DEFAULT '{}'::jsonb NOT NULL,
    tool_mode character varying(16),
    memories_enabled boolean DEFAULT true NOT NULL,
    project_id uuid,
    folder_id uuid,
    completed_at timestamp with time zone,
    response_version bigint DEFAULT '0'::bigint NOT NULL,
    complete_on_success boolean DEFAULT false NOT NULL,
    notifications_enabled boolean
);

CREATE TABLE public.trigger_teams (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    trigger_id uuid NOT NULL,
    team_id uuid NOT NULL
);

CREATE TABLE public.triggers (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    instructions text NOT NULL,
    owner_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    model_id character varying(255),
    cron_expression character varying(255),
    timezone character varying(64),
    is_active boolean DEFAULT true NOT NULL,
    next_run_at timestamp with time zone,
    last_run_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reasoning_effort character varying(32),
    trigger_type character varying(8) NOT NULL,
    webhook_id uuid,
    workspace_id uuid NOT NULL,
    "group" character varying(255),
    visibility character varying(9) DEFAULT 'personal'::character varying NOT NULL,
    disabled_mcp_server_ids jsonb,
    disabled_skill_ids jsonb,
    disabled_sandbox_ids jsonb,
    disabled_subagent_ids jsonb,
    disabled_mcp_tools jsonb,
    project_id uuid,
    folder_id uuid,
    notifications_enabled boolean DEFAULT false NOT NULL,
    run_once boolean DEFAULT false NOT NULL,
    auto_complete boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_triggers_type_fields CHECK (((((trigger_type)::text = 'schedule'::text) AND (cron_expression IS NOT NULL) AND (timezone IS NOT NULL) AND (webhook_id IS NULL)) OR (((trigger_type)::text = 'webhook'::text) AND (cron_expression IS NULL) AND (timezone IS NULL) AND (next_run_at IS NULL) AND (webhook_id IS NOT NULL))))
);

CREATE TABLE public.user_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.user_two_factors (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid NOT NULL,
    secret_encrypted character varying NOT NULL,
    backup_code_hashes json NOT NULL,
    last_used_totp_counter bigint
);

CREATE TABLE public.users (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name character varying(255),
    email character varying(255),
    password_hash text,
    picture_url character varying(1024),
    first_name character varying(100),
    last_name character varying(100),
    image_revision uuid,
    two_factor_enabled boolean DEFAULT false NOT NULL,
    can_create_workspace boolean DEFAULT false NOT NULL,
    is_instance_owner boolean DEFAULT false NOT NULL,
    can_delete_threads boolean DEFAULT true NOT NULL,
    preferences_onboarding_version integer DEFAULT 0 NOT NULL,
    notifications_enabled boolean DEFAULT true NOT NULL,
    timezone character varying(64),
    CONSTRAINT ck_users_instance_owner_can_create_workspace CHECK (((NOT is_instance_owner) OR can_create_workspace))
);

CREATE TABLE public.web_push_deliveries (
    id uuid NOT NULL,
    subscription_id uuid NOT NULL,
    run_id character varying NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone NOT NULL,
    claimed_at timestamp with time zone,
    payload jsonb NOT NULL,
    last_error character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.web_push_subscriptions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    endpoint_hash character varying(64) NOT NULL,
    endpoint_encrypted text NOT NULL,
    p256dh_encrypted text NOT NULL,
    auth_encrypted text NOT NULL,
    user_agent character varying(512),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.whatsapp_approval_actions (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    token character varying(32) NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    interrupt_id character varying(255) NOT NULL,
    tool_call_id character varying(255) NOT NULL,
    decision character varying(16),
    message_id character varying(255)
);

CREATE TABLE public.whatsapp_context_messages (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    chat_id character varying(128) NOT NULL,
    message_id character varying(255) NOT NULL,
    whatsapp_user_id character varying(64),
    display_name character varying(255),
    text text,
    sent_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL
);

CREATE TABLE public.whatsapp_delivery_cursors (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    run_id character varying NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    sent_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    sent_artifact_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    completed boolean DEFAULT false NOT NULL
);

CREATE TABLE public.whatsapp_identities (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    whatsapp_user_id character varying(64) NOT NULL,
    user_id uuid NOT NULL,
    phone_number character varying(64),
    display_name character varying(255)
);

CREATE TABLE public.whatsapp_outbound_messages (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    message_id character varying(255) NOT NULL,
    recipient_id character varying(128) NOT NULL,
    status character varying(16) NOT NULL,
    status_at timestamp with time zone NOT NULL,
    error text
);

CREATE TABLE public.whatsapp_sessions (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    recipient_type character varying(16) NOT NULL,
    recipient_id character varying(128) NOT NULL,
    last_user_message_at timestamp with time zone NOT NULL
);

CREATE TABLE public.whatsapp_thread_bindings (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    thread_id character varying NOT NULL,
    chat_id character varying(128) NOT NULL,
    whatsapp_user_id character varying(64) NOT NULL,
    last_context_at timestamp with time zone
);

CREATE TABLE public.whatsapp_webhook_events (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    whatsapp_connection_id uuid NOT NULL,
    event_key character varying(64) NOT NULL,
    payload jsonb NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer NOT NULL,
    last_error character varying(128)
);

CREATE TABLE public.whatsapp_workspace_settings (
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    enabled boolean DEFAULT false NOT NULL
);

CREATE TABLE public.workspace_authentication (
    id uuid NOT NULL,
    key character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    google_client_id_encrypted text,
    google_client_secret_encrypted text,
    google_exclusive boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    enforce_two_factor boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_workspace_authentication_google_pair CHECK (((google_client_id_encrypted IS NULL) = (google_client_secret_encrypted IS NULL)))
);

CREATE TABLE public.workspace_event_outbox (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    target_user_id uuid,
    kind character varying(50) NOT NULL,
    thread_id character varying
);

CREATE TABLE public.workspace_images (
    id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    data bytea NOT NULL,
    media_type character varying(50) NOT NULL,
    sha256 character varying(64) NOT NULL
);

CREATE TABLE public.workspace_memberships (
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(10) DEFAULT 'member'::character varying NOT NULL,
    team_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.workspace_observability (
    id uuid NOT NULL,
    key character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    base_url character varying(2048) DEFAULT 'https://cloud.langfuse.com'::character varying NOT NULL,
    public_key_encrypted text,
    secret_key_encrypted text,
    timeout_seconds integer DEFAULT 15 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_id uuid NOT NULL,
    CONSTRAINT ck_workspace_observability_credentials_pair CHECK (((public_key_encrypted IS NULL) = (secret_key_encrypted IS NULL))),
    CONSTRAINT ck_workspace_observability_timeout CHECK (((timeout_seconds >= 1) AND (timeout_seconds <= 120)))
);

CREATE TABLE public.workspace_usage_settings (
    id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    currency character varying(3) NOT NULL,
    usd_rate numeric(12,6) NOT NULL,
    monthly_budget numeric(14,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_workspace_usage_settings_budget CHECK (((monthly_budget IS NULL) OR (monthly_budget > (0)::numeric))),
    CONSTRAINT ck_workspace_usage_settings_rate CHECK ((usd_rate > (0)::numeric))
);

CREATE TABLE public.workspaces (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    emoji character varying(10),
    color character varying(7),
    image_revision uuid
);

ALTER TABLE ONLY public.agent_images
    ADD CONSTRAINT agent_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_mcp_servers
    ADD CONSTRAINT agent_mcp_server_bindings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT agent_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_sandboxes
    ADD CONSTRAINT agent_sandboxes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_pkey PRIMARY KEY (agent_id, skill_id);

ALTER TABLE ONLY public.agent_slack_bots
    ADD CONSTRAINT agent_slack_bots_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_subagents
    ADD CONSTRAINT agent_subagent_bindings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_teams
    ADD CONSTRAINT agent_teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_telegram_bots
    ADD CONSTRAINT agent_telegram_bots_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_user_permissions
    ADD CONSTRAINT agent_user_permissions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_whatsapp_connections
    ADD CONSTRAINT agent_whatsapp_connections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.checkpoint_blobs
    ADD CONSTRAINT checkpoint_blobs_pkey PRIMARY KEY (thread_id, checkpoint_ns, channel, version);

ALTER TABLE ONLY public.checkpoint_migrations
    ADD CONSTRAINT checkpoint_migrations_pkey PRIMARY KEY (v);

ALTER TABLE ONLY public.checkpoint_writes
    ADD CONSTRAINT checkpoint_writes_pkey PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx);

ALTER TABLE ONLY public.checkpoints
    ADD CONSTRAINT checkpoints_pkey PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id);

ALTER TABLE ONLY public.conversation_share_artifacts
    ADD CONSTRAINT conversation_share_artifacts_pkey PRIMARY KEY (share_id, artifact_id);

ALTER TABLE ONLY public.conversation_shares
    ADD CONSTRAINT conversation_shares_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.database_connection_credentials
    ADD CONSTRAINT database_connection_credentials_database_connection_id_key UNIQUE (database_connection_id);

ALTER TABLE ONLY public.database_connection_credentials
    ADD CONSTRAINT database_connection_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_mcp_server_id_key UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_source_id_key UNIQUE (source_id);

ALTER TABLE ONLY public.database_files
    ADD CONSTRAINT database_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.database_files
    ADD CONSTRAINT database_files_stored_name_key UNIQUE (stored_name);

ALTER TABLE ONLY public.dbhub_control_state
    ADD CONSTRAINT dbhub_control_state_key_key UNIQUE (key);

ALTER TABLE ONLY public.dbhub_control_state
    ADD CONSTRAINT dbhub_control_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.instance_appearance
    ADD CONSTRAINT instance_appearance_key_key UNIQUE (key);

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.llm_usage_state
    ADD CONSTRAINT llm_usage_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.llm_usage_tool_shares
    ADD CONSTRAINT llm_usage_tool_shares_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_oauth_authorization_requests
    ADD CONSTRAINT mcp_oauth_authorization_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_oauth_clients
    ADD CONSTRAINT mcp_oauth_clients_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_oauth_grants
    ADD CONSTRAINT mcp_oauth_grants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_api_keys
    ADD CONSTRAINT mcp_server_api_keys_mcp_server_id_key UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.mcp_server_api_keys
    ADD CONSTRAINT mcp_server_api_keys_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_image_previews
    ADD CONSTRAINT mcp_server_image_previews_mcp_server_id_key UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.mcp_server_image_previews
    ADD CONSTRAINT mcp_server_image_previews_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_images
    ADD CONSTRAINT mcp_server_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_oauth_credentials
    ADD CONSTRAINT mcp_server_oauth_credentials_mcp_server_id_key UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.mcp_server_oauth_credentials
    ADD CONSTRAINT mcp_server_oauth_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_service_credentials
    ADD CONSTRAINT mcp_server_service_credentials_mcp_server_id_key UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.mcp_server_service_credentials
    ADD CONSTRAINT mcp_server_service_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_teams
    ADD CONSTRAINT mcp_server_teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_server_user_credentials
    ADD CONSTRAINT mcp_server_user_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.mcp_servers
    ADD CONSTRAINT mcp_servers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.memories
    ADD CONSTRAINT memories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.memory_categories
    ADD CONSTRAINT memory_categories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.memory_preferences
    ADD CONSTRAINT memory_preferences_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.model_provider_catalog_entries
    ADD CONSTRAINT model_provider_catalog_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.model_provider_credentials
    ADD CONSTRAINT model_provider_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.models
    ADD CONSTRAINT models_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_provider_sub_id_key UNIQUE (provider, sub_id);

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.personal_access_tokens
    ADD CONSTRAINT personal_access_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.slack_identities
    ADD CONSTRAINT pk_slack_identities PRIMARY KEY (id);

ALTER TABLE ONLY public.project_context_files
    ADD CONSTRAINT project_context_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_folders
    ADD CONSTRAINT project_folders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.project_teams
    ADD CONSTRAINT project_teams_pkey PRIMARY KEY (project_id, team_id);

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.sandbox_images
    ADD CONSTRAINT sandbox_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.sandboxes
    ADD CONSTRAINT sandboxes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.skill_images
    ADD CONSTRAINT skill_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.skill_sources
    ADD CONSTRAINT skill_sources_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.skill_teams
    ADD CONSTRAINT skill_teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.skills
    ADD CONSTRAINT skills_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.slack_notification_settings
    ADD CONSTRAINT slack_notification_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.slack_thread_bindings
    ADD CONSTRAINT slack_thread_bindings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT telegram_approval_actions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_context_messages
    ADD CONSTRAINT telegram_context_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_delivery_cursors
    ADD CONSTRAINT telegram_delivery_cursors_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_identities
    ADD CONSTRAINT telegram_identities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_thread_bindings
    ADD CONSTRAINT telegram_thread_bindings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_updates
    ADD CONSTRAINT telegram_updates_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.telegram_workspace_settings
    ADD CONSTRAINT telegram_workspace_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.thread_read_states
    ADD CONSTRAINT thread_read_states_pkey PRIMARY KEY (thread_id, user_id);

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT threads_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.trigger_teams
    ADD CONSTRAINT trigger_teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT triggers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.agent_images
    ADD CONSTRAINT uq_agent_image_agent_id UNIQUE (agent_id);

ALTER TABLE ONLY public.agent_sandboxes
    ADD CONSTRAINT uq_agent_sandbox UNIQUE (agent_id);

ALTER TABLE ONLY public.agent_slack_bots
    ADD CONSTRAINT uq_agent_slack_bot_installation UNIQUE (slack_team_id, bot_user_id);

ALTER TABLE ONLY public.agent_teams
    ADD CONSTRAINT uq_agent_team UNIQUE (agent_id, team_id);

ALTER TABLE ONLY public.agent_user_permissions
    ADD CONSTRAINT uq_agent_user_permission UNIQUE (agent_id, user_id);

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT uq_artifacts_workspace_thread_call_path UNIQUE (workspace_id, thread_id, tool_call_id, source_path);

ALTER TABLE ONLY public.conversation_shares
    ADD CONSTRAINT uq_conversation_shares_workspace_thread UNIQUE (workspace_id, thread_id);

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT uq_llm_usage_thread_message UNIQUE (thread_id, message_id);

ALTER TABLE ONLY public.llm_usage_tool_shares
    ADD CONSTRAINT uq_llm_usage_tool_shares_usage_dimension_key UNIQUE NULLS NOT DISTINCT (usage_id, dimension, key);

ALTER TABLE ONLY public.mcp_server_images
    ADD CONSTRAINT uq_mcp_server_image_server_id UNIQUE (mcp_server_id);

ALTER TABLE ONLY public.mcp_server_user_credentials
    ADD CONSTRAINT uq_mcp_server_user_credential UNIQUE (mcp_server_id, user_id);

ALTER TABLE ONLY public.mcp_server_teams
    ADD CONSTRAINT uq_mcp_server_visibility_team UNIQUE (mcp_server_id, team_id);

ALTER TABLE ONLY public.memories
    ADD CONSTRAINT uq_memories_category_key UNIQUE (category_id, key);

ALTER TABLE ONLY public.memory_categories
    ADD CONSTRAINT uq_memory_categories_user_name UNIQUE (user_id, normalized_name);

ALTER TABLE ONLY public.memory_preferences
    ADD CONSTRAINT uq_memory_preferences_user_id UNIQUE (user_id);

ALTER TABLE ONLY public.model_provider_credentials
    ADD CONSTRAINT uq_model_credentials_workspace_provider UNIQUE (workspace_id, provider);

ALTER TABLE ONLY public.model_provider_catalog_entries
    ADD CONSTRAINT uq_model_provider_catalog_workspace_provider_model UNIQUE (workspace_id, provider, model_id);

ALTER TABLE ONLY public.models
    ADD CONSTRAINT uq_models_workspace_provider_model UNIQUE (workspace_id, provider, model_id);

ALTER TABLE ONLY public.workspace_observability
    ADD CONSTRAINT uq_observability_workspace_key UNIQUE (workspace_id, key);

ALTER TABLE ONLY public.project_context_files
    ADD CONSTRAINT uq_project_context_file_path UNIQUE (project_id, path);

ALTER TABLE ONLY public.project_folders
    ADD CONSTRAINT uq_project_folder_sibling_name UNIQUE NULLS NOT DISTINCT (project_id, parent_id, name);

ALTER TABLE ONLY public.sandbox_images
    ADD CONSTRAINT uq_sandbox_image_sandbox_id UNIQUE (sandbox_id);

ALTER TABLE ONLY public.skill_images
    ADD CONSTRAINT uq_skill_image_skill_id UNIQUE (skill_id);

ALTER TABLE ONLY public.skill_teams
    ADD CONSTRAINT uq_skill_visibility_team UNIQUE (skill_id, team_id);

ALTER TABLE ONLY public.skills
    ADD CONSTRAINT uq_skills_workspace_name UNIQUE (workspace_id, name);

ALTER TABLE ONLY public.slack_identities
    ADD CONSTRAINT uq_slack_identity_external UNIQUE (workspace_id, slack_team_id, slack_user_id);

ALTER TABLE ONLY public.slack_identities
    ADD CONSTRAINT uq_slack_identity_internal UNIQUE (workspace_id, slack_team_id, user_id);

ALTER TABLE ONLY public.slack_notification_settings
    ADD CONSTRAINT uq_slack_notifications_workspace_key UNIQUE (workspace_id, key);

ALTER TABLE ONLY public.slack_thread_bindings
    ADD CONSTRAINT uq_slack_thread_external UNIQUE (slack_bot_id, channel_id, slack_thread_ts);

ALTER TABLE ONLY public.slack_thread_bindings
    ADD CONSTRAINT uq_slack_thread_internal UNIQUE (thread_id);

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT uq_team_workspace_name UNIQUE (workspace_id, name);

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT uq_telegram_approval_request UNIQUE (thread_id, interrupt_id, tool_call_id);

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT uq_telegram_approval_token UNIQUE (token);

ALTER TABLE ONLY public.telegram_context_messages
    ADD CONSTRAINT uq_telegram_context_message UNIQUE (telegram_bot_id, chat_id, message_id);

ALTER TABLE ONLY public.telegram_delivery_cursors
    ADD CONSTRAINT uq_telegram_delivery_run UNIQUE (run_id);

ALTER TABLE ONLY public.telegram_identities
    ADD CONSTRAINT uq_telegram_identity_external UNIQUE (workspace_id, telegram_user_id);

ALTER TABLE ONLY public.telegram_identities
    ADD CONSTRAINT uq_telegram_identity_internal UNIQUE (workspace_id, user_id);

ALTER TABLE ONLY public.telegram_thread_bindings
    ADD CONSTRAINT uq_telegram_thread_external UNIQUE (telegram_bot_id, chat_id, message_thread_id, telegram_user_id);

ALTER TABLE ONLY public.telegram_thread_bindings
    ADD CONSTRAINT uq_telegram_thread_internal UNIQUE (thread_id);

ALTER TABLE ONLY public.telegram_updates
    ADD CONSTRAINT uq_telegram_update UNIQUE (telegram_bot_id, update_id);

ALTER TABLE ONLY public.telegram_workspace_settings
    ADD CONSTRAINT uq_telegram_workspace_settings_workspace UNIQUE (workspace_id);

ALTER TABLE ONLY public.trigger_teams
    ADD CONSTRAINT uq_trigger_visibility_team UNIQUE (trigger_id, team_id);

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT uq_triggers_webhook_id UNIQUE (webhook_id);

ALTER TABLE ONLY public.user_images
    ADD CONSTRAINT uq_user_image_user_id UNIQUE (user_id);

ALTER TABLE ONLY public.user_two_factors
    ADD CONSTRAINT uq_user_two_factor_user_id UNIQUE (user_id);

ALTER TABLE ONLY public.web_push_deliveries
    ADD CONSTRAINT uq_web_push_deliveries_subscription_run UNIQUE (subscription_id, run_id);

ALTER TABLE ONLY public.web_push_subscriptions
    ADD CONSTRAINT uq_web_push_subscriptions_endpoint_hash UNIQUE (endpoint_hash);

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT uq_whatsapp_approval_request UNIQUE (thread_id, interrupt_id, tool_call_id);

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT uq_whatsapp_approval_token UNIQUE (token);

ALTER TABLE ONLY public.whatsapp_context_messages
    ADD CONSTRAINT uq_whatsapp_context_message UNIQUE (whatsapp_connection_id, message_id);

ALTER TABLE ONLY public.whatsapp_delivery_cursors
    ADD CONSTRAINT uq_whatsapp_delivery_run UNIQUE (run_id);

ALTER TABLE ONLY public.whatsapp_identities
    ADD CONSTRAINT uq_whatsapp_identity_external UNIQUE (workspace_id, whatsapp_user_id);

ALTER TABLE ONLY public.whatsapp_identities
    ADD CONSTRAINT uq_whatsapp_identity_internal UNIQUE (workspace_id, user_id);

ALTER TABLE ONLY public.whatsapp_outbound_messages
    ADD CONSTRAINT uq_whatsapp_outbound_message UNIQUE (whatsapp_connection_id, message_id);

ALTER TABLE ONLY public.whatsapp_sessions
    ADD CONSTRAINT uq_whatsapp_session_recipient UNIQUE (whatsapp_connection_id, recipient_type, recipient_id);

ALTER TABLE ONLY public.whatsapp_thread_bindings
    ADD CONSTRAINT uq_whatsapp_thread_external UNIQUE (whatsapp_connection_id, chat_id, whatsapp_user_id);

ALTER TABLE ONLY public.whatsapp_thread_bindings
    ADD CONSTRAINT uq_whatsapp_thread_internal UNIQUE (thread_id);

ALTER TABLE ONLY public.whatsapp_webhook_events
    ADD CONSTRAINT uq_whatsapp_webhook_event UNIQUE (whatsapp_connection_id, event_key);

ALTER TABLE ONLY public.whatsapp_workspace_settings
    ADD CONSTRAINT uq_whatsapp_workspace_settings_workspace UNIQUE (workspace_id);

ALTER TABLE ONLY public.workspace_authentication
    ADD CONSTRAINT uq_workspace_authentication_workspace_key UNIQUE (workspace_id, key);

ALTER TABLE ONLY public.workspace_images
    ADD CONSTRAINT uq_workspace_image_workspace_id UNIQUE (workspace_id);

ALTER TABLE ONLY public.workspace_memberships
    ADD CONSTRAINT uq_workspace_membership_workspace_user UNIQUE (workspace_id, user_id);

ALTER TABLE ONLY public.user_images
    ADD CONSTRAINT user_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_two_factors
    ADD CONSTRAINT user_two_factors_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.web_push_deliveries
    ADD CONSTRAINT web_push_deliveries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.web_push_subscriptions
    ADD CONSTRAINT web_push_subscriptions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT whatsapp_approval_actions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_context_messages
    ADD CONSTRAINT whatsapp_context_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_delivery_cursors
    ADD CONSTRAINT whatsapp_delivery_cursors_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_identities
    ADD CONSTRAINT whatsapp_identities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_outbound_messages
    ADD CONSTRAINT whatsapp_outbound_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_sessions
    ADD CONSTRAINT whatsapp_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_thread_bindings
    ADD CONSTRAINT whatsapp_thread_bindings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_webhook_events
    ADD CONSTRAINT whatsapp_webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.whatsapp_workspace_settings
    ADD CONSTRAINT whatsapp_workspace_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.instance_appearance
    ADD CONSTRAINT workspace_appearance_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_authentication
    ADD CONSTRAINT workspace_authentication_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_event_outbox
    ADD CONSTRAINT workspace_event_outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_images
    ADD CONSTRAINT workspace_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_memberships
    ADD CONSTRAINT workspace_memberships_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_observability
    ADD CONSTRAINT workspace_observability_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_usage_settings
    ADD CONSTRAINT workspace_usage_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_usage_settings
    ADD CONSTRAINT workspace_usage_settings_workspace_id_key UNIQUE (workspace_id);

ALTER TABLE ONLY public.workspaces
    ADD CONSTRAINT workspaces_pkey PRIMARY KEY (id);

CREATE INDEX checkpoint_blobs_thread_id_idx ON public.checkpoint_blobs USING btree (thread_id);

CREATE INDEX checkpoint_writes_thread_id_idx ON public.checkpoint_writes USING btree (thread_id);

CREATE INDEX checkpoints_thread_id_idx ON public.checkpoints USING btree (thread_id);

CREATE INDEX ix_agent_images_agent_id ON public.agent_images USING btree (agent_id);

CREATE INDEX ix_agent_mcp_servers_agent_id ON public.agent_mcp_servers USING btree (agent_id);

CREATE UNIQUE INDEX ix_agent_mcp_servers_agent_server ON public.agent_mcp_servers USING btree (agent_id, mcp_server_id);

CREATE INDEX ix_agent_sandboxes_sandbox_id ON public.agent_sandboxes USING btree (sandbox_id);

CREATE INDEX ix_agent_skills_skill_id ON public.agent_skills USING btree (skill_id);

CREATE INDEX ix_agent_slack_bots_agent_id ON public.agent_slack_bots USING btree (agent_id);

CREATE INDEX ix_agent_slack_bots_slack_team_id ON public.agent_slack_bots USING btree (slack_team_id);

CREATE INDEX ix_agent_slack_bots_workspace_id ON public.agent_slack_bots USING btree (workspace_id);

CREATE INDEX ix_agent_subagents_subagent_id ON public.agent_subagents USING btree (subagent_id);

CREATE INDEX ix_agent_subagents_supervisor_id ON public.agent_subagents USING btree (supervisor_id);

CREATE UNIQUE INDEX ix_agent_subagents_supervisor_subagent ON public.agent_subagents USING btree (supervisor_id, subagent_id);

CREATE INDEX ix_agent_teams_team_id ON public.agent_teams USING btree (team_id);

CREATE INDEX ix_agent_telegram_bots_agent_id ON public.agent_telegram_bots USING btree (agent_id);

CREATE UNIQUE INDEX ix_agent_telegram_bots_bot_id ON public.agent_telegram_bots USING btree (bot_id);

CREATE INDEX ix_agent_telegram_bots_workspace_id ON public.agent_telegram_bots USING btree (workspace_id);

CREATE INDEX ix_agent_whatsapp_connections_agent_id ON public.agent_whatsapp_connections USING btree (agent_id);

CREATE INDEX ix_agent_whatsapp_connections_business_account_id ON public.agent_whatsapp_connections USING btree (business_account_id);

CREATE UNIQUE INDEX ix_agent_whatsapp_connections_phone_number_id ON public.agent_whatsapp_connections USING btree (phone_number_id);

CREATE INDEX ix_agent_whatsapp_connections_workspace_id ON public.agent_whatsapp_connections USING btree (workspace_id);

CREATE INDEX ix_agents_group ON public.agents USING btree ("group");

CREATE INDEX ix_agents_owner_id ON public.agents USING btree (owner_id);

CREATE INDEX ix_agents_workspace_id ON public.agents USING btree (workspace_id);

CREATE INDEX ix_artifacts_thread_id ON public.artifacts USING btree (thread_id);

CREATE INDEX ix_artifacts_workspace_id ON public.artifacts USING btree (workspace_id);

CREATE INDEX ix_conversation_shares_thread_id ON public.conversation_shares USING btree (thread_id);

CREATE INDEX ix_conversation_shares_workspace_id ON public.conversation_shares USING btree (workspace_id);

CREATE INDEX ix_database_connections_owner_id ON public.database_connections USING btree (owner_id);

CREATE INDEX ix_database_connections_sqlite_file_id ON public.database_connections USING btree (sqlite_file_id);

CREATE INDEX ix_database_connections_workspace_id ON public.database_connections USING btree (workspace_id);

CREATE INDEX ix_database_files_owner_id ON public.database_files USING btree (owner_id);

CREATE INDEX ix_database_files_workspace_id ON public.database_files USING btree (workspace_id);

CREATE INDEX ix_invites_email ON public.invites USING btree (email);

CREATE UNIQUE INDEX ix_invites_token ON public.invites USING btree (token);

CREATE INDEX ix_invites_workspace_id ON public.invites USING btree (workspace_id);

CREATE INDEX ix_llm_usage_agent_id ON public.llm_usage USING btree (agent_id);

CREATE INDEX ix_llm_usage_project_id ON public.llm_usage USING btree (project_id);

CREATE INDEX ix_llm_usage_trigger_id ON public.llm_usage USING btree (trigger_id);

CREATE INDEX ix_llm_usage_user_id ON public.llm_usage USING btree (user_id);

CREATE INDEX ix_llm_usage_workspace_occurred_at ON public.llm_usage USING btree (workspace_id, occurred_at);

CREATE INDEX ix_mcp_oauth_authorization_requests_client_id ON public.mcp_oauth_authorization_requests USING btree (client_id);

CREATE UNIQUE INDEX ix_mcp_oauth_authorization_requests_code_hash ON public.mcp_oauth_authorization_requests USING btree (code_hash);

CREATE INDEX ix_mcp_oauth_authorization_requests_expires_at ON public.mcp_oauth_authorization_requests USING btree (expires_at);

CREATE UNIQUE INDEX ix_mcp_oauth_authorization_requests_handle_hash ON public.mcp_oauth_authorization_requests USING btree (handle_hash);

CREATE INDEX ix_mcp_oauth_authorization_requests_status ON public.mcp_oauth_authorization_requests USING btree (status);

CREATE INDEX ix_mcp_oauth_authorization_requests_user_id ON public.mcp_oauth_authorization_requests USING btree (user_id);

CREATE INDEX ix_mcp_oauth_authorization_requests_workspace_id ON public.mcp_oauth_authorization_requests USING btree (workspace_id);

CREATE UNIQUE INDEX ix_mcp_oauth_clients_client_id ON public.mcp_oauth_clients USING btree (client_id);

CREATE INDEX ix_mcp_oauth_grants_access_expires_at ON public.mcp_oauth_grants USING btree (access_expires_at);

CREATE UNIQUE INDEX ix_mcp_oauth_grants_access_token_hash ON public.mcp_oauth_grants USING btree (access_token_hash);

CREATE INDEX ix_mcp_oauth_grants_client_id ON public.mcp_oauth_grants USING btree (client_id);

CREATE INDEX ix_mcp_oauth_grants_refresh_expires_at ON public.mcp_oauth_grants USING btree (refresh_expires_at);

CREATE UNIQUE INDEX ix_mcp_oauth_grants_refresh_token_hash ON public.mcp_oauth_grants USING btree (refresh_token_hash);

CREATE INDEX ix_mcp_oauth_grants_user_id ON public.mcp_oauth_grants USING btree (user_id);

CREATE INDEX ix_mcp_oauth_grants_workspace_id ON public.mcp_oauth_grants USING btree (workspace_id);

CREATE INDEX ix_mcp_server_images_mcp_server_id ON public.mcp_server_images USING btree (mcp_server_id);

CREATE INDEX ix_mcp_server_teams_mcp_server_id ON public.mcp_server_teams USING btree (mcp_server_id);

CREATE INDEX ix_mcp_server_teams_team_id ON public.mcp_server_teams USING btree (team_id);

CREATE INDEX ix_mcp_server_user_credentials_mcp_server_id ON public.mcp_server_user_credentials USING btree (mcp_server_id);

CREATE INDEX ix_mcp_server_user_credentials_user_id ON public.mcp_server_user_credentials USING btree (user_id);

CREATE INDEX ix_mcp_servers_group ON public.mcp_servers USING btree ("group");

CREATE INDEX ix_mcp_servers_managed_by ON public.mcp_servers USING btree (managed_by);

CREATE INDEX ix_mcp_servers_managed_resource_id ON public.mcp_servers USING btree (managed_resource_id);

CREATE INDEX ix_mcp_servers_owner_id ON public.mcp_servers USING btree (owner_id);

CREATE INDEX ix_mcp_servers_workspace_id ON public.mcp_servers USING btree (workspace_id);

CREATE INDEX ix_memories_category_id ON public.memories USING btree (category_id);

CREATE INDEX ix_memories_source_thread_id ON public.memories USING btree (source_thread_id);

CREATE INDEX ix_memories_user_id ON public.memories USING btree (user_id);

CREATE INDEX ix_memories_user_updated ON public.memories USING btree (user_id, updated_at);

CREATE INDEX ix_memory_categories_user_id ON public.memory_categories USING btree (user_id);

CREATE INDEX ix_memory_categories_user_position ON public.memory_categories USING btree (user_id, "position");

CREATE INDEX ix_memory_preferences_user_id ON public.memory_preferences USING btree (user_id);

CREATE INDEX ix_model_provider_catalog_entries_provider ON public.model_provider_catalog_entries USING btree (provider);

CREATE INDEX ix_model_provider_catalog_entries_workspace_id ON public.model_provider_catalog_entries USING btree (workspace_id);

CREATE INDEX ix_model_provider_credentials_provider ON public.model_provider_credentials USING btree (provider);

CREATE INDEX ix_model_provider_credentials_workspace_id ON public.model_provider_credentials USING btree (workspace_id);

CREATE INDEX ix_models_workspace_id ON public.models USING btree (workspace_id);

CREATE INDEX ix_oauth_accounts_provider ON public.oauth_accounts USING btree (provider);

CREATE INDEX ix_oauth_accounts_sub_id ON public.oauth_accounts USING btree (sub_id);

CREATE INDEX ix_password_reset_tokens_expires_at ON public.password_reset_tokens USING btree (expires_at);

CREATE UNIQUE INDEX ix_password_reset_tokens_token_hash ON public.password_reset_tokens USING btree (token_hash);

CREATE INDEX ix_password_reset_tokens_user_id ON public.password_reset_tokens USING btree (user_id);

CREATE INDEX ix_personal_access_tokens_prefix ON public.personal_access_tokens USING btree (prefix);

CREATE INDEX ix_personal_access_tokens_user_id ON public.personal_access_tokens USING btree (user_id);

CREATE INDEX ix_project_context_files_project_id ON public.project_context_files USING btree (project_id);

CREATE INDEX ix_project_folders_parent_id ON public.project_folders USING btree (parent_id);

CREATE INDEX ix_project_folders_project_id ON public.project_folders USING btree (project_id);

CREATE INDEX ix_project_teams_team_id ON public.project_teams USING btree (team_id);

CREATE INDEX ix_projects_owner_id ON public.projects USING btree (owner_id);

CREATE INDEX ix_projects_workspace_id ON public.projects USING btree (workspace_id);

CREATE INDEX ix_runs_active ON public.runs USING btree (status, user_id) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'running'::character varying])::text[]));

CREATE INDEX ix_runs_pending_queue ON public.runs USING btree (thread_id, queue_position) WHERE (((status)::text = 'pending'::text) AND (queue_position IS NOT NULL));

CREATE INDEX ix_runs_thread_id_created_at ON public.runs USING btree (thread_id, created_at);

CREATE INDEX ix_runs_thread_id_started_at ON public.runs USING btree (thread_id, started_at);

CREATE INDEX ix_runs_user_id_created_at ON public.runs USING btree (user_id, created_at);

CREATE INDEX ix_runs_user_id_updated_at ON public.runs USING btree (user_id, updated_at);

CREATE INDEX ix_runs_workspace_id ON public.runs USING btree (workspace_id);

CREATE INDEX ix_sandbox_images_sandbox_id ON public.sandbox_images USING btree (sandbox_id);

CREATE INDEX ix_sandboxes_workspace_id ON public.sandboxes USING btree (workspace_id);

CREATE INDEX ix_skill_images_skill_id ON public.skill_images USING btree (skill_id);

CREATE INDEX ix_skill_sources_owner_id ON public.skill_sources USING btree (owner_id);

CREATE INDEX ix_skill_sources_workspace_id ON public.skill_sources USING btree (workspace_id);

CREATE INDEX ix_skill_teams_skill_id ON public.skill_teams USING btree (skill_id);

CREATE INDEX ix_skill_teams_team_id ON public.skill_teams USING btree (team_id);

CREATE INDEX ix_skills_group ON public.skills USING btree ("group");

CREATE INDEX ix_skills_name ON public.skills USING btree (name);

CREATE INDEX ix_skills_owner_id ON public.skills USING btree (owner_id);

CREATE INDEX ix_skills_source_id ON public.skills USING btree (source_id);

CREATE INDEX ix_skills_source_url ON public.skills USING btree (source_url);

CREATE INDEX ix_skills_workspace_id ON public.skills USING btree (workspace_id);

CREATE INDEX ix_slack_identities_slack_team_id ON public.slack_identities USING btree (slack_team_id);

CREATE INDEX ix_slack_identities_slack_user_id ON public.slack_identities USING btree (slack_user_id);

CREATE INDEX ix_slack_identities_user_id ON public.slack_identities USING btree (user_id);

CREATE INDEX ix_slack_identities_workspace_id ON public.slack_identities USING btree (workspace_id);

CREATE INDEX ix_slack_notification_settings_workspace_id ON public.slack_notification_settings USING btree (workspace_id);

CREATE INDEX ix_slack_thread_bindings_slack_bot_id ON public.slack_thread_bindings USING btree (slack_bot_id);

CREATE INDEX ix_slack_thread_bindings_thread_id ON public.slack_thread_bindings USING btree (thread_id);

CREATE INDEX ix_teams_name ON public.teams USING btree (name);

CREATE INDEX ix_teams_workspace_id ON public.teams USING btree (workspace_id);

CREATE INDEX ix_telegram_approval_actions_telegram_bot_id ON public.telegram_approval_actions USING btree (telegram_bot_id);

CREATE INDEX ix_telegram_approval_actions_thread_id ON public.telegram_approval_actions USING btree (thread_id);

CREATE INDEX ix_telegram_approval_actions_token ON public.telegram_approval_actions USING btree (token);

CREATE INDEX ix_telegram_approval_actions_workspace_id ON public.telegram_approval_actions USING btree (workspace_id);

CREATE INDEX ix_telegram_context_expiry ON public.telegram_context_messages USING btree (expires_at);

CREATE INDEX ix_telegram_context_scope ON public.telegram_context_messages USING btree (telegram_bot_id, chat_id, message_thread_id, message_id);

CREATE INDEX ix_telegram_delivery_cursors_run_id ON public.telegram_delivery_cursors USING btree (run_id);

CREATE INDEX ix_telegram_delivery_cursors_telegram_bot_id ON public.telegram_delivery_cursors USING btree (telegram_bot_id);

CREATE INDEX ix_telegram_identities_telegram_user_id ON public.telegram_identities USING btree (telegram_user_id);

CREATE INDEX ix_telegram_identities_user_id ON public.telegram_identities USING btree (user_id);

CREATE INDEX ix_telegram_identities_workspace_id ON public.telegram_identities USING btree (workspace_id);

CREATE INDEX ix_telegram_thread_bindings_chat_id ON public.telegram_thread_bindings USING btree (chat_id);

CREATE INDEX ix_telegram_thread_bindings_telegram_bot_id ON public.telegram_thread_bindings USING btree (telegram_bot_id);

CREATE INDEX ix_telegram_thread_bindings_telegram_user_id ON public.telegram_thread_bindings USING btree (telegram_user_id);

CREATE INDEX ix_telegram_thread_bindings_thread_id ON public.telegram_thread_bindings USING btree (thread_id);

CREATE INDEX ix_telegram_updates_telegram_bot_id ON public.telegram_updates USING btree (telegram_bot_id);

CREATE INDEX ix_telegram_workspace_settings_workspace_id ON public.telegram_workspace_settings USING btree (workspace_id);

CREATE INDEX ix_thread_read_states_user_id ON public.thread_read_states USING btree (user_id);

CREATE INDEX ix_threads_agent_id ON public.threads USING btree (agent_id);

CREATE INDEX ix_threads_folder_id ON public.threads USING btree (folder_id);

CREATE INDEX ix_threads_project_id ON public.threads USING btree (project_id);

CREATE INDEX ix_threads_trigger_id ON public.threads USING btree (trigger_id);

CREATE INDEX ix_threads_user_id ON public.threads USING btree (user_id);

CREATE INDEX ix_threads_workspace_id ON public.threads USING btree (workspace_id);

CREATE INDEX ix_trigger_teams_team_id ON public.trigger_teams USING btree (team_id);

CREATE INDEX ix_trigger_teams_trigger_id ON public.trigger_teams USING btree (trigger_id);

CREATE INDEX ix_triggers_agent_id ON public.triggers USING btree (agent_id);

CREATE INDEX ix_triggers_due ON public.triggers USING btree (next_run_at) WHERE (is_active AND (next_run_at IS NOT NULL));

CREATE INDEX ix_triggers_folder_id ON public.triggers USING btree (folder_id);

CREATE INDEX ix_triggers_group ON public.triggers USING btree ("group");

CREATE INDEX ix_triggers_owner_id ON public.triggers USING btree (owner_id);

CREATE INDEX ix_triggers_project_id ON public.triggers USING btree (project_id);

CREATE INDEX ix_triggers_workspace_id ON public.triggers USING btree (workspace_id);

CREATE INDEX ix_user_images_user_id ON public.user_images USING btree (user_id);

CREATE INDEX ix_user_two_factors_user_id ON public.user_two_factors USING btree (user_id);

CREATE INDEX ix_users_email ON public.users USING btree (email);

CREATE INDEX ix_web_push_deliveries_pending ON public.web_push_deliveries USING btree (status, next_attempt_at);

CREATE INDEX ix_web_push_deliveries_run_id ON public.web_push_deliveries USING btree (run_id);

CREATE INDEX ix_web_push_deliveries_subscription_id ON public.web_push_deliveries USING btree (subscription_id);

CREATE INDEX ix_web_push_subscriptions_endpoint_hash ON public.web_push_subscriptions USING btree (endpoint_hash);

CREATE INDEX ix_web_push_subscriptions_user_id ON public.web_push_subscriptions USING btree (user_id);

CREATE INDEX ix_whatsapp_approval_actions_thread_id ON public.whatsapp_approval_actions USING btree (thread_id);

CREATE INDEX ix_whatsapp_approval_actions_token ON public.whatsapp_approval_actions USING btree (token);

CREATE INDEX ix_whatsapp_approval_actions_whatsapp_connection_id ON public.whatsapp_approval_actions USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_approval_actions_workspace_id ON public.whatsapp_approval_actions USING btree (workspace_id);

CREATE INDEX ix_whatsapp_context_expiry ON public.whatsapp_context_messages USING btree (expires_at);

CREATE INDEX ix_whatsapp_context_scope ON public.whatsapp_context_messages USING btree (whatsapp_connection_id, chat_id, sent_at);

CREATE INDEX ix_whatsapp_delivery_cursors_run_id ON public.whatsapp_delivery_cursors USING btree (run_id);

CREATE INDEX ix_whatsapp_delivery_cursors_whatsapp_connection_id ON public.whatsapp_delivery_cursors USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_identities_user_id ON public.whatsapp_identities USING btree (user_id);

CREATE INDEX ix_whatsapp_identities_whatsapp_user_id ON public.whatsapp_identities USING btree (whatsapp_user_id);

CREATE INDEX ix_whatsapp_identities_workspace_id ON public.whatsapp_identities USING btree (workspace_id);

CREATE INDEX ix_whatsapp_outbound_messages_message_id ON public.whatsapp_outbound_messages USING btree (message_id);

CREATE INDEX ix_whatsapp_outbound_messages_whatsapp_connection_id ON public.whatsapp_outbound_messages USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_sessions_recipient_id ON public.whatsapp_sessions USING btree (recipient_id);

CREATE INDEX ix_whatsapp_sessions_whatsapp_connection_id ON public.whatsapp_sessions USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_thread_bindings_chat_id ON public.whatsapp_thread_bindings USING btree (chat_id);

CREATE INDEX ix_whatsapp_thread_bindings_thread_id ON public.whatsapp_thread_bindings USING btree (thread_id);

CREATE INDEX ix_whatsapp_thread_bindings_whatsapp_connection_id ON public.whatsapp_thread_bindings USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_thread_bindings_whatsapp_user_id ON public.whatsapp_thread_bindings USING btree (whatsapp_user_id);

CREATE INDEX ix_whatsapp_webhook_events_whatsapp_connection_id ON public.whatsapp_webhook_events USING btree (whatsapp_connection_id);

CREATE INDEX ix_whatsapp_workspace_settings_workspace_id ON public.whatsapp_workspace_settings USING btree (workspace_id);

CREATE INDEX ix_workspace_authentication_workspace_id ON public.workspace_authentication USING btree (workspace_id);

CREATE INDEX ix_workspace_event_outbox_created_at ON public.workspace_event_outbox USING btree (created_at);

CREATE INDEX ix_workspace_event_outbox_target_user_id ON public.workspace_event_outbox USING btree (target_user_id);

CREATE INDEX ix_workspace_event_outbox_workspace_id ON public.workspace_event_outbox USING btree (workspace_id);

CREATE INDEX ix_workspace_images_workspace_id ON public.workspace_images USING btree (workspace_id);

CREATE INDEX ix_workspace_memberships_user_id ON public.workspace_memberships USING btree (user_id);

CREATE INDEX ix_workspace_memberships_workspace_id ON public.workspace_memberships USING btree (workspace_id);

CREATE INDEX ix_workspace_observability_workspace_id ON public.workspace_observability USING btree (workspace_id);

CREATE UNIQUE INDEX uq_agents_workspace_default ON public.agents USING btree (workspace_id) WHERE is_default;

CREATE UNIQUE INDEX uq_models_single_default ON public.models USING btree (workspace_id, is_default) WHERE is_default;

CREATE UNIQUE INDEX uq_models_single_quick ON public.models USING btree (workspace_id) WHERE is_quick;

CREATE UNIQUE INDEX uq_runs_one_active_command_per_thread ON public.runs USING btree (thread_id) WHERE (((status)::text = ANY ((ARRAY['pending'::character varying, 'running'::character varying])::text[])) AND (command IS NOT NULL));

CREATE UNIQUE INDEX uq_runs_one_running_per_thread ON public.runs USING btree (thread_id) WHERE ((status)::text = 'running'::text);

CREATE UNIQUE INDEX uq_skill_sources_identity ON public.skill_sources USING btree (workspace_id, url, ref, COALESCE(subpath, ''::character varying));

CREATE UNIQUE INDEX uq_users_instance_owner ON public.users USING btree (is_instance_owner) WHERE is_instance_owner;

ALTER TABLE ONLY public.agent_images
    ADD CONSTRAINT agent_images_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_mcp_servers
    ADD CONSTRAINT agent_mcp_server_bindings_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id);

ALTER TABLE ONLY public.agent_mcp_servers
    ADD CONSTRAINT agent_mcp_servers_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_sandboxes
    ADD CONSTRAINT agent_sandboxes_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_sandboxes
    ADD CONSTRAINT agent_sandboxes_sandbox_id_fkey FOREIGN KEY (sandbox_id) REFERENCES public.sandboxes(id);

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_skills
    ADD CONSTRAINT agent_skills_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_slack_bots
    ADD CONSTRAINT agent_slack_bots_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_slack_bots
    ADD CONSTRAINT agent_slack_bots_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_subagents
    ADD CONSTRAINT agent_subagents_subagent_id_fkey FOREIGN KEY (subagent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_subagents
    ADD CONSTRAINT agent_subagents_supervisor_id_fkey FOREIGN KEY (supervisor_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_teams
    ADD CONSTRAINT agent_teams_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_teams
    ADD CONSTRAINT agent_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_telegram_bots
    ADD CONSTRAINT agent_telegram_bots_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_telegram_bots
    ADD CONSTRAINT agent_telegram_bots_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_user_permissions
    ADD CONSTRAINT agent_user_permissions_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_user_permissions
    ADD CONSTRAINT agent_user_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.agent_whatsapp_connections
    ADD CONSTRAINT agent_whatsapp_connections_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agent_whatsapp_connections
    ADD CONSTRAINT agent_whatsapp_connections_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT agents_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_sandbox_source_id_fkey FOREIGN KEY (sandbox_source_id) REFERENCES public.sandboxes(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.conversation_share_artifacts
    ADD CONSTRAINT conversation_share_artifacts_artifact_id_fkey FOREIGN KEY (artifact_id) REFERENCES public.artifacts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.conversation_share_artifacts
    ADD CONSTRAINT conversation_share_artifacts_share_id_fkey FOREIGN KEY (share_id) REFERENCES public.conversation_shares(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.conversation_shares
    ADD CONSTRAINT conversation_shares_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.conversation_shares
    ADD CONSTRAINT conversation_shares_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.conversation_shares
    ADD CONSTRAINT conversation_shares_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_connection_credentials
    ADD CONSTRAINT database_connection_credentials_database_connection_id_fkey FOREIGN KEY (database_connection_id) REFERENCES public.database_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT database_connections_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_files
    ADD CONSTRAINT database_files_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_files
    ADD CONSTRAINT database_files_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT fk_agents_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.database_connections
    ADD CONSTRAINT fk_database_connections_sqlite_file_id FOREIGN KEY (sqlite_file_id) REFERENCES public.database_files(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT fk_invites_team_id_teams FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT fk_invites_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_servers
    ADD CONSTRAINT fk_mcp_servers_owner_id_users FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_servers
    ADD CONSTRAINT fk_mcp_servers_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.model_provider_credentials
    ADD CONSTRAINT fk_model_provider_credentials_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.models
    ADD CONSTRAINT fk_models_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT fk_runs_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.sandboxes
    ADD CONSTRAINT fk_sandboxes_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skill_sources
    ADD CONSTRAINT fk_skill_sources_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skills
    ADD CONSTRAINT fk_skills_source_id_skill_sources FOREIGN KEY (source_id) REFERENCES public.skill_sources(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.skills
    ADD CONSTRAINT fk_skills_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.slack_identities
    ADD CONSTRAINT fk_slack_identities_user_id_users FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.slack_identities
    ADD CONSTRAINT fk_slack_identities_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.slack_notification_settings
    ADD CONSTRAINT fk_slack_notification_settings_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT fk_teams_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT fk_threads_folder_id_project_folders FOREIGN KEY (folder_id) REFERENCES public.project_folders(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT fk_threads_project_id_projects FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT fk_threads_sandbox_source_id FOREIGN KEY (sandbox_source_id) REFERENCES public.sandboxes(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT fk_threads_trigger_id_triggers FOREIGN KEY (trigger_id) REFERENCES public.triggers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT fk_threads_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT fk_triggers_folder_id_project_folders FOREIGN KEY (folder_id) REFERENCES public.project_folders(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT fk_triggers_project_id_projects FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT fk_triggers_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_authentication
    ADD CONSTRAINT fk_workspace_authentication_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_observability
    ADD CONSTRAINT fk_workspace_observability_workspace_id_workspaces FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.llm_usage_tool_shares
    ADD CONSTRAINT llm_usage_tool_shares_usage_id_fkey FOREIGN KEY (usage_id) REFERENCES public.llm_usage(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_trigger_id_fkey FOREIGN KEY (trigger_id) REFERENCES public.triggers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.llm_usage
    ADD CONSTRAINT llm_usage_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_oauth_authorization_requests
    ADD CONSTRAINT mcp_oauth_authorization_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_oauth_authorization_requests
    ADD CONSTRAINT mcp_oauth_authorization_requests_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_oauth_grants
    ADD CONSTRAINT mcp_oauth_grants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_oauth_grants
    ADD CONSTRAINT mcp_oauth_grants_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_api_keys
    ADD CONSTRAINT mcp_server_api_keys_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.mcp_server_api_keys
    ADD CONSTRAINT mcp_server_api_keys_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_image_previews
    ADD CONSTRAINT mcp_server_image_previews_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.mcp_server_image_previews
    ADD CONSTRAINT mcp_server_image_previews_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_images
    ADD CONSTRAINT mcp_server_images_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_oauth_credentials
    ADD CONSTRAINT mcp_server_oauth_credentials_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.mcp_server_oauth_credentials
    ADD CONSTRAINT mcp_server_oauth_credentials_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_service_credentials
    ADD CONSTRAINT mcp_server_service_credentials_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.mcp_server_service_credentials
    ADD CONSTRAINT mcp_server_service_credentials_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_teams
    ADD CONSTRAINT mcp_server_teams_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_teams
    ADD CONSTRAINT mcp_server_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_user_credentials
    ADD CONSTRAINT mcp_server_user_credentials_mcp_server_id_fkey FOREIGN KEY (mcp_server_id) REFERENCES public.mcp_servers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.mcp_server_user_credentials
    ADD CONSTRAINT mcp_server_user_credentials_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.memories
    ADD CONSTRAINT memories_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.memory_categories(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.memories
    ADD CONSTRAINT memories_source_thread_id_fkey FOREIGN KEY (source_thread_id) REFERENCES public.threads(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.memories
    ADD CONSTRAINT memories_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.memory_categories
    ADD CONSTRAINT memory_categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.memory_preferences
    ADD CONSTRAINT memory_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.model_provider_catalog_entries
    ADD CONSTRAINT model_provider_catalog_entries_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.personal_access_tokens
    ADD CONSTRAINT personal_access_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.project_context_files
    ADD CONSTRAINT project_context_files_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_folders
    ADD CONSTRAINT project_folders_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.project_folders(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.project_folders
    ADD CONSTRAINT project_folders_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_teams
    ADD CONSTRAINT project_teams_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.project_teams
    ADD CONSTRAINT project_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.sandbox_images
    ADD CONSTRAINT sandbox_images_sandbox_id_fkey FOREIGN KEY (sandbox_id) REFERENCES public.sandboxes(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skill_images
    ADD CONSTRAINT skill_images_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skill_sources
    ADD CONSTRAINT skill_sources_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skill_teams
    ADD CONSTRAINT skill_teams_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skill_teams
    ADD CONSTRAINT skill_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.skills
    ADD CONSTRAINT skills_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.slack_thread_bindings
    ADD CONSTRAINT slack_thread_bindings_slack_bot_id_fkey FOREIGN KEY (slack_bot_id) REFERENCES public.agent_slack_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.slack_thread_bindings
    ADD CONSTRAINT slack_thread_bindings_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT telegram_approval_actions_telegram_bot_id_fkey FOREIGN KEY (telegram_bot_id) REFERENCES public.agent_telegram_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT telegram_approval_actions_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT telegram_approval_actions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_approval_actions
    ADD CONSTRAINT telegram_approval_actions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_context_messages
    ADD CONSTRAINT telegram_context_messages_telegram_bot_id_fkey FOREIGN KEY (telegram_bot_id) REFERENCES public.agent_telegram_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_delivery_cursors
    ADD CONSTRAINT telegram_delivery_cursors_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_delivery_cursors
    ADD CONSTRAINT telegram_delivery_cursors_telegram_bot_id_fkey FOREIGN KEY (telegram_bot_id) REFERENCES public.agent_telegram_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_identities
    ADD CONSTRAINT telegram_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_identities
    ADD CONSTRAINT telegram_identities_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_thread_bindings
    ADD CONSTRAINT telegram_thread_bindings_telegram_bot_id_fkey FOREIGN KEY (telegram_bot_id) REFERENCES public.agent_telegram_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_thread_bindings
    ADD CONSTRAINT telegram_thread_bindings_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_updates
    ADD CONSTRAINT telegram_updates_telegram_bot_id_fkey FOREIGN KEY (telegram_bot_id) REFERENCES public.agent_telegram_bots(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.telegram_workspace_settings
    ADD CONSTRAINT telegram_workspace_settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.thread_read_states
    ADD CONSTRAINT thread_read_states_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.thread_read_states
    ADD CONSTRAINT thread_read_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT threads_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id);

ALTER TABLE ONLY public.threads
    ADD CONSTRAINT threads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.trigger_teams
    ADD CONSTRAINT trigger_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.trigger_teams
    ADD CONSTRAINT trigger_teams_trigger_id_fkey FOREIGN KEY (trigger_id) REFERENCES public.triggers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT triggers_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.triggers
    ADD CONSTRAINT triggers_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_images
    ADD CONSTRAINT user_images_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_two_factors
    ADD CONSTRAINT user_two_factors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.web_push_deliveries
    ADD CONSTRAINT web_push_deliveries_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.web_push_subscriptions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.web_push_subscriptions
    ADD CONSTRAINT web_push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT whatsapp_approval_actions_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT whatsapp_approval_actions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT whatsapp_approval_actions_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_approval_actions
    ADD CONSTRAINT whatsapp_approval_actions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_context_messages
    ADD CONSTRAINT whatsapp_context_messages_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_delivery_cursors
    ADD CONSTRAINT whatsapp_delivery_cursors_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_delivery_cursors
    ADD CONSTRAINT whatsapp_delivery_cursors_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_identities
    ADD CONSTRAINT whatsapp_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_identities
    ADD CONSTRAINT whatsapp_identities_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_outbound_messages
    ADD CONSTRAINT whatsapp_outbound_messages_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_sessions
    ADD CONSTRAINT whatsapp_sessions_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_thread_bindings
    ADD CONSTRAINT whatsapp_thread_bindings_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_thread_bindings
    ADD CONSTRAINT whatsapp_thread_bindings_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_webhook_events
    ADD CONSTRAINT whatsapp_webhook_events_whatsapp_connection_id_fkey FOREIGN KEY (whatsapp_connection_id) REFERENCES public.agent_whatsapp_connections(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.whatsapp_workspace_settings
    ADD CONSTRAINT whatsapp_workspace_settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_event_outbox
    ADD CONSTRAINT workspace_event_outbox_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_event_outbox
    ADD CONSTRAINT workspace_event_outbox_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_images
    ADD CONSTRAINT workspace_images_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_memberships
    ADD CONSTRAINT workspace_memberships_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_memberships
    ADD CONSTRAINT workspace_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_memberships
    ADD CONSTRAINT workspace_memberships_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_usage_settings
    ADD CONSTRAINT workspace_usage_settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
