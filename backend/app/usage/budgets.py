"""Spending budgets: how much of each cap the current period has used.

Budgets inform; nothing reads them on the run path.
"""

from datetime import date, datetime, timedelta
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import DomainValidationError, NotFoundError
from app.model_providers.whitelist import SupportedModel
from app.service import BaseService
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

    async def statuses(self, workspace_id: UUID, tz: str) -> UsageBudgetsResponse:
        zone = parse_timezone(tz)
        currency, converter = await self.usage.currency(workspace_id)
        catalog = await _catalog()
        budgets = await self.repository.list_for_workspace(workspace_id)
        labels = await self._entity_labels(workspace_id, budgets)
        now = datetime.now(zone)
        return UsageBudgetsResponse(
            currency=currency,
            budgets=[
                await self._status(
                    budget, workspace_id, now, converter, catalog, labels
                )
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
            options = [
                UsageBudgetTarget(key=str(row.key), label=row.label) for row in rows
            ]
        return UsageBudgetTargetsResponse(options=options)

    # Writes ---------------------------------------------------------------

    async def create(
        self, workspace_id: UUID, data: UsageBudgetWrite, tz: str
    ) -> UsageBudgetsResponse:
        await self._validate_target(workspace_id, data)
        budget = UsageBudgetDB(workspace_id=workspace_id, **data.model_dump())
        self.db.add(budget)
        await self.db.flush()
        return await self.statuses(workspace_id, tz)

    async def update(
        self, workspace_id: UUID, budget_id: UUID, data: UsageBudgetWrite, tz: str
    ) -> UsageBudgetsResponse:
        budget = await self._get_in_workspace(workspace_id, budget_id)
        await self._validate_target(workspace_id, data)
        # A full replacement: an omitted name clears it.
        budget.sqlmodel_update(data.model_dump())
        self.db.add(budget)
        await self.db.flush()
        return await self.statuses(workspace_id, tz)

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

    async def _entity_labels(
        self, workspace_id: UUID, budgets: list[UsageBudgetDB]
    ) -> dict[tuple[BudgetScope, str], str]:
        ids: dict[BudgetScope, list[UUID]] = {}
        for budget in budgets:
            scope = BudgetScope(budget.scope)
            target_id = _uuid(budget.target)
            if scope in _ENTITY_SCOPES and target_id is not None:
                ids.setdefault(scope, []).append(target_id)
        labels: dict[tuple[BudgetScope, str], str] = {}
        for scope, scope_ids in ids.items():
            for row in await self.repository.targets(
                workspace_id, scope, ids=scope_ids, limit=len(scope_ids)
            ):
                labels[(scope, str(row.key))] = row.label
        return labels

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

    async def _status(
        self,
        budget: UsageBudgetDB,
        workspace_id: UUID,
        now: datetime,
        converter: _Converter,
        catalog: dict[str, SupportedModel],
        labels: dict[tuple[BudgetScope, str], str],
    ) -> UsageBudgetStatus:
        scope = BudgetScope(budget.scope)
        period = BudgetPeriod(budget.period)
        amount = float(budget.amount)
        start_day, end_day = period_bounds(period, now.date())
        start = _midnight(start_day, now.tzinfo)  # type: ignore[arg-type]
        end = _midnight(end_day, now.tzinfo)  # type: ignore[arg-type]
        fraction = _elapsed_fraction(period, start, end, now)

        members: list[UsageBudgetMember] = []
        members_over = 0
        if scope is BudgetScope.per_user:
            rows = await self.usage.repository.breakdown(
                UsageFilter(workspace_id=workspace_id),
                start,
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
        elif scope in (BudgetScope.mcp, BudgetScope.skill):
            target_id = _uuid(budget.target)
            spent = (
                converter.money(
                    await self.repository.tool_cost_usd(
                        UsageFilter(workspace_id=workspace_id),
                        start,
                        UsageDimension(scope.value),
                        target_id,
                    )
                )
                if target_id is not None
                else 0.0
            )
        else:
            usage_filter = await self._filter(workspace_id, scope, budget.target)
            spent = (
                converter.totals(
                    await self.usage.repository.totals(usage_filter, start, None)
                ).cost
                if usage_filter is not None
                else 0.0
            )

        target_label: str | None = None
        vendor: str | None = None
        target_missing = False
        if scope is BudgetScope.model and budget.target:
            model = catalog.get(budget.target)
            target_label = model.display_name if model else budget.target
            vendor = model.chef_slug if model else None
        elif scope is BudgetScope.vendor and budget.target:
            target_label = _vendor_label(budget.target, catalog)
            vendor = budget.target
        elif scope in _ENTITY_SCOPES and budget.target:
            target_label = labels.get((scope, budget.target))
            target_missing = target_label is None

        return UsageBudgetStatus(
            id=budget.id,
            name=budget.name,
            scope=scope,
            target=budget.target,
            target_label=target_label,
            target_missing=target_missing,
            vendor=vendor,
            period=period,
            amount=amount,
            period_start=start_day,
            period_end=end_day - timedelta(days=1),
            spent=spent,
            projected=spent / fraction,
            members=members,
            members_over=members_over,
        )


def get_usage_budget_service(
    db: AsyncSession = Depends(get_db),
) -> UsageBudgetService:
    return UsageBudgetService(db)
