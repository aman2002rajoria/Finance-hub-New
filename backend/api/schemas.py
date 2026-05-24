"""Pydantic v2 request / response schemas shared across the API."""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# Generic
# ---------------------------------------------------------------------------


class ErrorOut(BaseModel):
    detail: str


# ---------------------------------------------------------------------------
# Accounts
# ---------------------------------------------------------------------------


class AccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    type: str
    display_name: str


# ---------------------------------------------------------------------------
# Transactions
# ---------------------------------------------------------------------------


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    date: date
    description: str
    amount: float
    type: str
    balance: Optional[float] = None
    account_type: str
    account_name: str
    reference_id: Optional[str] = None
    raw_text: Optional[str] = None
    vpa: Optional[str] = None
    merchant_name: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None
    is_refund: bool = False
    refund_category: Optional[str] = None
    is_internal_transfer: bool
    is_credit_card_payment: bool
    is_emi: bool
    linked_transaction_id: Optional[str] = None
    emi_id: Optional[int] = None
    txn_mode: Optional[str] = None
    txn_time: Optional[time] = None
    categorization_source: Optional[str] = None
    categorized_by_rule_id: Optional[int] = None
    categorized_by_rule_name: Optional[str] = None
    source_file: Optional[str] = None


class TransactionPatch(BaseModel):
    """Partial update — fields the user can edit from the UI.

    ``None`` means "leave alone"; explicit ``null`` JSON value vs.
    field-absent is collapsed by Pydantic, so to **clear** a category we
    accept the sentinel ``""`` (empty string) and translate it to NULL
    in the handler.
    """
    category: Optional[str] = None
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None
    is_refund: Optional[bool] = None
    refund_category: Optional[str] = None
    is_internal_transfer: Optional[bool] = None
    is_credit_card_payment: Optional[bool] = None
    propagate_via: Optional[str] = Field(
        default=None, description="If set ('vpa' | 'merchant'), saves a rule too."
    )


class TransactionListOut(BaseModel):
    transactions: List[TransactionOut]
    total: int


# ---------------------------------------------------------------------------
# Rules
# ---------------------------------------------------------------------------


class RuleIn(BaseModel):
    """Create / upsert payload for a categorisation rule.

    Heuristic rules need a ``conditions`` JSON object (see
    :mod:`services.rule_engine`); the other rule types use ``rule_value``
    as the literal to match. ``rule_value`` is auto-derived from ``name``
    for heuristic rules so the unique-index continues to dedupe.
    """
    rule_type: str = Field(description="vpa | keyword | merchant | heuristic")
    rule_value: Optional[str] = None
    category: str
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[int] = None
    enabled: bool = True
    conditions: Optional[Dict[str, Any]] = None
    propagate: bool = True


class RuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    rule_type: str
    rule_value: str
    category: str
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    enabled: bool = True
    is_system: bool = False
    priority: int
    conditions: Optional[Dict[str, Any]] = None
    created_at: datetime
    updated_at: datetime


class RuleToggleIn(BaseModel):
    enabled: bool


class RunEngineResult(BaseModel):
    scanned: int
    matched: int
    cleared: int = 0
    by_source: Dict[str, int] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# EMI
# ---------------------------------------------------------------------------


class EMIIn(BaseModel):
    txn_id: str
    tenure_months: int = Field(ge=2, le=60)
    start_date: Optional[date] = None
    note: Optional[str] = None


class EMIOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    original_transaction_id: str
    total_amount: float
    tenure_months: int
    monthly_amount: float
    start_date: date
    note: Optional[str] = None


class EMIInstalmentOut(BaseModel):
    period: str
    amount: float
    emi_id: int
    original_transaction_id: str


class EMIWithSchedule(BaseModel):
    plan: EMIOut
    schedule: List[EMIInstalmentOut]


# ---------------------------------------------------------------------------
# Upload
# ---------------------------------------------------------------------------


