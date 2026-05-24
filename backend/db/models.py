"""Normalized ORM models for the personal finance app.

Schema overview
---------------

* ``accounts``                — one row per source account (SBI, SBI_CC, …).
* ``transactions``            — every parsed transaction (the heart of the system).
* ``categorization_rules``    — VPA / keyword / merchant → (category, subcategory).
* ``emi_records``             — split-EMI metadata for transactions that were
                                converted to instalments after the fact.
* ``uploads``                 — audit trail of parsed PDF files.

Design choices documented inline next to each column.
"""

from __future__ import annotations

from datetime import date, datetime, time
from typing import List, Optional

from sqlalchemy import (
    Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, Time,
    UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db.database import Base


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Account-type vocab. Kept as strings (not enums) so the API can serialise
# without custom encoders.
ACCOUNT_TYPE_SAVINGS = "savings"
ACCOUNT_TYPE_CREDIT_CARD = "credit_card"

TXN_TYPE_DEBIT = "debit"
TXN_TYPE_CREDIT = "credit"

# Rule types supported by the rule engine. Order also determines the
# default priority band used when a rule is created without an explicit
# ``priority`` (lower number = evaluated first).
RULE_TYPE_VPA       = "vpa"        # exact match on the txn's vpa column
RULE_TYPE_MERCHANT  = "merchant"   # exact match on merchant_name (post-normalize)
RULE_TYPE_KEYWORD   = "keyword"    # case-insensitive substring on description
RULE_TYPE_HEURISTIC = "heuristic"  # JSON conditions (time, amount, mode, …)


# Where a transaction's category came from. Used for both UI hints
# ("how did I tag this?") and analytics audit trails.
CATEGORIZATION_SOURCE_MANUAL          = "manual"
CATEGORIZATION_SOURCE_EXCEL_IMPORT    = "excel_import"
CATEGORIZATION_SOURCE_VPA_MAPPING     = "vpa_mapping"
CATEGORIZATION_SOURCE_MERCHANT_MAPPING = "merchant_mapping"
CATEGORIZATION_SOURCE_KEYWORD_RULE    = "keyword_rule"
CATEGORIZATION_SOURCE_RULE_ENGINE     = "rule_engine"
CATEGORIZATION_SOURCE_AUTO_INCOME     = "auto_income"
CATEGORIZATION_SOURCE_AI              = "ai"

# Map rule-type → default categorization_source label, so the rule
# engine picks the right tag without explicit per-rule configuration.
RULE_TYPE_TO_SOURCE = {
    RULE_TYPE_VPA:       CATEGORIZATION_SOURCE_VPA_MAPPING,
    RULE_TYPE_MERCHANT:  CATEGORIZATION_SOURCE_MERCHANT_MAPPING,
    RULE_TYPE_KEYWORD:   CATEGORIZATION_SOURCE_KEYWORD_RULE,
    RULE_TYPE_HEURISTIC: CATEGORIZATION_SOURCE_RULE_ENGINE,
}


# ---------------------------------------------------------------------------
# accounts
# ---------------------------------------------------------------------------


class Account(Base):
    """A bank or card account the user owns.

    Account names are canonical strings (``SBI``, ``SLICE``, ``CANARA``,
    ``SBI_CC``, ``SLICE_CC``). The ingestion pipeline auto-creates an
    Account row on first sight of a new ``account_name``.
    """

    __tablename__ = "accounts"

    id:        Mapped[int]  = mapped_column(Integer, primary_key=True, autoincrement=True)
    name:      Mapped[str]  = mapped_column(String, nullable=False, unique=True)
    type:      Mapped[str]  = mapped_column(String, nullable=False)   # 'savings' | 'credit_card'
    display_name: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )

    transactions: Mapped[List["Transaction"]] = relationship(
        back_populates="account", cascade="save-update",
    )

    def __repr__(self) -> str:  # pragma: no cover
        return f"<Account {self.name} ({self.type})>"


# ---------------------------------------------------------------------------
# transactions
# ---------------------------------------------------------------------------


