"use client";

import {
  ArrowRight, CreditCard, Receipt, TrendingDown, TrendingUp, Wallet,
} from "lucide-react";
import Link from "next/link";

import BalanceTrendChart from "@/components/charts/BalanceTrendChart";
import CategoryPieChart from "@/components/charts/CategoryPieChart";
import MonthlySpendChart from "@/components/charts/MonthlySpendChart";
import NetWorthChart from "@/components/charts/NetWorthChart";
import { Button, Card, CardTitle, Chip, EmptyState, Spinner } from "@/components/ui";
import {
  useAccounts, useBalanceTrend, useCategories, useHeadline,
  useMonthly, useNetWorth, useProgress,
} from "@/lib/api";
import { compact, inr, pct } from "@/lib/format";

export default function DashboardPage() {
  const { data: head }     = useHeadline();
  const { data: monthly }  = useMonthly();
  const { data: cats }     = useCategories();
  const { data: balances } = useBalanceTrend();
  const { data: nw }       = useNetWorth();
  const { data: accts }    = useAccounts();
  const { data: prog }     = useProgress();

  // Empty-state when there's truly nothing in the DB.
  if (head?.total_txns === 0) {
    return (
      <Card>
        <EmptyState
          title="Nothing here yet — upload your first statements"
          hint="Head to the Upload tab and drop one or more bank-statement PDFs. The system auto-detects the bank and ingests transactions."
          icon={<Wallet className="h-10 w-10" />}
        />
        <div className="flex justify-center">
          <Link href="/upload">
            <Button variant="primary">
              Go to Upload <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-ink-500">
            Snapshot of your finances across all linked accounts.
          </p>
        </div>
        {accts && (
          <div className="flex flex-wrap items-center gap-1">
            {accts.map(a => (
              <Chip key={a.id} tone={a.type === "credit_card" ? "violet" : "blue"}>
                {a.display_name}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPI
          label="Total income"
          value={head ? inr(head.total_income) : "—"}
          hint={head ? `${head.total_txns.toLocaleString()} transactions` : ""}
          tone="green"
          Icon={TrendingUp}
        />
        <KPI
          label="Total spend"
          value={head ? inr(head.total_spend) : "—"}
          hint={head ? `${inr(head.spend_from_emi)} from EMIs` : ""}
          tone="red"
          Icon={TrendingDown}
        />
        <KPI
          label="Net"
          value={head ? inr(head.net) : "—"}
          hint={head ? `${pct(head.savings_rate_pct)} savings rate` : ""}
          tone={head && head.net >= 0 ? "green" : "red"}
          Icon={Wallet}
        />
        <KPI
          label="Internal moves"
          value={head ? String(head.internal_transfers + head.credit_card_payments) : "—"}
          hint={head ? `${head.credit_card_payments} CC payments excluded` : ""}
          tone="amber"
          Icon={CreditCard}
        />
      </div>

      {/* Categorisation nudge */}
      {prog && prog.uncategorized_txns > 0 && (
        <Card className="flex items-center justify-between bg-amber-50/50 dark:bg-amber-900/10 border-amber-200/70 dark:border-amber-900/40">
          <div className="flex items-center gap-3">
            <Receipt className="h-5 w-5 text-amber-600" />
            <div>
              <p className="text-sm font-medium">
                {prog.uncategorized_txns.toLocaleString()} uncategorised transactions
              </p>
              <p className="text-xs text-ink-500">
                {prog.uncategorized_vpas} unique VPAs need tagging · {prog.transactions_no_vpa} have no VPA at all
              </p>
            </div>
          </div>
          <Link href="/categorize">
            <Button>Categorize now <ArrowRight className="h-4 w-4" /></Button>
          </Link>
        </Card>
      )}

      {/* Monthly + Category */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <CardTitle>Monthly spend vs income</CardTitle>
            {head && (
              <span className="text-xs text-ink-500">
                EMI-aware · {head.emi_transactions} active plan(s)
              </span>
            )}
          </div>
          {monthly ? (
            monthly.length ? <MonthlySpendChart rows={monthly} />
                            : <EmptyState title="No monthly data yet." />
          ) : <Spinner className="h-5 w-5" />}
        </Card>

        <Card>
          <CardTitle>Top categories</CardTitle>
          <div className="mt-3">
            {cats ? (
              cats.length ? <CategoryPieChart rows={cats} />
                          : <EmptyState title="Nothing categorised yet." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
        </Card>
      </div>

      {/* Balance + Net worth */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Savings balance trend</CardTitle>
          <div className="mt-3">
            {balances ? (
              balances.length ? <BalanceTrendChart points={balances} />
                              : <EmptyState title="No balance data." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
        </Card>

        <Card>
          <CardTitle>Net worth (sum of savings)</CardTitle>
          <div className="mt-3">
            {nw ? (
              nw.length ? <NetWorthChart points={nw} />
                        : <EmptyState title="No net-worth data." />
            ) : <Spinner className="h-5 w-5" />}
          </div>
          {nw && nw.length > 0 && (
            <p className="mt-3 text-xs text-ink-500">
              Latest:{" "}
              <span className="font-semibold text-ink-700 dark:text-ink-200">
                {inr(nw[nw.length - 1].net_worth)}
              </span>
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Local component
// ---------------------------------------------------------------------------

function KPI({
  label, value, hint, tone, Icon,
}: {
  label: string;
  value: string;
  hint?: string;
  tone: "green" | "red" | "amber" | "blue";
  Icon: any;
}) {
  const toneClass = {
    green: "text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-300",
    red:   "text-rose-600 bg-rose-50 dark:bg-rose-900/30 dark:text-rose-300",
    amber: "text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-300",
    blue:  "text-brand-700 bg-brand-50 dark:bg-brand-900/30 dark:text-brand-300",
  }[tone];

  return (
    <Card className="flex items-center justify-between gap-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
        {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
      </div>
      <div className={"grid h-11 w-11 place-items-center rounded-xl " + toneClass}>
        <Icon className="h-5 w-5" />
      </div>
    </Card>
  );
}
