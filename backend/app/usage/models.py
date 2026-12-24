from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    false,
)
from sqlmodel import Field, SQLModel

from app.models import BaseDBModel


class UsageChannel(StrEnum):
    """Where a model call came from. Trigger threads split by trigger type."""

    web = "web"
    api = "api"
    slack = "slack"
    telegram = "telegram"
    whatsapp = "whatsapp"
    schedule = "schedule"
    webhook = "webhook"
    # A trigger thread whose trigger was deleted before its type was known.
    trigger = "trigger"


def _tokens_column() -> Column:
    return Column(BigInteger, nullable=False, server_default="0")


class LLMUsageDB(BaseDBModel, table=True):
    __tablename__ = "llm_usage"
    __table_args__ = (
        Index("ix_llm_usage_workspace_occurred_at", "workspace_id", "occurred_at"),
        # NULLs are distinct, so calls without a message id never conflict;
        # recorded and backfilled copies of the same call do.
        UniqueConstraint("thread_id", "message_id", name="uq_llm_usage_thread_message"),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", nullable=False
    )
    occurred_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    # Attribution survives deletion of what it points at: spend stays spent.
    thread_id: str | None = Field(
        default=None, foreign_key="threads.id", ondelete="SET NULL", nullable=True
    )
    message_id: str | None = Field(
        default=None, sa_column=Column(String, nullable=True)
    )
    user_id: UUID | None = Field(
        default=None, foreign_key="users.id", ondelete="SET NULL", index=True
    )
    agent_id: UUID | None = Field(
        default=None, foreign_key="agents.id", ondelete="SET NULL", index=True
    )
    project_id: UUID | None = Field(
        default=None, foreign_key="projects.id", ondelete="SET NULL", index=True
    )
    trigger_id: UUID | None = Field(
        default=None, foreign_key="triggers.id", ondelete="SET NULL", index=True
    )
    channel: str = Field(sa_column=Column(String(32), nullable=False))
    model_id: str | None = Field(
        default=None, sa_column=Column(String(255), nullable=True)
    )
    # Which credential paid (`ModelCredentialSource`); NULL on calls recorded
    # before it was tracked and on imported history.
    credential_source: str | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )
    # Disjoint buckets: uncached input + cache read + cache write + output = total.
    input_tokens: int = Field(default=0, sa_column=_tokens_column())
    cache_read_tokens: int = Field(default=0, sa_column=_tokens_column())
    cache_creation_tokens: int = Field(default=0, sa_column=_tokens_column())
    output_tokens: int = Field(default=0, sa_column=_tokens_column())
    total_tokens: int = Field(default=0, sa_column=_tokens_column())
    # USD at the catalog price of the moment; NULL when the model had no price.
    cost_usd: Decimal | None = Field(
        default=None, sa_column=Column(Numeric(20, 10), nullable=True)
    )


class LLMUsageToolShareDB(BaseDBModel, table=True):
    """One MCP server's or skill's share of a model call that called tools.

    A call's cost is split evenly between its tool calls; per dimension the
    shares of a call add up to 1, the NULL key holding the tools that belong
    to no server or skill. Calls without tool calls have no shares at all.
    """

    __tablename__ = "llm_usage_tool_shares"
    __table_args__ = (
        UniqueConstraint(
            "usage_id",
            "dimension",
            "key",
            name="uq_llm_usage_tool_shares_usage_dimension_key",
            postgresql_nulls_not_distinct=True,
        ),
    )

    usage_id: UUID = Field(
        foreign_key="llm_usage.id", ondelete="CASCADE", nullable=False
    )
    # "mcp" or "skill".
    dimension: str = Field(sa_column=Column(String(16), nullable=False))
    # No foreign key: a deleted server or skill must not merge into "none".
    key: UUID | None = Field(default=None, nullable=True)
    weight: Decimal = Field(sa_column=Column(Numeric(12, 10), nullable=False))
    tool_calls: int = Field(sa_column=Column(Integer, nullable=False))


class UsageSettingsDB(BaseDBModel, table=True):
    __tablename__ = "workspace_usage_settings"
    __table_args__ = (
        CheckConstraint("usd_rate > 0", name="ck_workspace_usage_settings_rate"),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", unique=True, nullable=False
    )
    currency: str = Field(sa_column=Column(String(3), nullable=False))
    # Display currency units per USD; catalog prices are USD.
    usd_rate: Decimal = Field(sa_column=Column(Numeric(12, 6), nullable=False))


class BudgetScope(StrEnum):
    """What a budget caps. `per_user` applies the amount to each user apart."""

    workspace = "workspace"
    team = "team"
    user = "user"
    per_user = "per_user"
    agent = "agent"
    project = "project"
    trigger = "trigger"
    model = "model"
    vendor = "vendor"
    mcp = "mcp"
    skill = "skill"


# Scopes that need no `target`: they cover the whole workspace.
UNTARGETED_SCOPES = frozenset({BudgetScope.workspace, BudgetScope.per_user})


class BudgetPeriod(StrEnum):
    """Calendar periods in the viewer's timezone; weeks start on Monday."""

    day = "day"
    week = "week"
    month = "month"
    quarter = "quarter"
    year = "year"


class UsageBudgetDB(BaseDBModel, table=True):
    """A spending cap shown against usage; a blocking one also refuses new
    runs it covers once used up for its period."""

    __tablename__ = "usage_budgets"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_usage_budgets_amount"),
        CheckConstraint(
            "(scope IN ('workspace', 'per_user')) = (target IS NULL)",
            name="ck_usage_budgets_target",
        ),
    )

    workspace_id: UUID = Field(
        foreign_key="workspaces.id", ondelete="CASCADE", nullable=False, index=True
    )
    name: str | None = Field(default=None, sa_column=Column(String(255), nullable=True))
    scope: str = Field(sa_column=Column(String(32), nullable=False))
    # Entity id, model id or vendor slug. No foreign key: a budget on a deleted
    # entity keeps its history readable until someone removes it.
    target: str | None = Field(
        default=None, sa_column=Column(String(255), nullable=True)
    )
    period: str = Field(sa_column=Column(String(16), nullable=False))
    # Where the period's days start: the zone of the admin who last saved it,
    # so the page and the run gate agree on when it resets.
    timezone: str = Field(
        default="UTC",
        sa_column=Column(String(64), nullable=False, server_default="UTC"),
    )
    # In the display currency.
    amount: Decimal = Field(sa_column=Column(Numeric(14, 2), nullable=False))
    blocking: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default=false()),
    )


class UsageLedgerStateDB(SQLModel, table=True):
    """Single row: when live recording started and whether history was imported."""

    __tablename__ = "llm_usage_state"

    id: int = Field(sa_column=Column(Integer, primary_key=True, autoincrement=False))
    tracking_started_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    backfill_completed_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    tool_shares_started_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    tool_shares_backfill_completed_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
