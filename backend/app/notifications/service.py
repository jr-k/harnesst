import hashlib
import logging
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.core.repository import AgentRepository
from app.appearance.service import InstanceAppearanceService
from app.database import get_checkpointer, get_db
from app.exceptions import DomainValidationError
from app.i18n import translate
from app.notifications.repository import (
    SlackNotificationSettingsRepository,
    WebPushDeliveryRepository,
    WebPushSubscriptionRepository,
)
from app.notifications.schemas import (
    SlackNotificationSettingsResponse,
    SlackNotificationSettingsUpdate,
    WebPushConfigResponse,
    WebPushSubscriptionResponse,
    WebPushSubscriptionUpsert,
)
from app.notifications.settings import web_push_settings
from app.realtime.schemas import WorkspaceEventKind
from app.realtime.service import stage_workspace_event
from app.runtime.checkpoints import checkpoint_thread_id
from app.runtime.hitl import load_interrupt_scope, pending_approval_requests
from app.runtime.protocol.events import is_elicitation
from app.threads.models import ThreadDB
from app.users.repository import UserRepository
from app.utils.encryption import encrypt_value


logger = logging.getLogger(__name__)

#: Leads the title of a notification for a run waiting on the user, so it
#: stands out from the "answered" ones.
ATTENTION_MARK = "⚠️"


class SlackNotificationSettingsService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repository = SlackNotificationSettingsRepository(db)

    async def get_response(
        self, workspace_id: UUID
    ) -> SlackNotificationSettingsResponse:
        row = await self.repository.get_settings(workspace_id)
        return SlackNotificationSettingsResponse(enabled=bool(row and row.enabled))

    async def update(
        self, workspace_id: UUID, data: SlackNotificationSettingsUpdate
    ) -> SlackNotificationSettingsResponse:
        await self.repository.save(
            workspace_id=workspace_id,
            enabled=data.enabled,
        )
        return await self.get_response(workspace_id)


def get_slack_notification_settings_service(
    db: AsyncSession = Depends(get_db),
) -> SlackNotificationSettingsService:
    return SlackNotificationSettingsService(db)


