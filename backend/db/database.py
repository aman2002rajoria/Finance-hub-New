"""SQLAlchemy 2.0 engine + session factory.

Design notes
------------
* **One file** at ``data/finance.db`` (override with ``FINANCE_DB_PATH``).
* WAL journal mode for safe concurrent reads while writes happen.
* ``check_same_thread=False`` so the FastAPI worker can hand the same
  connection across coroutines.
* Foreign keys enforced (``linked_transaction_id``, ``original_transaction_id``).
"""

from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

_HERE = os.path.dirname(os.path.abspath(__file__))
_BACKEND = os.path.dirname(_HERE)
DB_PATH = os.environ.get(
    "FINANCE_DB_PATH",
    os.path.join(_BACKEND, "data", "finance.db"),
)
os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)


# ---------------------------------------------------------------------------
# Engine + pragmas
# ---------------------------------------------------------------------------

engine: Engine = create_engine(
    f"sqlite:///{DB_PATH}",
    connect_args={"check_same_thread": False},
    future=True,
)


@event.listens_for(engine, "connect")
def _set_sqlite_pragmas(dbapi_connection, _connection_record):
    """Run once per connection — enable FK + WAL on SQLite."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys = ON")
    cursor.execute("PRAGMA journal_mode = WAL")
    cursor.execute("PRAGMA synchronous = NORMAL")
    cursor.close()


SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
    future=True,
)


# ---------------------------------------------------------------------------
# Declarative base
# ---------------------------------------------------------------------------


class Base(DeclarativeBase):
    """Single declarative base for the whole project."""
    pass


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


_schema_initialised = False


def init_db() -> None:
    """Create tables / indexes — safe to call repeatedly.

    Sets a module-level flag so the cheap fast-path check below can
    short-circuit subsequent calls.
    """
    global _schema_initialised
    # Import models so they register with Base.metadata before create_all.
    from db import models  # noqa: F401
    Base.metadata.create_all(engine)

    # Run lightweight column-additive migrations BEFORE seeding the
    # taxonomy — the seed code reads columns that may be brand new.
    _migrate_schema()
    _seed_default_taxonomy()
    _seed_system_rules()
    _schema_initialised = True


# ---------------------------------------------------------------------------
# Lightweight in-place migrations
# ---------------------------------------------------------------------------
#
# SQLAlchemy's ``create_all`` only adds missing *tables*, not missing
# *columns*. For a personal SQLite app we don't want the operational
# overhead of Alembic, so we keep a tiny hand-rolled migration runner
# that adds columns one at a time when they're missing. Each migration
# is idempotent (gated on a PRAGMA-driven existence check), so booting
# the same DB twice is a no-op the second time around.


def _existing_columns(conn, table: str) -> set[str]:
    rows = conn.exec_driver_sql(f"PRAGMA table_info('{table}')").fetchall()
    return {r[1] for r in rows}


def _migrate_schema() -> None:
    """Add new columns to existing DBs without dropping data."""
    with engine.begin() as conn:
        # Skip silently if the table doesn't even exist yet — fresh DB.
        try:
            txn_cols = _existing_columns(conn, "transactions")
        except Exception:
            txn_cols = set()

        # ---- transactions ------------------------------------------------
        if txn_cols:
            txn_additions: list[tuple[str, str]] = [
                ("sub_subcategory",         "ALTER TABLE transactions ADD COLUMN sub_subcategory VARCHAR"),
                ("is_refund",               "ALTER TABLE transactions ADD COLUMN is_refund BOOLEAN NOT NULL DEFAULT 0"),
                ("refund_category",         "ALTER TABLE transactions ADD COLUMN refund_category VARCHAR"),
                ("txn_time",                "ALTER TABLE transactions ADD COLUMN txn_time TIME"),
                ("categorization_source",   "ALTER TABLE transactions ADD COLUMN categorization_source VARCHAR"),
                ("categorized_by_rule_id",  "ALTER TABLE transactions ADD COLUMN categorized_by_rule_id INTEGER"),
            ]
            for col, ddl in txn_additions:
                if col not in txn_cols:
                    conn.exec_driver_sql(ddl)

        # ---- categorization_rules ---------------------------------------
        try:
            rule_cols = _existing_columns(conn, "categorization_rules")
        except Exception:
            rule_cols = set()
        if rule_cols:
            rule_additions: list[tuple[str, str]] = [
                ("sub_subcategory",  "ALTER TABLE categorization_rules ADD COLUMN sub_subcategory VARCHAR"),
                ("name",             "ALTER TABLE categorization_rules ADD COLUMN name VARCHAR"),
                ("description",      "ALTER TABLE categorization_rules ADD COLUMN description VARCHAR"),
                ("enabled",          "ALTER TABLE categorization_rules ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT 1"),
                ("is_system",        "ALTER TABLE categorization_rules ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT 0"),
                ("conditions_json",  "ALTER TABLE categorization_rules ADD COLUMN conditions_json TEXT"),
            ]
            for col, ddl in rule_additions:
                if col not in rule_cols:
                    conn.exec_driver_sql(ddl)


def _seed_default_taxonomy() -> None:
    """Insert the mandatory category taxonomy on a fresh DB.

    Idempotent — if a category with the same (name, parent_id) already
    exists we don't touch it. This means a user who renames "Food" to
    "Eating Out" won't see "Food" reappear on next boot.
    """
    from db import models

    # Lazy import to keep the database module otherwise dependency-free.
    DEFAULT_TREE = {
        "expense": {
            "Food":              {"Dine-out": [], "Online Ordering": [], "Groceries": []},
            "Travel":            {
                "Daily Commute":        ["Rapido", "Uber", "Ola", "Auto", "Metro"],
                "Travel to Home":       ["Flight", "Train", "Bus", "Hotel"],
                "Travel to Girlfriend": [],
                "Other Travel":         [],
            },
            "Shopping":          {},
            "Electronics":       {"Laptop": [], "Phone": [], "Accessories": []},
            "Bills & Utilities": {},
            "Gifts":             {"Family": [], "Girlfriend": [], "Others": []},
            "Investments":       {"Mutual Funds": [], "Stocks": []},
            "Personal":          {},
            "Miscellaneous":     {},
        },
        "income": {
            "Salary":           {"Job": [], "Internship": []},
            "Interest Income":  {},
            "Dividends":        {},
            "Pocket Money":     {},
            "Scholarship":      {},
            "Other Income":     {},
        },
    }

    with SessionLocal() as session:
        # Skip if we've ever seeded — preserves user edits.
        existing_root = session.execute(
            # SQLAlchemy 2 style core query — cheap and avoids importing select() here.
            models.CategoryDefinition.__table__.select().where(
                models.CategoryDefinition.parent_id.is_(None),
            ).limit(1)
        ).first()
        if existing_root is not None:
            return

        order = 0
        for kind, roots in DEFAULT_TREE.items():
            for cat_name, subs in roots.items():
                order += 1
                cat = models.CategoryDefinition(
                    name=cat_name, level=1, parent_id=None,
                    kind=kind, sort_order=order,
                )
                session.add(cat)
                session.flush()
                sub_order = 0
                for sub_name, leaves in subs.items():
                    sub_order += 1
                    sub = models.CategoryDefinition(
                        name=sub_name, level=2, parent_id=cat.id,
                        kind=kind, sort_order=sub_order,
                    )
                    session.add(sub)
                    session.flush()
                    leaf_order = 0
                    for leaf_name in leaves:
                        leaf_order += 1
                        session.add(models.CategoryDefinition(
                            name=leaf_name, level=3, parent_id=sub.id,
                            kind=kind, sort_order=leaf_order,
                        ))
        session.commit()


def _seed_system_rules() -> None:
    """Insert / refresh built-in system rules (Rapido, …).

    Delegates to :mod:`services.rule_seeds` so the rule definitions live
    next to the rule engine code. Idempotent.
    """
    try:
        from services.rule_seeds import sync_system_rules
    except Exception:  # pragma: no cover — services importable in normal use
        return
    with SessionLocal() as session:
        try:
            sync_system_rules(session)
            session.commit()
        except Exception:
            session.rollback()
            raise


def _ensure_schema() -> None:
    """Self-heal: make sure the schema exists before the first session
    actually queries it. This is mostly for tests where the FastAPI
    lifespan hook may not have fired yet, but it costs nothing in
    production either."""
    if not _schema_initialised:
        init_db()


@contextmanager
def get_session() -> Iterator[Session]:
    """Standalone session context-manager for scripts and services."""
    _ensure_schema()
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def fastapi_session() -> Iterator[Session]:
    """Dependency for FastAPI routes — closes on response."""
    _ensure_schema()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
