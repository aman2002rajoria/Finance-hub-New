"use client";

import {
  AlertTriangle, CheckCircle2, FileText, Info, Trash2, Upload, X,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";

import {
  Button, Card, CardTitle, Chip, EmptyState, Input, Label, Modal, Select, Spinner,
} from "@/components/ui";
import {
  invalidateAll, resetSystem, uploadFiles, useUploadHistory,
  type ResetSummary,
} from "@/lib/api";
import type { UploadResult } from "@/lib/types";
import { shortDate } from "@/lib/format";

const FORCE_OPTIONS = [
  { value: "",         label: "Auto-detect" },
  { value: "sbi",      label: "SBI Savings" },
  { value: "sbi_cc",   label: "SBI Credit Card" },
  { value: "slice",    label: "Slice Savings" },
  { value: "slice_cc", label: "Slice Credit Card" },
  { value: "canara",   label: "Canara Savings" },
];

export default function UploadPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState("");
  const [forceBank, setForceBank] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[] | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset-confirmation state.
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetSummary, setResetSummary] = useState<ResetSummary | null>(null);

  const { data: history, mutate: refetchHistory } = useUploadHistory();

  // Aggregate stats for the banner above the per-file results table.
  const summary = useMemo(() => {
    if (!results) return null;
    return results.reduce(
      (acc, r) => ({
        new_count:        acc.new_count        + (r.new_count        || 0),
        duplicate_count:  acc.duplicate_count  + (r.duplicate_count  || 0),
        skipped_uploaded: acc.skipped_uploaded + (r.skipped_already_uploaded ? 1 : 0),
        errors:           acc.errors           + (r.errors?.length   ? 1 : 0),
        ok:               acc.ok               + (!r.skipped_already_uploaded && !r.errors?.length ? 1 : 0),
      }),
      { new_count: 0, duplicate_count: 0, skipped_uploaded: 0, errors: 0, ok: 0 },
    );
  }, [results]);

  const addFiles = useCallback((picked: FileList | File[] | null) => {
    if (!picked) return;
    const arr = Array.from(picked).filter(f => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    setFiles(prev => {
      const seen = new Set(prev.map(f => `${f.name}|${f.size}`));
      const merged = [...prev];
      for (const f of arr) {
        const k = `${f.name}|${f.size}`;
        if (!seen.has(k)) merged.push(f);
      }
      return merged;
    });
  }, []);

  const onDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    addFiles(e.dataTransfer.files);
  }, [addFiles]);

  const removeFile = (i: number) =>
    setFiles(prev => prev.filter((_, idx) => idx !== i));

  const submit = async () => {
    if (!files.length) return;
    setBusy(true);
    setResults(null);
    try {
      const resp = await uploadFiles(files, {
        password: password || undefined,
        force_bank: forceBank || undefined,
      });
      setResults(resp.results);
      setFiles([]);
      refetchHistory();
      // Bust every SWR cache so the dashboard reflects the new data.
      invalidateAll();
    } catch (e: any) {
      alert(`Upload failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    setResetting(true);
    try {
      const s = await resetSystem();
      setResetSummary(s);
      // Drop any stale UI state from before the wipe.
      setResults(null);
      setFiles([]);
      refetchHistory();
      invalidateAll();
      setResetOpen(false);
    } catch (e: any) {
      alert(`Reset failed: ${e.message || e}`);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Upload statements</h1>
          <p className="text-sm text-ink-500">
            Drop one or more PDF statements. The system auto-detects the bank,
            parses transactions, deduplicates against the ledger, and applies
            your saved category rules.
          </p>
        </div>
        <Button
          variant="danger"
          size="md"
          onClick={() => setResetOpen(true)}
          title="Wipe all transactions and uploads. Keeps categorization rules."
        >
          <Trash2 className="h-4 w-4" />
          Reset All Data
        </Button>
      </header>

      {/* Confirmation toast after a successful wipe. */}
      {resetSummary && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-900/20 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <div className="font-medium">System reset complete.</div>
            <div className="mt-0.5 text-xs">
              Deleted {resetSummary.transactions_deleted.toLocaleString()} transactions,{" "}
              {resetSummary.accounts_deleted} accounts,{" "}
              {resetSummary.emi_records_deleted} EMI plans,{" "}
              {resetSummary.uploads_deleted} upload records.{" "}
              <span className="font-medium">{resetSummary.rules_preserved} categorization rules preserved.</span>
            </div>
          </div>
          <button
            onClick={() => setResetSummary(null)}
            className="rounded p-1 text-emerald-600 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Card>
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => fileInputRef.current?.click()}
          className={
            "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed py-10 transition " +
            (dragOver
              ? "border-brand-400 bg-brand-50/50 dark:bg-brand-900/10"
              : "border-ink-200 hover:border-brand-300 hover:bg-ink-50/50 dark:border-ink-700 dark:hover:bg-ink-800/50")
          }
        >
          <Upload className="mb-3 h-8 w-8 text-ink-400" />
          <p className="text-sm font-medium">Drag & drop PDFs here</p>
          <p className="text-xs text-ink-500">or click to browse · multiple files supported</p>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            multiple
            className="hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
        </div>

        {files.length > 0 && (
          <div className="mt-5 space-y-2">
            <CardTitle>Selected files ({files.length})</CardTitle>
            <ul className="space-y-1.5">
              {files.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className="flex items-center justify-between rounded-lg border border-ink-100 bg-ink-50/40 px-3 py-2 text-sm dark:border-ink-800 dark:bg-ink-800/40"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-ink-400" />
                    {f.name}
                    <span className="text-xs text-ink-400">({Math.round(f.size / 1024)} KB)</span>
                  </span>
                  <button
                    onClick={() => removeFile(i)}
                    className="rounded p-1 text-ink-400 hover:bg-ink-200 hover:text-ink-700 dark:hover:bg-ink-700"
                    aria-label="Remove"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <Label htmlFor="bank-pick">Force bank (optional)</Label>
            <Select
              id="bank-pick"
              value={forceBank}
              onChange={(e) => setForceBank(e.target.value)}
            >
              {FORCE_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="pwd">PDF password (if any)</Label>
            <Input
              id="pwd"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
            />
          </div>
          <div className="flex items-end">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={submit}
              loading={busy}
              disabled={!files.length}
            >
              Parse & ingest {files.length > 0 && `(${files.length})`}
            </Button>
          </div>
        </div>
      </Card>

      {/* Aggregate notification banner — gives the user the headline
          numbers at a glance before they scan the per-file table. */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatBanner
            label="New transactions added"
            value={summary.new_count}
            tone={summary.new_count > 0 ? "green" : "neutral"}
            icon={<CheckCircle2 className="h-4 w-4" />}
          />
          <StatBanner
            label="Duplicates skipped"
            value={summary.duplicate_count}
            tone={summary.duplicate_count > 0 ? "amber" : "neutral"}
            icon={<Info className="h-4 w-4" />}
          />
          <StatBanner
            label="Files already uploaded"
            value={summary.skipped_uploaded}
            tone={summary.skipped_uploaded > 0 ? "amber" : "neutral"}
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <StatBanner
            label="Errors"
            value={summary.errors}
            tone={summary.errors > 0 ? "red" : "neutral"}
            icon={<AlertTriangle className="h-4 w-4" />}
          />
        </div>
      )}

      {/* Results */}
      {results && (
        <Card>
          <CardTitle>Latest run</CardTitle>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr className="border-b border-ink-100 dark:border-ink-800">
                  <th className="py-2 pr-3 text-left">File</th>
                  <th className="py-2 pr-3 text-left">Bank</th>
                  <th className="py-2 pr-3 text-right">Parsed</th>
                  <th className="py-2 pr-3 text-right">New</th>
                  <th className="py-2 pr-3 text-right">Duplicates</th>
                  <th className="py-2 pr-3 text-right">CC payments</th>
                  <th className="py-2 pr-3 text-right">Rules applied</th>
                  <th className="py-2 pr-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className="border-b border-ink-100/70 dark:border-ink-800/60">
                    <td className="py-2 pr-3 font-medium">{r.filename}</td>
                    <td className="py-2 pr-3">{r.bank || "—"}</td>
                    <td className="py-2 pr-3 text-right">{r.parsed_count}</td>
                    <td className="py-2 pr-3 text-right">
                      <Chip tone="green">{r.new_count}</Chip>
                    </td>
                    <td className="py-2 pr-3 text-right">{r.duplicate_count}</td>
                    <td className="py-2 pr-3 text-right">{r.cc_payments_tagged}</td>
                    <td className="py-2 pr-3 text-right">{r.rules_applied}</td>
                    <td className="py-2 pr-3">
                      {r.skipped_already_uploaded ? <Chip tone="amber">already uploaded</Chip>
                        : r.errors.length ? <Chip tone="red">{r.errors[0]}</Chip>
                        : <Chip tone="green"><CheckCircle2 className="h-3 w-3" /> ok</Chip>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* History */}
      <Card>
        <div className="flex items-center justify-between">
          <CardTitle>Upload history</CardTitle>
          {!history && <Spinner className="h-4 w-4" />}
        </div>
        {history && history.length === 0 && (
          <EmptyState title="No uploads yet." hint="Drop your first PDF above." />
        )}
        {history && history.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr className="border-b border-ink-100 dark:border-ink-800">
                  <th className="py-2 pr-3 text-left">File</th>
                  <th className="py-2 pr-3 text-left">Bank</th>
                  <th className="py-2 pr-3 text-right">Pages</th>
                  <th className="py-2 pr-3 text-right">Txns parsed</th>
                  <th className="py-2 pr-3 text-right">New</th>
                  <th className="py-2 pr-3 text-left">Uploaded</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-ink-100/70 dark:border-ink-800/60">
                    <td className="py-2 pr-3 font-medium">{h.filename}</td>
                    <td className="py-2 pr-3">{h.bank}</td>
                    <td className="py-2 pr-3 text-right">{h.pages_parsed}</td>
                    <td className="py-2 pr-3 text-right">{h.txn_count}</td>
                    <td className="py-2 pr-3 text-right">
                      <Chip tone={h.new_txn_count > 0 ? "green" : "neutral"}>{h.new_txn_count}</Chip>
                    </td>
                    <td className="py-2 pr-3 text-ink-500">{shortDate(h.uploaded_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Destructive-action confirmation. We deliberately spell out that
          categorization_rules are preserved so the user understands the
          system retains its "learned intelligence" across resets. */}
      <Modal
        open={resetOpen}
        onClose={() => (!resetting && setResetOpen(false))}
        title="Reset all data?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)} disabled={resetting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmReset} loading={resetting}>
              <Trash2 className="h-4 w-4" />
              Yes, reset everything
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              This will delete all transactions and uploaded files.
              <strong className="ml-1">Categorization rules will be preserved.</strong>
            </p>
          </div>
          <p className="text-ink-600 dark:text-ink-300">
            You'll be able to re-upload statements right after. Any rules you
            (or the system) created will auto-apply to the new transactions.
          </p>
          <ul className="ml-5 list-disc text-ink-600 dark:text-ink-300">
            <li>Transactions ledger — <span className="text-rose-600 dark:text-rose-300">cleared</span></li>
            <li>Accounts — <span className="text-rose-600 dark:text-rose-300">cleared</span></li>
            <li>EMI plans — <span className="text-rose-600 dark:text-rose-300">cleared</span></li>
            <li>Upload history — <span className="text-rose-600 dark:text-rose-300">cleared</span></li>
            <li>Categorization rules — <span className="text-emerald-600 dark:text-emerald-300">preserved</span></li>
          </ul>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline helper — small KPI-style banner card used for upload summary stats.
// ---------------------------------------------------------------------------

function StatBanner({
  label, value, tone, icon,
}: {
  label: string;
  value: number;
  tone: "green" | "amber" | "red" | "neutral";
  icon: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    green:   "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-900/20 dark:text-emerald-200",
    amber:   "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200",
    red:     "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-900/20 dark:text-rose-200",
    neutral: "border-ink-200 bg-ink-50 text-ink-700 dark:border-ink-700 dark:bg-ink-800/60 dark:text-ink-200",
  };
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${tones[tone]}`}>
      <div className="rounded-lg bg-white/60 p-1.5 dark:bg-black/20">{icon}</div>
      <div>
        <div className="text-xs uppercase tracking-wide opacity-80">{label}</div>
        <div className="text-xl font-semibold tabular-nums">{value}</div>
      </div>
    </div>
  );
}
