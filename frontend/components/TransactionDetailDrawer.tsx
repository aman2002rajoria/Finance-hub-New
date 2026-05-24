"use client";

// Right-side slide-in drawer showing the FULL transaction:
//   * every parsed field (no truncation)
//   * raw bank-statement text
//   * categorization + flag toggles
//   * "Mark as Internal Transfer" / "Mark as CC Bill Payment" actions
//
// The drawer is the single source of truth for everything a user needs
// to "fix" a transaction's classification by hand.

import clsx from "clsx";
import {
  AlertCircle, ArrowLeftRight, CheckCircle2, CreditCard,
  Link2, Link2Off, RotateCcw, Save, Tags, X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { CategoryPicker } from "@/components/CategoryPicker";
import {
  Button, Card, Chip, Input, Label, Modal, Select, Spinner,
} from "@/components/ui";
import {
  getCCPaymentCandidates, getTransferCandidates, invalidateAll,
  linkInternalTransfer, markCCPayment, patchTransaction, unlinkCCPayment,
  unlinkInternalTransfer, useTransactionDetail, useTaxonomy,
} from "@/lib/api";
import { inr, shortDate } from "@/lib/format";
import type {
  CategorizationSource, CategoryKind, CCPaymentCandidate, Transaction,
  TransferCandidate,
} from "@/lib/types";

// Maps the backend's audit source label to a friendly chip label + tone.
// Single source of truth so the same chip renders identically wherever
// it's shown (drawer, transactions table, categorize page).
const SOURCE_CHIP: Record<
  CategorizationSource,
  { label: string; tone: "blue" | "violet" | "amber" | "green" | "neutral" }
> = {
  manual:           { label: "Manual",           tone: "blue"    },
  excel_import:     { label: "Excel Import",     tone: "violet"  },
  vpa_mapping:      { label: "VPA Mapping",      tone: "green"   },
  merchant_mapping: { label: "Merchant Mapping", tone: "green"   },
  keyword_rule:     { label: "Keyword Rule",     tone: "green"   },
  rule_engine:      { label: "Rule-Based",       tone: "amber"   },
  auto_income:      { label: "Auto-Income",      tone: "neutral" },
  ai:               { label: "AI",               tone: "violet"  },
};

export function CategorizationSourceChip({
  source, ruleName,
}: {
  source: CategorizationSource | null | undefined;
  ruleName?: string | null;
}) {
  if (!source) return null;
  const cfg = SOURCE_CHIP[source];
  if (!cfg) return null;
  // Heuristic / VPA / merchant rules carry a friendly name — append it.
  const label = ruleName ? `${cfg.label}: ${ruleName}` : cfg.label;
  return (
    <Chip tone={cfg.tone}>
      <span className="text-[10px] uppercase tracking-wide opacity-80">tagged via</span>
      <span className="ml-1 font-medium">{label}</span>
    </Chip>
  );
}

type DialogMode = null | "internal-transfer" | "cc-payment";

export function TransactionDetailDrawer({
  txnId,
  onClose,
}: {
  txnId: string | null;
  onClose: () => void;
}) {
  const { data, isLoading, mutate } = useTransactionDetail(txnId);
  const [dialog, setDialog] = useState<DialogMode>(null);

  // Close drawer on Escape (but only when no inner dialog is open).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !dialog) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dialog, onClose]);

  if (!txnId) return null;
  const t = data?.transaction;

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-ink-200 bg-white shadow-2xl dark:border-ink-800 dark:bg-ink-900">
        <header className="flex items-center justify-between border-b border-ink-100 px-5 py-3 dark:border-ink-800">
          <div>
            <p className="text-xs uppercase tracking-wide text-ink-500">Transaction detail</p>
            <h2 className="text-base font-semibold">
              {t ? shortDate(t.date) : "…"} ·
              {t && (
                <span className={clsx(
                  "ml-1",
                  t.type === "debit" ? "text-rose-600" : "text-emerald-600",
                )}>
                  {t.type === "debit" ? "−" : "+"}{inr(t.amount)}
                </span>
              )}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {isLoading && (
          <div className="p-6"><Spinner className="h-5 w-5" /></div>
        )}

        {t && (
          <div className="space-y-4 p-5">
            {/* Flag chips */}
            <div className="flex flex-wrap gap-1.5">
              <Chip tone={t.account_type === "credit_card" ? "violet" : "blue"}>
                {t.account_name}
              </Chip>
              {t.is_internal_transfer  && <Chip tone="amber">internal transfer</Chip>}
              {t.is_credit_card_payment && <Chip tone="violet">CC payment</Chip>}
              {t.is_emi                 && <Chip tone="blue">EMI</Chip>}
              {t.category               && <Chip tone="green">{t.category}</Chip>}
              <CategorizationSourceChip
                source={t.categorization_source}
                ruleName={t.categorized_by_rule_name}
              />
            </div>

            {/* Full description — never truncated. */}
            <Section title="Description">
              <p className="whitespace-pre-wrap break-words text-sm">
                {t.description}
              </p>
            </Section>

            {/* Raw text (post-parse only — may differ from description). */}
            {t.raw_text && t.raw_text !== t.description && (
              <Section title="Raw statement text">
                <p className="whitespace-pre-wrap break-words font-mono text-xs text-ink-500">
                  {t.raw_text}
                </p>
              </Section>
            )}

            {/* Parsed fields */}
            <Section title="Parsed fields">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <DT label="Amount">{inr(t.amount)} ({t.type})</DT>
                <DT label="Date">{shortDate(t.date)}</DT>
                <DT label="Account">{t.account_name} ({t.account_type})</DT>
                <DT label="Balance">{t.balance == null ? "—" : inr(t.balance)}</DT>
                <DT label="VPA">{t.vpa || "—"}</DT>
                <DT label="Merchant">{t.merchant_name || "—"}</DT>
                <DT label="Mode">{t.txn_mode || "—"}</DT>
                <DT label="Reference">{t.reference_id || "—"}</DT>
                <DT label="Category">{t.category || "—"}</DT>
                <DT label="Subcategory">{t.subcategory || "—"}</DT>
                <DT label="Sub-subcategory">{t.sub_subcategory || "—"}</DT>
                <DT label="Refund?">
                  {t.is_refund
                    ? <Chip tone="amber">YES → offsets {t.refund_category || "(category)"}</Chip>
                    : "—"}
                </DT>
                <DT label="Categorized via" className="col-span-2">
                  {t.categorization_source ? (
                    <CategorizationSourceChip
                      source={t.categorization_source}
                      ruleName={t.categorized_by_rule_name}
                    />
                  ) : "Not yet categorized"}
                </DT>
                <DT label="Source file" className="col-span-2">
                  {t.source_file || "—"}
                </DT>
              </dl>
            </Section>

            {/* 3-level categorization editor + refund toggle */}
            <CategorizationSection
              transaction={t}
              onSaved={() => { invalidateAll(); mutate(); }}
            />

            {/* Linked partner */}
            {data?.linked_transaction && (
              <Section title="Linked transaction">
                <LinkedRow other={data.linked_transaction} />
              </Section>
            )}

            {/* CC-bill mapping */}
            {data?.cc_bill_link && (
              <Section title="Credit-card bill mapping">
                <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm dark:border-violet-900/40 dark:bg-violet-900/20">
                  <div className="font-medium">{data.cc_bill_link.cc_account_name}</div>
                  <div className="text-xs text-ink-500">
                    Billing month: {data.cc_bill_link.billing_month} ·
                    statement total {inr(data.cc_bill_link.total_amount)}
                  </div>
                </div>
              </Section>
            )}

            {/* Action buttons */}
            <Section title="Actions">
              <div className="flex flex-wrap gap-2">
                {t.is_internal_transfer ? (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      await unlinkInternalTransfer(t.id);
                      invalidateAll(); mutate();
                    }}
                  >
                    <Link2Off className="h-4 w-4" /> Unlink internal transfer
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => setDialog("internal-transfer")}
                  >
                    <ArrowLeftRight className="h-4 w-4" /> Mark as internal transfer
                  </Button>
                )}

                {t.account_type === "savings" && t.type === "debit" && (
                  data?.cc_bill_link ? (
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        await unlinkCCPayment(t.id);
                        invalidateAll(); mutate();
                      }}
                    >
                      <Link2Off className="h-4 w-4" /> Unmark CC bill payment
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => setDialog("cc-payment")}
                    >
                      <CreditCard className="h-4 w-4" /> Mark as CC bill payment
                    </Button>
                  )
                )}
              </div>
            </Section>
          </div>
        )}

        {/* Inner dialogs — kept inside the drawer so they share state. */}
        {dialog === "internal-transfer" && t && (
          <InternalTransferDialog
            transaction={t}
            onClose={() => setDialog(null)}
            onLinked={() => { setDialog(null); invalidateAll(); mutate(); }}
          />
        )}
        {dialog === "cc-payment" && t && (
          <CCPaymentDialog
            transaction={t}
            onClose={() => setDialog(null)}
            onLinked={() => { setDialog(null); invalidateAll(); mutate(); }}
          />
        )}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Internal transfer manual-link dialog
