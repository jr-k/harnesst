import re
from datetime import datetime
from uuid import UUID

from pydantic import field_validator
from sqlmodel import Field, SQLModel

from app.agents.models import (
    AgentMCPServerBase,
    EffectivePermission,
    PermissionLevel,
    ToolDiscoveryMode,
    ToolStatus,
)
from app.mcp.servers.models import MCPAuthType, MCPCredentialScope
from app.sandbox.models import SandboxProviderType
from app.skills.schemas import AgentSkillResponse
from app.visibility import ResourceVisibility


def _normalize_group(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = "/".join(part.strip() for part in value.split("/") if part.strip())
    if not normalized:
        return None
    if len(normalized) > 255:
        raise ValueError("group must be at most 255 characters")
    return normalized


def _normalize_color(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.upper()
    if re.fullmatch(r"#[0-9A-F]{6}", normalized) is None:
        raise ValueError("color must be a six-digit hex value")
    return normalized


# Must match web/src/lib/botmoji.ts, which renders them.
BOTMOJI_PREFIX = "bm:"
BOTMOJI_SHAPES = (
    "orb",
    "cube",
    "peak",
    "hex",
    "box",
    "blob",
    "penta",
    "pill",
    "gem",
    "cloud",
    "peek",
    "bean",
)
BOTMOJI_COLORS = (
    "#F0553F",
    "#F7931E",
    "#F5BB2E",
    "#7CC243",
    "#2DBE8C",
    "#17B3A3",
    "#2DB7F0",
    "#2F8CEB",
    "#2D4FA6",
    "#5568F0",
    "#8B6CF6",
    "#E25DB4",
    "#F28AA6",
    "#B83B50",
    "#9A6A45",
    "#D9B98A",
    "#A3A3A3",
)

AGENT_EMOJI_DESCRIPTION = (
    "The agent's avatar: either one emoji (e.g. '🤖') or a botmoji, the "
    f"furry Harnesst mascot, written '{BOTMOJI_PREFIX}<shape>' with shape one "
    f"of {', '.join(BOTMOJI_SHAPES)} (e.g. '{BOTMOJI_PREFIX}orb'). A botmoji "
    "takes its fur color from `color`. Null shows a botmoji derived from the "
    "agent id."
)
AGENT_COLOR_DESCRIPTION = (
    "Six-digit hex color, used as the botmoji fur color. Botmoji palette: "
    f"{', '.join(BOTMOJI_COLORS)}. Null derives one from the agent id."
)


def _normalize_emoji(value: str | None) -> str | None:
    if value is None or not value.startswith(BOTMOJI_PREFIX):
        return value
    shape = value.removeprefix(BOTMOJI_PREFIX).strip().lower()
    if shape not in BOTMOJI_SHAPES:
        raise ValueError(f"botmoji shape must be one of: {', '.join(BOTMOJI_SHAPES)}")
    return f"{BOTMOJI_PREFIX}{shape}"


class AgentCreateDB(SQLModel):
    workspace_id: UUID
    name: str
    instructions: str
    owner_id: UUID
    emoji: str | None = None
    color: str | None = None
    description: str | None = None
    group: str | None = None
    visibility: ResourceVisibility = ResourceVisibility.personal
    web_search_enabled: bool = False
    code_mode_enabled: bool = False
    browser_enabled: bool = False
    tool_discovery_mode: ToolDiscoveryMode = ToolDiscoveryMode.lazy
    default_model_id: str | None = Field(default=None, max_length=255)
    default_reasoning_effort: str | None = Field(default=None, max_length=32)

    @field_validator("color")
    @classmethod
    def validate_color(cls, v: str | None) -> str | None:
        return _normalize_color(v)


class AgentPatch(SQLModel):
    name: str | None = None
    instructions: str | None = None
    emoji: str | None = Field(default=None, max_length=10)
    color: str | None = None
    description: str | None = None
    group: str | None = None
    visibility: ResourceVisibility | None = None
    web_search_enabled: bool = False
    code_mode_enabled: bool = False
    browser_enabled: bool = False
    tool_discovery_mode: ToolDiscoveryMode = ToolDiscoveryMode.disabled
    default_model_id: str | None = Field(default=None, max_length=255)
    default_reasoning_effort: str | None = Field(default=None, max_length=32)

    @field_validator("color")
    @classmethod
    def validate_color(cls, v: str | None) -> str | None:
        return _normalize_color(v)

    @field_validator("emoji")
    @classmethod
    def validate_emoji(cls, v: str | None) -> str | None:
        return _normalize_emoji(v)

    @field_validator("group")
    @classmethod
    def normalize_group(cls, value: str | None) -> str | None:
        return _normalize_group(value)


class AgentMCPServerConfig(SQLModel):
    mcp_server_id: UUID
    enabled_by_default: bool = True
    tools: dict[str, ToolStatus] | None = None


class AgentSandboxConfig(SQLModel):
    sandbox_id: UUID
    enabled_by_default: bool = True
    tools: dict[str, ToolStatus] | None = None


DEFAULT_MODEL_DESCRIPTION = (
    "Model preselected for new conversations, an ID from list_models. "
    "Null uses the workspace default."
)
CODE_MODE_DESCRIPTION = (
    "Also expose the agent's MCP tools that need no approval as programs in "
    "its sandbox, so it can chain calls and process results in code. Needs a "
    "sandbox; ignored on runs without one."
)
BROWSER_DESCRIPTION = (
    "Let the agent open a browser next to the conversation in the user's "
    "desktop app, to browse, fill in forms and guide the user step by step "
    "with highlights. Only available while that desktop app is open."
)
DEFAULT_REASONING_DESCRIPTION = (
    "One of default_model_id's reasoning_effort_levels from list_models. "
    "Null uses the model's default effort."
)


class AgentConfig(SQLModel):
    """The whole agent config as one document — the payload of the unified
    PUT /agents/{id}/config save. Full replace semantics: `tools` is the
    complete per-tool map (or None = never synced), not a merge patch."""

    name: str
    instructions: str
    description: str | None = None
    emoji: str | None = Field(
        default=None, max_length=10, description=AGENT_EMOJI_DESCRIPTION
    )
    color: str | None = Field(default=None, description=AGENT_COLOR_DESCRIPTION)
    group: str | None = None
    visibility: ResourceVisibility = ResourceVisibility.personal
    web_search_enabled: bool = False
    code_mode_enabled: bool = Field(default=False, description=CODE_MODE_DESCRIPTION)
    browser_enabled: bool = Field(default=False, description=BROWSER_DESCRIPTION)
    tool_discovery_mode: ToolDiscoveryMode = ToolDiscoveryMode.lazy
    default_model_id: str | None = Field(
        default=None, max_length=255, description=DEFAULT_MODEL_DESCRIPTION
    )
    default_reasoning_effort: str | None = Field(
        default=None, max_length=32, description=DEFAULT_REASONING_DESCRIPTION
    )
    team_ids: list[UUID] = []
    mcp_servers: list[AgentMCPServerConfig] = []
    sandboxes: list[AgentSandboxConfig] = []
    subagent_ids: list[UUID] = []
    disabled_subagent_ids_by_default: list[UUID] = []
    # Skills enabled on the agent — whole-set, like the other bindings.
    skill_ids: list[UUID] = []
    disabled_skill_ids_by_default: list[UUID] = []

    @field_validator("group")
    @classmethod
    def normalize_group(cls, value: str | None) -> str | None:
        return _normalize_group(value)

    @field_validator("sandboxes")
    @classmethod
    def validate_single_sandbox(
        cls, v: list[AgentSandboxConfig]
    ) -> list[AgentSandboxConfig]:
        # The deepagents runnable takes exactly one execution backend; the
        # field stays list-shaped so the API is stable if that changes.
        if len(v) > 1:
            raise ValueError("an agent can bind at most one sandbox")
        return v

    @field_validator("color")
    @classmethod
    def validate_color(cls, v: str | None) -> str | None:
        return _normalize_color(v)

    @field_validator("emoji")
    @classmethod
    def validate_emoji(cls, v: str | None) -> str | None:
        return _normalize_emoji(v)

    @field_validator("mcp_servers")
    @classmethod
    def validate_unique_servers(
        cls, v: list[AgentMCPServerConfig]
    ) -> list[AgentMCPServerConfig]:
        server_ids = [c.mcp_server_id for c in v]
        if len(server_ids) != len(set(server_ids)):
            raise ValueError("mcp_servers contains duplicate mcp_server_id entries")
        return v


class AgentConfigPatch(SQLModel):
    """A partial `AgentConfig`: the fields sent replace the stored ones, every
    other field keeps its stored value. A list field, once sent, replaces the
    whole list; `mcp_servers` carries every binding with its per-tool map.
    Validated as the merged `AgentConfig`."""

    name: str | None = None
    instructions: str | None = None
    description: str | None = None
    emoji: str | None = Field(
        default=None, max_length=10, description=AGENT_EMOJI_DESCRIPTION
    )
    color: str | None = Field(default=None, description=AGENT_COLOR_DESCRIPTION)
    group: str | None = None
    visibility: ResourceVisibility | None = None
    web_search_enabled: bool | None = None
    code_mode_enabled: bool | None = Field(
        default=None, description=CODE_MODE_DESCRIPTION
    )
    browser_enabled: bool | None = Field(default=None, description=BROWSER_DESCRIPTION)
    tool_discovery_mode: ToolDiscoveryMode | None = None
    default_model_id: str | None = Field(
        default=None, max_length=255, description=DEFAULT_MODEL_DESCRIPTION
    )
    default_reasoning_effort: str | None = Field(
        default=None, max_length=32, description=DEFAULT_REASONING_DESCRIPTION
    )
    team_ids: list[UUID] | None = None
    mcp_servers: list[AgentMCPServerConfig] | None = None
    sandboxes: list[AgentSandboxConfig] | None = None
    subagent_ids: list[UUID] | None = None
    disabled_subagent_ids_by_default: list[UUID] | None = None
    skill_ids: list[UUID] | None = None
    disabled_skill_ids_by_default: list[UUID] | None = None


class AgentMCPServerCreate(SQLModel):
    enabled_by_default: bool = True
    tools: dict[str, ToolStatus] | None = None


class AgentBindingCreate(SQLModel):
    """Body of a single skill or subagent attach: its new-conversation default."""

    enabled_by_default: bool = True


class AgentMCPServerPatch(SQLModel):
    enabled_by_default: bool | None = None
    tools: dict[str, ToolStatus] | None = None


class AgentMCPToolStatusSet(SQLModel):
    status: ToolStatus


class AgentMCPServerListResponse(SQLModel):
    """Slim binding for list responses — identifies the server without the
    per-tool map, which only the agent detail/editor flow consumes."""

    id: UUID
    agent_id: UUID
    mcp_server_id: UUID
    created_at: datetime
    updated_at: datetime


class AgentMCPServerResponse(AgentMCPServerBase):
    id: UUID
    created_at: datetime
    updated_at: datetime


class AgentResourceMCPServerResponse(SQLModel):
    id: UUID
    name: str
    icon_url: str | None = None
    image_revision: UUID | None = None
    description: str | None = None
    auth_type: MCPAuthType = MCPAuthType.none
    credential_scope: MCPCredentialScope = MCPCredentialScope.shared
    personal_header_names: list[str] = Field(default_factory=list)
    tool_names: list[str] = Field(default_factory=list)
    configured: bool
    enabled_by_default: bool


class AgentResourceSandboxResponse(SQLModel):
    id: UUID
    name: str
    description: str | None = None
    provider: SandboxProviderType
    image_revision: UUID | None = None
    enabled_by_default: bool


class AgentSandboxResponse(SQLModel):
    """One agent↔sandbox binding, flattened with the sandbox's display
    fields so the editor never joins client-side."""

    sandbox_id: UUID
    enabled_by_default: bool = True
    tools: dict[str, ToolStatus] | None = None
    name: str
    provider: SandboxProviderType
    url: str
    image_revision: UUID | None = None


class AgentPermissionResponse(SQLModel):
    user_id: UUID
    permission: PermissionLevel


class AgentPermissionCreate(SQLModel):
    user_id: UUID
    permission: PermissionLevel


class AgentTeamsSet(SQLModel):
    team_ids: list[UUID]


class AgentTeamsResponse(SQLModel):
    team_ids: list[UUID]


class AgentSubagentResponse(SQLModel):
    id: UUID
    supervisor_id: UUID
    subagent_id: UUID
    created_at: datetime
    updated_at: datetime


class SubagentResponse(SQLModel):
    id: UUID
    name: str
    emoji: str | None = None
    color: str | None = None
    image_revision: UUID | None = None
    description: str | None = None
    enabled_by_default: bool = True


class AgentResourcesResponse(SQLModel):
    mcp_servers: list[AgentResourceMCPServerResponse]
    skills: list[AgentSkillResponse]
    sandboxes: list[AgentResourceSandboxResponse]
    subagents: list[SubagentResponse]


class AgentOwnerInfo(SQLModel):
    id: UUID
    name: str | None = None
    email: str | None = None
    picture_url: str | None = None
    image_revision: UUID | None = None


class AgentListResponse(SQLModel):
    """List-row projection: everything the agents list and pickers render.

    Omits the heavyweight fields — ``instructions`` (agent prompts run to
    tens of KB each) and the bindings' per-tool maps — which only the detail
    endpoint returns. GET /agents/ serializes through this schema; the
    service still assembles full ``AgentResponse`` objects internally.
    """

    id: UUID
    name: str
    owner_id: UUID
    emoji: str | None
    color: str | None
    image_revision: UUID | None = None
    description: str | None
    is_archived: bool = False
    is_default: bool = False
    created_at: datetime
    updated_at: datetime
    mcp_servers: list[AgentMCPServerListResponse] | None = None
    subagents: list[SubagentResponse] | None = None
    group: str | None = None
    visibility: ResourceVisibility = ResourceVisibility.personal
    web_search_enabled: bool = False
    team_ids: list[UUID] = []
    owner: AgentOwnerInfo | None = None
    is_subagent: bool = False
    current_user_permission: EffectivePermission | None = None


class AgentResponse(AgentListResponse):
    instructions: str
    code_mode_enabled: bool = False
    browser_enabled: bool = False
    tool_discovery_mode: ToolDiscoveryMode = ToolDiscoveryMode.disabled
    default_model_id: str | None = None
    default_reasoning_effort: str | None = None
    mcp_servers: list[AgentMCPServerResponse] | None = None
    # Sandboxes ride only on the full response: the runtime and the agent
    # editor consume the binding; list rows never render it.
    sandboxes: list[AgentSandboxResponse] | None = None
    # Skills too: the editor's selection and the runtime's catalog source.
    skills: list[AgentSkillResponse] | None = None
