"""Continue a run on the other credential when the first one is out of quota."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import dataclass
from typing import Any

from langchain.agents.middleware.types import (
    AgentMiddleware,
    ModelRequest,
    ModelResponse,
)
from langchain_core.exceptions import ModelRateLimitError
from langchain_core.messages import AIMessage


logger = logging.getLogger(__name__)

# What providers put in an out-of-quota error: OpenAI's `insufficient_quota`
# and billing limits, the Codex backend's `usage_limit_reached`, Anthropic's
# "credit balance is too low".
_QUOTA_MARKERS = (
    "quota",
    "usage_limit_reached",
    "usage limit",
    "credit balance",
    "billing",
)


def _chain(exc: BaseException) -> Iterator[BaseException]:
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        yield current
        current = current.__cause__


def is_quota_exhausted(exc: BaseException, *, on_account: bool) -> bool:
    """Whether `exc` says the credential has nothing left to spend. A plan's
    limits surface as plain 429s, so any rate limit counts on a subscription;
    on an API key a 429 is only a quota when the provider says so."""
    for error in _chain(exc):
        status = getattr(error, "status_code", None)
        if status == 402:
            return True
        if on_account and (status == 429 or isinstance(error, ModelRateLimitError)):
            return True
        text = " ".join(
            str(part)
            for part in (
                getattr(error, "code", None),
                getattr(error, "type", None),
                getattr(error, "body", None),
                error,
            )
            if part
        ).lower()
        if any(marker in text for marker in _QUOTA_MARKERS):
            return True
    return False


@dataclass
class CredentialFallback:
    """The run's model on the other credential. Shared by the parent and its
    subagents, so once one switches every later call starts on the fallback."""

    model: Any
    primary_on_account: bool
    active: bool = False

    def switch(self, exc: BaseException) -> None:
        logger.info(
            "Model credential %s is out of quota (%s); continuing on the %s",
            "subscription" if self.primary_on_account else "API key",
            exc,
            "API key" if self.primary_on_account else "subscription",
        )
        self.active = True


class CredentialFallbackMiddleware(AgentMiddleware):
    """Retry a model call on the other credential when the first is out of quota.

    Sits inside ModelRetryMiddleware, so an exhausted quota switches at once
    instead of being retried with backoff; any other failure is re-raised for
    the retry layer to classify.
    """

    def __init__(self, fallback: CredentialFallback) -> None:
        super().__init__()
        self.fallback = fallback

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse | AIMessage:
        if not self.fallback.active:
            try:
                return handler(request)
            except Exception as exc:
                if not is_quota_exhausted(
                    exc, on_account=self.fallback.primary_on_account
                ):
                    raise
                self.fallback.switch(exc)
        return handler(request.override(model=self.fallback.model))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse | AIMessage:
        if not self.fallback.active:
            try:
                return await handler(request)
            except Exception as exc:
                if not is_quota_exhausted(
                    exc, on_account=self.fallback.primary_on_account
                ):
                    raise
                self.fallback.switch(exc)
        return await handler(request.override(model=self.fallback.model))