// ---------------------------------------------------------------------------

function InternalTransferDialog({
  transaction, onClose, onLinked,
}: {
  transaction: Transaction;
  onClose: () => void;
  onLinked: () => void;
}) {
  const [candidates, setCandidates] = useState<TransferCandidate[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getTransferCandidates(transaction.id)
      .then(setCandidates)
      .catch((e) => alert(e.message || String(e)));
  }, [transaction.id]);

  const link = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      await linkInternalTransfer(transaction.id, picked);
      onLinked();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Mark as internal transfer"
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={link} loading={busy} disabled={!picked}>
            <Link2 className="h-4 w-4" /> Link
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-ink-600 dark:text-ink-300">
          Pick the matching leg in your other savings account. We've prefiltered
          opposite-direction debits/credits within ±10 rupees and ±7 days.
        </p>
        <div className="rounded-lg border border-ink-200 p-3 text-xs dark:border-ink-800">
          <span className="text-ink-500">This transaction:</span>{" "}
          <span className="font-medium">{transaction.account_name}</span>{" "}
          <span className={transaction.type === "debit" ? "text-rose-600" : "text-emerald-600"}>
            {transaction.type === "debit" ? "−" : "+"}{inr(transaction.amount)}
          </span>{" "}
          on {shortDate(transaction.date)}
        </div>

        {!candidates && <Spinner className="h-4 w-4" />}
        {candidates && candidates.length === 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/40 dark:bg-amber-900/20">
            <AlertCircle className="mt-0.5 h-4 w-4 text-amber-600" />
            <p className="text-amber-800 dark:text-amber-200">
              No candidate matches found. Try widening your statements or upload the
              other account's PDF first.
            </p>
          </div>
        )}
        {candidates && candidates.length > 0 && (
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {candidates.map((c) => (
              <li key={c.id}>
                <label
                  className={clsx(
                    "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 transition",
                    picked === c.id
                      ? "border-brand-400 bg-brand-50/60 dark:bg-brand-900/30"
                      : "border-ink-200 hover:bg-ink-50 dark:border-ink-700 dark:hover:bg-ink-800/60",
                  )}
                >
                  <input
                    type="radio"
                    name="partner"
                    checked={picked === c.id}
                    onChange={() => setPicked(c.id)}
                    className="mt-1"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone="blue">{c.account_name}</Chip>
                      <span className={c.type === "debit" ? "text-rose-600" : "text-emerald-600"}>
                        {c.type === "debit" ? "−" : "+"}{inr(c.amount)}
                      </span>
                      <span className="text-xs text-ink-500">{shortDate(c.date)}</span>
                      {c.amount_diff === 0 && c.day_diff === 0 && (
                        <Chip tone="green"><CheckCircle2 className="h-3 w-3" /> exact</Chip>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-ink-500">{c.description}</p>
                    <p className="text-xs text-ink-400">
                      Δamount {inr(c.amount_diff)} · Δdays {c.day_diff}
                    </p>
                  </div>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// CC bill-payment dialog
// ---------------------------------------------------------------------------

function CCPaymentDialog({
  transaction, onClose, onLinked,
}: {
  transaction: Transaction;
  onClose: () => void;
  onLinked: () => void;
}) {
  const [candidates, setCandidates] = useState<CCPaymentCandidate[] | null>(null);
  const [account, setAccount] = useState("");
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getCCPaymentCandidates(transaction.id)
      .then((c) => {
        setCandidates(c);
        if (c.length) {
          setAccount(c[0].cc_account_name);
          setMonth(c[0].billing_month);
        }
      })
      .catch((e) => alert(e.message || String(e)));
  }, [transaction.id]);

  const link = async () => {
    if (!account || !month) return;
    setBusy(true);
    try {
      await markCCPayment(transaction.id, account, month);
      onLinked();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Mark as credit-card bill payment"
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={link} loading={busy} disabled={!account || !month}>
            <CreditCard className="h-4 w-4" /> Link bill payment
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-ink-600 dark:text-ink-300">
          This savings debit of {inr(transaction.amount)} from{" "}
          <span className="font-medium">{transaction.account_name}</span>{" "}
          will be linked to a credit-card statement so it doesn't double-count
          as spend.
        </p>

        {!candidates && <Spinner className="h-4 w-4" />}

        {candidates && candidates.length > 0 && (
          <div>
            <p className="mb-1 text-xs uppercase tracking-wide text-ink-500">
              Suggested matches (within 5% of payment amount)
            </p>
            <ul className="space-y-1.5">
              {candidates.map((c, i) => (
                <li key={i}>
                  <label className={clsx(
                    "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2",
                    account === c.cc_account_name && month === c.billing_month
                      ? "border-brand-400 bg-brand-50/60 dark:bg-brand-900/30"
                      : "border-ink-200 hover:bg-ink-50 dark:border-ink-700 dark:hover:bg-ink-800/60",
                  )}>
                    <input
                      type="radio"
                      name="ccpay"
                      checked={account === c.cc_account_name && month === c.billing_month}
                      onChange={() => { setAccount(c.cc_account_name); setMonth(c.billing_month); }}
                    />
                    <Chip tone="violet">{c.cc_account_name}</Chip>
                    <span className="font-mono text-xs">{c.billing_month}</span>
                    <span className="ml-auto font-medium">{inr(c.total_amount)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 border-t border-ink-100 pt-3 dark:border-ink-800">
          <div>
            <Label htmlFor="cc-acct">CC account name</Label>
            <Input
              id="cc-acct"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder="SBI_CC"
            />
          </div>
          <div>
            <Label htmlFor="cc-month">Billing month (YYYY-MM)</Label>
            <Input
              id="cc-month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              placeholder="2026-04"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Categorization + refund editor (lives inside the drawer)
// ---------------------------------------------------------------------------

function CategorizationSection({
  transaction, onSaved,
}: {
  transaction: Transaction;
  onSaved: () => void;
}) {
  // Pre-seed local state with the row's current values. Empty string is
  // treated as "uncategorized" by the picker.
  const [category, setCategory]             = useState(transaction.category ?? "");
  const [subcategory, setSubcategory]       = useState(transaction.subcategory ?? "");
  const [subSubcategory, setSubSubcategory] = useState(transaction.sub_subcategory ?? "");
  const [isRefund, setIsRefund]             = useState(transaction.is_refund);
  const [refundCategory, setRefundCategory] = useState(transaction.refund_category ?? "");
  // Propagate to a new rule on save (VPA or merchant). Default false so
  // editing one row doesn't accidentally re-tag the entire counterparty.
  const [propagate, setPropagate]           = useState(false);
  const [busy, setBusy]                     = useState(false);

  // What "kind" should the picker show?
  // - credit + NOT refund   → income categories (Salary / Interest / ...)
  // - credit + IS refund    → expense categories (since the credit offsets a spend bucket)
  // - debit                 → expense categories
  const [kind, setKind] = useState<CategoryKind>(() => {
    if (transaction.type === "credit" && !isRefund) return "income";
    return "expense";
  });
  // Auto-switch kind when the refund toggle flips. We only do this when
  // the user hasn't manually picked a category yet, otherwise we'd
  // silently lose their work.
  useEffect(() => {
    if (category) return;
    if (transaction.type === "credit") {
      setKind(isRefund ? "expense" : "income");
    }
  }, [isRefund, category, transaction.type]);

  const { data: taxonomy } = useTaxonomy();
  const expenseRoots = useMemo(
    () => taxonomy?.expense.filter(r => !r.archived) ?? [],
    [taxonomy],
  );

  // Anything actually changed?
  const dirty =
    (category       || null) !== (transaction.category       ?? null) ||
    (subcategory    || null) !== (transaction.subcategory    ?? null) ||
    (subSubcategory || null) !== (transaction.sub_subcategory ?? null) ||
    isRefund                   !== transaction.is_refund                ||
    (refundCategory || null) !== (transaction.refund_category ?? null);

  function reset() {
    setCategory(transaction.category ?? "");
    setSubcategory(transaction.subcategory ?? "");
    setSubSubcategory(transaction.sub_subcategory ?? "");
    setIsRefund(transaction.is_refund);
    setRefundCategory(transaction.refund_category ?? "");
    setPropagate(false);
  }

  async function save() {
    setBusy(true);
    try {
      // Validation: refund must be a credit (frontend-side hint; backend
      // also enforces it and returns 400).
      if (isRefund && transaction.type !== "credit") {
        alert("Only credit transactions can be marked as refunds.");
        return;
      }
      if (isRefund && !refundCategory && !category) {
        alert("Pick a category that this refund offsets.");
        return;
      }
      await patchTransaction(transaction.id, {
        category:       category       || null,
        subcategory:    subcategory    || null,
        sub_subcategory: subSubcategory || null,
        is_refund:      isRefund,
        refund_category: isRefund ? (refundCategory || category || null) : null,
        propagate_via:  propagate
          ? (transaction.vpa ? "vpa" : transaction.merchant_name ? "merchant" : null)
          : null,
      });
      onSaved();
    } catch (e: any) {
      alert(`Save failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Categorization">
      <div className="space-y-3 rounded-lg border border-ink-200 bg-ink-50/40 p-3 dark:border-ink-700 dark:bg-ink-800/40">
        <CategoryPicker
          kind={kind}
          category={category || null}
          subcategory={subcategory || null}
          sub_subcategory={subSubcategory || null}
          onChange={(v) => {
            setCategory(v.category ?? "");
            setSubcategory(v.subcategory ?? "");
            setSubSubcategory(v.sub_subcategory ?? "");
          }}
          // For credit rows the user can flip kind manually (e.g. tag a
          // bonus as Income even if it slipped into the refund flow).
          showKindToggle={transaction.type === "credit"}
          onKindChange={(k) => {
            setKind(k);
            // Picker resets to a different namespace — drop stale picks.
            setCategory("");
            setSubcategory("");
            setSubSubcategory("");
          }}
        />

        {/* Refund toggle — only meaningful for credit rows. */}
        {transaction.type === "credit" && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-900/40 dark:bg-amber-900/10">
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={isRefund}
                onChange={(e) => setIsRefund(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <div className="font-medium">Mark as refund</div>
                <p className="text-xs text-ink-500">
                  Treat this credit as a cashback / payback / vendor refund. It
                  will <strong>reduce spend</strong> in the chosen category
                  instead of counting as income.
                </p>
              </div>
            </label>
            {isRefund && (
              <div className="mt-2 pl-6">
                <Label>Refund offsets which category?</Label>
                <Select
                  value={refundCategory || ""}
                  onChange={(e) => setRefundCategory(e.target.value)}
                >
                  <option value="">— same as category above —</option>
                  {expenseRoots.map(r => (
                    <option key={r.id} value={r.name}>{r.name}</option>
                  ))}
                </Select>
              </div>
            )}
          </div>
        )}

        {/* Propagate-to-rule toggle (only meaningful if the row has a
            VPA or merchant signal — otherwise the rule has nothing to
            match against). */}
        {(transaction.vpa || transaction.merchant_name) && category && (
          <label className="flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300">
            <input
              type="checkbox"
              checked={propagate}
              onChange={(e) => setPropagate(e.target.checked)}
            />
            Also save as a rule for{" "}
            <span className="rounded bg-ink-100 px-1 py-0.5 font-mono text-[10px] dark:bg-ink-800">
              {transaction.vpa || transaction.merchant_name}
            </span>{" "}
            so future rows get auto-tagged.
          </label>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-ink-100 pt-2 dark:border-ink-800">
          {dirty && (
            <Button variant="ghost" size="sm" onClick={reset} disabled={busy}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={save}
            loading={busy}
            disabled={!dirty}
          >
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
        </div>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Tiny helpers used only inside the drawer.
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">
        {title}
      </h3>
      {children}
    </div>
  );
}

function DT({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function LinkedRow({ other }: { other: Transaction }) {
  return (
    <div className="rounded-lg border border-ink-200 p-3 text-sm dark:border-ink-700">
      <div className="flex items-center gap-2">
        <Chip tone={other.account_type === "credit_card" ? "violet" : "blue"}>
          {other.account_name}
        </Chip>
        <span className={other.type === "debit" ? "text-rose-600" : "text-emerald-600"}>
          {other.type === "debit" ? "−" : "+"}{inr(other.amount)}
        </span>
        <span className="text-xs text-ink-500">{shortDate(other.date)}</span>
      </div>
      <p className="mt-1 truncate text-xs text-ink-500" title={other.description}>
        {other.description}
      </p>
    </div>
  );
}
