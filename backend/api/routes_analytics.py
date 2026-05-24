"""Read-only analytics endpoints powering the dashboard."""

from __future__ import annotations

from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.schemas import (
    AccountOut, BalancePoint, CCReconciliationRow, CategorizationProgress,
    CategoryOut, CounterpartyOut, HeadlineMetrics, IncomeBreakdownRow,
    IncomeDetailOut, MonthlyCategoryCell, MonthlyOut, NetWorthPoint,
)
from db.database import fastapi_session
from db.models import Account
from services import AnalyticsService


router = APIRouter(prefix="/api/analytics", tags=["analytics"])

# All date-filtered endpoints accept optional ``date_from`` / ``date_to``
# query parameters in ISO-8601 format (YYYY-MM-DD). When omitted the
# endpoint returns data for the entire history (unchanged behaviour).
_DATE_PARAMS = dict(
    date_from=Query(None, description="ISO date — include transactions on/after this date"),
    date_to=Query(None,   description="ISO date — include transactions on/before this date"),
)


def _svc(db: Session, date_from: Optional[date], date_to: Optional[date]) -> AnalyticsService:
    """Build an AnalyticsService with the given date window."""
    return AnalyticsService(db, date_from=date_from, date_to=date_to)


# ---------------------------------------------------------------------------
# Accounts (so the UI can populate filters / dashboard tiles)
# ---------------------------------------------------------------------------


@router.get("/accounts", response_model=List[AccountOut])
def accounts(db: Session = Depends(fastapi_session)) -> List[AccountOut]:
    return [AccountOut.model_validate(a) for a in db.scalars(select(Account).order_by(Account.name))]


# ---------------------------------------------------------------------------
# Headline + breakdowns
# ---------------------------------------------------------------------------


@router.get("/headline", response_model=HeadlineMetrics)
def headline(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> HeadlineMetrics:
    return HeadlineMetrics(**_svc(db, date_from, date_to).headline())


@router.get("/monthly", response_model=List[MonthlyOut])
def monthly(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[MonthlyOut]:
    rows = _svc(db, date_from, date_to).monthly_series()
    return [MonthlyOut(**r.__dict__) for r in rows]


@router.get("/categories", response_model=List[CategoryOut])
def categories(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[CategoryOut]:
    rows = _svc(db, date_from, date_to).category_breakdown()
    return [CategoryOut(**r.__dict__) for r in rows]


@router.get("/balance-trend", response_model=List[BalancePoint])
def balance_trend(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[BalancePoint]:
    """End-of-day balance per savings account.

    The balance history is computed from the *full* dataset — the date
    range only clips the visible window. So when zoomed to "Last 1
    month", the first point already shows the carry-forward balance
    rather than zero.
    """
    rows = _svc(db, date_from, date_to).balance_trend()
    return [BalancePoint(**r) for r in rows]


@router.get("/net-worth", response_model=List[NetWorthPoint])
def net_worth(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[NetWorthPoint]:
    rows = _svc(db, date_from, date_to).net_worth_series()
    return [NetWorthPoint(**r) for r in rows]


@router.get("/counterparties", response_model=List[CounterpartyOut])
def counterparties(
    limit: int = Query(20, ge=1, le=200),
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[CounterpartyOut]:
    rows = _svc(db, date_from, date_to).top_counterparties(limit=limit)
    return [CounterpartyOut(**r) for r in rows]


@router.get("/categorization-progress", response_model=CategorizationProgress)
def progress(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> CategorizationProgress:
    return CategorizationProgress(**_svc(db, date_from, date_to).categorization_progress())


@router.get("/income-breakdown", response_model=List[IncomeBreakdownRow])
def income_breakdown(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[IncomeBreakdownRow]:
    """Splits income credits by (category, subcategory). Refunds excluded."""
    return [
        IncomeBreakdownRow(**r)
        for r in _svc(db, date_from, date_to).income_breakdown()
    ]


@router.get("/income-detail", response_model=IncomeDetailOut)
def income_detail(
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> IncomeDetailOut:
    """Rich payload for the income dashboard.

    * ``total_income``       — Σ income credits (refunds excluded).
    * ``total_refunds``      — Σ refund credits, surfaced separately.
    * ``by_subcategory``     — Salary / Interest / Dividends / Pocket Money
                               / Scholarship / Other Income / Uncategorized.
    * ``refunds_by_category`` — refund credits keyed by the spend bucket
                               they offset (Food / Shopping / Travel / …).
    * ``monthly_trend``       — one point per (period, subcategory) for
                                stacked-bar / multi-line plotting.
    """
    return IncomeDetailOut(**_svc(db, date_from, date_to).income_detail())


@router.get("/monthly-by-category", response_model=List[MonthlyCategoryCell])
def monthly_by_category(
    top_n: int = Query(5, ge=1, le=20),
    date_from: Optional[date] = Query(None),
    date_to:   Optional[date] = Query(None),
    db: Session = Depends(fastapi_session),
) -> List[MonthlyCategoryCell]:
    """Long-format ``(period, category, amount)`` cells — refund-aware."""
    return [
        MonthlyCategoryCell(**r)
        for r in _svc(db, date_from, date_to).monthly_by_category(top_n=top_n)
    ]


@router.get("/cc-reconciliation", response_model=List[CCReconciliationRow])
def cc_reconciliation(db: Session = Depends(fastapi_session)) -> List[CCReconciliationRow]:
    """Month-by-month CC spend vs amount paid, per CC account."""
    return [
        CCReconciliationRow(**r)
        for r in AnalyticsService(db).cc_reconciliation()
    ]