def _endpoint_hash(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()


class WebPushSubscriptionService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repository = WebPushSubscriptionRepository(db)

    @staticmethod
    def config() -> WebPushConfigResponse:
        return WebPushConfigResponse(
            enabled=web_push_settings.enabled,
            public_key=(
                web_push_settings.vapid_public_key
                if web_push_settings.enabled
                else None
            ),
        )

    async def upsert(
        self,
        user_id: UUID,
        data: WebPushSubscriptionUpsert,
    ) -> WebPushSubscriptionResponse:
        if not web_push_settings.enabled:
            raise DomainValidationError(
                "Web Push is not configured on this deployment."
            )
        await self.repository.upsert(
            user_id=user_id,
            endpoint_hash=_endpoint_hash(data.endpoint),
            endpoint_encrypted=encrypt_value(data.endpoint),
            p256dh_encrypted=encrypt_value(data.keys.p256dh),
            auth_encrypted=encrypt_value(data.keys.auth),
            user_agent=data.user_agent,
        )
        return WebPushSubscriptionResponse(subscribed=True)

    async def delete(
        self,
        user_id: UUID,
        endpoint: str,
    ) -> WebPushSubscriptionResponse:
        await self.repository.delete_for_user(user_id, _endpoint_hash(endpoint))
        return WebPushSubscriptionResponse(subscribed=False)


def get_web_push_subscription_service(
    db: AsyncSession = Depends(get_db),
) -> WebPushSubscriptionService:
    return WebPushSubscriptionService(db)


async def _pending_request_copy(
    thread: ThreadDB, language: str | None
) -> tuple[str, str] | None:
    """Title and body naming what a paused run is waiting on, or None when
    the checkpoint cannot tell."""
    try:
        async with get_checkpointer() as checkpointer:
            scope = await load_interrupt_scope(
                checkpointer, checkpoint_thread_id(thread.workspace_id, thread.id)
            )
    except Exception:  # noqa: BLE001 — the generic copy still goes out
        logger.warning(
            "Could not read the pending request of thread %s", thread.id, exc_info=True
        )
        return None
    if scope is None:
        return None
    value = scope.interrupt.value
    if is_elicitation(value):
        tool_name = value.get("tool_name") or translate(language, "An MCP tool")
        message = next(
            (
                request["message"]
                for request in value.get("requests") or []
                if isinstance(request, dict) and request.get("message")
            ),
            None,
        )
        return (
            translate(language, "Input needed"),
            f"{tool_name}: {message}"
            if message
            else translate(
                language, "{tool_name} needs your answer.", tool_name=tool_name
            ),
        )
    names = list(
        dict.fromkeys(
            request["tool_name"]
            for request in pending_approval_requests(
                scope.root, scope.state, interrupt_id=scope.interrupt.id
            )
        )
    )
    if not names:
        return None
    subject = (
        names[0]
        if len(names) == 1
        else translate(
            language, "{name} (+{count} more)", name=names[0], count=len(names) - 1
        )
    )
    subagent = scope.subagent_type
    return (
        translate(language, "Approval needed"),
        translate(
            language,
            "Allow {subject} for {subagent}?",
            subject=subject,
            subagent=subagent,
        )
        if subagent
        else translate(language, "Allow {subject}?", subject=subject),
    )


async def stage_run_notifications(
    db: AsyncSession,
    *,
    run_id: str,
    status: str,
    user_id: UUID,
    thread: ThreadDB,
) -> None:
    """Notify the user that a run ended: a Web Push delivery per subscribed
    browser, and a realtime event the desktop app shows natively (Electron
    has no push service behind its service workers)."""
    copy = {
        "success": (
            "Response ready",
            "Your agent has finished responding.",
        ),
        "interrupted": (
            "Action required",
            "Your agent needs your input.",
        ),
        "error": (
            "Run failed",
            "Your agent could not finish the response.",
        ),
        "timeout": (
            "Run timed out",
            "Your agent took too long to respond.",
        ),
    }.get(status)
    if copy is None:
        return
    awaiting_user = status == "interrupted"
    user = await UserRepository(db).get(user_id)
    # The thread's own choice (seeded from the account default, and from the
    # trigger's setting for trigger firings) decides — except for a run paused
    # on the user: it stays stuck until someone answers, so it always notifies.
    if not awaiting_user:
        enabled = thread.notifications_enabled
        if enabled is None:
            enabled = user is not None and user.notifications_enabled
        if not enabled:
            return
    language = user.language if user is not None else None
    copy = (translate(language, copy[0]), translate(language, copy[1]))
    agent = await AgentRepository(db, thread.workspace_id).get_scoped(thread.agent_id)
    agent_name = agent.name if agent is not None else translate(language, "Agent")
    query = urlencode(
        {
            "workspaceId": str(thread.workspace_id),
            "agentId": str(thread.agent_id),
            "threadId": thread.id,
        }
    )
    title, body = copy
    if awaiting_user:
        title, body = await _pending_request_copy(thread, language) or copy
        title = f"{ATTENTION_MARK} {title} · {agent_name}"
    elif status == "success":
        title = translate(language, "{agent_name} answered", agent_name=agent_name)
    else:
        title = f"{agent_name}: {title}"
    appearance = await InstanceAppearanceService(db).get_settings()
    payload: dict[str, Any] = {
        "title": title,
        "body": body,
        "tag": f"run:{run_id}",
        "icon": "/pwa-icon-192.png",
        "requireInteraction": awaiting_user,
        "data": {
            "runId": run_id,
            "threadId": thread.id,
            "url": f"/notifications/open?{query}",
        },
    }
    if appearance is not None and appearance.notification_badge_revision is not None:
        payload["badge"] = (
            "/api/backend/appearance/notification-badge/"
            f"{appearance.notification_badge_revision}"
        )
    await stage_workspace_event(
        db,
        workspace_id=thread.workspace_id,
        kind=WorkspaceEventKind.system_notification,
        target_user_id=user_id,
        thread_id=thread.id,
        payload=payload,
    )
    if web_push_settings.enabled:
        await WebPushDeliveryRepository(db).enqueue_for_user(
            user_id=user_id,
            run_id=run_id,
            payload=payload,
        )
