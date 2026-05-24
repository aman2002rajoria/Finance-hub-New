"""Analytics — spend, income, balances, net worth, EMI-aware.

Critical rules (mirror the spec)
--------------------------------
**Spend**:
  * include CC debits (actual purchases on the card)
  * include savings debits that are not internal transfers and not
    credit-card payments and not EMI lump-sums
  * include synthetic EMI instalments (one per month, projected from
    ``emi_records``)

**Income**:
  * include savings credits that are not internal transfers
  * exclude CC-side credits (which are payments landing on the card)

**Balance trend**:
  * end-of-day per savings account, forward-filled
  * net worth = sum across all savings accounts
"""

from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Dict, List, Optional

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from db.models import (
    ACCOUNT_TYPE_CREDIT_CARD, ACCOUNT_TYPE_SAVINGS,
    TXN_TYPE_CREDIT, TXN_TYPE_DEBIT, CCBillLink, EMIRecord, Transaction,
)
from services.emi_service import EMIInstalment, EMIService


logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# DTOs (pure dicts — easy to JSON-serialise without Pydantic gymnastics)
# ---------------------------------------------------------------------------


@dataclass
class MonthlyRow:
    period: str   # 'YYYY-MM'
    spend: float
    income: float
    net: float


@dataclass
class CategoryRow:
    category: str
    amount: float
    txn_count: int


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


