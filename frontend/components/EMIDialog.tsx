"use client";

import { useState } from "react";
import { Button, Input, Label, Modal, Select } from "./ui";
import { createEMI, deleteEMI, invalidateAll } from "@/lib/api";
import { inr, monthLabel } from "@/lib/format";
import type { EMIInstalment, Transaction } from "@/lib/types";

const TENURE_OPTIONS = [3, 6, 9, 12, 18, 24, 36, 48];

export default function EMIDialog({
  txn, open, onClose,
}: {
  txn: Transaction | null;
  open: boolean;
  onClose: () => void;
}) {
  const [tenure, setTenure] = useState(3);
  const [startDate, setStartDate] = useState<string>("");
  const [note, setNote] = useState("");
  const [schedule, setSchedule] = useState<EMIInstalment[] | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open || !txn) return null;

  const isAlreadyEMI = txn.is_emi;
  const monthly = (txn.amount / tenure);

  async function submit() {
    if (!txn) return;
    setBusy(true);
    try {
      const resp = await createEMI({
        txn_id: txn.id,
        tenure_months: tenure,
        start_date: startDate || undefined,
        note: note || undefined,
      });
      setSchedule(resp.schedule);
      invalidateAll();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!txn) return;
    if (!confirm("Remove EMI plan from this transaction?")) return;
    setBusy(true);
    try {
      await deleteEMI(txn.id);
      invalidateAll();
      onClose();
    } catch (e: any) {
      alert(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Convert to EMI"
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {isAlreadyEMI && <Button variant="danger" onClick={remove} loading={busy}>Remove plan</Button>}
          <Button variant="primary" onClick={submit} loading={busy}>
            {isAlreadyEMI ? "Update plan" : "Create plan"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-800">
          <p className="text-ink-500">Original transaction</p>
          <p className="font-medium">{txn.description}</p>
          <p className="text-ink-500">
            {txn.date} · {txn.account_name} · <span className="font-semibold text-rose-600">{inr(txn.amount)}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="tenure">Tenure (months)</Label>
            <Select id="tenure" value={tenure} onChange={(e) => setTenure(Number(e.target.value))}>
              {TENURE_OPTIONS.map(t => (
                <option key={t} value={t}>{t} months</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="start">Start month (optional)</Label>
            <Input
              id="start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
        </div>
        <div>
          <Label htmlFor="note">Note (optional)</Label>
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. converted via app at 12% APR" />
        </div>

        <div className="rounded-lg border border-ink-200 px-3 py-2 text-sm dark:border-ink-700">
          Monthly instalment ≈ <span className="font-semibold">{inr(monthly)}</span>
          {" "}<span className="text-ink-500">(last one absorbs rounding)</span>
        </div>

        {schedule && (
          <div>
            <p className="mb-2 text-xs uppercase tracking-wide text-ink-500">Projected schedule</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {schedule.map((ins, i) => (
                <div key={i} className="rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">
                  <span className="font-medium">{monthLabel(ins.period)}</span>{" "}
                  <span className="float-right">{inr(ins.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
