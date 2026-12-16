"""Spending budgets: how much of each cap the current period has used, and
the run-create gate for the blocking ones.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import Depends
from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import BudgetExceededError, DomainValidationError, NotFoundError
from app.model_providers.whitelist import SupportedModel
from app.service import BaseService
from app.threads.models import ThreadDB
from app.usage.models import (
    UNTARGETED_SCOPES,
    BudgetPeriod,
    BudgetScope,
    UsageBudgetDB,
)
from app.usage.repository import UsageBudgetRepository, UsageDimension, UsageFilter
from app.usage.schemas import (
    UsageBudgetMember,
    UsageBudgetsResponse,
    UsageBudgetStatus,
    UsageBudgetTarget,
    UsageBudgetTargetAppearance,
    UsageBudgetTargetsResponse,
    UsageBudgetWrite,
)
from app.usage.service import (
    UsageService,
    _catalog,
    _Converter,
    _midnight,
    _vendor_label,
    parse_timezone,
)


# Users ranked for a per-user budget; the members over it are counted among them.
PER_USER_LIMIT = 1000
PER_USER_SHOWN = 5
TARGET_LIMIT = 20

_ENTITY_SCOPES = frozenset(
    {
        BudgetScope.team,
        BudgetScope.user,
        BudgetScope.agent,
        BudgetScope.project,
        BudgetScope.trigger,
        BudgetScope.mcp,
        BudgetScope.skill,
    }
)


def _target_from_row(row: Row) -> UsageBudgetTarget:
    """A target from `UsageBudgetRepository.targets`, appearance columns included."""
    return UsageBudgetTarget.model_validate({**row._mapping, "key": str(row.key)})


def _add_months(day: date, months: int) -> date:
    month = day.month - 1 + months
    return day.replace(year=day.year + month // 12, month=month % 12 + 1, day=1)


def period_bounds(period: BudgetPeriod, today: date) -> tuple[date, date]:
    """First day of the period holding `today`, and first day of the next."""
    if period is BudgetPeriod.day:
        return today, today + timedelta(days=1)
    if period is BudgetPeriod.week:
        start = today - timedelta(days=today.weekday())
        return start, start + timedelta(days=7)
    if period is BudgetPeriod.month:
        start = today.replace(day=1)
        return start, _add_months(start, 1)
    if period is BudgetPeriod.quarter:
        start = today.replace(month=(today.month - 1) // 3 * 3 + 1, day=1)
        return start, _add_months(start, 3)
    start = today.replace(month=1, day=1)
    return start, start.replace(year=start.year + 1)


def _elapsed_fraction(
    period: BudgetPeriod, start: datetime, end: datetime, now: datetime
) -> float:
    # A floor on the elapsed time: an hour into a month, one run would
    # otherwise project a month of spend from almost nothing.
    floor = 3600 if period is BudgetPeriod.day else 86400
    elapsed = max((now - start).total_seconds(), floor)
    return min(elapsed / (end - start).total_seconds(), 1)


@dataclass(frozen=True)
class _Window:
    period: BudgetPeriod
    now: datetime
    start_day: date
    # First day of the next period.
    end_day: date
    start: datetime
    end: datetime

    @property
    def elapsed(self) -> float:
        return _elapsed_fraction(self.period, self.start, self.end, self.now)


def _window(budget: UsageBudgetDB) -> _Window:
    try:
        zone = parse_timezone(budget.timezone)
    except DomainValidationError:
        zone = ZoneInfo("UTC")
    period = BudgetPeriod(budget.period)
    now = datetime.now(zone)
    start_day, end_day = period_bounds(period, now.date())
    return _Window(
        period=period,
        now=now,
        start_day=start_day,
        end_day=end_day,
        start=_midnight(start_day, zone),
        end=_midnight(end_day, zone),
    )


@dataclass(frozen=True)
class RunScope:
    """What a new run would spend on, as the blocking budgets see it."""

    workspace_id: UUID
    user_id: UUID
    # The run graph, parent first; usage is recorded under the parent.
    agent_ids: list[UUID]
    project_id: UUID | None
    trigger_id: UUID | None
    model_id: str | None
    # Resources the conversation turned off, which the run will not use.
    excluded_mcp_server_ids: frozenset[UUID] = field(default_factory=frozenset)
    excluded_skill_ids: frozenset[UUID] = field(default_factory=frozenset)

    @classmethod
    def for_thread(cls, thread: ThreadDB, graph_agent_ids: list[UUID]) -> RunScope:
        return cls(
            workspace_id=thread.workspace_id,
            user_id=thread.user_id,
            agent_ids=[
                agent_id
                for agent_id in graph_agent_ids
                if str(agent_id) not in thread.disabled_subagent_ids
            ],
            project_id=thread.project_id,
            trigger_id=thread.trigger_id,
            model_id=thread.model_id,
            excluded_mcp_server_ids=frozenset(
                UUID(server_id) for server_id in thread.disabled_mcp_server_ids
            ),
            excluded_skill_ids=frozenset(
                UUID(skill_id) for skill_id in thread.disabled_skill_ids
            ),
        )


_PERIOD_ADJECTIVES = {
    BudgetPeriod.day: "daily",
    BudgetPeriod.week: "weekly",
    BudgetPeriod.month: "monthly",
    BudgetPeriod.quarter: "quarterly",
    BudgetPeriod.year: "yearly",
}

_UNTARGETED_LABELS = {
    BudgetScope.workspace: "Whole workspace",
    BudgetScope.per_user: "Each user",
}


def _uuid(value: str | None) -> UUID | None:
    try:
        return UUID(value) if value else None
    except ValueError:
        return None


class UsageBudgetService(BaseService[UsageBudgetDB, UsageBudgetRepository]):
    not_found_message = "Budget not found"

    def __init__(self, db: AsyncSession):
        super().__init__(db, UsageBudgetRepository(db))
        self.usage = UsageService(db)

    # Reads ----------------------------------------------------------------

    async def statuses(self, workspace_id: UUID) -> UsageBudgetsResponse:
        currency, converter = await self.usage.currency(workspace_id)
        catalog = await _catalog()
        budgets = await self.repository.list_for_workspace(workspace_id)
        targets = await self._entity_targets(workspace_id, budgets)
        return UsageBudgetsResponse(
            currency=currency,
            budgets=[
                await self._status(budget, workspace_id, converter, catalog, targets)
                for budget in budgets
            ],
        )

    async def targets(
        self, workspace_id: UUID, scope: BudgetScope, query: str
    ) -> UsageBudgetTargetsResponse:
        needle = query.strip().casefold()
        if scope in UNTARGETED_SCOPES:
            options: list[UsageBudgetTarget] = []
        elif scope is BudgetScope.model:
            options = [
                UsageBudgetTarget(
                    key=model.model_id, label=model.display_name, vendor=model.chef_slug
                )
                for model in sorted(
                    (await _catalog()).values(), key=lambda model: model.display_name
                )
                if needle in model.display_name.casefold()
                or needle in model.model_id.casefold()
            ][:TARGET_LIMIT]
        elif scope is BudgetScope.vendor:
            vendors: dict[str, str] = {}
            for model in (await _catalog()).values():
                if model.chef_slug:
                    vendors.setdefault(model.chef_slug, model.chef or model.provider)
            options = [
                UsageBudgetTarget(key=slug, label=label, vendor=slug)
                for slug, label in sorted(vendors.items(), key=lambda item: item[1])
                if needle in label.casefold()
            ][:TARGET_LIMIT]
        else:
            rows = await self.repository.targets(
                workspace_id, scope, query=query.strip(), limit=TARGET_LIMIT
            )
            options = [_target_from_row(row) for row in rows]
        return UsageBudgetTargetsResponse(options=options)

    # Writes ---------------------------------------------------------------

    async def create(
        self, workspace_id: UUID, data: UsageBudgetWrite, tz: str
    ) -> UsageBudgetsResponse:
        await self._validate_target(workspace_id, data)
        budget = UsageBudgetDB(
            workspace_id=workspace_id,
            timezone=parse_timezone(tz).key,
            **data.model_dump(),
        )
        self.db.add(budget)
        await self.db.flush()
        return await self.statuses(workspace_id)

    async def update(
        self, workspace_id: UUID, budget_id: UUID, data: UsageBudgetWrite, tz: str
    ) -> UsageBudgetsResponse:
        budget = await self._get_in_workspace(workspace_id, budget_id)
        await self._validate_target(workspace_id, data)
        # A full replacement: an omitted name clears it.
        budget.sqlmodel_update(
            {**data.model_dump(), "timezone": parse_timezone(tz).key}
        )
        self.db.add(budget)
        await self.db.flush()
        return await self.statuses(workspace_id)

    async def delete(self, workspace_id: UUID, budget_id: UUID) -> None:
        budget = await self._get_in_workspace(workspace_id, budget_id)
        await self.repository.delete(budget)

    # Helpers --------------------------------------------------------------

    async def _get_in_workspace(
        self, workspace_id: UUID, budget_id: UUID
    ) -> UsageBudgetDB:
        budget = await self.repository.get_in_workspace(budget_id, workspace_id)
        if budget is None:
            raise NotFoundError(self.not_found_message)
        return budget

    async def _validate_target(
        self, workspace_id: UUID, data: UsageBudgetWrite
    ) -> None:
        if data.scope in UNTARGETED_SCOPES:
            return
        if data.scope is BudgetScope.model:
            if data.target not in await _catalog():
                raise DomainValidationError("Unknown model")
            return
        if data.scope is BudgetScope.vendor:
            slugs = {model.chef_slug for model in (await _catalog()).values()}
            if data.target not in slugs:
                raise DomainValidationError("Unknown vendor")
            return
        target_id = _uuid(data.target)
        found = target_id is not None and await self.repository.targets(
            workspace_id, data.scope, ids=[target_id], limit=1
        )
        if not found:
            raise DomainValidationError(
                f"No {data.scope.value} with this id in the workspace"
            )

    async def _entity_targets(
        self, workspace_id: UUID, budgets: list[UsageBudgetDB]
    ) -> dict[tuple[BudgetScope, str], UsageBudgetTarget]:
        ids: dict[BudgetScope, list[UUID]] = {}
        for budget in budgets:
            scope = BudgetScope(budget.scope)
            target_id = _uuid(budget.target)
            if scope in _ENTITY_SCOPES and target_id is not None:
                ids.setdefault(scope, []).append(target_id)
        targets: dict[tuple[BudgetScope, str], UsageBudgetTarget] = {}
        for scope, scope_ids in ids.items():
            for row in await self.repository.targets(
                workspace_id, scope, ids=scope_ids, limit=len(scope_ids)
            ):
                targets[(scope, str(row.key))] = _target_from_row(row)
        return targets

    async def _filter(
        self, workspace_id: UUID, scope: BudgetScope, target: str | None
    ) -> UsageFilter | None:
        """Ledger rows the budget counts; None when its target is unusable."""
        base = UsageFilter(workspace_id=workspace_id)
        if scope is BudgetScope.workspace:
            return base
        if scope is BudgetScope.model:
            return UsageFilter(workspace_id=workspace_id, model_id=target)
        if scope is BudgetScope.vendor:
            return await self.usage.restrict_to_vendor(base, target)
        target_id = _uuid(target)
        if target_id is None:
            return None
        if scope is BudgetScope.team:
            members = await self.repository.team_member_ids(workspace_id, target_id)
            return UsageFilter(workspace_id=workspace_id, user_ids=tuple(members))
        if scope is BudgetScope.user:
            return UsageFilter(workspace_id=workspace_id, user_id=target_id)
        if scope is BudgetScope.agent:
            return UsageFilter(workspace_id=workspace_id, agent_id=target_id)
        if scope is BudgetScope.project:
            return UsageFilter(workspace_id=workspace_id, project_id=target_id)
        return UsageFilter(workspace_id=workspace_id, trigger_id=target_id)

    async def _spent(
        self,
        budget: UsageBudgetDB,
        workspace_id: UUID,
        start: datetime,
        converter: _Converter,
        user_id: UUID | None = None,
    ) -> float:
        """Spend the budget counts since `start`. For a per-user budget,
        `user_id`'s own spend."""
        scope = BudgetScope(budget.scope)
        if scope is BudgetScope.per_user:
            usage_filter: UsageFilter | None = UsageFilter(
                workspace_id=workspace_id, user_id=user_id
            )
        elif scope in (BudgetScope.mcp, BudgetScope.skill):
            target_id = _uuid(budget.target)
            if target_id is None:
                return 0.0
            return converter.money(
                await self.repository.tool_cost_usd(
                    UsageFilter(workspace_id=workspace_id),
                    start,
                    UsageDimension(scope.value),
                    target_id,
                )
            )
        else:
            usage_filter = await self._filter(workspace_id, scope, budget.target)
        if usage_filter is None:
            return 0.0
        return converter.totals(
            await self.usage.repository.totals(usage_filter, start, None)
        ).cost

    async def _status(
        self,
        budget: UsageBudgetDB,
        workspace_id: UUID,
        converter: _Converter,
        catalog: dict[str, SupportedModel],
        targets: dict[tuple[BudgetScope, str], UsageBudgetTarget],
    ) -> UsageBudgetStatus:
        scope = BudgetScope(budget.scope)
        amount = float(budget.amount)
        window = _window(budget)

        members: list[UsageBudgetMember] = []
        members_over = 0
        if scope is BudgetScope.per_user:
            rows = await self.usage.repository.breakdown(
                UsageFilter(workspace_id=workspace_id),
                window.start,
                None,
                UsageDimension.user,
                PER_USER_LIMIT,
            )
            spends = [
                (row.key, converter.money(row.cost_usd))
                for row in rows
                if row.key is not None
            ]
            spent = max((cost for _, cost in spends), default=0.0)
            members_over = sum(1 for _, cost in spends if cost >= amount)
            shown = spends[:PER_USER_SHOWN]
            names = await self.usage.repository.labels(
                UsageDimension.user, [key for key, _ in shown]
            )
            members = [
                UsageBudgetMember(
                    key=str(key), label=names.get(key, "Deleted user"), spent=cost
                )
                for key, cost in shown
            ]
        else:
            spent = await self._spent(budget, workspace_id, window.start, converter)

        target_label: str | None = None
        vendor: str | None = None
        target_missing = False
        appearance: UsageBudgetTargetAppearance | None = None
        if scope is BudgetScope.model and budget.target:
            model = catalog.get(budget.target)
            target_label = model.display_name if model else budget.target
            vendor = model.chef_slug if model else None
        elif scope is BudgetScope.vendor and budget.target:
            target_label = _vendor_label(budget.target, catalog)
            vendor = budget.target
        elif scope in _ENTITY_SCOPES and budget.target:
            target = targets.get((scope, budget.target))
            target_missing = target is None
            if target is not None:
                target_label = target.label
                appearance = UsageBudgetTargetAppearance.model_validate(
                    target.model_dump(
                        include=set(UsageBudgetTargetAppearance.model_fields)
                    )
                )

        return UsageBudgetStatus(
            id=budget.id,
            name=budget.name,
            scope=scope,
            target=budget.target,
            target_label=target_label,
            target_missing=target_missing,
            vendor=vendor,
            target_appearance=appearance,
            period=window.period,
            timezone=budget.timezone,
            amount=amount,
            blocking=budget.blocking,
            period_start=window.start_day,
            period_end=window.end_day - timedelta(days=1),
            spent=spent,
            projected=spent / window.elapsed,
            members=members,
            members_over=members_over,
        )

    # Run gate -------------------------------------------------------------

    async def ensure_within_blocking_budgets(self, run: RunScope) -> None:
        """Raise BudgetExceededError when a blocking budget covering `run` is
        used up for its current period."""
        budgets = await self.repository.list_blocking(run.workspace_id)
        if not budgets:
            return
        scopes = {BudgetScope(budget.scope) for budget in budgets}
        catalog = await _catalog()
        team_id = (
            await self.repository.team_of(run.workspace_id, run.user_id)
            if BudgetScope.team in scopes
            else None
        )
        servers: set[UUID] = set()
        skills: set[UUID] = set()
        if scopes & {BudgetScope.mcp, BudgetScope.skill}:
            servers, skills = await self.repository.graph_resources(run.agent_ids)
            servers -= run.excluded_mcp_server_ids
            skills -= run.excluded_skill_ids
        model = catalog.get(run.model_id) if run.model_id else None
        covered = {
            BudgetScope.team: str(team_id) if team_id else None,
            BudgetScope.user: str(run.user_id),
            BudgetScope.agent: str(run.agent_ids[0]) if run.agent_ids else None,
            BudgetScope.project: str(run.project_id) if run.project_id else None,
            BudgetScope.trigger: str(run.trigger_id) if run.trigger_id else None,
            BudgetScope.model: run.model_id,
            BudgetScope.vendor: model.chef_slug if model else None,
        }
        converter: _Converter | None = None
        for budget in budgets:
            scope = BudgetScope(budget.scope)
            if scope in (BudgetScope.mcp, BudgetScope.skill):
                target_id = _uuid(budget.target)
                pool = servers if scope is BudgetScope.mcp else skills
                if target_id is None or target_id not in pool:
                    continue
            elif scope not in UNTARGETED_SCOPES and covered[scope] != budget.target:
                continue
            if converter is None:
                currency, converter = await self.usage.currency(run.workspace_id)
            window = _window(budget)
            spent = await self._spent(
                budget, run.workspace_id, window.start, converter, run.user_id
            )
            if spent < float(budget.amount):
                continue
            raise BudgetExceededError(
                str(budget.id),
                "The {period} budget \u201c{label}\u201d is used up ({spent} of "
                "{amount}). New runs it covers are blocked until {resets_on}.".format(
                    period=_PERIOD_ADJECTIVES[window.period],
                    label=await self._label(budget, catalog),
                    spent=f"{spent:.2f} {currency.code}",
                    amount=f"{float(budget.amount):.2f} {currency.code}",
                    resets_on=window.end_day.isoformat(),
                ),
            )

    async def _label(
        self, budget: UsageBudgetDB, catalog: dict[str, SupportedModel]
    ) -> str:
        """The budget's name, else what it covers."""
        if budget.name:
            return budget.name
        scope = BudgetScope(budget.scope)
        if scope in _UNTARGETED_LABELS:
            return _UNTARGETED_LABELS[scope]
        if scope is BudgetScope.model and budget.target in catalog:
            return catalog[budget.target].display_name
        if scope is BudgetScope.vendor and budget.target:
            return _vendor_label(budget.target, catalog)
        targets = await self._entity_targets(budget.workspace_id, [budget])
        target = targets.get((scope, budget.target or ""))
        return target.label if target else budget.target or ""


def get_usage_budget_service(
    db: AsyncSession = Depends(get_db),
) -> UsageBudgetService:
    return UsageBudgetService(db)
