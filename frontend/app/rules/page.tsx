"use client";

// Rule Engine management page
// ---------------------------
// Three blocks:
//   1. A summary header with the total rule count + a "Run rule engine"
//      action that walks every uncategorised transaction.
//   2. A grouped list of rules: System (built-in, can't be deleted) and
//      User (everything else). Each row has an enable/disable toggle and
//      a delete button (user rules only).
//   3. Each row also surfaces the heuristic conditions in a compact
//      JSON-y readout so the user can audit *why* the rule fires.
//
// New rules are created either implicitly (via the Categorize page) or
// from the existing rule API. This page intentionally doesn't include a
// rule-creation wizard — the spec calls for a future-proof framework
// (rules CRUD remains available via the API), and the most common path
// is to "Apply to all similar" which auto-saves a rule.

import { Power, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { Button, Card, CardTitle, Chip, Spinner } from "@/components/ui";
import {
  deleteRule, invalidateAll, runRuleEngine, toggleRule, useRules,
} from "@/lib/api";
import type { CategorizationRule, RuleConditions, RunEngineResult } from "@/lib/types";


export default function RulesPage() {
  const { data: rules, isLoading, mutate } = useRules();
  const [running, setRunning]       = useState(false);
  const [busyId, setBusyId]         = useState<number | null>(null);
  const [lastRun, setLastRun]       = useState<RunEngineResult | null>(null);
  const [error, setError]           = useState<string | null>(null);

  const grouped = useMemo(() => {
    const sys: CategorizationRule[] = [];
    const usr: CategorizationRule[] = [];
    for (const r of (rules ?? [])) {
      (r.is_system ? sys : usr).push(r);
    }
    sys.sort((a, b) => a.priority - b.priority);
    usr.sort((a, b) => a.priority - b.priority || a.id - b.id);
    return { sys, usr };
  }, [rules]);

  async function onRun() {
    setRunning(true);
    setError(null);
    try {
      const r = await runRuleEngine();
      setLastRun(r);
      invalidateAll();
      mutate();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setRunning(false);
    }
  }

  async function onToggle(rule: CategorizationRule) {
    setBusyId(rule.id);
    try {
      await toggleRule(rule.id, !rule.enabled);
      mutate();
    } catch (e: any) {
      alert(e.message || String(e));
    } finally {
      setBusyId(null);
    }
  }

  async function onDelete(rule: CategorizationRule) {
    if (!confirm(`Delete rule "${rule.name || rule.rule_value}"? This cannot be undone.`)) return;
    setBusyId(rule.id);
    try {
      await deleteRule(rule.id, false);
      invalidateAll();
      mutate();
    } catch (e: any) {
      alert(e.message || String(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rule Engine</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-500">
            Persistent rules that auto-categorise transactions across uploads. The engine
            evaluates them in priority order: <strong>VPA</strong> → <strong>merchant</strong> →{" "}
            <strong>keyword</strong> → <strong>heuristic</strong>. The first match wins.
          </p>
        </div>
        <Button variant="primary" onClick={onRun} loading={running}>
          <Sparkles className="h-4 w-4" />
          Run engine over uncategorised
        </Button>
      </header>

      {lastRun && (
        <Card className="border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-900/10">
          <div className="text-sm">
            Engine swept <strong>{lastRun.scanned}</strong> uncategorised transactions and
            tagged <strong>{lastRun.matched}</strong>
            {(lastRun.cleared ?? 0) > 0 && (
              <> · cleared <strong>{lastRun.cleared}</strong> stale auto-tags</>
            )}
            .
            {Object.keys(lastRun.by_source).length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {Object.entries(lastRun.by_source).map(([k, v]) => (
                  <Chip key={k} tone="green">{k.replace(/_/g, " ")}: {v}</Chip>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {error && (
        <Card className="border-rose-200 bg-rose-50/40 dark:border-rose-900/40 dark:bg-rose-900/10">
          <p className="text-sm text-rose-700 dark:text-rose-200">{error}</p>
        </Card>
      )}

      {isLoading && <div className="p-6"><Spinner className="h-5 w-5" /></div>}

      {!isLoading && (
        <>
          <RuleGroup
            title="System Rules"
            description="Built-in heuristics like 'Rapido Commute'. Disable but don't delete."
            rules={grouped.sys}
            busyId={busyId}
            onToggle={onToggle}
            onDelete={null}
          />
          <RuleGroup
            title="User Rules"
            description="Created automatically when you categorise a VPA / merchant, or via the API. Delete to forget the mapping."
            rules={grouped.usr}
            busyId={busyId}
            onToggle={onToggle}
            onDelete={onDelete}
          />
        </>
      )}
    </div>
  );
}


function RuleGroup({
  title, description, rules, busyId, onToggle, onDelete,
}: {
  title: string;
  description: string;
  rules: CategorizationRule[];
  busyId: number | null;
  onToggle: (r: CategorizationRule) => void;
  onDelete: ((r: CategorizationRule) => void) | null;
}) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <CardTitle>{title}</CardTitle>
        <span className="text-xs text-ink-500">{rules.length} rule{rules.length === 1 ? "" : "s"}</span>
      </div>
      <p className="mt-1 text-xs text-ink-500">{description}</p>

      {rules.length === 0 ? (
        <p className="mt-4 text-sm text-ink-400">No rules yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100 dark:divide-ink-800">
          {rules.map((r) => (
            <RuleRow
              key={r.id}
              rule={r}
              busy={busyId === r.id}
              onToggle={onToggle}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}


function RuleRow({
  rule, busy, onToggle, onDelete,
}: {
  rule: CategorizationRule;
  busy: boolean;
  onToggle: (r: CategorizationRule) => void;
  onDelete: ((r: CategorizationRule) => void) | null;
}) {
  const tone =
    rule.rule_type === "heuristic" ? "amber" :
    rule.rule_type === "vpa"       ? "green" :
    rule.rule_type === "merchant"  ? "violet" : "blue";

  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">
            {rule.name || rule.rule_value}
          </span>
          <Chip tone={tone}>{rule.rule_type}</Chip>
          {!rule.enabled && <Chip tone="amber">disabled</Chip>}
          {rule.is_system && <Chip tone="neutral">system</Chip>}
          <Chip tone="neutral">priority {rule.priority}</Chip>
        </div>

        {rule.description && (
          <p className="mt-1 text-xs text-ink-500">{rule.description}</p>
        )}

        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-500">
          <span>
            <span className="text-ink-400">→</span>{" "}
            <span className="font-medium text-ink-700 dark:text-ink-200">
              {rule.category}
              {rule.subcategory ? ` · ${rule.subcategory}` : ""}
              {rule.sub_subcategory ? ` · ${rule.sub_subcategory}` : ""}
            </span>
          </span>
          {rule.rule_type !== "heuristic" && (
            <span>
              <span className="text-ink-400">match</span>{" "}
              <code className="rounded bg-ink-100 px-1 py-0.5 font-mono dark:bg-ink-800">
                {rule.rule_value}
              </code>
            </span>
          )}
        </div>

        {rule.rule_type === "heuristic" && rule.conditions && (
          <ConditionsReadout conditions={rule.conditions} />
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <Button
          variant={rule.enabled ? "ghost" : "secondary"}
          size="sm"
          onClick={() => onToggle(rule)}
          loading={busy}
          aria-label={rule.enabled ? "Disable rule" : "Enable rule"}
        >
          <Power className="h-3.5 w-3.5" />
          {rule.enabled ? "Disable" : "Enable"}
        </Button>
        {onDelete && !rule.is_system && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDelete(rule)}
            loading={busy}
            aria-label="Delete rule"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </li>
  );
}


function ConditionsReadout({ conditions }: { conditions: RuleConditions }) {
  const bits: string[] = [];
  if (conditions.type)              bits.push(`type=${conditions.type}`);
  if (conditions.txn_mode) {
    const m = Array.isArray(conditions.txn_mode) ? conditions.txn_mode.join("|") : conditions.txn_mode;
    bits.push(`mode=${m}`);
  }
  if (conditions.account_type)      bits.push(`account=${conditions.account_type}`);
  if (conditions.amount?.min != null) bits.push(`amount ≥ ₹${conditions.amount.min}`);
  if (conditions.amount?.max != null) bits.push(`amount ≤ ₹${conditions.amount.max}`);
  if (conditions.day_of_week?.length) bits.push(`day∈[${conditions.day_of_week.join(",")}]`);
  if (conditions.time_of_day?.start || conditions.time_of_day?.end) {
    bits.push(`time ${conditions.time_of_day.start ?? "00:00"}–${conditions.time_of_day.end ?? "23:59"}`);
  }
  if (conditions.description_contains) bits.push(`desc⊃"${conditions.description_contains}"`);
  if (conditions.vpa_contains)         bits.push(`vpa⊃"${conditions.vpa_contains}"`);
  if (conditions.merchant_contains)    bits.push(`merchant⊃"${conditions.merchant_contains}"`);

  if (!bits.length) return null;

  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {bits.map((b, i) => (
        <code key={i} className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          {b}
        </code>
      ))}
    </div>
  );
}