class Transaction(Base):
    """A single parsed transaction.

    The ``id`` is a deterministic SHA-1 hash of
    ``(date | amount | description | account_name)`` — see
    :func:`services.dedup_service.txn_id`. The same PDF re-uploaded
    produces the same IDs, so ``INSERT OR IGNORE`` transparently
    deduplicates without any extra bookkeeping.
    """

    __tablename__ = "transactions"

    id:                    Mapped[str]   = mapped_column(String, primary_key=True)
    date:                  Mapped[date]  = mapped_column(Date, nullable=False)
    description:           Mapped[str]   = mapped_column(String, nullable=False)
    amount:                Mapped[float] = mapped_column(Float, nullable=False)   # always positive
    type:                  Mapped[str]   = mapped_column(String, nullable=False)  # 'debit' | 'credit'
    balance:               Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    # Account provenance — denormalised onto every row to make analytics
    # queries cheap (we run far more reads than writes).
    account_type:          Mapped[str] = mapped_column(String, nullable=False)
    account_id:            Mapped[Optional[int]] = mapped_column(
        ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True,
    )
    account_name:          Mapped[str] = mapped_column(String, nullable=False)

    reference_id:          Mapped[Optional[str]] = mapped_column(String, nullable=True)
    raw_text:              Mapped[Optional[str]] = mapped_column(String, nullable=True)
    vpa:                   Mapped[Optional[str]] = mapped_column(String, nullable=True)
    merchant_name:         Mapped[Optional[str]] = mapped_column(String, nullable=True)
    txn_mode:              Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # Wall-clock time the bank stamped on the row (when the parser can
    # extract it). Most savings PDFs don't include time; UPI rows often
    # do. Used by heuristic rules with a ``time_of_day`` condition.
    txn_time:              Mapped[Optional[time]] = mapped_column(Time, nullable=True)

    category:              Mapped[Optional[str]] = mapped_column(String, nullable=True)
    subcategory:           Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # Optional third level of the category hierarchy
    # (e.g. Travel → Travel to Home → Flight).
    sub_subcategory:       Mapped[Optional[str]] = mapped_column(String, nullable=True)

    # ---- audit trail: how was this transaction categorised? -----------
    # Free-form string from the CATEGORIZATION_SOURCE_* constants. ``None``
    # means "uncategorised" (no source). The value drives a small chip in
    # the UI ("Manual" / "Rule-Based: Rapido" / "VPA Mapping" / "Excel
    # Import" / …) so the user can audit every tag.
    categorization_source: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # Pointer to the rule that won — null for manual / Excel-import rows.
    # Kept nullable so the FK survives rule deletion (we use SET NULL).
    categorized_by_rule_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("categorization_rules.id", ondelete="SET NULL"), nullable=True,
    )

    # Refund accounting.
    # A "refund" is a CREDIT that should NOT be counted as income — instead
    # it should *subtract* from spend in some other category. Examples:
    #   * A friend pays you back for dinner → refund against "Food".
    #   * Cashback from Amazon            → refund against "Shopping".
    # ``refund_category`` is the category whose spend it offsets. We keep
    # this distinct from ``category`` (which is what the row *looks* like
    # on the bank side, e.g. "Income/Refund" auto-tag) so the analytics
    # math is deterministic.
    is_refund:             Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    refund_category:       Mapped[Optional[str]] = mapped_column(String, nullable=True)

    # Flags for double-counting prevention + EMI handling. All three
    # default to False so analytics can `WHERE NOT is_internal_transfer`
    # without having to handle NULLs.
    is_internal_transfer:  Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_credit_card_payment: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_emi:                Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Links
    linked_transaction_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True,
    )
    emi_id:                Mapped[Optional[int]] = mapped_column(
        ForeignKey("emi_records.id", ondelete="SET NULL"), nullable=True,
    )

    source_file:           Mapped[Optional[str]] = mapped_column(String, nullable=True)
    created_at:            Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )
    updated_at:            Mapped[datetime] = mapped_column(
        DateTime, nullable=False,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    # -------- relationships --------
    # NOTE: There are TWO independent FKs between Transaction and EMIRecord
    # (``emi_id`` here, and ``original_transaction_id`` on EMIRecord).
    # We deliberately do NOT use ``back_populates`` between them — that
    # would imply they're two ends of a single relationship, but they
    # point at different columns. Each side just navigates one direction.
    account: Mapped[Optional[Account]] = relationship(
        back_populates="transactions", foreign_keys=[account_id],
    )
    linked_transaction: Mapped[Optional["Transaction"]] = relationship(
        remote_side="Transaction.id", foreign_keys=[linked_transaction_id],
    )
    emi_record: Mapped[Optional["EMIRecord"]] = relationship(
        foreign_keys=[emi_id],
    )

    __table_args__ = (
        Index("idx_txn_date",            "date"),
        Index("idx_txn_vpa",             "vpa"),
        Index("idx_txn_merchant",        "merchant_name"),
        Index("idx_txn_category",        "category"),
        Index("idx_txn_subcategory",     "subcategory"),
        Index("idx_txn_account_type",    "account_type"),
        Index("idx_txn_account_name",    "account_name"),
        Index("idx_txn_internal",        "is_internal_transfer"),
        Index("idx_txn_ccpay",           "is_credit_card_payment"),
        Index("idx_txn_emi",             "is_emi"),
        Index("idx_txn_refund",          "is_refund"),
        Index("idx_txn_refund_cat",      "refund_category"),
        Index("idx_txn_cat_source",      "categorization_source"),
    )


# ---------------------------------------------------------------------------
# categorization_rules
# ---------------------------------------------------------------------------


class CategorizationRule(Base):
    """A persistent categorisation rule. Survives across uploads.

    Every rule produces a (category, subcategory, sub_subcategory) tuple
    when its predicate matches a transaction. Predicate evaluation is
    delegated to :class:`services.rule_engine.RuleEngine`.

    ``rule_type`` selects the predicate family:

    * ``vpa`` / ``merchant`` – exact (case-insensitive, trimmed) match
      against the corresponding transaction column. ``rule_value`` holds
      the literal to match.
    * ``keyword`` – substring search on description.
    * ``heuristic`` – evaluates :attr:`conditions_json` against the row
      (time-of-day, day-of-week, amount band, txn type, txn mode, …).
      ``rule_value`` is repurposed as the rule identifier (so the unique
      index continues to dedupe).

    ``is_system`` distinguishes built-in rules (Rapido, Salary detection,
    …) from user-defined ones; system rules can be disabled but not
    deleted from the UI. ``priority`` is evaluated **lower-first**.
    """

    __tablename__ = "categorization_rules"

    id:              Mapped[int]  = mapped_column(Integer, primary_key=True, autoincrement=True)
    rule_type:       Mapped[str]  = mapped_column(String, nullable=False)
    rule_value:      Mapped[str]  = mapped_column(String, nullable=False)
    category:        Mapped[str]  = mapped_column(String, nullable=False)
    subcategory:     Mapped[Optional[str]] = mapped_column(String, nullable=True)
    sub_subcategory: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # Friendly name shown in the UI ("Rapido Commute"). Defaults to
    # ``"<rule_type>: <rule_value>"`` when omitted.
    name:            Mapped[Optional[str]] = mapped_column(String, nullable=True)
    description:     Mapped[Optional[str]] = mapped_column(String, nullable=True)
    enabled:         Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_system:       Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # JSON blob for heuristic rules – ignored for vpa/merchant/keyword.
    # Stored as TEXT so callers can use json.loads/dumps; keeps schema
    # simple on SQLite without adding a JSON1 dependency.
    conditions_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    priority:        Mapped[int]  = mapped_column(Integer, nullable=False, default=100)
    created_at:      Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )
    updated_at:      Mapped[datetime] = mapped_column(
        DateTime, nullable=False,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    __table_args__ = (
        UniqueConstraint("rule_type", "rule_value", name="uq_rule_type_value"),
        Index("idx_rule_type", "rule_type"),
        Index("idx_rule_value", "rule_value"),
        Index("idx_rule_enabled", "enabled"),
    )


# ---------------------------------------------------------------------------
# emi_records
# ---------------------------------------------------------------------------


class EMIRecord(Base):
    """An EMI plan associated with one *original* transaction.

    The original transaction is kept with ``is_emi=True``; analytics use
    a virtual monthly-amount projection (in :mod:`services.analytics_service`)
    so the lump-sum doesn't dominate the month it was charged.
    """

    __tablename__ = "emi_records"

    id:                       Mapped[int]   = mapped_column(Integer, primary_key=True, autoincrement=True)
    original_transaction_id:  Mapped[str]   = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False, unique=True,
    )
    total_amount:             Mapped[float] = mapped_column(Float, nullable=False)
    tenure_months:            Mapped[int]   = mapped_column(Integer, nullable=False)
    monthly_amount:           Mapped[float] = mapped_column(Float, nullable=False)
    start_date:               Mapped[date]  = mapped_column(Date, nullable=False)
    note:                     Mapped[Optional[str]] = mapped_column(String, nullable=True)
    created_at:               Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )

    original_transaction: Mapped["Transaction"] = relationship(
        foreign_keys=[original_transaction_id],
    )


