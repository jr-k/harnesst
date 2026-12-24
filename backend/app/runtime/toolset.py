import asyncio
import logging
import re
import warnings
from collections.abc import Collection, Sequence
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass, field
from types import TracebackType
from uuid import UUID

from fastmcp.client import Client
from langchain_core._api import LangChainBetaWarning
from langchain_core.tools import BaseTool
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.models import AgentMCPServerBase
from app.computers.runtime import (
    approve_computer_writes,
    connected_computer_servers,
)
from app.database_connections.tools import DBHUB_MANAGED_BY, allowed_tool_names
from app.desktop.builtin_mcp import BuiltinServer, builtin_servers
from app.desktop.settings import desktop_settings
from app.exceptions import root_cause
from app.mcp.client.connection import ConnectionSpec, build_client
from app.mcp.client.connectivity import (
    CredentialCache,
    oauth_storage,
    probe_account_authorization,
    probe_authorization,
    resolve_connection,
)
from app.mcp.client.exceptions import as_oauth_required
from app.mcp.client.tools import (
    bound_tool_artifact,
    lift_root_schema_combinators,
    normalize_mcp_tool_schema,
    sanitize_mcp_property_keys,
)
from app.mcp.servers.models import (
    HARNESST_MANAGED_BY,
    MCPAuthType,
    MCPServerAccountDB,
    MCPServerDB,
    account_connection_name,
)
from app.mcp.servers.repository import MCPServerRepository
from app.memories.constants import MEMORY_TOOL_NAMES


# `langchain.mcp` is in beta and says so once per process at import; the
# module is the one adapter this runtime uses, so the notice is noise here.
with warnings.catch_warnings():
    warnings.simplefilter("ignore", LangChainBetaWarning)
    from langchain.mcp import MCPAdapter


logger = logging.getLogger(__name__)

MCP_OPEN_TIMEOUT_SECONDS = 15
MAX_SERVER_INSTRUCTIONS_CHARS = 4_000


_VALID_TOOL_NAME_CHARS = re.compile(r"[^a-zA-Z0-9_-]")
_MAX_TOOL_NAME_LENGTH = 128


def sanitize_tool_name(name: str) -> str:
    sanitized = _VALID_TOOL_NAME_CHARS.sub("_", name).strip("_")
    if not sanitized:
        sanitized = "tool"
    if len(sanitized) > _MAX_TOOL_NAME_LENGTH:
        sanitized = sanitized[:_MAX_TOOL_NAME_LENGTH].rstrip("_")
    return sanitized or "tool"


def sanitize_external_tool_name(name: str) -> str:
    sanitized = sanitize_tool_name(name)
    if sanitized in MEMORY_TOOL_NAMES:
        return f"mcp_{sanitized}"
    return sanitized


def _sanitize_tools_in_place(tools: list[BaseTool]) -> dict[str, str]:
    used_names: set[str] = set()
    name_map: dict[str, str] = {}

    for tool in tools:
        original_name = tool.name
        base_name = sanitize_external_tool_name(original_name)
        candidate = base_name
        suffix = 1

        while candidate in used_names:
            suffix += 1
            suffix_text = f"_{suffix}"
            max_base_length = _MAX_TOOL_NAME_LENGTH - len(suffix_text)
            truncated_base = base_name[:max_base_length].rstrip("_")
            if not truncated_base:
                truncated_base = "tool"
            candidate = f"{truncated_base}{suffix_text}"

        tool.name = candidate
        used_names.add(candidate)
        name_map[original_name] = candidate

    return name_map


