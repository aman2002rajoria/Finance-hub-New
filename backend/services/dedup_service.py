"""Deterministic IDs for transactions and uploaded files.

Why deterministic? The same PDF re-uploaded produces identical rows;
hashing the canonical fields means we can use ``INSERT OR IGNORE`` for
dedup with no extra bookkeeping.
"""

from __future__ import annotations

import hashlib
from typing import Optional


def _normalise(value: Optional[str]) -> str:
    """Trim + lower-case + collapse whitespace.

    Two descriptions differing only in case or whitespace must produce
    the same ID so PDF re-renders don't fragment our deduplication.
    """
    if value is None:
        return ""
    return " ".join(str(value).strip().lower().split())


def deterministic_txn_id(
    date_iso: str,
    amount: float,
    description: str,
    account_name: str,
) -> str:
    """16-char SHA-1 hex digest — collision-safe at personal-ledger scale.

    Truncated to 16 hex chars = 64 bits = ~1.8×10^19 distinct buckets.
    """
    seed = "|".join([
        _normalise(date_iso),
        f"{round(float(amount), 2):.2f}",
        _normalise(description),
        _normalise(account_name),
    ])
    return hashlib.sha1(seed.encode("utf-8")).hexdigest()[:16]


def file_sha256(file_bytes: bytes) -> str:
    """Full SHA-256 of a file's contents.

    Used to short-circuit re-uploads of the same PDF.
    """
    return hashlib.sha256(file_bytes).hexdigest()
