"""Keeps agents bound to this instance's own MCP server in step with its tools.

A binding's tool map is written once, when the server is bound, and the runtime
only exposes the tools that map lists. Without this, a tool added to the
Harnesst server in a release would stay out of reach of every existing agent.
"""

from __future__ import annotations

import logging

from app.agents.mcp_servers.repository import AgentMCPServerRepository
from app.agents.models import ToolStatus
from app.database import AsyncSessionLocal
from app.mcp.oauth.service import resource_url
from app.mcp.router import harnesst_mcp
from app.mcp.servers.models import HARNESST_MANAGED_BY


logger = logging.getLogger(__name__)


async def sync_harnesst_bindings() -> None:
    """Align every binding to the Harnesst server with its current tools: a
    tool already in the map keeps its status, a new one is always allowed (as
    on a new agent) and a removed one is dropped."""
    try:
        tool_names = [tool.name for tool in await harnesst_mcp.list_tools()]
        async with AsyncSessionLocal() as db:
            bindings = await AgentMCPServerRepository(
                db
            ).list_for_managed_or_url_for_update(HARNESST_MANAGED_BY, resource_url())
            updated = 0
            for binding in bindings:
                existing = binding.tools or {}
                tools = {
                    name: existing.get(name, ToolStatus.always_allow)
                    for name in tool_names
                }
                if tools != existing:
                    binding.tools = tools
                    db.add(binding)
                    updated += 1
            await db.commit()
        if updated:
            logger.info("Synced the Harnesst MCP tools of %d agent bindings", updated)
    except Exception:
        logger.exception(
            "Could not sync the Harnesst MCP tools of agent bindings; "
            "it will retry on restart"
        )
