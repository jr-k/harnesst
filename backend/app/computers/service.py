import hashlib
import json
import logging
import secrets
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import anyio
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.computers import relay
from app.computers.models import ComputerDB
from app.computers.repository import ComputerRepository
from app.computers.schemas import (
    ComputerCreateDB,
    ComputerEvent,
    ComputerRegister,
    ComputerRegistered,
    ComputerResponse,
)
from app.database import AsyncSessionLocal, get_db
from app.desktop.schemas import SudoStatus
from app.exceptions import NotFoundError
from app.redis_client import get_redis
from app.service import BaseService
from app.workspaces.repository import WorkspaceRepository


logger = logging.getLogger(__name__)

TOKEN_PREFIX = "hct_"


def hash_token(token: str) -> str:
    # Random 256-bit tokens: a plain digest is enough, and cheap on every post.
    return hashlib.sha256(token.encode()).hexdigest()


def _sudo_status(status: dict[str, Any]) -> SudoStatus | None:
    sudo = status.get("sudo")
    if not isinstance(sudo, dict):
        return None
    try:
        return SudoStatus.model_validate(sudo)
    except ValueError:
        return None


class ComputerService(BaseService[ComputerDB, ComputerRepository]):
    not_found_message = "Computer not found"

    def __init__(self, db: AsyncSession):
        super().__init__(db, ComputerRepository(db))

    async def register(
        self, user_id: UUID, data: ComputerRegister
    ) -> ComputerRegistered:
        token = TOKEN_PREFIX + secrets.token_urlsafe(32)
        computer = await self.repository.create(
            ComputerCreateDB(
                name=data.name.strip(),
                platform=data.platform,
                user_id=user_id,
                token_hash=hash_token(token),
            )
        )
        return ComputerRegistered(
            id=computer.id, user_id=user_id, name=computer.name, token=token
        )

    async def list_for_user(self, user_id: UUID) -> list[ComputerResponse]:
        computers = await self.repository.list_for_user(user_id)
        statuses = await relay.online_statuses(
            get_redis(), [str(computer.id) for computer in computers]
        )
        return [
            ComputerResponse.model_validate(
                computer,
                update={
                    "online": str(computer.id) in statuses,
                    "sudo": _sudo_status(statuses.get(str(computer.id), {})),
                },
            )
            for computer in computers
        ]

    async def get_owned(self, computer_id: UUID, user_id: UUID) -> ComputerDB:
        computer = await self.get_or_404(computer_id)
        if computer.user_id != user_id:
            raise NotFoundError(self.not_found_message)
        return computer

    async def delete(self, computer_id: UUID, user_id: UUID) -> None:
        computer = await self.get_owned(computer_id, user_id)
        await self.repository.delete(computer)
        redis = get_redis()
        await relay.publish_down(redis, str(computer_id), {"type": "revoked"})
        await relay.mark_offline(redis, str(computer_id))
        await relay.disconnect_user_computer(redis, str(user_id), str(computer_id))

    async def authenticate(self, token: str) -> ComputerDB | None:
        return await self.repository.get_by_token_hash(hash_token(token))

    async def sudo(
        self,
        computer_id: UUID,
        user_id: UUID,
        action: str,
        params: dict[str, Any] | None = None,
    ) -> SudoStatus:
        """Run one sudo setting change on the computer, which alone keeps the
        password: it only passes through here."""
        await self.get_owned(computer_id, user_id)
        result = await relay.control(str(computer_id), action, params)
        return SudoStatus.model_validate(result)


async def stream_computer(computer_id: UUID, user_id: UUID) -> AsyncGenerator[str]:
    """The SSE stream a connected computer reads, for as long as it is open.

    Runs outside the request's DB session: it lasts as long as the computer
    stays connected.
    """
    redis = get_redis()
    cid = str(computer_id)
    pubsub = redis.pubsub()
    await pubsub.subscribe(relay.down_channel(cid))
    stream_id = await relay.claim_stream(redis, cid)
    await relay.mark_online(redis, cid)
    await relay.connect_user_computer(redis, str(user_id), cid)
    await _touch(computer_id)
    last_beat = anyio.current_time()
    try:
        yield "retry: 3000\nevent: ready\ndata: {}\n\n"
        while True:
            message = await pubsub.get_message(
                ignore_subscribe_messages=True, timeout=relay.HEARTBEAT_SECONDS
            )
            if anyio.current_time() - last_beat >= relay.HEARTBEAT_SECONDS:
                last_beat = anyio.current_time()
                await relay.mark_online(redis, cid)
                await relay.connect_user_computer(redis, str(user_id), cid)
                yield ": keep-alive\n\n"
            if message is None:
                continue
            data = message["data"]
            yield f"data: {data}\n\n"
            if json.loads(data).get("type") == "revoked":
                return
    finally:
        await pubsub.unsubscribe()
        await pubsub.aclose()
        # A computer that reconnected already has a newer stream: this one
        # ending late must not report it offline.
        if await relay.release_stream(redis, cid, stream_id):
            await relay.mark_offline(redis, cid)
            await relay.disconnect_user_computer(redis, str(user_id), cid)
        await _touch(computer_id)


async def _touch(computer_id: UUID) -> None:
    async with AsyncSessionLocal() as db:
        computer = await ComputerRepository(db).get(computer_id)
        if computer is None:
            return
        computer.last_seen_at = datetime.now(UTC)
        db.add(computer)
        await db.commit()


async def deliver(computer_id: UUID, events: list[ComputerEvent]) -> None:
    """Route what a computer posted to the runs and requests waiting for it."""
    redis = get_redis()
    for event in events:
        if event.type == "status":
            await relay.mark_online(redis, str(computer_id), event.status or {})
        elif event.type in ("message", "closed") and event.session:
            await redis.publish(
                relay.session_channel(event.session),
                json.dumps({"type": event.type, "message": event.message}),
            )
        elif event.type == "control_result" and event.id:
            await redis.publish(
                relay.control_channel(event.id),
                json.dumps({"result": event.result, "error": event.error}),
            )


async def computers_enabled(db: AsyncSession, workspace_id: UUID) -> bool:
    workspace = await WorkspaceRepository(db).get(workspace_id)
    return workspace is not None and workspace.computers_enabled


def get_computer_service(db: AsyncSession = Depends(get_db)) -> ComputerService:
    return ComputerService(db)