class UploadResult(BaseModel):
    filename: str
    bank: Optional[str] = None
    account_name: Optional[str] = None
    pages_parsed: int = 0
    parsed_count: int = 0
    new_count: int = 0
    duplicate_count: int = 0
    cc_payments_tagged: int = 0
    rules_applied: int = 0
    income_autotagged: int = 0
    skipped_already_uploaded: bool = False
    errors: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)


class UploadOut(BaseModel):
    results: List[UploadResult]


class UploadHistoryRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    filename: str
    bank: str
    txn_count: int
    new_txn_count: int
    pages_parsed: int
    uploaded_at: datetime
    notes: Optional[str] = None


# ---------------------------------------------------------------------------
# Analytics
# ---------------------------------------------------------------------------


class HeadlineMetrics(BaseModel):
    total_txns: int
    total_spend: float
    total_income: float
    net: float
    savings_rate_pct: float
    spend_excluding_emi: float
    spend_from_emi: float
    internal_transfers: int
    credit_card_payments: int
    emi_transactions: int


class MonthlyOut(BaseModel):
    period: str
    spend: float
    income: float
    net: float


class CategoryOut(BaseModel):
    category: str
    amount: float
    txn_count: int


class BalancePoint(BaseModel):
    date: str
    account_name: str
    balance: float


class NetWorthPoint(BaseModel):
    date: str
    net_worth: float


class CounterpartyOut(BaseModel):
    counterparty: str
    amount: float
    txn_count: int


class CategorizationProgress(BaseModel):
    total_transactions: int
    uncategorized_txns: int
    uncategorized_vpas: int
    transactions_no_vpa: int


# ---------------------------------------------------------------------------
# Counterparty list (for the Categorize page left-pane)
# ---------------------------------------------------------------------------


class CounterpartyGroup(BaseModel):
    """One row in the Categorize-page summary table.

    Excludes internal transfers + CC bill payments + EMI lump-sums so
    the credit / debit / net columns reflect the *real* economic flow
    (which is what the user cares about when deciding what to tag).
    """
    key: str               # 'vpa:foo@okhdfc' or 'merchant:Zomato' or 'unmatched'
    label: str
    kind: str              # 'vpa' | 'merchant' | 'unmatched'
    txn_count: int
    total_amount: float    # legacy: sum(amount) without sign — kept for compat
    total_debit: float = 0.0
    total_credit: float = 0.0
    net_amount: float = 0.0      # credit - debit (negative = net out-flow)
    uncategorized_count: int = 0
    has_category: bool
    last_date: Optional[str] = None


# ---------------------------------------------------------------------------
# VPA / merchant aggregate panel
# ---------------------------------------------------------------------------


class CounterpartySummary(BaseModel):
    label: str
    kind: str               # 'vpa' | 'merchant'
    total_credit: float
    total_debit: float
    net: float
    transaction_count: int
    first_date: Optional[str] = None
    last_date: Optional[str] = None


# ---------------------------------------------------------------------------
# Internal-transfer manual linking
# ---------------------------------------------------------------------------