class AnalyticsService:
    def __init__(
        self,
        session: Session,
        date_from: Optional[date] = None,
        date_to:   Optional[date] = None,
    ) -> None:
        self.s = session
        self._date_from = date_from
        self._date_to   = date_to

    # ------------------------------------------------------------------
    # Date range helper — applied to EVERY query that reads transactions.
    # ------------------------------------------------------------------

    def _date_filter(self):
        """Conjunction of date-range predicates (empty if no range set)."""
        clauses = []
        if self._date_from:
            clauses.append(Transaction.date >= self._date_from)
        if self._date_to:
            clauses.append(Transaction.date <= self._date_to)
        return and_(*clauses) if clauses else and_(True)   # no-op when empty

    # ------------------------------------------------------------------
    # Shared "real expense" predicate
    # ------------------------------------------------------------------

    def _real_expense_where(self):
        """SQL clause: a debit that contributes to "what I actually spent".

        Excludes:
        * internal transfers
        * credit card payments (the savings-side leg)
        * EMI lump-sums (replaced by projected instalments)
        * rows outside the date range (when a range is active)
        """
        return and_(
            Transaction.type == TXN_TYPE_DEBIT,
            Transaction.is_internal_transfer.is_(False),
            Transaction.is_credit_card_payment.is_(False),
            Transaction.is_emi.is_(False),
            self._date_filter(),
        )

    def _refund_where(self):
        """SQL clause: a credit that should *subtract* from a spend bucket."""
        return and_(
            Transaction.type == TXN_TYPE_CREDIT,
            Transaction.is_refund.is_(True),
            Transaction.is_internal_transfer.is_(False),
            self._date_filter(),
        )

    def _real_income_where(self):
        """SQL clause: real income — explicitly excludes refunds."""
        return and_(
            Transaction.type == TXN_TYPE_CREDIT,
            Transaction.account_type == ACCOUNT_TYPE_SAVINGS,
            Transaction.is_internal_transfer.is_(False),
            Transaction.is_refund.is_(False),
            self._date_filter(),
        )

    # ------------------------------------------------------------------
    # Headline metrics
    # ------------------------------------------------------------------

    def headline(self) -> dict:
        # When a date range is active, count only in-range transactions.
        total_txns = self.s.scalar(
            select(func.count(Transaction.id)).where(self._date_filter())
        ) or 0
        spend_real = (
            self.s.scalar(select(func.coalesce(func.sum(Transaction.amount), 0.0))
                          .where(self._real_expense_where()))
            or 0.0
        )
        # Refunds reduce gross spend.
        refunds_total = (
            self.s.scalar(select(func.coalesce(func.sum(Transaction.amount), 0.0))
                          .where(self._refund_where()))
            or 0.0
        )
        income = (
            self.s.scalar(select(func.coalesce(func.sum(Transaction.amount), 0.0))
                          .where(self._real_income_where()))
            or 0.0
        )
        # EMI: when date range is active, only count instalments whose
        # period falls within the range; otherwise include all past ones.
        today       = date.today()
        date_to_cap = self._date_to or today
        emi_spend   = sum(
            ins.amount
            for emi in self.s.scalars(select(EMIRecord))
            for ins in EMIService.project_instalments(emi)
            if (self._date_from is None or _period_to_date(ins.period) >= self._date_from)
            and _period_to_date(ins.period) <= date_to_cap
        )
        total_spend = float(spend_real) + float(emi_spend) - float(refunds_total)
        net = float(income) - total_spend
        savings_rate = (net / float(income) * 100.0) if income else 0.0

        date_f = self._date_filter()
        internal_count = self.s.scalar(
            select(func.count(Transaction.id))
            .where(Transaction.is_internal_transfer.is_(True), date_f)
        ) or 0
        cc_pay_count = self.s.scalar(
            select(func.count(Transaction.id))
            .where(Transaction.is_credit_card_payment.is_(True), date_f)
        ) or 0
        emi_count = self.s.scalar(
            select(func.count(Transaction.id))
            .where(Transaction.is_emi.is_(True), date_f)
        ) or 0

        return {
            "total_txns":           int(total_txns),
            "total_spend":          round(total_spend, 2),
            "total_income":         round(float(income), 2),
            "net":                  round(net, 2),
            "savings_rate_pct":     round(savings_rate, 2),
            "spend_excluding_emi":  round(float(spend_real), 2),
            "spend_from_emi":       round(float(emi_spend), 2),
            "internal_transfers":   int(internal_count),
            "credit_card_payments": int(cc_pay_count),
            "emi_transactions":     int(emi_count),
        }

    # ------------------------------------------------------------------
    # Monthly spend & income
    # ------------------------------------------------------------------

    def monthly_series(self) -> List[MonthlyRow]:
        # 1. Real (non-EMI) spend
        spend_rows = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.coalesce(func.sum(Transaction.amount), 0.0),
            )
            .where(self._real_expense_where())
            .group_by("period")
        ).all()
        spend_map: Dict[str, float] = {p: float(v) for p, v in spend_rows}

        # 2. Income
        income_rows = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.coalesce(func.sum(Transaction.amount), 0.0),
            )
            .where(self._real_income_where())
            .group_by("period")
        ).all()
        income_map: Dict[str, float] = {p: float(v) for p, v in income_rows}

        # 3. Refunds — subtract from the month they landed in.
        refund_rows = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.coalesce(func.sum(Transaction.amount), 0.0),
            )
            .where(self._refund_where())
            .group_by("period")
        ).all()
        for p, v in refund_rows:
            spend_map[p] = spend_map.get(p, 0.0) - float(v)

        # 4. EMI instalments — fold into spend.
        for emi in self.s.scalars(select(EMIRecord)):
            for ins in EMIService.project_instalments(emi):
                spend_map[ins.period] = spend_map.get(ins.period, 0.0) + ins.amount

        periods = sorted(set(spend_map) | set(income_map))
        return [
            MonthlyRow(
                period=p,
                spend=round(spend_map.get(p, 0.0), 2),
                income=round(income_map.get(p, 0.0), 2),
                net=round(income_map.get(p, 0.0) - spend_map.get(p, 0.0), 2),
            )
            for p in periods
        ]

    # ------------------------------------------------------------------
    # Category breakdown
    # ------------------------------------------------------------------

    def category_breakdown(self) -> List[CategoryRow]:
        rows = self.s.execute(
            select(
                func.coalesce(Transaction.category, "Uncategorized"),
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(self._real_expense_where())
            .group_by(func.coalesce(Transaction.category, "Uncategorized"))
        ).all()

        # Fold EMI projections by the *original transaction's* category
        # so an EMI'd flight ride still counts as "Travel" in monthly
        # buckets even though the lump-sum row is excluded.
        emi_by_cat: Dict[str, float] = defaultdict(float)
        emi_cnt: Dict[str, int] = defaultdict(int)
        for emi in self.s.scalars(select(EMIRecord)):
            t = self.s.get(Transaction, emi.original_transaction_id)
            cat = (t.category if t and t.category else "Uncategorized")
            for ins in EMIService.project_instalments(emi):
                emi_by_cat[cat] += ins.amount
                emi_cnt[cat] += 1

        agg: Dict[str, list] = {}
        for cat, amt, n in rows:
            agg[cat] = [float(amt or 0.0), int(n or 0)]
        for cat, amt in emi_by_cat.items():
            cur = agg.get(cat, [0.0, 0])
            cur[0] += amt
            cur[1] += emi_cnt[cat]
            agg[cat] = cur

        # Refund-aware subtraction. Use ``refund_category`` if set,
        # fall back to ``category`` otherwise. Don't touch txn_count —
        # the user still made one transaction whose net effect is zero.
        refund_rows = self.s.execute(
            select(
                func.coalesce(Transaction.refund_category, Transaction.category, "Uncategorized"),
                func.sum(Transaction.amount),
            )
            .where(self._refund_where())
            .group_by(func.coalesce(Transaction.refund_category, Transaction.category, "Uncategorized"))
        ).all()
        for cat, amt in refund_rows:
            cur = agg.get(cat, [0.0, 0])
            cur[0] -= float(amt or 0.0)
            agg[cat] = cur

        out = [
            CategoryRow(category=cat, amount=round(v[0], 2), txn_count=int(v[1]))
            for cat, v in agg.items()
        ]
        out.sort(key=lambda r: r.amount, reverse=True)
        return out

    # ------------------------------------------------------------------
    # Income breakdown (Salary vs Interest vs Dividends vs Pocket Money…)
    # ------------------------------------------------------------------

    def income_breakdown(self) -> List[dict]:
        """Real income grouped by (category, subcategory).

        Refund credits are explicitly excluded (see ``_real_income_where``)
        so a personal payback never appears as a salary-line.

        We group by *both* category and subcategory so the UI can render
        rows like "Income / Salary" — and users who introduce a custom
        income root (e.g. "Side Hustle") see it broken out too.
        """
        rows = self.s.execute(
            select(
                func.coalesce(Transaction.category, "Uncategorized"),
                Transaction.subcategory,
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(self._real_income_where())
            .group_by(
                func.coalesce(Transaction.category, "Uncategorized"),
                Transaction.subcategory,
            )
            .order_by(func.sum(Transaction.amount).desc())
        ).all()
        return [
            {
                "category":    cat,
                "subcategory": sub,
                "amount":      round(float(amt or 0.0), 2),
                "txn_count":   int(n),
            }
            for cat, sub, amt, n in rows
        ]

    # ------------------------------------------------------------------
    # Rich income dashboard — totals + subcategory breakdown +
    # separate-refunds card + monthly trend.
    # ------------------------------------------------------------------

    def income_detail(self) -> dict:
        """Full payload for the rebuilt income dashboard.

        Refunds are intentionally NOT folded into income — they're
        returned in their own bucket so the UI can render them as a
        distinct card ("Refunds: ₹X by category"). Credits whose
        subcategory is null collapse into "Uncategorized Income" so the
        sum is honest.
        """
        # 1. Subcategory totals — drop the redundant top-level category
        # because everything in `_real_income_where` already lives under
        # an "Income" root in practice.
        sub_rows = self.s.execute(
            select(
                Transaction.subcategory,
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(self._real_income_where())
            .group_by(Transaction.subcategory)
            .order_by(func.sum(Transaction.amount).desc())
        ).all()
        by_sub: List[dict] = []
        total_income = 0.0
        for sub, amt, n in sub_rows:
            label = sub or "Uncategorized Income"
            v = float(amt or 0.0)
            total_income += v
            by_sub.append({
                "subcategory": label,
                "amount":      round(v, 2),
                "txn_count":   int(n),
            })

        # 2. Refunds — keyed by the spend bucket they offset, not by
        # income subcategory. Credits with refund_category IS NULL fall
        # into "Uncategorized" (and the user can fix them from the UI).
        refund_rows = self.s.execute(
            select(
                func.coalesce(Transaction.refund_category, "Uncategorized"),
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(self._refund_where())
            .group_by(func.coalesce(Transaction.refund_category, "Uncategorized"))
            .order_by(func.sum(Transaction.amount).desc())
        ).all()
        refunds_total = 0.0
        refunds_by_cat: List[dict] = []
        for cat, amt, n in refund_rows:
            v = float(amt or 0.0)
            refunds_total += v
            refunds_by_cat.append({
                "category":  cat,
                "amount":    round(v, 2),
                "txn_count": int(n),
            })

        # 3. Monthly trend — one point per (period, subcategory) so the
        # frontend can plot stacked bars without re-aggregating.
        monthly_rows = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                Transaction.subcategory,
                func.sum(Transaction.amount),
            )
            .where(self._real_income_where())
            .group_by("period", Transaction.subcategory)
            .order_by("period")
        ).all()
        monthly: List[dict] = [
            {
                "period":      p,
                "subcategory": sub or "Uncategorized Income",
                "amount":      round(float(amt or 0.0), 2),
            }
            for p, sub, amt in monthly_rows
        ]

        return {
            "total_income":         round(total_income, 2),
            "total_refunds":        round(refunds_total, 2),
            "by_subcategory":       by_sub,
            "refunds_by_category":  refunds_by_cat,
            "monthly_trend":        monthly,
        }

    # ------------------------------------------------------------------
    # Monthly category cells — powers the stacked-bar "top-5 over time".
    # ------------------------------------------------------------------

    def monthly_by_category(self, top_n: int = 5) -> List[dict]:
        """Return ``[{period, category, amount}, …]`` covering only the
        top-N categories by total spend, plus a synthetic "Other" bucket.

        Refund-aware. Used for the "Monthly category spend" stacked chart.
        """
        # 1. Pick top-N categories by total spend.
        cat_rows = self.s.execute(
            select(
                func.coalesce(Transaction.category, "Uncategorized"),
                func.sum(Transaction.amount),
            )
            .where(self._real_expense_where())
            .group_by(func.coalesce(Transaction.category, "Uncategorized"))
            .order_by(func.sum(Transaction.amount).desc())
            .limit(top_n)
        ).all()
        top_cats = {c for c, _ in cat_rows}

        # 2. Monthly breakdown for ALL categories.
        per_month = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.coalesce(Transaction.category, "Uncategorized"),
                func.sum(Transaction.amount),
            )
            .where(self._real_expense_where())
            .group_by("period", func.coalesce(Transaction.category, "Uncategorized"))
        ).all()

        # 3. Subtract refunds per (period, refund_category).
        refunds = self.s.execute(
            select(
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.coalesce(Transaction.refund_category, Transaction.category, "Uncategorized"),
                func.sum(Transaction.amount),
            )
            .where(self._refund_where())
            .group_by("period",
                      func.coalesce(Transaction.refund_category, Transaction.category, "Uncategorized"))
        ).all()

        agg: Dict[tuple, float] = defaultdict(float)
        for period, cat, amt in per_month:
            agg[(period, cat)] += float(amt or 0.0)
        for period, cat, amt in refunds:
            agg[(period, cat)] -= float(amt or 0.0)

        out: List[dict] = []
        other_per_period: Dict[str, float] = defaultdict(float)
        for (period, cat), amt in agg.items():
            if cat in top_cats:
                out.append({"period": period, "category": cat, "amount": round(amt, 2)})
            else:
                other_per_period[period] += amt
        for period, amt in other_per_period.items():
            if abs(amt) > 0.005:
                out.append({"period": period, "category": "Other", "amount": round(amt, 2)})

        out.sort(key=lambda r: (r["period"], r["category"]))
        return out

    # ------------------------------------------------------------------
    # Balance trend
    # ------------------------------------------------------------------

    def balance_trend(self) -> List[dict]:
        """End-of-day balance per savings account.

        Returns a list of ``{date, account_name, balance}`` rows the
        frontend can pivot into a line chart.

        The active date range (when set) clips the output but the
        balance values are computed from the *full* history — so the
        first point inside the window carries the real running balance
        rather than restarting from zero.
        """
        rows = self.s.execute(
            select(
                Transaction.date,
                Transaction.account_name,
                Transaction.balance,
                Transaction.created_at,
            )
            .where(
                Transaction.account_type == ACCOUNT_TYPE_SAVINGS,
                Transaction.balance.is_not(None),
            )
            .order_by(Transaction.account_name, Transaction.date, Transaction.created_at)
        ).all()
        if not rows:
            return []

        # Keep last balance per (account, date).
        last_per_day: Dict[tuple, float] = {}
        for d, an, bal, _ in rows:
            last_per_day[(an, d)] = float(bal)

        out: List[dict] = []
        for (an, d), bal in sorted(last_per_day.items(), key=lambda x: (x[0][0], x[0][1])):
            if self._date_from and d < self._date_from:
                continue
            if self._date_to and d > self._date_to:
                continue
            out.append({"date": d.isoformat(), "account_name": an, "balance": bal})
        return out

    def net_worth_series(self) -> List[dict]:
        """Daily sum of latest-known balance across savings accounts.

        We always forward-fill from the *full* history so the first point
        inside the active window already reflects every prior transaction.
        Then we clip to the window for display.
        """
        # Compute on the full history first so forward-fill is correct.
        full = AnalyticsService(self.s).balance_trend()  # no date range
        if not full:
            return []
        accounts: List[str] = sorted({row["account_name"] for row in full})
        by_date: Dict[str, Dict[str, float]] = defaultdict(dict)
        for row in full:
            by_date[row["date"]][row["account_name"]] = row["balance"]

        all_dates = sorted(by_date.keys())
        running: Dict[str, float] = {a: 0.0 for a in accounts}
        seen: Dict[str, bool] = {a: False for a in accounts}
        out: List[dict] = []
        for d in all_dates:
            for a in accounts:
                if a in by_date[d]:
                    running[a] = by_date[d][a]
                    seen[a] = True
            if self._date_from and d < self._date_from.isoformat():
                continue
            if self._date_to and d > self._date_to.isoformat():
                continue
            nw = sum(running[a] for a in accounts if seen[a])
            out.append({"date": d, "net_worth": round(nw, 2)})
        return out

    # ------------------------------------------------------------------
    # Top counterparties
    # ------------------------------------------------------------------

    def top_counterparties(self, limit: int = 20) -> List[dict]:
        rows = self.s.execute(
            select(
                func.coalesce(Transaction.merchant_name, Transaction.vpa, "(unknown)").label("cp"),
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(self._real_expense_where())
            .group_by("cp")
            .order_by(func.sum(Transaction.amount).desc())
            .limit(limit)
        ).all()
        return [
            {"counterparty": cp, "amount": round(float(amt or 0), 2), "txn_count": int(n)}
            for cp, amt, n in rows
        ]

    # ------------------------------------------------------------------
    # VPA / merchant summary — used by the Categorize page top-panel.
    # ------------------------------------------------------------------

    def counterparty_summary(
        self,
        vpa: Optional[str] = None,
        merchant_name: Optional[str] = None,
    ) -> dict:
        """Headline credit / debit / net for a single VPA or merchant.

        Excludes internal transfers + CC bill payments + EMI lump-sums
        so the user sees the *real* economic flow with this counterparty
        (which is what they care about when deciding what to categorise).
        """
        if not vpa and not merchant_name:
            return {
                "label": "", "kind": "", "total_credit": 0.0, "total_debit": 0.0,
                "net": 0.0, "transaction_count": 0,
                "first_date": None, "last_date": None,
            }

        if vpa:
            label, kind = vpa, "vpa"
            where_clause = func.lower(Transaction.vpa) == vpa.lower()
        else:
            label, kind = merchant_name or "", "merchant"
            where_clause = func.lower(Transaction.merchant_name) == (merchant_name or "").lower()

        # Same exclusions as the analytics views so the panel and the
        # dashboard agree.
        clean = and_(
            where_clause,
            Transaction.is_internal_transfer.is_(False),
            Transaction.is_credit_card_payment.is_(False),
            Transaction.is_emi.is_(False),
        )

        credit = self.s.scalar(
            select(func.coalesce(func.sum(Transaction.amount), 0.0))
            .where(clean, Transaction.type == TXN_TYPE_CREDIT)
        ) or 0.0
        debit = self.s.scalar(
            select(func.coalesce(func.sum(Transaction.amount), 0.0))
            .where(clean, Transaction.type == TXN_TYPE_DEBIT)
        ) or 0.0
        count = self.s.scalar(
            select(func.count(Transaction.id)).where(clean)
        ) or 0
        first_d = self.s.scalar(select(func.min(Transaction.date)).where(clean))
        last_d  = self.s.scalar(select(func.max(Transaction.date)).where(clean))

        credit = float(credit)
        debit  = float(debit)
        return {
            "label":             label,
            "kind":              kind,
            "total_credit":      round(credit, 2),
            "total_debit":       round(debit, 2),
            "net":               round(credit - debit, 2),
            "transaction_count": int(count),
            "first_date":        first_d.isoformat() if first_d else None,
            "last_date":         last_d.isoformat() if last_d else None,
        }

    # ------------------------------------------------------------------
    # CC bill reconciliation — month-by-month spend on a CC vs payment
    # ------------------------------------------------------------------

    def cc_reconciliation(self) -> List[dict]:
        """Monthly CC-spend / amount-paid / difference for every CC account.

        Spend = sum of CC-side debits per (account, month).
        Paid  = sum of cc_bill_links.total_amount per (account, billing_month).
        """
        # Spend per (cc_account, month)
        spend_rows = self.s.execute(
            select(
                Transaction.account_name,
                func.strftime("%Y-%m", Transaction.date).label("period"),
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(
                Transaction.account_type == ACCOUNT_TYPE_CREDIT_CARD,
                Transaction.type == TXN_TYPE_DEBIT,
            )
            .group_by(Transaction.account_name, "period")
        ).all()

        # Paid per (cc_account, month) — from explicit user mappings.
        paid_rows = self.s.execute(
            select(
                CCBillLink.cc_account_name,
                CCBillLink.billing_month,
                func.sum(CCBillLink.total_amount),
            ).group_by(CCBillLink.cc_account_name, CCBillLink.billing_month)
        ).all()
        paid_map: Dict[tuple, float] = {
            (an, period): float(amt or 0.0)
            for an, period, amt in paid_rows
        }

        out: List[dict] = []
        for an, period, amt, n in spend_rows:
            spend = float(amt or 0.0)
            paid  = paid_map.pop((an, period), 0.0)
            out.append({
                "cc_account_name": an,
                "billing_month":   period,
                "spend":           round(spend, 2),
                "paid":            round(paid, 2),
                "difference":      round(spend - paid, 2),
                "txn_count":       int(n or 0),
                "paid_known":      paid > 0,
            })
        # Capture months where the user mapped a payment but we have no
        # CC-side rows (e.g. they uploaded the savings statement but
        # not the matching CC statement yet).
        for (an, period), paid in paid_map.items():
            out.append({
                "cc_account_name": an,
                "billing_month":   period,
                "spend":           0.0,
                "paid":            round(paid, 2),
                "difference":      round(-paid, 2),
                "txn_count":       0,
                "paid_known":      True,
            })
        out.sort(key=lambda r: (r["billing_month"], r["cc_account_name"]), reverse=True)
        return out

    # ------------------------------------------------------------------
    # Categorization-progress meters (for the Categorize page header)
    # ------------------------------------------------------------------

    def categorization_progress(self) -> dict:
        date_f = self._date_filter()
        total = self.s.scalar(
            select(func.count(Transaction.id)).where(date_f)
        ) or 0
        uncat = self.s.scalar(
            select(func.count(Transaction.id))
            .where(
                Transaction.category.is_(None),
                self._real_expense_where(),
            )
        ) or 0
        uncat_vpas = self.s.scalar(
            select(func.count(func.distinct(Transaction.vpa)))
            .where(
                Transaction.vpa.is_not(None),
                Transaction.category.is_(None),
                date_f,
            )
        ) or 0
        no_vpa = self.s.scalar(
            select(func.count(Transaction.id))
            .where(Transaction.vpa.is_(None), date_f)
        ) or 0
        return {
            "total_transactions":   int(total),
            "uncategorized_txns":   int(uncat),
            "uncategorized_vpas":   int(uncat_vpas),
            "transactions_no_vpa":  int(no_vpa),
        }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _period_to_date(period: str) -> date:
    """``'YYYY-MM'`` → first-of-month ``date``. Used to compare with today()."""
    y, m = period.split("-")
    return date(int(y), int(m), 1)
