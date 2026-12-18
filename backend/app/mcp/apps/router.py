from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from mcp.shared.exceptions import MCPError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import SQLModel

from app.auth.dependencies import get_current_user
from app.database import get_db
from app.database_connections.tools import (
    DBHUB_MANAGED_BY,
    ensure_managed_tool_allowed,
)
from app.exceptions import DomainValidationError, MCPServerError
from app.mcp.client.connectivity import connect_to_server
from app.mcp.client.exceptions import OAuthAuthorizationRequired
from app.mcp.client.responses import oauth_required_response
from app.mcp.servers.service import (
    MCPServerService,
    get_mcp_server_service,
)
from app.users.models import UserDB


router = APIRouter(tags=["mcp-apps"])


class MCPAppReadResourceRequest(SQLModel):
    uri: str
    account_id: UUID | None = None


class MCPAppCallToolRequest(SQLModel):
    tool_name: str
    arguments: dict[str, Any] | None = None
    account_id: UUID | None = None


@router.post("/mcp-servers/{server_id}/app/read-resource")
async def read_mcp_app_resource(
    server_id: UUID,
    body: MCPAppReadResourceRequest,
    db: AsyncSession = Depends(get_db),
    current_user: UserDB = Depends(get_current_user),
    service: MCPServerService = Depends(get_mcp_server_service),
):
    mcp_server = await service.get_visible(server_id, current_user)
    if mcp_server.managed_by == DBHUB_MANAGED_BY:
        raise DomainValidationError(
            "Database connections do not expose MCP App resources"
        )
    await service.require_own_account(mcp_server, current_user, body.account_id)
    # terminate_on_close=False: the resource HTML embeds a sessionToken bound to
    # this MCP session; DELETEing the session would kill the token before the
    # browser uses it. Let the server expire it by TTL instead.
    try:
        async with connect_to_server(
            mcp_server,
            str(current_user.id),
            mcp_server.workspace_id,
            db,
            terminate_on_close=False,
            account_id=body.account_id,
        ) as client:
            return await client.read_resource_mcp(body.uri)
    except MCPError as exc:
        raise MCPServerError(
            f"{mcp_server.name} could not load this app: {exc}"
        ) from exc
    except OAuthAuthorizationRequired as exc:
        # Answered explicitly rather than by an app-global handler (§2.4).
        # These endpoints act on a server the user is already using, so the
        # only expected reason to land here is a credential revoked or expired
        # since the app rendered.
        return oauth_required_response(
            exc.url,
            exc.redirect_mode,
            exc.sign_in_url,
        )


@router.post("/mcp-servers/{server_id}/app/call-tool")
async def call_mcp_app_tool(
    server_id: UUID,
    body: MCPAppCallToolRequest,
    db: AsyncSession = Depends(get_db),
    current_user: UserDB = Depends(get_current_user),
    service: MCPServerService = Depends(get_mcp_server_service),
):
    mcp_server = await service.get_visible(server_id, current_user)
    ensure_managed_tool_allowed(mcp_server, body.tool_name)
    await service.require_own_account(mcp_server, current_user, body.account_id)
    # terminate_on_close=False: keep the session alive for the App's follow-up
    # data requests; it expires by the server's TTL.
    try:
        async with connect_to_server(
            mcp_server,
            str(current_user.id),
            mcp_server.workspace_id,
            db,
            terminate_on_close=False,
            account_id=body.account_id,
        ) as client:
            return await client.call_tool_mcp(body.tool_name, body.arguments or {})
    except MCPError as exc:
        raise MCPServerError(
            f"{mcp_server.name} could not run {body.tool_name}: {exc}"
        ) from exc
    except OAuthAuthorizationRequired as exc:
        # Answered explicitly rather than by an app-global handler (§2.4).
        # These endpoints act on a server the user is already using, so the
        # only expected reason to land here is a credential revoked or expired
        # since the app rendered.
        return oauth_required_response(
            exc.url,
            exc.redirect_mode,
            exc.sign_in_url,
        )