class TransferCandidate(BaseModel):
    """A possible counter-leg suggested by the linker."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    date: date
    description: str
    amount: float
    type: str
    account_name: str
    amount_diff: float
    day_diff: int


class LinkTransferIn(BaseModel):
    partner_id: str


# ---------------------------------------------------------------------------
# CC bill-payment mapping
# ---------------------------------------------------------------------------


class CCPaymentCandidate(BaseModel):
    cc_account_name: str
    billing_month: str       # 'YYYY-MM'
    total_amount: float


class MarkCCPaymentIn(BaseModel):
    cc_account_name: str
    billing_month: str


class CCBillLinkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    savings_txn_id: str
    cc_account_name: str
    billing_month: str
    total_amount: float


class CCReconciliationRow(BaseModel):
    cc_account_name: str
    billing_month: str
    spend: float
    paid: float
    difference: float
    txn_count: int
    paid_known: bool


# ---------------------------------------------------------------------------
# Category taxonomy
# ---------------------------------------------------------------------------


class CategoryNode(BaseModel):
    id: int
    name: str
    level: int           # 1, 2, 3
    kind: str            # 'expense' | 'income'
    archived: bool = False
    sort_order: int = 100
    children: List["CategoryNode"] = Field(default_factory=list)


CategoryNode.model_rebuild()


class TaxonomyOut(BaseModel):
    expense: List[CategoryNode]
    income:  List[CategoryNode]


# ---------------------------------------------------------------------------
# Analytics — v3 (income breakdown + monthly-by-category)
# ---------------------------------------------------------------------------


class IncomeBreakdownRow(BaseModel):
    # ``category`` is always "Income" today (auto-tag + manual flow both
    # point there) but is included explicitly to keep the UI label honest
    # if the user later introduces a second income root.
    category: str
    subcategory: Optional[str] = None
    amount: float
    txn_count: int


class MonthlyCategoryCell(BaseModel):
    period: str
    category: str
    amount: float


# ---------------------------------------------------------------------------
# Transaction detail (for the right-hand drawer)
# ---------------------------------------------------------------------------


class TransactionDetail(BaseModel):
    """The full single-transaction view including link state."""
    transaction: TransactionOut
    linked_transaction: Optional[TransactionOut] = None
    cc_bill_link: Optional[CCBillLinkOut] = None


# ---------------------------------------------------------------------------
# Bulk "apply to all similar" + Excel categorisation workflow
# ---------------------------------------------------------------------------


class BulkApplyIn(BaseModel):
    """Apply a (category, subcategory, sub_subcategory) to every transaction
    that matches the given logical group.

    ``kind`` controls the matcher:
      * ``vpa``         — exact (case-insensitive) match on ``Transaction.vpa``.
      * ``merchant``    — exact match on ``Transaction.merchant_name``.
      * ``description`` — substring match on ``Transaction.description`` (used
                          when neither VPA nor merchant signal exists, or when
                          the user explicitly types a free-form keyword).
    """
    kind: str = Field(description="vpa | merchant | description")
    value: str
    category: str
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None
    save_rule: bool = True


class BulkApplyResult(BaseModel):
    transactions_updated: int
    rule_id: Optional[int] = None


class RecanonicalizeResult(BaseModel):
    transactions_scanned: int
    merchant_changed: int


class CategoryImportRow(BaseModel):
    """One row of the bulk-categorisation Excel."""
    label: str
    kind: str                     # 'vpa' | 'merchant' | 'description'
    category: str
    subcategory: Optional[str] = None
    sub_subcategory: Optional[str] = None


class CategoryImportError(BaseModel):
    row: int
    label: Optional[str] = None
    error: str


class CategoryImportResult(BaseModel):
    rows_read: int
    rows_applied: int
    transactions_updated: int
    rules_created: int
    errors: List[CategoryImportError] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Rich income dashboard
# ---------------------------------------------------------------------------


class IncomeDetailRow(BaseModel):
    """One bucket on the income dashboard.

    ``subcategory`` is the income sub-bucket the user sees (Salary,
    Interest Income, Pocket Money, …) plus an "Uncategorized Income"
    pseudo-bucket for credits whose subcategory is null.
    """
    subcategory: str
    amount: float
    txn_count: int


class RefundDetailRow(BaseModel):
    """One bucket on the refunds card. ``category`` reflects the spend
    bucket the refund offsets (Food, Shopping, …) — credits with
    ``refund_category`` IS NULL collapse into "Uncategorized"."""
    category: str
    amount: float
    txn_count: int


class IncomeMonthlyPoint(BaseModel):
    period: str        # 'YYYY-MM'
    subcategory: str
    amount: float


class IncomeDetailOut(BaseModel):
    """Full payload for the rebuilt income dashboard."""
    total_income: float
    total_refunds: float
    by_subcategory: List[IncomeDetailRow] = Field(default_factory=list)
    refunds_by_category: List[RefundDetailRow] = Field(default_factory=list)
    monthly_trend: List[IncomeMonthlyPoint] = Field(default_factory=list)
