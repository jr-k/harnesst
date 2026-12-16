from datetime import date
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.usage.models import UNTARGETED_SCOPES, BudgetPeriod, BudgetScope
from app.usage.repository import Granularity, UsageDimension


SUPPORTED_CURRENCIES = ("USD", "EUR", "GBP", "CHF", "CAD")


class UsageScope(StrEnum):
    """What the numbers cover: the caller's own usage, a workspace, or every workspace."""

    personal = "personal"
    workspace = "workspace"
    instance = "instance"


class TokenTotals(BaseModel):
    input: int = 0
    cache_read: int = 0
    cache_creation: int = 0
    output: int = 0
    total: int = 0


class UsageTotals(BaseModel):
    # Display currency. Unpriced calls are counted but contribute no cost.
    cost: float = 0
    calls: int = 0
    unpriced_calls: int = 0
    tokens: TokenTotals = Field(default_factory=TokenTotals)


class UsageCurrency(BaseModel):
    code: str
    usd_rate: float


class UsageSummary(BaseModel):
    month: UsageTotals
    previous_month: UsageTotals
    year: UsageTotals
    all_time: UsageTotals


class UsageSplit(BaseModel):
    # Model id or vendor slug; null for models outside the catalog's vendors.
    key: str | None
    label: str
    # Vendor slug, for its logo.
    vendor: str | None
    summary: UsageSummary


class UsageSummaryResponse(UsageSummary):
    scope: UsageScope
    currency: UsageCurrency
    # Ranked by all-time cost.
    vendors: list[UsageSplit] = Field(default_factory=list)
    models: list[UsageSplit] = Field(default_factory=list)


class UsageSummariesResponse(BaseModel):
    scope: UsageScope
    currency: UsageCurrency
    dimension: UsageDimension
    # Keyed by entity id; entities with no recorded usage are absent.
    items: dict[str, UsageSummary]


class UsageSeriesPoint(BaseModel):
    start: date
    cost: float
    tokens: int
    calls: int
    cost_by_channel: dict[str, float]


class UsageBreakdownRow(BaseModel):
    # Entity id, channel or model id. Null groups deleted entities or, for
    # projects, usage outside any project.
    key: str | None
    label: str
    cost: float
    previous_cost: float
    calls: int
    unpriced_calls: int
    tokens: int
    share: float
    # Vendor slug of model and vendor rows, for their logo.
    vendor: str | None = None
    # MCP server and skill rows: their tool calls. Cost and tokens are the
    # calls' shares, `calls` the model calls they were part of.
    tool_calls: int | None = None


class UsageReportResponse(BaseModel):
    scope: UsageScope
    currency: UsageCurrency
    start: date
    end: date
    previous_start: date
    previous_end: date
    granularity: Granularity
    totals: UsageTotals
    previous_totals: UsageTotals
    series: list[UsageSeriesPoint]
    breakdowns: dict[UsageDimension, list[UsageBreakdownRow]]
    tracking_started_at: date | None
    backfill_completed: bool
    # Display names of the active filters, even those with no usage in range.
    filter_labels: dict[UsageDimension, str] = Field(default_factory=dict)


class UsageFilterOption(BaseModel):
    dimension: UsageDimension
    key: str
    label: str
    # Vendor slug of model and vendor options, for their logo.
    vendor: str | None = None
    # All-time spend in the scope, in the display currency.
    cost: float


class UsageFilterOptionsResponse(BaseModel):
    options: list[UsageFilterOption]


class UsageSettingsResponse(BaseModel):
    currency: str
    usd_rate: float
    supported_currencies: list[str] = Field(
        default_factory=lambda: list(SUPPORTED_CURRENCIES)
    )


class UsageSettingsUpdate(BaseModel):
    currency: str
    usd_rate: Decimal = Field(gt=0, le=10_000, decimal_places=6)

    @field_validator("currency")
    @classmethod
    def _known_currency(cls, value: str) -> str:
        code = value.strip().upper()
        if code not in SUPPORTED_CURRENCIES:
            raise ValueError(
                f"Currency must be one of {', '.join(SUPPORTED_CURRENCIES)}"
            )
        return code


class UsageBudgetWrite(BaseModel):
    name: str | None = Field(default=None, max_length=255)
    scope: BudgetScope
    # Entity id, model id or vendor slug; none for workspace and per-user budgets.
    target: str | None = Field(default=None, max_length=255)
    period: BudgetPeriod
    # In the display currency.
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=2)
    # Refuse new runs the budget covers once it is used up for the period.
    blocking: bool = False

    @field_validator("name", "target")
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        return (value or "").strip() or None

    @model_validator(mode="after")
    def _target_matches_scope(self) -> UsageBudgetWrite:
        if self.scope in UNTARGETED_SCOPES:
            if self.target is not None:
                raise ValueError(f"A {self.scope.value} budget takes no target")
        elif self.target is None:
            raise ValueError(f"A {self.scope.value} budget needs a target")
        return self


class UsageBudgetMember(BaseModel):
    key: str
    label: str
    spent: float


class UsageBudgetTargetAppearance(BaseModel):
    """What the target's avatar is drawn from; only the scope's own columns are set."""

    emoji: str | None = None
    color: str | None = None
    image_revision: UUID | None = None
    picture_url: str | None = None
    icon_url: str | None = None


class UsageBudgetStatus(BaseModel):
    id: UUID
    name: str | None
    scope: BudgetScope
    target: str | None
    # Null for workspace and per-user budgets, and for a deleted target.
    target_label: str | None
    target_missing: bool = False
    # Vendor slug of model and vendor budgets, for their logo.
    vendor: str | None = None
    target_appearance: UsageBudgetTargetAppearance | None = None
    period: BudgetPeriod
    timezone: str
    amount: float
    blocking: bool
    period_start: date
    # Inclusive.
    period_end: date
    # Per-user budgets: the highest spender's spend and projection.
    spent: float
    projected: float
    # Per-user budgets: the biggest spenders of the period.
    members: list[UsageBudgetMember] = Field(default_factory=list)
    members_over: int = 0


class UsageBudgetsResponse(BaseModel):
    currency: UsageCurrency
    budgets: list[UsageBudgetStatus]


class UsageBudgetTarget(UsageBudgetTargetAppearance):
    key: str
    label: str
    vendor: str | None = None


class UsageBudgetTargetsResponse(BaseModel):
    options: list[UsageBudgetTarget]