# ---------------------------------------------------------------------------
# uploads
# ---------------------------------------------------------------------------


class Upload(Base):
    """Audit-trail row per uploaded PDF.

    ``file_hash`` is the SHA-256 of the file contents so the same PDF
    re-uploaded under a different filename is recognised and skipped.
    """

    __tablename__ = "uploads"

    id:            Mapped[int]    = mapped_column(Integer, primary_key=True, autoincrement=True)
    filename:      Mapped[str]    = mapped_column(String, nullable=False)
    file_hash:     Mapped[str]    = mapped_column(String, nullable=False, unique=True)
    bank:          Mapped[str]    = mapped_column(String, nullable=False)
    txn_count:     Mapped[int]    = mapped_column(Integer, nullable=False)
    new_txn_count: Mapped[int]    = mapped_column(Integer, nullable=False)
    pages_parsed:  Mapped[int]    = mapped_column(Integer, nullable=False)
    notes:         Mapped[Optional[str]] = mapped_column(String, nullable=True)
    uploaded_at:   Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )


# ---------------------------------------------------------------------------
# cc_bill_links
# ---------------------------------------------------------------------------


class CCBillLink(Base):
    """A user-confirmed mapping between a savings-side bill-payment debit
    and the CC statement it settled.

    Why a dedicated table (instead of just relying on the boolean flag +
    ``linked_transaction_id`` on ``Transaction``)? Because a single
    bill-payment row often pays for a whole month's worth of CC purchases,
    not a single CC transaction — so the link is "savings row → (CC
    account, billing month)" rather than "savings row → one CC row". This
    lets the reconciliation view show "spend this month vs amount paid".

    The savings-side ``Transaction.is_credit_card_payment`` flag is still
    the source of truth for *exclusion from spend* — this table augments
    it with the explicit (account, period) the user attributed it to.
    """

    __tablename__ = "cc_bill_links"

    id:              Mapped[int]   = mapped_column(Integer, primary_key=True, autoincrement=True)
    savings_txn_id:  Mapped[str]   = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False, unique=True,
    )
    cc_account_name: Mapped[str]   = mapped_column(String, nullable=False)
    # ``YYYY-MM`` of the CC statement period this payment covers.
    billing_month:   Mapped[str]   = mapped_column(String, nullable=False)
    total_amount:    Mapped[float] = mapped_column(Float, nullable=False)
    created_at:      Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )

    savings_txn: Mapped["Transaction"] = relationship(
        foreign_keys=[savings_txn_id],
    )

    __table_args__ = (
        Index("idx_ccpay_account", "cc_account_name"),
        Index("idx_ccpay_month",   "billing_month"),
    )


