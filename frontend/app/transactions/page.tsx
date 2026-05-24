"use client";

import clsx from "clsx";
import {
  ArrowDown, ArrowUp, ArrowUpDown, Calendar, CreditCard, Filter,
  Repeat, Search, SplitSquareHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";

import EMIDialog from "@/components/EMIDialog";
import { TagFilterBar } from "@/components/TagFilterBar";
import { TransactionDetailDrawer } from "@/components/TransactionDetailDrawer";
import {
  Button, Card, CardTitle, Chip, EmptyState, Input, Label, Select, Spinner,
} from "@/components/ui";
import {
  invalidateAll, patchTransaction, useAccounts, useCategories, useTransactions,
} from "@/lib/api";
import { inr, shortDate } from "@/lib/format";
import type {
  AccountType, TagStatusFilter, Transaction, TransactionFilters,
  TransactionSortKey, TxnType,
} from "@/lib/types";

const PAGE_SIZE = 100;

const DEFAULT_FILTERS: TransactionFilters = {
  limit: PAGE_SIZE,
  offset: 0,
  sort_by: "date",
  sort_dir: "desc",
  tag_status: "all",
};

const SORTABLE_COLS: { key: TransactionSortKey; label: string; align?: "right" }[] = [
  { key: "date",        label: "Date" },
  { key: "account",     label: "Account" },
  { key: "description", label: "Description" },
  { key: "amount",      label: "Amount", align: "right" },
  { key: "category",    label: "Category" },
];

export default function TransactionsPage() {
  // ----- Filters -----
  const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_FILTERS);
  const tagStatus: TagStatusFilter = filters.tag_status ?? "all";
  const sortBy = filters.sort_by ?? "date";
  const sortDir = filters.sort_dir ?? "desc";
  const { data, mutate, isLoading } = useTransactions(filters);
  const { data: cats } = useCategories();
  const { data: accts } = useAccounts();

  const allCategories = useMemo<string[]>(() => {
    const set = new Set<string>();
    cats?.forEach(c => set.add(c.category));
    [
      "Food & Dining", "Groceries", "Transport", "Shopping", "Entertainment",
      "Bills & Utilities", "Rent", "Healthcare", "Education", "Travel",
      "Investments", "Salary", "Refund", "Internal Transfer", "Fees & Charges",
    ].forEach(c => set.add(c));
    return Array.from(set).sort();
  }, [cats]);

  // ----- EMI modal state -----
  const [emiTxn, setEmiTxn] = useState<Transaction | null>(null);

  // ----- Detail drawer state -----
  const [detailId, setDetailId] = useState<string | null>(null);

  function setFilter<K extends keyof TransactionFilters>(k: K, v: TransactionFilters[K]) {
    setFilters(prev => ({ ...prev, [k]: v, offset: 0 }));
  }

  function setTagStatus(next: TagStatusFilter) {
    setFilters(prev => ({
      ...prev,
      tag_status: next === "all" ? undefined : next,
      // Avoid conflicting filters when using tag chips.
      uncategorized: undefined,
      offset: 0,
    }));
  }

  function changeSort(col: TransactionSortKey) {
    setFilters(prev => {
      const cur = prev.sort_by ?? "date";
      const dir = prev.sort_dir ?? "desc";
      if (cur === col) {
        return { ...prev, sort_dir: dir === "asc" ? "desc" : "asc", offset: 0 };
      }
      const numeric = col === "date" || col === "amount";
      return { ...prev, sort_by: col, sort_dir: numeric ? "desc" : "asc", offset: 0 };
    });
  }

  // Quick range buttons (last N months) — set date_from to today − N months
  // and clear date_to so it includes today.
  function applyLastMonths(n: number) {
    const to   = new Date();
    const from = new Date();
    from.setMonth(from.getMonth() - n);
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    setFilters(prev => ({ ...prev, date_from: iso(from), date_to: iso(to), offset: 0 }));
  }

  const activeQuickRange: 3 | 6 | 12 | null = useMemo(() => {
    if (!filters.date_from || !filters.date_to) return null;
    const from = new Date(filters.date_from);
    const to   = new Date(filters.date_to);
    const diffMonths = Math.round(
      (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()),
    );
    if (diffMonths === 3)  return 3;
    if (diffMonths === 6)  return 6;
    if (diffMonths === 12) return 12;
    return null;
  }, [filters.date_from, filters.date_to]);

  async function updateCategory(t: Transaction, value: string, propagate: boolean) {
    try {
      await patchTransaction(t.id, {
        category: value || null,
        propagate_via: propagate ? (t.vpa ? "vpa" : t.merchant_name ? "merchant" : null) : null,
      });
      invalidateAll();
      mutate();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    }
  }

  async function toggleFlag(
    t: Transaction,
    key: "is_internal_transfer" | "is_credit_card_payment",
    value: boolean,
  ) {
    try {
      await patchTransaction(t.id, { [key]: value });
      invalidateAll();
      mutate();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
          <p className="text-sm text-ink-500">
            Filter, search, tag, and convert any transaction to an EMI plan.
          </p>
        </div>
        {data && (
          <p className="text-xs text-ink-500">
            Showing <span className="font-semibold text-ink-700 dark:text-ink-200">{data.transactions.length}</span> of <span className="font-semibold">{data.total.toLocaleString()}</span>
          </p>
        )}
      </header>

      {/* Filters bar */}
      <Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          <div className="col-span-2">
            <Label>Search</Label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <Input
                className="pl-7"
                value={filters.search || ""}
                onChange={(e) => setFilter("search", e.target.value || undefined)}
                placeholder="description, merchant, VPA…"
              />
            </div>
          </div>
          <div>
            <Label>Account</Label>
            <Select
              value={filters.account_name || ""}
              onChange={(e) => setFilter("account_name", e.target.value || undefined)}
            >
              <option value="">All</option>
              {accts?.map(a => (
                <option key={a.id} value={a.name}>{a.display_name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Type</Label>
            <Select
              value={filters.account_type || ""}
              onChange={(e) => setFilter("account_type", (e.target.value || undefined) as AccountType | undefined)}
            >
              <option value="">All</option>
              <option value="savings">Savings</option>
              <option value="credit_card">Credit card</option>
            </Select>
          </div>
          <div>
            <Label>Direction</Label>
            <Select
              value={filters.type || ""}
              onChange={(e) => setFilter("type", (e.target.value || undefined) as TxnType | undefined)}
            >
              <option value="">All</option>
              <option value="debit">Debit</option>
              <option value="credit">Credit</option>
            </Select>
          </div>
          <div>
            <Label>Category</Label>
            <Select
              value={filters.category || ""}
              onChange={(e) => setFilter("category", e.target.value || undefined)}
            >
              <option value="">All</option>
              <option value="Uncategorized">Uncategorized</option>
              {allCategories.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>From</Label>
              <Input type="date" value={filters.date_from || ""} onChange={(e) => setFilter("date_from", e.target.value || undefined)} />
            </div>
            <div>
              <Label>To</Label>
              <Input type="date" value={filters.date_to || ""} onChange={(e) => setFilter("date_to", e.target.value || undefined)} />
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {/* Quick-range buttons: Last 3 / 6 / 12 months — sit alongside the
              free-form date pickers above, save a few clicks for the
              common case. */}
          <span className="text-xs text-ink-500">
            <Calendar className="mr-1 inline h-3 w-3" />
            Quick range:
          </span>
          {[3, 6, 12].map((n) => (
            <ToggleChip
              key={n}
              label={`Last ${n}M`}
              active={activeQuickRange === n}
              onClick={() => {
                if (activeQuickRange === n) {
                  setFilters(prev => ({ ...prev, date_from: undefined, date_to: undefined, offset: 0 }));
                } else {
                  applyLastMonths(n);
                }
              }}
            />
          ))}
          <span className="mx-1 h-4 w-px bg-ink-200 dark:bg-ink-700" />
          <ToggleChip label="Internal transfers" active={filters.is_internal === true}
            onClick={() => setFilter("is_internal", filters.is_internal ? undefined : true)} icon={<Repeat className="h-3 w-3" />} />
          <ToggleChip label="CC payments" active={filters.is_cc_payment === true}
            onClick={() => setFilter("is_cc_payment", filters.is_cc_payment ? undefined : true)} icon={<CreditCard className="h-3 w-3" />} />
          <ToggleChip label="EMIs" active={filters.is_emi === true}
            onClick={() => setFilter("is_emi", filters.is_emi ? undefined : true)} icon={<SplitSquareHorizontal className="h-3 w-3" />} />
          <Button variant="ghost" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
            Reset filters
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3 dark:border-ink-800">
          <TagFilterBar value={tagStatus} onChange={setTagStatus} />
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-ink-400" />
            <span className="text-xs text-ink-500">Sort by</span>
            <Select
              className="!w-36 !py-1 !text-xs"
              value={sortBy}
              onChange={(e) => setFilter("sort_by", e.target.value as TransactionSortKey)}
            >
              {SORTABLE_COLS.map(c => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </Select>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilter("sort_dir", sortDir === "asc" ? "desc" : "asc")}
              title={sortDir === "asc" ? "Ascending" : "Descending"}
            >
              {sortDir === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
              {sortDir === "asc" ? "Asc" : "Desc"}
            </Button>
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card padded={false}>
        {isLoading && (
          <div className="flex items-center gap-2 p-5 text-sm text-ink-500">
            <Spinner className="h-4 w-4" /> Loading…
          </div>
        )}
        {data && data.transactions.length === 0 && (
          <EmptyState title="No transactions match these filters." />
        )}
        {data && data.transactions.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-ink-50/80 text-xs uppercase tracking-wide text-ink-500 backdrop-blur dark:bg-ink-900/80">
                <tr className="border-b border-ink-200 dark:border-ink-800">
                  {SORTABLE_COLS.map(col => (
                    <SortableTh
                      key={col.key}
                      label={col.label}
                      active={sortBy === col.key}
                      dir={sortDir}
                      align={col.align}
                      onClick={() => changeSort(col.key)}
                    />
                  ))}
                  <Th>Counterparty</Th>
                  <Th>Status</Th>
                  <Th>Flags</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {data.transactions.map((t) => (
                  <tr
                    key={t.id}
                    className={clsx(
                      "row-hover cursor-pointer border-b border-ink-100/70 dark:border-ink-800/60",
                      t.is_internal_transfer && "bg-amber-50/40 dark:bg-amber-900/10",
                      t.is_credit_card_payment && "bg-violet-50/40 dark:bg-violet-900/10",
                      t.is_emi && "bg-emerald-50/40 dark:bg-emerald-900/10",
                    )}
                    onClick={(e) => {
                      // Don't fire when clicking the inline controls — they
                      // call stopPropagation themselves below. The row click
                      // is just a convenience for the description / date /
                      // account cells where there's nothing else to do.
                      const tag = (e.target as HTMLElement).tagName.toLowerCase();
                      if (["input", "select", "button", "option"].includes(tag)) return;
                      if ((e.target as HTMLElement).closest("button,select,input,label")) return;
                      setDetailId(t.id);
                    }}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="flex items-center gap-1.5 text-ink-700 dark:text-ink-200">
                        <Calendar className="h-3 w-3 text-ink-400" />
                        {shortDate(t.date)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Chip tone={t.account_type === "credit_card" ? "violet" : "blue"}>
                        {t.account_name}
                      </Chip>
                    </td>
                    <td
                      className="max-w-[360px] truncate px-3 py-2"
                      title={t.description /* native tooltip → full text on hover */}
                    >
                      {t.description}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className={clsx(
                        "inline-flex items-center gap-1 font-medium",
                        t.type === "debit" ? "text-rose-600" : "text-emerald-600",
                      )}>
                        {t.type === "debit" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                        {inr(t.amount)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <CategoryEditor t={t} options={allCategories} onSave={updateCategory} />
                    </td>
                    <td className="px-3 py-2 text-ink-600 dark:text-ink-300">
                      {t.merchant_name || t.vpa || "—"}
                    </td>
                    <td className="px-3 py-2">
                      {t.category ? (
                        <Chip tone="green">tagged</Chip>
                      ) : (
                        <Chip tone="amber">untagged</Chip>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {t.is_internal_transfer && <Chip tone="amber"><Repeat className="h-3 w-3" /> Transfer</Chip>}
                        {t.is_credit_card_payment && <Chip tone="violet"><CreditCard className="h-3 w-3" /> CC pay</Chip>}
                        {t.is_emi && <Chip tone="green"><SplitSquareHorizontal className="h-3 w-3" /> EMI</Chip>}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {t.type === "debit" && (
                          <Button variant="ghost" size="sm" onClick={() => setEmiTxn(t)}>
                            {t.is_emi ? "Edit EMI" : "EMI"}
                          </Button>
                        )}
                        <button
                          onClick={() => toggleFlag(t, "is_internal_transfer", !t.is_internal_transfer)}
                          title="Toggle internal transfer"
                          className="rounded p-1 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"
                        >
                          <Repeat className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => toggleFlag(t, "is_credit_card_payment", !t.is_credit_card_payment)}
                          title="Toggle CC payment"
                          className="rounded p-1 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && data.total > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-ink-100 px-5 py-3 text-sm dark:border-ink-800">
            <p className="text-ink-500">
              Showing {(filters.offset || 0) + 1}–{(filters.offset || 0) + data.transactions.length} of {data.total.toLocaleString()}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={(filters.offset || 0) === 0}
                onClick={() => setFilters(f => ({ ...f, offset: Math.max(0, (f.offset || 0) - PAGE_SIZE) }))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                disabled={(filters.offset || 0) + data.transactions.length >= data.total}
                onClick={() => setFilters(f => ({ ...f, offset: (f.offset || 0) + PAGE_SIZE }))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <EMIDialog txn={emiTxn} open={!!emiTxn} onClose={() => setEmiTxn(null)} />

      {/* Slide-in drawer with the full description + flag-management actions. */}
      <TransactionDetailDrawer
        txnId={detailId}
        onClose={() => setDetailId(null)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline category editor
// ---------------------------------------------------------------------------

function CategoryEditor({
  t, options, onSave,
}: {
  t: Transaction;
  options: string[];
  onSave: (t: Transaction, v: string, propagate: boolean) => void;
}) {
  const [val, setVal] = useState<string>(t.category || "");
  const [propagate, setPropagate] = useState(false);
  const dirty = (val || "") !== (t.category || "");

  return (
    <div className="flex items-center gap-1">
      <Select
        className="!w-36 !py-1 !text-xs"
        value={val}
        onChange={(e) => setVal(e.target.value)}
      >
        <option value="">— none —</option>
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </Select>
      {dirty && (
        <>
          <button
            onClick={() => onSave(t, val, propagate)}
            className="rounded px-1.5 py-1 text-xs text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
          >
            Save
          </button>
          <label className="flex items-center gap-1 text-[10px] text-ink-500">
            <input type="checkbox" checked={propagate} onChange={(e) => setPropagate(e.target.checked)} />
            All
          </label>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toggle chip (filter)
// ---------------------------------------------------------------------------

function ToggleChip({
  label, active, onClick, icon,
}: { label: string; active: boolean; onClick: () => void; icon?: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition",
        active
          ? "bg-brand-600 text-white"
          : "bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={clsx("px-3 py-2 text-left font-medium", className)}>{children}</th>;
}

function SortableTh({
  label, active, dir, align, onClick,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  align?: "right";
  onClick: () => void;
}) {
  return (
    <th
      className={clsx(
        "cursor-pointer select-none px-3 py-2 font-medium transition hover:text-ink-800 dark:hover:text-ink-100",
        align === "right" ? "text-right" : "text-left",
      )}
      onClick={onClick}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {active ? (
          dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-30" />
        )}
      </span>
    </th>
  );
}
