"use client";

import clsx from "clsx";
import {
  ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, ChevronLeft, Download,
  Filter, RefreshCw, Sparkles, Tags, Trash2, Upload, Wand2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { CategoryPicker } from "@/components/CategoryPicker";
import { TransactionDetailDrawer } from "@/components/TransactionDetailDrawer";
import {
  Button, Card, CardTitle, Chip, EmptyState, Input, Modal, Select, Spinner,
} from "@/components/ui";
import {
  CategoryImportResult, archiveCategoryNode, bulkApplyCategory,
  createCategoryNode, deleteRule, downloadUncategorizedExcel,
  importCategorizationSheet, invalidateAll, patchTransaction, reapplyRules,
  recanonicalizeMerchants, refreshTaxonomy, renameCategoryNode,
  restoreCategoryNode, useCategories, useCounterparties,
  useCounterpartySummary, useProgress, useRules, useTaxonomy, useTransactions,
} from "@/lib/api";
import { inr, shortDate } from "@/lib/format";
import type {
  CategoryKind, CategoryNode, CounterpartyGroup, CounterpartySortKey,
  TagStatusFilter, Transaction, TransactionSortKey,
} from "@/lib/types";

const DEFAULT_CATS = [
  "Food & Dining", "Groceries", "Transport", "Shopping", "Entertainment",
  "Bills & Utilities", "Rent", "Healthcare", "Education", "Travel",
  "Investments", "Salary", "Refund", "Internal Transfer", "Fees & Charges",
];

// Columns the user can sort the VPA summary table by, with friendly labels.
const TXN_SORT_OPTIONS: { key: TransactionSortKey; label: string }[] = [
  { key: "date",        label: "Date" },
  { key: "amount",      label: "Amount" },
  { key: "description", label: "Description" },
  { key: "category",    label: "Category" },
  { key: "account",     label: "Account" },
];

const SORT_COLS: { key: CounterpartySortKey; label: string; numeric: boolean }[] = [
  { key: "label",               label: "VPA / Merchant", numeric: false },
  { key: "txn_count",           label: "Txns",           numeric: true  },
  { key: "total_debit",         label: "Debits",         numeric: true  },
  { key: "total_credit",        label: "Credits",        numeric: true  },
  { key: "net_amount",          label: "Net",            numeric: true  },
  { key: "uncategorized_count", label: "Uncategorized",  numeric: true  },
  { key: "last_date",           label: "Last seen",      numeric: false },
];

export default function CategorizePage() {
  // ---------- summary table state ----------
  const [cpTagFilter, setCpTagFilter] = useState<TagStatusFilter>("untagged");
  const [sortBy, setSortBy] = useState<CounterpartySortKey>("uncategorized_count");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [search, setSearch] = useState("");

  const { data: groups, mutate: refetchGroups } = useCounterparties({
    tag_status: cpTagFilter,
    sort_by: sortBy,
    sort_dir: sortDir,
  });
  const { data: progress } = useProgress();
  const { data: rules,  mutate: refetchRules } = useRules();
  const { data: cats }     = useCategories();

  const filteredGroups = useMemo<CounterpartyGroup[]>(() => {
    if (!groups) return [];
    const q = search.toLowerCase();
    return groups.filter(g => !q || g.label.toLowerCase().includes(q));
  }, [groups, search]);

  // ---------- selected counterparty (drill-down) ----------
  const [selected, setSelected] = useState<CounterpartyGroup | null>(null);
  const [txnTagFilter, setTxnTagFilter] = useState<TagStatusFilter>("all");
  const [txnSortBy, setTxnSortBy] = useState<TransactionSortKey>("date");
  const [txnSortDir, setTxnSortDir] = useState<"asc" | "desc">("desc");

  const txnFilters = useMemo(() => {
    if (!selected) return null;
    const base: Record<string, unknown> = {
      limit: 500,
      tag_status: txnTagFilter === "all" ? undefined : txnTagFilter,
      sort_by: txnSortBy,
      sort_dir: txnSortDir,
    };
    if (selected.kind === "vpa")      base.vpa = selected.label;
    else if (selected.kind === "merchant") base.merchant_name = selected.label;
    return base;
  }, [selected, txnTagFilter, txnSortBy, txnSortDir]);

  const { data: txns, isLoading: txnsLoading, mutate: refetchTxns } =
    useTransactions(txnFilters || { limit: 1 });

  const { data: cpSummary } = useCounterpartySummary(
    selected?.kind === "vpa" ? selected.label : null,
    selected?.kind === "merchant" ? selected.label : null,
  );

  const [detailId, setDetailId] = useState<string | null>(null);

  const [bulkKind, setBulkKind]         = useState<CategoryKind>("expense");
  const [bulkCat, setBulkCat]           = useState<string | null>(null);
  const [bulkSub, setBulkSub]           = useState<string | null>(null);
  const [bulkSubSub, setBulkSubSub]     = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function handleBulkPickerChange(v: {
    category: string | null;
    subcategory: string | null;
    sub_subcategory: string | null;
  }) {
    setBulkCat(v.category);
    setBulkSub(v.subcategory);
    setBulkSubSub(v.sub_subcategory);
  }

  const allCategories = useMemo<string[]>(() => {
    const set = new Set<string>(DEFAULT_CATS);
    cats?.forEach(c => set.add(c.category));
    rules?.forEach(r => set.add(r.category));
    return Array.from(set).sort();
  }, [cats, rules]);

  // -------- "Apply to all similar" — uses the new bulk-apply endpoint --------
  async function applyToGroup() {
    if (!selected || !bulkCat) return;
    setBusy(true);
    try {
      const kind: "vpa" | "merchant" | "description" =
        selected.kind === "unmatched" ? "description" : selected.kind;
      const value =
        selected.kind === "unmatched" ? selected.label : selected.label;
      // For unmatched groups (label "(no VPA / merchant)") description-matching
      // an opaque label won't work — guard against it.
      if (kind === "description" && (!value || value.startsWith("("))) {
        alert(
          "These rows have no VPA / merchant signal. Click each row to categorize " +
          "individually, or use the Excel import workflow below.",
        );
        return;
      }
      const r = await bulkApplyCategory({
        kind,
        value,
        category: bulkCat,
        subcategory: bulkSub || undefined,
        sub_subcategory: bulkSubSub || undefined,
        save_rule: true,
      });
      invalidateAll();
      refetchGroups(); refetchRules(); refetchTxns();
      setBulkCat(null); setBulkSub(null); setBulkSubSub(null);
      alert(`Applied to ${r.transactions_updated} transactions${r.rule_id ? " · rule saved" : ""}.`);
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  }

  async function setRowCategory(t: Transaction, value: string) {
    try {
      await patchTransaction(t.id, { category: value || null });
      invalidateAll();
      refetchTxns(); refetchGroups();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    }
  }

  async function removeRule(id: number) {
    if (!confirm("Delete this rule?")) return;
    try {
      await deleteRule(id, false);
      invalidateAll();
      refetchRules();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    }
  }

  // ----- Lazy admin actions: re-canonicalize, re-apply rules ------
  const [busyAction, setBusyAction] = useState<null | "rules" | "canon">(null);
  async function runReapplyRules() {
    setBusyAction("rules");
    try {
      const r = await reapplyRules();
      alert(`Re-evaluated rules — ${r.rows_updated} transactions updated.`);
      invalidateAll();
      refetchGroups();
      refetchTxns();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusyAction(null);
    }
  }
  async function runRecanonicalize() {
    if (!confirm(
      "Re-derive merchant names for every transaction using the latest " +
      "canonical patterns? This makes 'Apply to all similar' work for " +
      "Interest / Salary / ATM / Bank Charges etc.",
    )) return;
    setBusyAction("canon");
    try {
      const r = await recanonicalizeMerchants();
      alert(
        `Re-canonicalized ${r.transactions_scanned} transactions — ` +
        `${r.merchant_changed} merchant names updated.`,
      );
      invalidateAll();
      refetchGroups();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusyAction(null);
    }
  }

  // ----- Excel export / import -----
  const fileRef = useRef<HTMLInputElement>(null);
  const [busyExport, setBusyExport] = useState(false);
  const [importResult, setImportResult] = useState<CategoryImportResult | null>(null);
  const [importing, setImporting] = useState(false);

  async function handleExport() {
    setBusyExport(true);
    try {
      await downloadUncategorizedExcel();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusyExport(false);
    }
  }

  async function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";  // allow re-picking the same file later
    if (!file) return;
    setImporting(true);
    try {
      const r = await importCategorizationSheet(file);
      setImportResult(r);
      invalidateAll();
      refetchGroups(); refetchRules(); refetchTxns();
    } catch (err: any) {
      alert(`Failed: ${err.message || err}`);
    } finally {
      setImporting(false);
    }
  }

  function changeSort(col: CounterpartySortKey) {
    if (sortBy === col) {
      setSortDir(d => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(SORT_COLS.find(c => c.key === col)?.numeric ? "desc" : "asc");
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categorize</h1>
          <p className="text-sm text-ink-500">
            Tag merchants once and propagate to every transaction. Use the
            sortable table to prioritise high-impact VPAs first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {progress && (
            <>
              <Chip tone="amber">{progress.uncategorized_txns.toLocaleString()} uncategorised txns</Chip>
              <Chip tone="blue">{progress.uncategorized_vpas} VPAs to tag</Chip>
              <Chip tone="neutral">{progress.transactions_no_vpa} have no VPA</Chip>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={runReapplyRules}
            loading={busyAction === "rules"}
            title="Re-evaluate every saved rule against every transaction (idempotent)."
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Apply rules now
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={runRecanonicalize}
            loading={busyAction === "canon"}
            title="Re-derive merchant names — collapses 'Interest Credit' / 'Sav Int' / 'SB Interest' into a single group."
          >
            <Sparkles className="h-3.5 w-3.5" />
            Re-canonicalize merchants
          </Button>
        </div>
      </header>

      {/* Excel workflow row */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Bulk categorisation via Excel</CardTitle>
            <p className="mt-1 text-xs text-ink-500">
              Export every uncategorised VPA to a spreadsheet, fill in
              Category / Subcategory / Sub-Subcategory in your editor of
              choice, and re-upload to apply hundreds of rules in a few seconds.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              loading={busyExport}
            >
              <Download className="h-3.5 w-3.5" />
              Export uncategorized VPAs
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => fileRef.current?.click()}
              loading={importing}
            >
              <Upload className="h-3.5 w-3.5" />
              Import categorization sheet
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleFilePick}
            />
          </div>
        </div>
      </Card>

      {/* Either the sortable VPA summary table OR the drill-down view */}
      {!selected ? (
        <CounterpartyTable
          groups={filteredGroups}
          loading={!groups}
          search={search}
          onSearchChange={setSearch}
          tagFilter={cpTagFilter}
          onTagFilterChange={setCpTagFilter}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={changeSort}
          onPick={(g) => {
            setSelected(g);
            setTxnTagFilter("all");
            setTxnSortBy("date");
            setTxnSortDir("desc");
          }}
        />
      ) : (
        <Card>
          <div className="mb-4 flex items-center justify-between gap-3">
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              <ChevronLeft className="h-4 w-4" /> Back to all VPAs
            </Button>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-ink-500">{selected.kind}</p>
              <h2 className="text-lg font-semibold tracking-tight">{selected.label}</h2>
              <p className="text-xs text-ink-500">
                {selected.txn_count} txns · {inr(selected.total_amount)} total
              </p>
            </div>
          </div>

          {selected.kind !== "unmatched" && (
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <SummaryTile
                label="Total credit (in)"
                value={cpSummary?.total_credit}
                tone="green"
                icon={<ArrowDown className="h-4 w-4" />}
              />
              <SummaryTile
                label="Total debit (out)"
                value={cpSummary?.total_debit}
                tone="red"
                icon={<ArrowUp className="h-4 w-4" />}
              />
              <SummaryTile
                label="Net flow"
                value={cpSummary?.net}
                tone={(cpSummary?.net ?? 0) >= 0 ? "green" : "red"}
                icon={null}
              />
              <SummaryTile
                label="Transactions"
                value={cpSummary?.transaction_count}
                tone="neutral"
                icon={null}
                format={(n) => (typeof n === "number" ? n.toLocaleString() : "—")}
                note={cpSummary?.first_date && cpSummary?.last_date
                  ? `${shortDate(cpSummary.first_date)} → ${shortDate(cpSummary.last_date)}`
                  : undefined}
              />
            </div>
          )}

          <div className="mb-4 rounded-lg border border-ink-200 bg-ink-50/40 p-3 dark:border-ink-700 dark:bg-ink-800/40">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
              Apply category to all transactions from{" "}
              <span className="text-brand-600">{selected.label}</span>
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto]">
              <CategoryPicker
                kind={bulkKind}
                category={bulkCat}
                subcategory={bulkSub}
                sub_subcategory={bulkSubSub}
                onChange={handleBulkPickerChange}
                showKindToggle
                onKindChange={(k) => {
                  setBulkKind(k);
                  setBulkCat(null); setBulkSub(null); setBulkSubSub(null);
                }}
              />
              <div className="flex items-end">
                <Button
                  variant="primary"
                  className="w-full md:w-auto"
                  onClick={applyToGroup}
                  loading={busy}
                  disabled={!bulkCat || selected.kind === "unmatched"}
                >
                  <Wand2 className="h-4 w-4" /> Apply to all similar
                </Button>
              </div>
            </div>
            {selected.kind === "unmatched" && (
              <p className="mt-2 text-xs text-amber-600">
                These rows have no VPA / merchant signal. Click each row below
                to categorise individually, or use the Excel workflow above.
              </p>
            )}
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <TagFilterBar value={txnTagFilter} onChange={setTxnTagFilter} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500">Sort by</span>
              <Select
                className="!w-36 !py-1 !text-xs"
                value={txnSortBy}
                onChange={(e) => setTxnSortBy(e.target.value as TransactionSortKey)}
              >
                {TXN_SORT_OPTIONS.map(o => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </Select>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTxnSortDir(d => (d === "asc" ? "desc" : "asc"))}
                title={txnSortDir === "asc" ? "Ascending" : "Descending"}
              >
                {txnSortDir === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                {txnSortDir === "asc" ? "Asc" : "Desc"}
              </Button>
              {txns && (
                <span className="text-xs text-ink-500">
                  {txns.transactions.length} of {txns.total.toLocaleString()}
                </span>
              )}
            </div>
          </div>

          {txnsLoading && <Spinner className="h-4 w-4" />}
          {txns && txns.transactions.length === 0 && (
            <EmptyState title="No transactions match these filters." />
          )}
          {txns && txns.transactions.length > 0 && (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-ink-500">
                  <tr className="border-b border-ink-100 dark:border-ink-800">
                    <th className="py-2 pr-3 text-left">Date</th>
                    <th className="py-2 pr-3 text-left">Account</th>
                    <th className="py-2 pr-3 text-left">Description</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3 text-left">Category</th>
                    <th className="py-2 pr-3 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.transactions.map(t => (
                    <tr
                      key={t.id}
                      className="row-hover cursor-pointer border-b border-ink-100/70 dark:border-ink-800/60"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("select,button,input")) return;
                        setDetailId(t.id);
                      }}
                    >
                      <td className="py-2 pr-3">{shortDate(t.date)}</td>
                      <td className="py-2 pr-3">
                        <Chip tone={t.account_type === "credit_card" ? "violet" : "blue"}>{t.account_name}</Chip>
                      </td>
                      <td className="max-w-[320px] truncate py-2 pr-3" title={t.description}>{t.description}</td>
                      <td className={clsx(
                        "py-2 pr-3 text-right font-medium",
                        t.type === "debit" ? "text-rose-600" : "text-emerald-600",
                      )}>
                        {t.type === "debit" ? "−" : "+"}{inr(t.amount)}
                      </td>
                      <td className="py-2 pr-3">
                        <Select
                          className="!w-40 !py-1 !text-xs"
                          value={t.category || ""}
                          onChange={(e) => setRowCategory(t, e.target.value)}
                        >
                          <option value="">— none —</option>
                          {allCategories.map(c => <option key={c} value={c}>{c}</option>)}
                        </Select>
                      </td>
                      <td className="py-2 pr-3">
                        {t.category ? (
                          <Chip tone="green"><CheckCircle2 className="h-3 w-3" /> tagged</Chip>
                        ) : (
                          <Chip tone="amber">untagged</Chip>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Saved rules */}
      <Card>
        <CardTitle>Saved rules</CardTitle>
        {!rules && <Spinner className="h-4 w-4" />}
        {rules && rules.length === 0 && <EmptyState title="No rules saved yet." hint="Apply a bulk category above to create your first rule." />}
        {rules && rules.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr className="border-b border-ink-100 dark:border-ink-800">
                  <th className="py-2 pr-3 text-left">Type</th>
                  <th className="py-2 pr-3 text-left">Pattern</th>
                  <th className="py-2 pr-3 text-left">Category</th>
                  <th className="py-2 pr-3 text-left">Subcategory</th>
                  <th className="py-2 pr-3 text-left">Updated</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rules.map(r => (
                  <tr key={r.id} className="border-b border-ink-100/70 dark:border-ink-800/60">
                    <td className="py-2 pr-3"><Chip tone={r.rule_type === "vpa" ? "blue" : r.rule_type === "merchant" ? "violet" : "neutral"}>{r.rule_type}</Chip></td>
                    <td className="py-2 pr-3 font-mono text-xs">{r.rule_value}</td>
                    <td className="py-2 pr-3 font-medium">{r.category}</td>
                    <td className="py-2 pr-3 text-ink-500">{r.subcategory || "—"}</td>
                    <td className="py-2 pr-3 text-ink-500">{shortDate(r.updated_at)}</td>
                    <td className="py-2 pr-3 text-right">
                      <button
                        onClick={() => removeRule(r.id)}
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20"
                        title="Delete rule"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Category taxonomy editor — full tree, inline create / archive */}
      <CategoryTaxonomyCard />

      <TransactionDetailDrawer
        txnId={detailId}
        onClose={() => setDetailId(null)}
      />

      <Modal
        open={!!importResult}
        onClose={() => setImportResult(null)}
        title="Import results"
        width="max-w-xl"
        footer={
          <Button variant="primary" onClick={() => setImportResult(null)}>
            Done
          </Button>
        }
      >
        {importResult && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Rows read"        value={importResult.rows_read} />
              <Stat label="Rows applied"     value={importResult.rows_applied} />
              <Stat label="Txns updated"     value={importResult.transactions_updated} />
              <Stat label="Rules created"    value={importResult.rules_created} />
            </div>
            {importResult.errors.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-semibold text-rose-600">
                  {importResult.errors.length} row(s) skipped
                </p>
                <ul className="max-h-48 overflow-y-auto rounded border border-rose-200 bg-rose-50 p-2 text-xs dark:border-rose-900/40 dark:bg-rose-900/20">
                  {importResult.errors.map((e, i) => (
                    <li key={i} className="border-b border-rose-200/60 py-1 last:border-0 dark:border-rose-900/40">
                      <span className="font-mono">row {e.row}</span>
                      {e.label ? <> · <span className="font-medium">{e.label}</span></> : null}
                      <span className="block text-rose-700 dark:text-rose-300">{e.error}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sortable VPA summary table — the new prioritisation surface
// ---------------------------------------------------------------------------

function TagFilterBar({
  value, onChange,
}: {
  value: TagStatusFilter;
  onChange: (v: TagStatusFilter) => void;
}) {
  const options: { id: TagStatusFilter; label: string }[] = [
    { id: "all",      label: "All" },
    { id: "untagged", label: "Untagged" },
    { id: "tagged",   label: "Tagged" },
  ];
  return (
    <div className="flex items-center gap-1.5">
      <Filter className="h-3.5 w-3.5 text-ink-400" />
      <span className="text-xs text-ink-500">Show</span>
      {options.map(opt => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          className={clsx(
            "rounded-full px-2.5 py-0.5 text-xs font-medium transition",
            value === opt.id
              ? "bg-brand-600 text-white"
              : "bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function CounterpartyTable({
  groups, loading, search, onSearchChange, tagFilter, onTagFilterChange,
  sortBy, sortDir, onSort, onPick,
}: {
  groups: CounterpartyGroup[];
  loading: boolean;
  search: string;
  onSearchChange: (v: string) => void;
  tagFilter: TagStatusFilter;
  onTagFilterChange: (v: TagStatusFilter) => void;
  sortBy: CounterpartySortKey;
  sortDir: "asc" | "desc";
  onSort: (col: CounterpartySortKey) => void;
  onPick: (g: CounterpartyGroup) => void;
}) {
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 p-3 dark:border-ink-800">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>Counterparties</CardTitle>
          <TagFilterBar value={tagFilter} onChange={onTagFilterChange} />
        </div>
        <Input
          className="!w-64"
          placeholder="Search VPAs / merchants…"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      {loading && <div className="p-5"><Spinner className="h-4 w-4" /></div>}
      {!loading && groups.length === 0 && (
        <EmptyState title="No counterparties match." />
      )}
      {!loading && groups.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-ink-500">
              <tr className="border-b border-ink-100 dark:border-ink-800">
                {SORT_COLS.map(col => (
                  <th
                    key={col.key}
                    className={clsx(
                      "cursor-pointer select-none py-2 px-3",
                      col.numeric ? "text-right" : "text-left",
                    )}
                    onClick={() => onSort(col.key)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.label}
                      {sortBy === col.key ? (
                        sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-30" />
                      )}
                    </span>
                  </th>
                ))}
                <th className="py-2 px-3 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(g => (
                <tr
                  key={g.key}
                  onClick={() => onPick(g)}
                  className="cursor-pointer border-b border-ink-100/70 hover:bg-ink-50 dark:border-ink-800/60 dark:hover:bg-ink-800/40"
                >
                  <td className="py-2 px-3">
                    <div className="flex items-center gap-2">
                      <Chip tone={g.kind === "vpa" ? "blue" : g.kind === "merchant" ? "violet" : "neutral"}>
                        {g.kind}
                      </Chip>
                      <span className="truncate font-medium">{g.label}</span>
                    </div>
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">{g.txn_count.toLocaleString()}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-rose-600">
                    {g.total_debit ? inr(g.total_debit) : "—"}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-600">
                    {g.total_credit ? inr(g.total_credit) : "—"}
                  </td>
                  <td className={clsx(
                    "py-2 px-3 text-right tabular-nums font-medium",
                    g.net_amount === 0 ? "" : g.net_amount > 0 ? "text-emerald-600" : "text-rose-600",
                  )}>
                    {inr(g.net_amount)}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    {g.uncategorized_count > 0 ? (
                      <Chip tone="amber">{g.uncategorized_count}</Chip>
                    ) : (
                      <Chip tone="green">0</Chip>
                    )}
                  </td>
                  <td className="py-2 px-3 text-ink-500">
                    {g.last_date ? shortDate(g.last_date) : "—"}
                  </td>
                  <td className="py-2 px-3">
                    {g.has_category ? (
                      <Chip tone="green"><CheckCircle2 className="h-3 w-3" /> tagged</Chip>
                    ) : (
                      <Chip tone="amber">untagged</Chip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// CategoryTaxonomyCard — manage the 3-level taxonomy
// ---------------------------------------------------------------------------

function CategoryTaxonomyCard() {
  const { data: taxonomy, isLoading } = useTaxonomy();
  const [showArchived, setShowArchived] = useState(false);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Category taxonomy</CardTitle>
          <p className="mt-1 text-xs text-ink-500">
            The 3-level tree that drives every dropdown. Renames cascade to all
            transactions tagged with the old name; archiving just hides a node
            from dropdowns without rewriting history.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-ink-600 dark:text-ink-300">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Show archived
          </label>
          <Button variant="secondary" size="sm" onClick={() => refreshTaxonomy()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {isLoading && <Spinner className="mt-3 h-4 w-4" />}
      {taxonomy && (
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          {(["expense", "income"] as CategoryKind[]).map((kind) => (
            <TaxonomyColumn
              key={kind}
              kind={kind}
              roots={kind === "expense" ? taxonomy.expense : taxonomy.income}
              showArchived={showArchived}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

function TaxonomyColumn({
  kind, roots, showArchived,
}: {
  kind: CategoryKind;
  roots: CategoryNode[];
  showArchived: boolean;
}) {
  const visible = roots.filter(r => showArchived || !r.archived);

  async function addRoot() {
    const name = window.prompt(`New top-level ${kind} category:`);
    if (!name?.trim()) return;
    try {
      await createCategoryNode({ name: name.trim(), parent_id: null, kind });
      refreshTaxonomy();
    } catch (e: any) {
      alert(e.message || String(e));
    }
  }

  return (
    <div className="rounded-lg border border-ink-200 dark:border-ink-700">
      <div className="flex items-center justify-between border-b border-ink-100 px-3 py-2 dark:border-ink-800">
        <h3 className={clsx(
          "text-sm font-semibold uppercase tracking-wide",
          kind === "expense" ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300",
        )}>
          {kind}
        </h3>
        <Button variant="ghost" size="sm" onClick={addRoot}>
          + Add category
        </Button>
      </div>
      {visible.length === 0 ? (
        <p className="px-3 py-4 text-xs text-ink-500">No categories yet.</p>
      ) : (
        <ul className="max-h-[420px] overflow-y-auto p-2">
          {visible.map(r => <CategoryRowItem key={r.id} node={r} showArchived={showArchived} />)}
        </ul>
      )}
    </div>
  );
}

function CategoryRowItem({
  node, depth = 0, showArchived,
}: {
  node: CategoryNode;
  depth?: number;
  showArchived: boolean;
}) {
  const [expanded, setExpanded] = useState(depth === 0);
  const visibleKids = node.children.filter(c => showArchived || !c.archived);
  const canExpand = visibleKids.length > 0 && node.level < 3;
  const canAddChild = node.level < 3;

  async function addChild() {
    const promptLabel = node.level === 1 ? "New subcategory" : "New sub-subcategory";
    const name = window.prompt(`${promptLabel} of '${node.name}':`);
    if (!name?.trim()) return;
    try {
      await createCategoryNode({ name: name.trim(), parent_id: node.id });
      refreshTaxonomy();
      setExpanded(true);
    } catch (e: any) {
      alert(e.message || String(e));
    }
  }

  async function rename() {
    const next = window.prompt(`Rename '${node.name}' to:`, node.name);
    if (!next || next.trim() === node.name) return;
    try {
      const r = await renameCategoryNode(node.id, next.trim());
      refreshTaxonomy();
      if (r.transactions_updated) {
        alert(`Renamed. Cascaded to ${r.transactions_updated} transactions.`);
      }
    } catch (e: any) {
      alert(e.message || String(e));
    }
  }

  async function archive() {
    if (!window.confirm(
      `Archive '${node.name}'? It will be hidden from dropdowns. ` +
      `Transactions still tagged with it stay untouched.`,
    )) return;
    try {
      await archiveCategoryNode(node.id);
      refreshTaxonomy();
    } catch (e: any) {
      alert(e.message || String(e));
    }
  }

  async function restore() {
    try {
      await restoreCategoryNode(node.id);
      refreshTaxonomy();
    } catch (e: any) {
      alert(e.message || String(e));
    }
  }

  return (
    <li>
      <div className={clsx(
        "group flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-ink-50 dark:hover:bg-ink-800/50",
        node.archived && "opacity-50",
      )}>
        <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 12 }}>
          {canExpand ? (
            <button
              onClick={() => setExpanded(v => !v)}
              className="w-4 text-xs text-ink-400 hover:text-ink-700"
              aria-label={expanded ? "Collapse" : "Expand"}
            >
              {expanded ? "▾" : "▸"}
            </button>
          ) : (
            <span className="w-4 text-xs text-ink-300">•</span>
          )}
          <span className={clsx(
            "truncate text-sm",
            node.level === 1 && "font-medium",
            node.level === 3 && "text-ink-500",
          )}>
            {node.name}
          </span>
          {node.archived && <Chip tone="neutral">archived</Chip>}
        </div>
        <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
          {canAddChild && (
            <button
              onClick={addChild}
              className="rounded px-1 py-0.5 text-xs text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/30"
              title="Add child"
            >
              + Add
            </button>
          )}
          <button
            onClick={rename}
            className="rounded px-1 py-0.5 text-xs text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800"
            title="Rename"
          >
            ✎
          </button>
          {node.archived ? (
            <button
              onClick={restore}
              className="rounded px-1 py-0.5 text-xs text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/30"
              title="Restore"
            >
              ↺
            </button>
          ) : (
            <button
              onClick={archive}
              className="rounded px-1 py-0.5 text-xs text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
              title="Archive"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      {expanded && canExpand && (
        <ul className="mt-0.5">
          {visibleKids.map(c => (
            <CategoryRowItem
              key={c.id}
              node={c}
              depth={depth + 1}
              showArchived={showArchived}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// VPA-summary KPI tile (reused for credit / debit / net / count)
// ---------------------------------------------------------------------------

function SummaryTile({
  label, value, tone, icon, format, note,
}: {
  label: string;
  value: number | undefined;
  tone: "green" | "red" | "neutral";
  icon: React.ReactNode;
  format?: (v: number | undefined) => string;
  note?: string;
}) {
  const display = format ? format(value) : (value == null ? "—" : inr(value));
  const accent: Record<string, string> = {
    green:   "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-900/20 dark:text-emerald-200",
    red:     "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/40 dark:bg-rose-900/20 dark:text-rose-200",
    neutral: "border-ink-200 bg-ink-50 text-ink-700 dark:border-ink-700 dark:bg-ink-800/40 dark:text-ink-200",
  };
  return (
    <div className={clsx("rounded-xl border px-3 py-2", accent[tone])}>
      <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide opacity-80">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{display}</div>
      {note && <div className="mt-0.5 text-[10px] text-ink-500">{note}</div>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-ink-200 px-3 py-2 dark:border-ink-700">
      <p className="text-xs uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value.toLocaleString()}</p>
    </div>
  );
}