# ---------------------------------------------------------------------------
# category_definitions  (user-editable 3-level taxonomy)
# ---------------------------------------------------------------------------


# Allowed values of ``CategoryDefinition.kind``.
CATEGORY_KIND_EXPENSE = "expense"
CATEGORY_KIND_INCOME  = "income"


class CategoryDefinition(Base):
    """The taxonomy that drives the category dropdowns.

    A self-referencing 3-level tree:

        level=1 (root)       parent_id IS NULL
          └─ level=2 (sub)   parent_id = a level-1 row
              └─ level=3     parent_id = a level-2 row

    Why a separate table (vs. embedding strings everywhere):

      * Allows the user to add / rename / archive categories without
        touching transactions.
      * Enforces "subcategory must belong to its parent" by traversal.
      * Powers UI dropdowns with one round-trip (``GET /api/categories``).

    Why we still store the *name* strings denormalised on Transaction:

      * Renaming a category should not silently rewrite history.
      * Transactions stay queryable with cheap string equality.

    Names are case-folded for dedup but the displayed casing is preserved
    via the ``name`` column (so you can have "Food" as the display name
    but "food" == "FOOD" for dedup).
    """

    __tablename__ = "category_definitions"

    id:         Mapped[int]  = mapped_column(Integer, primary_key=True, autoincrement=True)
    name:       Mapped[str]  = mapped_column(String, nullable=False)
    level:      Mapped[int]  = mapped_column(Integer, nullable=False)   # 1, 2, 3
    parent_id:  Mapped[Optional[int]] = mapped_column(
        ForeignKey("category_definitions.id", ondelete="CASCADE"),
        nullable=True,
    )
    # 'expense' | 'income' — propagates from the root down. Stored on
    # every level so we can filter without a recursive CTE.
    kind:       Mapped[str]  = mapped_column(String, nullable=False, default=CATEGORY_KIND_EXPENSE)
    # Soft-delete flag — preserves history and rule references but hides
    # the row from dropdowns. Avoids the awkwardness of a hard delete on
    # a category that still has transactions.
    archived:   Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int]  = mapped_column(Integer, nullable=False, default=100)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp(),
    )

    parent: Mapped[Optional["CategoryDefinition"]] = relationship(
        remote_side="CategoryDefinition.id",
        foreign_keys=[parent_id],
        back_populates="children",
    )
    children: Mapped[List["CategoryDefinition"]] = relationship(
        back_populates="parent", foreign_keys=[parent_id],
        cascade="all, delete-orphan",
    )

    __table_args__ = (
        # Same name + same parent → blocked at the app layer (case-folded).
        # We don't add a UNIQUE here because SQLite treats NULL as distinct,
        # so root-level "Food" and "food" wouldn't be caught.
        Index("idx_catdef_parent", "parent_id"),
        Index("idx_catdef_level",  "level"),
        Index("idx_catdef_kind",   "kind"),
    )