def _session_closer(server_name: str, adapter: MCPAdapter):
    """An `__aexit__` for `adapter` that logs a failing close instead of raising.

    A session killed mid-run (e.g. a tool call past the HTTP read timeout)
    re-raises its error when it is closed. The failed call already reached the
    model as a tool error, so raising here would only mark a run whose answer
    is complete as failed.
    """

    async def close(
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        try:
            await adapter.__aexit__(exc_type, exc, traceback)
        except Exception:  # noqa: BLE001 — cleanup stays best-effort
            logger.warning(
                "MCP server %s failed while closing its session",
                server_name,
                exc_info=True,
            )

    return close


def _extract_mcp_app_resource_uri(tool: BaseTool) -> str | None:
    """The MCP-app resource URI a tool declares, if any.

    `langchain.mcp` keeps a tool's provenance under ``metadata["mcp"]``: the
    server's ``_meta`` sits at ``metadata["mcp"]["tool"]["_meta"]``, and MCP
    Apps put the widget's URI at ``_meta["ui"]["resourceUri"]`` (older
    servers under the extension identifier instead of ``ui``).
    """
    metadata = getattr(tool, "metadata", None)
    if not isinstance(metadata, dict):
        return None

    mcp_meta = metadata.get("mcp")
    if not isinstance(mcp_meta, dict):
        return None
    tool_meta = mcp_meta.get("tool")
    if not isinstance(tool_meta, dict):
        return None
    raw_meta = tool_meta.get("_meta")
    if not isinstance(raw_meta, dict):
        return None

    ui_meta = raw_meta.get("ui")
    if not isinstance(ui_meta, dict):
        ui_meta = raw_meta.get("io.modelcontextprotocol/ui")
        if not isinstance(ui_meta, dict):
            return None

    resource_uri = ui_meta.get("resourceUri")
    if not isinstance(resource_uri, str):
        return None

    cleaned = resource_uri.strip()
    return cleaned if cleaned else None


def _build_tool_ui_metadata(
    tool: BaseTool, server_id: str, account_id: str | None = None
) -> dict[str, str] | None:
    resource_uri = _extract_mcp_app_resource_uri(tool)
    if not resource_uri:
        return None
    metadata = {
        "mcp_app_resource_uri": resource_uri,
        "mcp_server_id": server_id,
    }
    if account_id is not None:
        metadata["mcp_account_id"] = account_id
    return metadata


@dataclass
class AgentTool:
    """A resolved MCP tool with its approval status and UI metadata."""

    tool: BaseTool
    requires_approval: bool = False
    ui_metadata: dict[str, str] | None = None


@dataclass
class PreparedToolset:
    """DB-derived spec needed to (re)bind MCP tools onto live connections.

    Built at agent-build time (request scope, with the request DB), it carries
    everything required to connect and assemble tools later during the
    streaming response — without touching the DB. ``interrupt_on`` is computed
    here so HITL middleware can be wired at build time.
    """

    # Keyed by connection name, fixed order: the server name, or
    # `{server} {label}` for a user's additional OAuth account on it.
    connections: dict[str, ConnectionSpec]
    tool_settings: dict[str, dict]
    server_id_by_name: dict[str, str]
    interrupt_on: dict[str, bool]  # sanitized tool name -> True
    apply_ui: bool
    disabled_tools: dict[str, set[str]] = field(default_factory=dict)
    managed_allowed_tools: dict[str, set[str]] = field(default_factory=dict)
    server_description_by_name: dict[str, str | None] = field(default_factory=dict)
    server_instructions_by_name: dict[str, str] = field(default_factory=dict)
    account_id_by_name: dict[str, str] = field(default_factory=dict)
    # Who each connection signs in as, for servers the user connected several
    # accounts to: the model has to tell the inboxes apart.
    account_identity_by_name: dict[str, str] = field(default_factory=dict)

    @property
    def server_names(self) -> list[str]:
        return list(self.connections)

    @property
    def mcp_context_prompt(self) -> str | None:
        """One compact capability index for the model's system prompt."""
        if not self.server_description_by_name:
            return None

        servers: list[str] = []
        for name in self.connections:
            description = self.server_description_by_name.get(name)
            compact_description = " ".join(description.split()) if description else ""
            instructions = self.server_instructions_by_name.get(name)
            compact_instructions = (
                " ".join(instructions.split())[:MAX_SERVER_INSTRUCTIONS_CHARS]
                if instructions
                else ""
            )
            details = []
            if compact_description:
                details.append(compact_description)
            account = self.account_identity_by_name.get(name)
            if account:
                details.append(f"Account: {account}.")
            if compact_instructions:
                details.append(f"Server instructions: {compact_instructions}")
            servers.append(f"- {name}: {' '.join(details)}" if details else f"- {name}")

        return (
            "MCP servers available to this agent:\n"
            + "\n".join(servers)
            + "\nUse these descriptions to identify relevant tools. Before saying "
            "that a capability or data source is unavailable, check whether one "
            "of these servers provides it."
        )


def _assemble_agent_tools(
    tools_by_server: list[tuple[str, list[BaseTool]]],
    tool_settings: dict[str, dict],
    disabled_tools: dict[str, set[str]],
    managed_allowed_tools: dict[str, set[str]],
    server_id_by_name: dict[str, str],
    account_id_by_name: dict[str, str] | None = None,
) -> list[AgentTool]:
    """Filter -> build UI metadata -> sanitize.

    ``tools_by_server`` must be in a FIXED server order (and each server's
    tools in the server's order) across runs: ``_sanitize_tools_in_place`` is
    order-sensitive (dedup suffixes), so identical ordering is what guarantees
    the sanitized names computed at build (for ``interrupt_on``) match the
    names of the live tools opened at stream time.
    """
    agent_tools: list[AgentTool] = []
    for server_name, lc_tools in tools_by_server:
        # A null map means "never synced": a personal server bound before its
        # user connected, or whose first fetch failed. Expose the live tools as
        # that first sync would have stored them (all `always_allow`) rather
        # than silently dropping a server the agent shows as bound.
        settings = tool_settings.get(server_name)
        never_synced = settings is None
        settings = settings or {}
        allowed_names = {
            f"{server_name}_{t}"
            for t, status in settings.items()
            if status == "always_allow"
        }
        approval_names = {
            f"{server_name}_{t}"
            for t, status in settings.items()
            if status == "needs_approval"
        }
        globally_disabled_names = {
            f"{server_name}_{name}" for name in disabled_tools.get(server_name, set())
        }
        managed_allowed_names = {
            f"{server_name}_{name}"
            for name in managed_allowed_tools.get(server_name, set())
        }
        is_managed = server_name in managed_allowed_tools
        server_id = server_id_by_name[server_name]
        account_id = (account_id_by_name or {}).get(server_name)
        for tool in lc_tools:
            if tool.name in globally_disabled_names:
                continue
            if is_managed and tool.name not in managed_allowed_names:
                continue
            if never_synced or tool.name in allowed_names:
                requires_approval = False
            elif tool.name in approval_names:
                requires_approval = True
            else:
                continue  # disabled or unknown tools are excluded
            agent_tools.append(
                AgentTool(
                    tool=tool,
                    requires_approval=requires_approval,
                    ui_metadata=_build_tool_ui_metadata(tool, server_id, account_id),
                )
            )

    _sanitize_tools_in_place([at.tool for at in agent_tools])
    return agent_tools


class MCPResolutionScope:
    """Server rows and credentials read once for a whole run graph.

    `Toolset.prepare` runs once per agent, and a run graph is a parent plus its
    direct subagents — which routinely bind the same MCP servers. Resolved per
    agent, that was one `list_by_ids` *and* one credential read per agent per
    server: O(N) round-trips before the first token, for rows a single `IN`
    query covers (design review §2.2).

    Only reads are shared. Each agent still gets its own connection spec,
    because an OAuth spec carries a stateful `WebOAuthClientProvider` and the
    parent's and subagents' sessions are opened concurrently.
    """

    def __init__(
        self,
        db: AsyncSession,
        user_id: str,
        workspace_id: UUID,
        *,
        disabled_account_ids: Collection[str] = (),
    ):
        self._repo = MCPServerRepository(db, workspace_id)
        self._user_id = user_id
        self._workspace_id = workspace_id
        self._rows: dict[UUID, MCPServerDB] = {}
        self._accounts: dict[UUID, list[MCPServerAccountDB]] = {}
        # (server id, additional account id or None) left out of the run.
        self._skipped: set[tuple[UUID, UUID | None]] = set()
        self._disabled_account_ids = {str(value) for value in disabled_account_ids}
        self._credentials = CredentialCache()

    @classmethod
    async def build(
        cls,
        bindings: Sequence[AgentMCPServerBase],
        db: AsyncSession,
        user_id: str,
        workspace_id: UUID,
        *,
        authorized_only: bool = False,
        disabled_account_ids: Collection[str] = (),
    ) -> MCPResolutionScope:
        """Preload the graph's servers, optionally omitting unauthorized ones.

        Runs use ``authorized_only`` so an optional personal binding (OAuth,
        or an API key / headers the user has not entered) cannot prevent the
        agent from answering with its other tools. The authorization probe is
        user-scoped; no credential is shared. Each OAuth account is probed on
        its own, so a server stays in the run while any of them is connected.

        ``disabled_account_ids`` are the conversation's omitted accounts: an
        additional account's id, or a server's id for its first account.
        """
        scope = cls(
            db, user_id, workspace_id, disabled_account_ids=disabled_account_ids
        )
        await scope.load([b.mcp_server_id for b in bindings])
        if authorized_only:
            await scope._skip_unauthorized()
        return scope

    async def _skip_unauthorized(self) -> None:
        accounts = [
            (self._rows[server_id], account.id)
            for server_id, server_accounts in self._accounts.items()
            if server_id in self._rows
            for account in server_accounts
        ]
        try:
            authorization = await probe_authorization(
                self._rows.values(),
                self._user_id,
                self._workspace_id,
                repository=self._repo,
            )
            account_authorization = await probe_account_authorization(
                accounts, self._user_id, self._workspace_id
            )
        except Exception:  # noqa: BLE001 — optional MCP auth must not block the LLM
            logger.warning(
                "Could not probe MCP authorization; resolving servers individually",
                exc_info=True,
            )
            return
        self._skipped.update(
            (server_id, None)
            for server_id in self._rows
            if not authorization.get(server_id, True)
        )
        self._skipped.update(
            (server.id, account_id)
            for server, account_id in accounts
            if not account_authorization.get(account_id, True)
        )

    async def load(self, server_ids: Collection[UUID]) -> None:
        missing = [sid for sid in dict.fromkeys(server_ids) if sid not in self._rows]
        loaded = await self._repo.list_by_ids(missing)
        for server in loaded:
            self._rows[server.id] = server
        oauth_ids = [s.id for s in loaded if s.auth_type == MCPAuthType.oauth2]
        if not oauth_ids:
            return
        for account in await self._repo.list_accounts(UUID(self._user_id), oauth_ids):
            self._accounts.setdefault(account.mcp_server_id, []).append(account)

    def connections_for(
        self, server: MCPServerDB
    ) -> list[tuple[str, MCPServerAccountDB | None]]:
        """The named connections a run opens on `server`: its first account
        under the server name, then each additional account."""
        named: list[tuple[str, MCPServerAccountDB | None]] = []
        if (server.id, None) not in self._skipped and (
            str(server.id) not in self._disabled_account_ids
        ):
            named.append((server.name, None))
        for account in self._accounts.get(server.id, []):
            if (server.id, account.id) in self._skipped or (
                str(account.id) in self._disabled_account_ids
            ):
                continue
            named.append((account_connection_name(server.name, account.label), account))
        return named

    def has_accounts(self, server: MCPServerDB) -> bool:
        return bool(self._accounts.get(server.id))

    def servers(self, server_ids: Sequence[UUID]) -> list[MCPServerDB]:
        """The rows behind `server_ids` with at least one connection left."""
        rows = [
            self._rows[sid] for sid in dict.fromkeys(server_ids) if sid in self._rows
        ]
        return [server for server in rows if self.connections_for(server)]

    async def connection(
        self, server: MCPServerDB, account: MCPServerAccountDB | None = None
    ) -> ConnectionSpec:
        """This agent's connection spec for `server`, sharing the decrypted key."""
        return await resolve_connection(
            server,
            self._user_id,
            self._workspace_id,
            self._repo,
            credentials=self._credentials,
            account_id=account.id if account is not None else None,
        )

    async def identity(
        self, server: MCPServerDB, account: MCPServerAccountDB | None
    ) -> str | None:
        """Who the account signed in as, when the provider said so."""
        try:
            return await oauth_storage(
                server.id,
                self._user_id,
                self._workspace_id,
                account.id if account is not None else None,
            ).get_identity()
        except Exception:  # noqa: BLE001 — a label is never worth failing a run
            logger.warning(
                "Could not read the account identity for MCP server %s",
                server.id,
                exc_info=True,
            )
            return None


class Toolset:
    """Resolved, ready-to-use tools from MCP servers."""

    def __init__(
        self, tools: list[AgentTool], clients: dict[str, Client] | None = None
    ):
        self.tools = tools
        # Live sessions by server name, open for the run; image galleries read
        # MCP resources through them with the run's own credentials.
        self.clients = clients or {}

    @property
    def all(self) -> list[BaseTool]:
        return [t.tool for t in self.tools]

    @property
    def interrupt_on(self) -> dict[str, bool]:
        return {t.tool.name: True for t in self.tools if t.requires_approval}

    @classmethod
    async def prepare(
        cls,
        agent_mcp_servers: Sequence[AgentMCPServerBase],
        db: AsyncSession,
        user_id: str,
        workspace_id: UUID,
        *,
        apply_ui: bool,
        scope: MCPResolutionScope | None = None,
        browser_thread_id: UUID | None = None,
        extra_builtins: Sequence[BuiltinServer] = (),
    ) -> PreparedToolset:
        """Build-time phase: DB lookup -> connection specs -> interrupt_on. No network.

        Typed on ``AgentMCPServerBase`` — the column set shared by the binding
        row and its response DTO — because only ``mcp_server_id`` and ``tools``
        are read here. The run path passes rows straight from ``RunSpec``; the
        API paths pass their DTOs.

        All DB access happens here (request scope). ``interrupt_on`` is derived
        from the persisted per-agent tool map (synced at connect/save time), so
        no MCP session is opened — live discovery happens once, in :meth:`open`.

        ``scope`` lets a caller resolving several agents (a run graph) share one
        batched server read across them; without it this agent gets a scope of
        its own and the reads stay per-agent.

        ``browser_thread_id`` is set for an agent with the browser on: the
        desktop app's browser for that conversation joins the built-ins.
        ``extra_builtins`` are run-bound ones, like a codebase's Code server.
        """
        builtins: list[BuiltinServer] = [
            *(
                await builtin_servers(
                    user_id,
                    workspace_id,
                    approve_computer_writes=await approve_computer_writes(db, user_id),
                    browser_thread_id=browser_thread_id,
                )
                if desktop_settings.enabled
                else await connected_computer_servers(
                    db, user_id, workspace_id, browser_thread_id=browser_thread_id
                )
            ),
            *extra_builtins,
        ]
        if not agent_mcp_servers and not builtins:
            return PreparedToolset(
                connections={},
                tool_settings={},
                disabled_tools={},
                managed_allowed_tools={},
                server_id_by_name={},
                interrupt_on={},
                apply_ui=apply_ui,
            )

        # 1. Load MCP server records from DB
        server_ids = [s.mcp_server_id for s in agent_mcp_servers]
        if scope is None:
            scope = MCPResolutionScope(db, user_id, workspace_id)
            await scope.load(server_ids)
        mcp_servers = scope.servers(server_ids)
        if builtins:
            # A row named like a built-in would shadow it. Only the desktop's
            # built-ins include the Harnesst server: a connected computer's
            # don't, so the workspace row for it must stay.
            builtin_names = {builtin.name for builtin in builtins}
            mcp_servers = [
                server
                for server in mcp_servers
                if not (
                    desktop_settings.enabled
                    and server.managed_by == HARNESST_MANAGED_BY
                )
                and server.name not in builtin_names
            ]

        # 2. Resolve each server's connection (auth to Redis/header values — no
        #    live SQL handle is retained, so the specs are safe to use later
        #    during streaming, after the request DB session has closed).
        #    A user's additional OAuth accounts on a server each get their own
        #    connection, named `{server} {label}`, under the server's binding.
        connections: dict[str, ConnectionSpec] = {}
        server_by_name: dict[str, MCPServerDB] = {}
        account_id_by_name: dict[str, str] = {}
        account_identity_by_name: dict[str, str] = {}
        builtin_names = {builtin.name for builtin in builtins}
        for server in mcp_servers:
            for name, account in scope.connections_for(server):
                if name in connections or name in builtin_names:
                    logger.warning(
                        "Omitting MCP connection %s: its name is already in use",
                        name,
                    )
                    continue
                try:
                    connections[name] = await scope.connection(server, account)
                except Exception:  # noqa: BLE001 — one MCP server is an optional capability
                    logger.warning(
                        "Omitting MCP server %s while resolving its connection",
                        name,
                        exc_info=True,
                    )
                    continue
                server_by_name[name] = server
                if account is not None:
                    account_id_by_name[name] = str(account.id)
                if scope.has_accounts(server):
                    identity = await scope.identity(server, account)
                    if identity:
                        account_identity_by_name[name] = identity

        # 3. Build tool settings map
        tools_by_server_id = {b.mcp_server_id: b.tools for b in agent_mcp_servers}
        tool_settings = {
            name: tools_by_server_id[server.id]
            for name, server in server_by_name.items()
            if server.id in tools_by_server_id
        }
        disabled_tools = {
            name: set(server.disabled_tools) for name, server in server_by_name.items()
        }
        managed_allowed_tools = {
            name: (
                allowed_tool_names(server.managed_resource_id)
                if server.managed_resource_id is not None
                else set()
            )
            for name, server in server_by_name.items()
            if server.managed_by == DBHUB_MANAGED_BY
        }

        server_id_by_name = {
            name: str(server.id) for name, server in server_by_name.items()
        }
        server_description_by_name = {
            name: server.description for name, server in server_by_name.items()
        }
        for builtin in builtins:
            connections[builtin.name] = builtin.connection
            tool_settings[builtin.name] = builtin.tools
            server_id_by_name[builtin.name] = builtin.server_id
            server_description_by_name[builtin.name] = builtin.description

        # 4. Derive interrupt_on from the persisted tool map — the synced
        #    settings already hold every tool name, so no session is opened.
        #    Live names are prefixed ``{server_name}_{tool}`` then sanitized;
        #    we replay that here. Caveat: the ``_2`` dedup suffixes applied at
        #    open time on sanitize collisions can't be predicted, so a
        #    colliding needs_approval tool would miss its gate — collisions
        #    require characters outside [a-zA-Z0-9_-] in server/tool names.
        interrupt_on: dict[str, bool] = {}
        for name in connections:
            settings = tool_settings.get(name) or {}
            for tool_name, status in settings.items():
                if status == "needs_approval" and tool_name not in disabled_tools.get(
                    name, set()
                ):
                    interrupt_on[sanitize_external_tool_name(f"{name}_{tool_name}")] = (
                        True
                    )

        return PreparedToolset(
            connections=connections,
            tool_settings=tool_settings,
            disabled_tools=disabled_tools,
            managed_allowed_tools=managed_allowed_tools,
            server_id_by_name=server_id_by_name,
            server_description_by_name=server_description_by_name,
            interrupt_on=interrupt_on,
            apply_ui=apply_ui,
            account_id_by_name=account_id_by_name,
            account_identity_by_name=account_identity_by_name,
        )

    @classmethod
    @asynccontextmanager
    async def open(cls, prepared: PreparedToolset):
        """Open each available server and bind only its usable tools.

        OAuth is optional at execution time. The authorization probe used while
        preparing the graph cheaply removes servers with no stored credential;
        this live handshake is the authoritative backstop for revoked or expired
        credentials. Any server that cannot open or list its tools is omitted
        without affecting the other servers, so one unavailable integration
        cannot prevent the agent from answering.

        Each adapter's context is held for the whole ``async with`` block, so a
        handle minted by one tool call (e.g. Metabase ``construct_query``'s
        ``query_handle``) survives to the next call. Tools are namespaced here
        as ``{server}_{tool}``, matching the previous ``ClientGroup`` contract.

        MCP tool execution errors (``isError=True``) reach the model as
        ``ToolMessage(status="error")`` natively; transport/protocol failures
        raise and are caught by ``ToolErrorMiddleware``. The failing call is
        not retried automatically because it may have caused a write, but the
        next call reconnects if the remote session died.
        """
        if not prepared.connections:
            toolset = cls(tools=[])
            toolset.bound_artifacts(ui=prepared.apply_ui)
            yield toolset
            return

        async with AsyncExitStack() as stack:
            unavailable_servers: set[str] = set()
            clients: dict[str, Client] = {}

            async def open_server(
                server_name: str, spec: ConnectionSpec
            ) -> tuple[str, list[BaseTool]] | None:
                prepared.server_instructions_by_name.pop(server_name, None)
                client = build_client(spec)
                adapter = MCPAdapter(client)
                entered = False
                try:
                    async with asyncio.timeout(MCP_OPEN_TIMEOUT_SECONDS):
                        await adapter.__aenter__()
                        entered = True
                        live = adapter.client
                        instructions = (
                            live.instructions if isinstance(live, Client) else None
                        )
                        if instructions and instructions.strip():
                            prepared.server_instructions_by_name[server_name] = (
                                instructions.strip()
                            )
                        lc_tools = await adapter.list_tools()
                except BaseException as exc:
                    if entered:
                        try:
                            await adapter.__aexit__(type(exc), exc, exc.__traceback__)
                        except Exception:  # noqa: BLE001 — cleanup stays best-effort
                            logger.warning(
                                "Failed to close unavailable MCP server %s",
                                server_name,
                                exc_info=True,
                            )
                    cause = root_cause(exc)
                    if not isinstance(cause, Exception):
                        raise
                    if as_oauth_required(exc) is not None:
                        logger.info(
                            "Omitting unauthorized OAuth MCP server %s from run",
                            server_name,
                        )
                    else:
                        logger.warning(
                            "Omitting unavailable MCP server %s from run: %s",
                            server_name,
                            str(cause) or type(cause).__name__,
                            exc_info=(type(exc), exc, exc.__traceback__),
                        )
                    unavailable_servers.add(server_name)
                    return None

                stack.push_async_exit(_session_closer(server_name, adapter))
                # The adapter connects a clone of `client`, not `client` itself.
                if isinstance(adapter.client, Client):
                    clients[server_name] = adapter.client
                for tool in lc_tools:
                    renamed_keys = sanitize_mcp_property_keys(tool)
                    if renamed_keys:
                        logger.warning(
                            "Renamed property keys %s in MCP tool schema %s/%s",
                            ", ".join(renamed_keys),
                            server_name,
                            tool.name,
                        )
                    bounds_changed, dangling_refs = normalize_mcp_tool_schema(tool)
                    if bounds_changed:
                        logger.warning(
                            "Normalized legacy exclusive bounds in MCP tool schema "
                            "%s/%s",
                            server_name,
                            tool.name,
                        )
                    if dangling_refs:
                        logger.warning(
                            "Removed unresolved references %s from MCP tool schema "
                            "%s/%s",
                            ", ".join(dangling_refs),
                            server_name,
                            tool.name,
                        )
                    lifted = lift_root_schema_combinators(tool)
                    if lifted:
                        logger.info(
                            "Moved root %s of MCP tool schema %s/%s to its description",
                            "/".join(lifted),
                            server_name,
                            tool.name,
                        )
                    original_description = tool.description.strip()
                    tool.metadata = {
                        **(tool.metadata if isinstance(tool.metadata, dict) else {}),
                        "harnesst_mcp_server": server_name,
                        "harnesst_mcp_tool": tool.name,
                    }
                    tool.description = f"MCP server: {server_name}."
                    if original_description:
                        tool.description += f"\n\n{original_description}"
                    tool.name = f"{server_name}_{tool.name}"
                return server_name, lc_tools

            opened = await asyncio.gather(
                *(
                    open_server(server_name, spec)
                    for server_name, spec in prepared.connections.items()
                )
            )
            tools_by_server = [result for result in opened if result is not None]

            for server_name in unavailable_servers:
                prepared.connections.pop(server_name, None)
                prepared.server_description_by_name.pop(server_name, None)
                prepared.server_instructions_by_name.pop(server_name, None)
                prepared.account_identity_by_name.pop(server_name, None)

            agent_tools = _assemble_agent_tools(
                tools_by_server,
                prepared.tool_settings,
                prepared.disabled_tools,
                prepared.managed_allowed_tools,
                prepared.server_id_by_name,
                prepared.account_id_by_name,
            )
            toolset = cls(tools=agent_tools, clients=clients)
            toolset.bound_artifacts(ui=prepared.apply_ui)
            yield toolset

    def bound_artifacts(self, *, ui: bool) -> None:
        """Apply the per-tool artifact policy (`app/mcp/client/tools.py`) to
        every tool: app tools keep and stamp their structured content, the rest
        lose it. `ui` is True for the parent agent only — subagents never
        stream widgets to the frontend, so their app tools are bounded like any
        other.
        """
        for t in self.tools:
            bound_tool_artifact(t.tool, t.ui_metadata if ui else None)
